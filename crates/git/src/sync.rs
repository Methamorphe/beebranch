//! Network synchronization: fetch, pull and push.
//!
//! Commands stream progress, have no timeout (slow networks are legitimate)
//! and return a cancellable handle. Cancellation is graceful: the process gets
//! SIGTERM then a forced termination after the runner's grace period. The
//! caller revalidates the remote state afterwards.

use std::path::Path;

use beebranch_core::{AppError, ErrorCategory};
use serde::{Deserialize, Serialize};

use crate::discover::RepoDiscovery;
use crate::integration::stash_worktree;
use crate::process::{
    CaptureLimits, CommandSpec, GitRunner, OperationContext, ProcessEvent, RunningCommand,
};
use crate::status::read_status;
use crate::GitSubcommand;
use crate::{stash, state};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PullStrategy {
    Auto,
    FfOnly,
    FfOrMerge,
    Rebase,
    /// `--rebase=merges`: replay local commits, keep local merge commits.
    RebaseMerges,
    Merge,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SyncKind {
    Fetch,
    Pull,
    Push,
}

impl SyncKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Fetch => "fetch",
            Self::Pull => "pull",
            Self::Push => "push",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncOutcome {
    pub kind: SyncKind,
    /// Redacted tail of stdout/stderr (progress lines included).
    pub output: String,
    pub cancelled: bool,
    /// Remote SHA observed after cancellation, when it could be checked.
    pub remote_sha: Option<String>,
    /// Branch tip before the command, when it could be read.
    pub head_before: Option<String>,
    /// Branch tip after the command, when it could be read.
    pub head_after: Option<String>,
    /// Commits the branch is still behind its upstream after the command.
    ///
    /// `None` when the branch has no upstream or the status could not be read.
    /// A pull that leaves a non-zero value did not integrate what it fetched.
    pub behind_upstream: Option<u32>,
    #[serde(default)]
    pub local_changes_restored: bool,
}

#[derive(Debug, Clone)]
pub struct PushRequest {
    pub remote: String,
    pub branch: String,
    pub set_upstream: bool,
    /// Explicit `--force-with-lease` expected SHA. Never inferred.
    pub force_with_lease: Option<String>,
}

fn streaming_spec(
    subcommand: GitSubcommand,
    worktree: &Path,
    operation: &OperationContext,
) -> CommandSpec {
    CommandSpec::new(subcommand, worktree)
        .no_timeout()
        .streaming()
        .operation(operation.clone())
        .capture_limits(CaptureLimits {
            stdout: 1024 * 1024,
            stderr: 1024 * 1024,
        })
}

fn validate_remote(remote: &str) -> Result<(), AppError> {
    if remote.is_empty()
        || remote.starts_with('-')
        || remote.contains('\0')
        || remote.contains(char::is_whitespace)
    {
        return Err(AppError::invalid_input(format!(
            "remote invalide: {remote:?}"
        )));
    }
    Ok(())
}

fn validate_branch(branch: &str) -> Result<(), AppError> {
    if branch.is_empty() || branch.starts_with('-') || branch.contains('\0') {
        return Err(AppError::invalid_input(format!(
            "branche invalide: {branch:?}"
        )));
    }
    Ok(())
}

pub(crate) fn pull_allows_fast_forward(
    runner: &GitRunner,
    worktree: &Path,
) -> Result<bool, AppError> {
    let pull_ff = config_value(runner, worktree, "pull.ff")?;
    let merge_ff = config_value(runner, worktree, "merge.ff")?;
    Ok(!matches!(
        pull_ff.as_deref().or(merge_ff.as_deref()),
        Some("false" | "no" | "off" | "0")
    ))
}

/// Start a streaming fetch.
pub fn spawn_fetch<F>(
    runner: &GitRunner,
    worktree: &Path,
    remote: &str,
    operation: &OperationContext,
    on_event: F,
) -> Result<RunningCommand, AppError>
where
    F: FnMut(ProcessEvent) + Send + 'static,
{
    let spec = fetch_spec(worktree, remote, operation)?;
    runner.spawn(&spec, on_event).map_err(AppError::from)
}

/// Fetch every branch into the remote-tracking namespace, even for single-branch clones.
pub fn spawn_fetch_all_branches<F>(
    runner: &GitRunner,
    worktree: &Path,
    remote: &str,
    operation: &OperationContext,
    on_event: F,
) -> Result<RunningCommand, AppError>
where
    F: FnMut(ProcessEvent) + Send + 'static,
{
    let spec = fetch_spec(worktree, remote, operation)?
        .arg("--refmap=")
        .arg(format!("+refs/heads/*:refs/remotes/{remote}/*"));
    runner.spawn(&spec, on_event).map_err(AppError::from)
}

fn fetch_spec(
    worktree: &Path,
    remote: &str,
    operation: &OperationContext,
) -> Result<CommandSpec, AppError> {
    validate_remote(remote)?;
    Ok(streaming_spec(GitSubcommand::Fetch, worktree, operation)
        .arg("--prune")
        .arg("--progress")
        .arg(remote))
}

/// Resolve the effective pull strategy, following Git's own precedence:
/// `branch.<name>.rebase`, then `pull.rebase`, then `pull.ff`.
pub fn resolve_pull_strategy(
    runner: &GitRunner,
    worktree: &Path,
    branch: &str,
    strategy: PullStrategy,
) -> Result<PullStrategy, AppError> {
    if strategy != PullStrategy::Auto {
        return Ok(strategy);
    }
    if let Some(value) = config_value(runner, worktree, &format!("branch.{branch}.rebase"))? {
        if let Some(strategy) = strategy_from_rebase(&value) {
            return Ok(strategy);
        }
    }
    if let Some(value) = config_value(runner, worktree, "pull.rebase")? {
        if let Some(strategy) = strategy_from_rebase(&value) {
            return Ok(strategy);
        }
    }
    if config_value(runner, worktree, "pull.ff")?.as_deref() == Some("only") {
        return Ok(PullStrategy::FfOnly);
    }
    Ok(PullStrategy::Merge)
}

/// Read one configuration value, `None` when it is unset or unreadable.
fn config_value(
    runner: &GitRunner,
    worktree: &Path,
    key: &str,
) -> Result<Option<String>, AppError> {
    let outcome = runner.run(
        &CommandSpec::new(GitSubcommand::Config, worktree)
            .arg("--get")
            .arg(key),
    )?;
    if !outcome.success() {
        return Ok(None);
    }
    let value = outcome.stdout.text_lossy().trim().to_ascii_lowercase();
    Ok(Some(value).filter(|value| !value.is_empty()))
}

/// Map a `rebase` configuration value onto a supported strategy.
///
/// Interactive variants map to a plain rebase: BeeBranch never opens an editor.
fn strategy_from_rebase(value: &str) -> Option<PullStrategy> {
    match value {
        "true" | "yes" | "on" | "1" | "interactive" | "i" => Some(PullStrategy::Rebase),
        "merges" | "m" => Some(PullStrategy::RebaseMerges),
        "false" | "no" | "off" | "0" => Some(PullStrategy::Merge),
        _ => None,
    }
}

/// Run a pull and restore local work. The caller runs the prepared command
/// inside its mutation queue, with its normal progress and cancellation handling.
pub fn pull(
    runner: &GitRunner,
    discovery: &RepoDiscovery,
    remote: &str,
    branch: &str,
    strategy: PullStrategy,
    operation: &OperationContext,
    run: impl FnOnce(&CommandSpec) -> Result<SyncOutcome, AppError>,
) -> Result<SyncOutcome, AppError> {
    let worktree = discovery.worktree()?;
    validate_remote(remote)?;
    validate_branch(branch)?;
    crate::branches::validate_branch_name(runner, worktree, branch)?;
    let detected = state::detect(runner, discovery, Some(0))?;
    if detected.state.operation.is_some() || detected.status.counts.conflicted > 0 {
        return Err(AppError::new(
            "git.unresolved_conflicts",
            ErrorCategory::GitState,
            "Terminez l'opération Git en cours et résolvez les conflits avant de lancer le pull.",
        ));
    }

    let strategy = resolve_pull_strategy(
        runner,
        worktree,
        detected.status.branch.head.as_deref().unwrap_or(branch),
        strategy,
    )?;
    let spec = streaming_spec(GitSubcommand::Pull, worktree, operation)
        .arg("--progress")
        .arg("--no-autostash");
    let spec = match strategy {
        PullStrategy::FfOnly => spec.arg("--ff-only"),
        PullStrategy::FfOrMerge => spec.arg("--no-rebase").arg("--ff"),
        PullStrategy::Rebase => spec.arg("--rebase"),
        PullStrategy::RebaseMerges => spec.arg("--rebase=merges"),
        PullStrategy::Merge | PullStrategy::Auto => spec.arg("--no-rebase"),
    }
    .arg(remote)
    .arg(branch);

    // Git cannot create a stash without an initial commit.
    if !detected.status.counts.is_dirty() || detected.status.branch.unborn {
        return run(&spec);
    }
    let message = format!(
        "BeeBranch auto-stash (pull {remote}/{branch}, {})",
        operation.id.as_deref().unwrap_or("pull"),
    );
    let entry = stash_worktree(runner, worktree, &message, true)?;
    let result = run(&spec);
    let restored = restore_pull_stash(runner, discovery, &entry.sha);
    match (result, restored) {
        (Ok(mut outcome), Ok(())) => {
            outcome.local_changes_restored = true;
            Ok(outcome)
        }
        (Err(error), Ok(())) => Err(error),
        (result, Err(restore_error)) => {
            let (code, message, detail) = match result {
                Ok(_) => (
                    "git.pull_stash_restore_failed",
                    "Le pull a réussi, mais la restauration des modifications locales est incomplète.",
                    restore_error,
                ),
                Err(error) => (
                    "git.pull_stash_retained",
                    "Le pull s'est interrompu et les modifications locales ont été remisées.",
                    format!("{}\n{restore_error}", error.detail.as_deref().unwrap_or(&error.message)),
                ),
            };
            let short_sha = &entry.sha[..entry.sha.len().min(12)];
            Err(AppError::new(code, ErrorCategory::GitState, format!("{message} Stash : {short_sha}."))
                .with_param("sha", short_sha)
                .with_detail(format!("Stash {}\n{detail}", entry.sha))
                .with_remediation("Terminez ou résolvez l'opération en cours, puis vérifiez le stash avant de le réappliquer."))
        }
    }
}

fn restore_pull_stash(
    runner: &GitRunner,
    discovery: &RepoDiscovery,
    sha: &str,
) -> Result<(), String> {
    let worktree = discovery
        .worktree()
        .map_err(|error| error.message.to_string())?;
    let detected =
        state::detect(runner, discovery, Some(0)).map_err(|error| error.message.to_string())?;
    if detected.state.operation.is_some() || detected.status.counts.conflicted > 0 {
        return Err("Une opération Git ou des conflits sont en cours.".to_owned());
    }
    // A Git client outside BeeBranch may have pushed another stash during the pull.
    let entry = stash::find(runner, worktree, sha)
        .map_err(|error| error.message.to_string())?
        .ok_or_else(|| "Le stash automatique est introuvable.".to_owned())?;
    let outcome = stash::pop_indexed(runner, worktree, &entry.selector)
        .map_err(|error| error.detail.unwrap_or_else(|| error.message.into_string()))?;
    if !outcome.conflicts.is_empty() {
        return Err(outcome.output);
    }
    Ok(())
}

/// Start a streaming push.
pub fn spawn_push<F>(
    runner: &GitRunner,
    worktree: &Path,
    request: &PushRequest,
    operation: &OperationContext,
    on_event: F,
) -> Result<RunningCommand, AppError>
where
    F: FnMut(ProcessEvent) + Send + 'static,
{
    spawn_push_from(runner, worktree, request, None, operation, on_event)
}

/// Push an explicit local branch or commit to the requested remote branch.
pub fn spawn_push_from<F>(
    runner: &GitRunner,
    worktree: &Path,
    request: &PushRequest,
    source: Option<&str>,
    operation: &OperationContext,
    on_event: F,
) -> Result<RunningCommand, AppError>
where
    F: FnMut(ProcessEvent) + Send + 'static,
{
    validate_remote(&request.remote)?;
    validate_branch(&request.branch)?;
    crate::branches::validate_branch_name(runner, worktree, &request.branch)?;
    let mut spec = streaming_spec(GitSubcommand::Push, worktree, operation).arg("--progress");
    if request.set_upstream {
        spec = spec.arg("--set-upstream");
    }
    if let Some(expected) = &request.force_with_lease {
        if expected.is_empty()
            || expected.starts_with('-')
            || expected.contains('\0')
            || expected.contains(':')
            || expected.contains(char::is_whitespace)
        {
            return Err(AppError::invalid_input(
                "SHA attendu invalide pour --force-with-lease".to_owned(),
            ));
        }
        spec = spec.arg(format!(
            "--force-with-lease=refs/heads/{}:{expected}",
            request.branch
        ));
    }
    let refspec = if let Some(source) = source {
        let local = if [40, 64].contains(&source.len())
            && source.bytes().all(|byte| byte.is_ascii_hexdigit())
        {
            source.to_owned()
        } else {
            crate::branches::validate_branch_name(runner, worktree, source)?;
            format!("refs/heads/{source}")
        };
        format!("{local}:refs/heads/{}", request.branch)
    } else {
        request.branch.clone()
    };
    spec = spec.arg(&request.remote).arg(refspec);
    runner.spawn(&spec, on_event).map_err(AppError::from)
}

/// Wait for a sync command and convert its result.
///
/// A non-zero exit status is a failure: reporting it as a completed sync used
/// to hide refusals (non fast-forward, missing credentials, untracked files in
/// the way) behind a "terminé" notice.
///
/// `remote_check` is called when the operation was cancelled; it should return
/// the remote SHA for the pushed/fetched ref so the UI can state whether the
/// remote changed despite the cancellation.
pub fn finish(
    command: RunningCommand,
    kind: SyncKind,
    remote_check: impl FnOnce() -> Option<String>,
) -> Result<SyncOutcome, AppError> {
    match command.wait() {
        Ok(outcome) => {
            let output = join_output(outcome.stdout.redacted(), outcome.stderr.redacted());
            outcome.ensure_success()?;
            Ok(SyncOutcome {
                kind,
                output,
                cancelled: false,
                remote_sha: None,
                head_before: None,
                head_after: None,
                behind_upstream: None,
                local_changes_restored: false,
            })
        }
        Err(error) => {
            if error.code() == crate::GitErrorCode::Cancelled {
                let remote_sha = remote_check();
                let detail = match &remote_sha {
                    Some(sha) => format!(
                        "{}\nÉtat distant revérifié : {sha}",
                        error.detail().unwrap_or_default()
                    ),
                    None => error.detail().unwrap_or_default().to_owned(),
                };
                return Err(AppError::cancelled(detail).with_remediation(
                    "Vérifiez l'état du dépôt et du remote avant de relancer l'opération.",
                ));
            }
            Err(error.into())
        }
    }
}

/// Position of the checked-out branch, used to report what a sync changed.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BranchPosition {
    /// Tip of `HEAD`, `None` on an unborn branch.
    pub head: Option<String>,
    /// Commits still missing from the upstream, `None` without upstream.
    pub behind: Option<u32>,
}

/// Snapshot the branch tip and its distance to the upstream.
pub fn branch_position(runner: &GitRunner, worktree: &Path) -> BranchPosition {
    let head = runner
        .run(
            &CommandSpec::new(GitSubcommand::RevParse, worktree)
                .arg("--verify")
                .arg("HEAD")
                .timeout(std::time::Duration::from_secs(20)),
        )
        .ok()
        .filter(|outcome| outcome.success())
        .and_then(|outcome| {
            let text = outcome.stdout.text_lossy();
            let sha = text.trim();
            (!sha.is_empty()).then(|| sha.to_owned())
        });
    let behind = read_status(runner, worktree, Some(1))
        .ok()
        .filter(|status| status.branch.upstream.is_some())
        .map(|status| status.branch.behind);
    BranchPosition { head, behind }
}

/// Read the SHA of a remote branch with `git ls-remote --heads`.
pub fn remote_branch_sha(
    runner: &GitRunner,
    worktree: &Path,
    remote: &str,
    branch: &str,
) -> Option<String> {
    try_remote_branch_sha(runner, worktree, remote, branch)
        .ok()
        .flatten()
}

/// Read a remote ref without confusing authentication/transport failures with
/// an absent branch. Force-push preflight must propagate these errors.
pub fn try_remote_branch_sha(
    runner: &GitRunner,
    worktree: &Path,
    remote: &str,
    branch: &str,
) -> Result<Option<String>, AppError> {
    validate_remote(remote)?;
    validate_branch(branch)?;
    crate::branches::validate_branch_name(runner, worktree, branch)?;
    let outcome = runner
        .run(
            &CommandSpec::new(GitSubcommand::LsRemote, worktree)
                .arg("--heads")
                .arg(remote)
                .arg(format!("refs/heads/{branch}"))
                // A locked SSH key may need the native passphrase dialog
                // (up to 120 seconds). Do not kill it during force-push preflight.
                .timeout(std::time::Duration::from_secs(180)),
        )?
        .ensure_success()?;
    let text = outcome.stdout.text_lossy();
    Ok(text
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().next())
        .map(str::to_owned))
}

fn join_output(stdout: String, stderr: String) -> String {
    match (stdout.trim().is_empty(), stderr.trim().is_empty()) {
        (true, true) => String::new(),
        (false, true) => stdout,
        (true, false) => stderr,
        (false, false) => format!("{stdout}\n{stderr}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_option_injection() {
        assert!(validate_remote("--upload-pack=evil").is_err());
        assert!(validate_branch("-f").is_err());
        assert!(validate_remote("origin").is_ok());
        assert!(validate_branch("feature/x").is_ok());
    }
}
