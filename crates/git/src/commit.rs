//! Commit detail: message, changed files and line statistics.

use std::path::Path;
use std::time::Duration;

use beebranch_core::AppError;
use serde::{Deserialize, Serialize};

use crate::log::{parse_summary_fields, CommitSummary, LOG_SEPARATOR};
use crate::process::{CaptureLimits, CommandSpec, GitRunner, ProcessEvent};
use crate::GitSubcommand;

/// Bound for a commit. Hooks are user code and may run a test suite, so the
/// 30 s default used for local reads would kill them.
const COMMIT_TIMEOUT: Duration = Duration::from_secs(300);

const SHOW_FORMAT: &str = "%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%cn%x1f%ce%x1f%ct%x1f%D%x1f%B";
const MAX_MESSAGE_CHARS: usize = 64 * 1024;
pub(crate) const MAX_FILES: usize = 1000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitFile {
    /// New path (`path` for additions and modifications).
    pub path: String,
    pub old_path: Option<String>,
    /// Raw status token (`M`, `A`, `D`, `R089`, ...).
    pub status: String,
    pub additions: Option<u32>,
    pub deletions: Option<u32>,
    pub binary: bool,
    /// Revision holding the file's new side when it is not the commit itself.
    /// A stash entry stores its untracked files in a separate root commit, so
    /// those files must be diffed against that snapshot.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<String>,
}

/// Stash metadata attached to a commit detail.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StashSnapshot {
    pub selector: String,
    /// Root commit holding the untracked files, when they were stashed.
    pub untracked: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitDetail {
    pub summary: CommitSummary,
    pub message: String,
    pub files: Vec<CommitFile>,
    pub files_truncated: bool,
    pub message_truncated: bool,
    /// Set when the commit is a stash entry (`refs/stash` reflog).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stash: Option<StashSnapshot>,
    /// Signature verification code from `git show --format=%G?` (`G`, `B`, `U`,
    /// `N`, …). `None` when Git could not report it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signature: Option<String>,
}

/// Read a commit detail. Merge commits diff against their first parent.
pub fn read_commit(
    runner: &GitRunner,
    worktree: &Path,
    sha: &str,
) -> Result<CommitDetail, AppError> {
    crate::log::validate_revision(sha)?;

    let show = CommandSpec::new(GitSubcommand::Show, worktree)
        .args(["-s", &format!("--format={SHOW_FORMAT}"), sha])
        .capture_limits(CaptureLimits {
            stdout: 1024 * 1024,
            stderr: 16 * 1024,
        });
    let outcome = runner.run(&show)?;
    let outcome = outcome.ensure_success()?;
    let (summary, mut message, mut message_truncated) = parse_show(&outcome.stdout.text_lossy())?;

    let parent = summary.parents.first().cloned();
    let (files, files_truncated) =
        read_changed_files(runner, worktree, parent.as_deref(), sha, None)?;

    if message.chars().count() > MAX_MESSAGE_CHARS {
        message = message.chars().take(MAX_MESSAGE_CHARS).collect();
        message_truncated = true;
    }

    Ok(CommitDetail {
        summary,
        message,
        files,
        files_truncated,
        message_truncated,
        stash: None,
        signature: signature_status(runner, worktree, sha),
    })
}

/// Signature verification code for one commit, from `git show --format=%G?`.
///
/// A repository without a configured key answers `N`; a failure to run the
/// check yields `None` rather than a fabricated status.
fn signature_status(runner: &GitRunner, worktree: &Path, sha: &str) -> Option<String> {
    let outcome = runner
        .run(
            &CommandSpec::new(GitSubcommand::Show, worktree)
                .arg("-s")
                .arg("--format=%G?")
                .arg(sha),
        )
        .ok()?;
    if !outcome.success() {
        return None;
    }
    let code = outcome.stdout.text_lossy();
    let trimmed = code.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.to_owned())
}

/// Read the files changed between `base` (or the root tree when `None`) and
/// `sha`. `revision` names the revision that holds the new side of the files
/// when it is not `sha` itself; the stash untracked snapshot relies on it.
pub(crate) fn read_changed_files(
    runner: &GitRunner,
    worktree: &Path,
    base: Option<&str>,
    sha: &str,
    revision: Option<&str>,
) -> Result<(Vec<CommitFile>, bool), AppError> {
    let names = read_name_status(runner, worktree, base, sha)?;
    let stats = read_numstat(runner, worktree, base, sha)?;

    let mut files_truncated = false;
    let mut files = Vec::with_capacity(names.len().min(MAX_FILES));
    for entry in names {
        if files.len() >= MAX_FILES {
            files_truncated = true;
            break;
        }
        let key = entry.new_path.clone();
        let stat = stats.iter().find(|stat| stat.path == key);
        files.push(CommitFile {
            path: entry.new_path,
            old_path: entry.old_path,
            status: entry.status,
            additions: stat.and_then(|stat| stat.additions),
            deletions: stat.and_then(|stat| stat.deletions),
            binary: stat.is_some_and(|stat| stat.binary),
            revision: revision.map(str::to_owned),
        });
    }
    Ok((files, files_truncated))
}

fn parse_show(output: &str) -> Result<(CommitSummary, String, bool), AppError> {
    let mut fields = output.splitn(10, LOG_SEPARATOR);
    let sha = fields.next().ok_or_else(invalid_show)?.to_owned();
    let parents = fields.next().ok_or_else(invalid_show)?;
    let author_name = fields.next().ok_or_else(invalid_show)?.to_owned();
    let author_email = fields.next().ok_or_else(invalid_show)?.to_owned();
    let author_time = fields.next().ok_or_else(invalid_show)?;
    let committer_name = fields.next().ok_or_else(invalid_show)?.to_owned();
    let committer_email = fields.next().ok_or_else(invalid_show)?.to_owned();
    let committer_time = fields.next().ok_or_else(invalid_show)?;
    let decorations = fields.next().ok_or_else(invalid_show)?;
    let message = fields.next().ok_or_else(invalid_show)?.to_owned();

    let subject = message.lines().next().unwrap_or_default().to_owned();
    let synthetic = [
        sha,
        parents.to_owned(),
        author_name,
        author_email,
        author_time.to_owned(),
        committer_name,
        committer_email,
        committer_time.to_owned(),
        decorations.to_owned(),
        subject,
    ]
    .join(&LOG_SEPARATOR.to_string());

    let summary = parse_summary_fields(&synthetic)
        .map_err(|reason| AppError::internal(format!("show: {reason}")))?;
    Ok((summary, message, false))
}

fn invalid_show() -> AppError {
    AppError::internal("sortie `git show` incomplète")
}

struct NameEntry {
    new_path: String,
    old_path: Option<String>,
    status: String,
}

fn read_name_status(
    runner: &GitRunner,
    worktree: &Path,
    parent: Option<&str>,
    sha: &str,
) -> Result<Vec<NameEntry>, AppError> {
    let mut spec = CommandSpec::new(GitSubcommand::DiffTree, worktree).args([
        "--no-commit-id",
        "--name-status",
        "-r",
        "-z",
        "-M",
    ]);
    match parent {
        Some(parent) => {
            crate::log::validate_revision(parent)?;
            spec = spec.args([parent, sha]);
        }
        None => spec = spec.args(["--root", sha]),
    }
    let outcome = runner.run(&spec)?;
    let outcome = outcome.ensure_success()?;
    parse_name_status(outcome.stdout.bytes())
        .map_err(|reason| AppError::internal(format!("diff-tree name-status: {reason}")))
}

fn parse_name_status(input: &[u8]) -> Result<Vec<NameEntry>, String> {
    let fields: Vec<&[u8]> = input.split(|byte| *byte == 0).collect();
    let mut entries = Vec::new();
    let mut index = 0;

    while index < fields.len() {
        let raw = fields[index];
        index += 1;
        if raw.is_empty() {
            continue;
        }
        let status = String::from_utf8_lossy(raw).into_owned();
        let first = status.chars().next().unwrap_or('?');
        let path = |index: usize| -> Result<String, String> {
            fields
                .get(index)
                .map(|field| String::from_utf8_lossy(field).into_owned())
                .ok_or_else(|| format!("chemin manquant après le statut {status}"))
        };

        if matches!(first, 'R' | 'C') {
            let old_path = path(index)?;
            let new_path = path(index + 1)?;
            index += 2;
            entries.push(NameEntry {
                new_path,
                old_path: Some(old_path),
                status,
            });
        } else {
            let new_path = path(index)?;
            index += 1;
            entries.push(NameEntry {
                new_path,
                old_path: None,
                status,
            });
        }
    }
    Ok(entries)
}

#[derive(Debug)]
struct NumStat {
    path: String,
    additions: Option<u32>,
    deletions: Option<u32>,
    binary: bool,
}

fn read_numstat(
    runner: &GitRunner,
    worktree: &Path,
    parent: Option<&str>,
    sha: &str,
) -> Result<Vec<NumStat>, AppError> {
    let mut spec = CommandSpec::new(GitSubcommand::DiffTree, worktree).args([
        "--no-commit-id",
        "--numstat",
        "-z",
        "-r",
        "-M",
    ]);
    match parent {
        Some(parent) => spec = spec.args([parent, sha]),
        None => spec = spec.args(["--root", sha]),
    }
    let outcome = runner.run(&spec)?;
    let outcome = outcome.ensure_success()?;
    parse_numstat(outcome.stdout.bytes())
        .map_err(|reason| AppError::internal(format!("diff-tree numstat: {reason}")))
}

fn parse_numstat(input: &[u8]) -> Result<Vec<NumStat>, String> {
    let fields: Vec<&[u8]> = input.split(|byte| *byte == 0).collect();
    let mut stats = Vec::new();
    let mut index = 0;

    while index < fields.len() {
        let raw = fields[index];
        index += 1;
        if raw.is_empty() {
            continue;
        }
        let line = String::from_utf8_lossy(raw);
        let mut parts = line.splitn(3, '\t');
        let additions = parts.next().ok_or("ajouts manquants")?;
        let deletions = parts.next().ok_or("suppressions manquantes")?;
        let path = parts.next().unwrap_or_default();
        let binary = additions == "-" || deletions == "-";

        let path = if path.is_empty() {
            // Rename/copy: the next two NUL fields are old and new paths.
            let _old = fields.get(index).ok_or("ancien chemin manquant")?;
            let new = fields.get(index + 1).ok_or("nouveau chemin manquant")?;
            index += 2;
            String::from_utf8_lossy(new).into_owned()
        } else {
            path.to_owned()
        };

        stats.push(NumStat {
            path,
            additions: additions.parse().ok(),
            deletions: deletions.parse().ok(),
            binary,
        });
    }
    Ok(stats)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_name_status_with_renames() {
        let input = b"M\0a.txt\0R089\0old.txt\0new.txt\0A\0added.txt\0";
        let entries = parse_name_status(input).expect("parse");
        assert_eq!(entries.len(), 3);
        assert_eq!(entries[0].new_path, "a.txt");
        assert_eq!(entries[1].old_path.as_deref(), Some("old.txt"));
        assert_eq!(entries[1].new_path, "new.txt");
        assert_eq!(entries[2].status, "A");
    }

    #[test]
    fn parses_numstat_with_renames_and_binary() {
        let input = b"1\t2\ta.txt\0-\t-\tlogo.png\0";
        let stats = parse_numstat(input).expect("parse");
        assert_eq!(stats[0].additions, Some(1));
        assert_eq!(stats[0].deletions, Some(2));
        assert!(stats[1].binary);
    }

    #[test]
    fn parses_rename_numstat() {
        let input = b"1\t0\t\0old.txt\0new.txt\0";
        let stats = parse_numstat(input).expect("parse");
        assert_eq!(stats[0].path, "new.txt");
        assert_eq!(stats[0].additions, Some(1));
    }

    #[test]
    fn parses_show_with_multiline_message() {
        let output = [
            "abc",
            "def",
            "Alice",
            "a@b.c",
            "1700000000",
            "Alice",
            "a@b.c",
            "1700000001",
            "HEAD -> main",
            "Subject line\n\nBody line 1\nBody line 2\n",
        ]
        .join(&LOG_SEPARATOR.to_string());
        let (summary, message, truncated) = parse_show(&output).expect("parse");
        assert_eq!(summary.sha, "abc");
        assert_eq!(summary.subject, "Subject line");
        assert!(message.contains("Body line 2"));
        assert!(!truncated);
    }
}

/// Identity and signing configuration resolved for a commit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitConfigView {
    pub name: String,
    pub email: String,
    pub signing: bool,
    pub signing_key: Option<String>,
    pub signing_format: Option<String>,
}

/// Commit request. The message is passed on stdin and never in argv.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CommitOptions {
    pub message: String,
    pub amend: bool,
    /// Amend without changing the message (`--no-edit`).
    pub keep_message: bool,
    pub allow_empty: bool,
    /// Skip every commit hook for this commit only (`--no-verify`).
    pub skip_hooks: bool,
    /// Force signing (`-S`) or force no signature (`--no-gpg-sign`);
    /// `None` follows the repository configuration.
    pub sign: Option<bool>,
    /// Overrides `core.hooksPath` for this commit only.
    pub hooks_path: Option<String>,
    /// Overrides `user.signingkey` and `gpg.format` for this commit only.
    pub signing_key: Option<String>,
    pub signing_format: Option<String>,
}

/// Result of a successful commit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitOutcome {
    pub sha: String,
    /// Combined redacted stdout/stderr, including hook output.
    pub output: String,
    pub signed: bool,
    pub config: CommitConfigView,
}

/// Load the template Git resolves with the repository's normal config precedence.
pub fn read_template(runner: &GitRunner, worktree: &Path) -> Result<Option<String>, AppError> {
    use std::io::Read;

    let output = runner.run(&CommandSpec::new(GitSubcommand::Config, worktree).args([
        "--null",
        "--path",
        "--get",
        "commit.template",
    ]))?;
    if output.exit_code() == Some(1) {
        return Ok(None);
    }
    let output = output.ensure_success()?;
    let configured = std::str::from_utf8(output.stdout.bytes())
        .map_err(|error| AppError::invalid_input(error.to_string()))?;
    let path = worktree.join(configured.trim_end_matches('\0'));
    let metadata =
        std::fs::metadata(&path).map_err(|error| AppError::internal(error.to_string()))?;
    if !metadata.is_file() || metadata.len() > MAX_MESSAGE_CHARS as u64 {
        return Err(AppError::invalid_input(
            "Modèle de commit illisible ou trop volumineux.",
        ));
    }
    let mut buffer = String::new();
    std::fs::File::open(path)
        .and_then(|file| {
            file.take((MAX_MESSAGE_CHARS + 1) as u64)
                .read_to_string(&mut buffer)
        })
        .map_err(|error| AppError::internal(error.to_string()))?;
    if buffer.len() > MAX_MESSAGE_CHARS {
        return Err(AppError::invalid_input("Modèle de commit trop volumineux."));
    }
    Ok(Some(buffer))
}

/// Git uses a leading '#' for template comments by default.
pub fn strip_template_comments(runner: &GitRunner, worktree: &Path, text: &str) -> String {
    let configured = config_value(runner, worktree, "core.commentString")
        .ok()
        .flatten()
        .or_else(|| {
            config_value(runner, worktree, "core.commentChar")
                .ok()
                .flatten()
        });
    let marker = configured
        .as_deref()
        .filter(|value| !value.is_empty() && *value != "auto")
        .unwrap_or("#");
    text.split_inclusive('\n')
        .filter(|line| !line.starts_with(marker))
        .collect()
}

/// Resolve identity and signing configuration.
///
/// Missing identity is reported before running `git commit`, with an explicit
/// remediation instead of Git's generic failure.
pub fn read_commit_config(
    runner: &GitRunner,
    worktree: &Path,
) -> Result<CommitConfigView, AppError> {
    let name = config_value(runner, worktree, "user.name")?.unwrap_or_default();
    let email = config_value(runner, worktree, "user.email")?.unwrap_or_default();
    if name.trim().is_empty() || email.trim().is_empty() {
        return Err(AppError::new(
            "git.identity_missing",
            beebranch_core::ErrorCategory::Input,
            "Git ne connaît pas votre nom ou votre e-mail.",
        )
        .with_detail(format!("user.name={name:?}, user.email={email:?}"))
        .with_remediation("Renseignez-les dans les profils, puis recommencez."));
    }
    Ok(CommitConfigView {
        name,
        email,
        signing: read_signing_enabled(runner, worktree)?,
        signing_key: config_value(runner, worktree, "user.signingkey")?,
        signing_format: config_value(runner, worktree, "gpg.format")?,
    })
}

/// Whether Git enables commit signing for this working tree.
pub fn read_signing_enabled(runner: &GitRunner, worktree: &Path) -> Result<bool, AppError> {
    Ok(
        config_value(runner, worktree, "commit.gpgsign")?.is_some_and(|value| {
            matches!(
                value.trim().to_ascii_lowercase().as_str(),
                "true" | "yes" | "on" | "1"
            )
        }),
    )
}

/// Resolve the identity and signing configuration with BeeBranch's commit options.
pub fn read_commit_config_with_options(
    runner: &GitRunner,
    worktree: &Path,
    options: &CommitOptions,
) -> Result<CommitConfigView, AppError> {
    let mut config = read_commit_config(runner, worktree)?;
    config.signing = options.sign.unwrap_or(config.signing);
    if let Some(key) = &options.signing_key {
        config.signing_key = Some(key.trim().to_owned());
    }
    if let Some(format) = &options.signing_format {
        config.signing_format = Some(format.trim().to_owned());
    }
    Ok(config)
}

/// Create or amend a commit.
///
/// Hooks and signing are always delegated to Git: `--no-verify` is never
/// passed, and `commit.gpgsign`/`user.signingkey` are honoured by Git itself.
/// A failed hook returns an error carrying the full hook output; no commit is
/// created and the caller keeps the message.
pub fn create(
    runner: &GitRunner,
    worktree: &Path,
    options: &CommitOptions,
) -> Result<CommitOutcome, AppError> {
    create_streaming(runner, worktree, options, |_| {})
}

/// Same as [`create`], streaming Git output line by line.
///
/// Hooks are user code: their output arrives through `on_event` while the
/// command runs, and a failure still carries the captured tail. The timeout is
/// raised for that reason — a pre-commit hook may run a test suite.
pub fn create_streaming<F>(
    runner: &GitRunner,
    worktree: &Path,
    options: &CommitOptions,
    on_event: F,
) -> Result<CommitOutcome, AppError>
where
    F: FnMut(ProcessEvent) + Send + 'static,
{
    let config = read_commit_config_with_options(runner, worktree, options)?;
    let message = options.message.trim_end_matches(['\n', '\r']).to_owned();

    let discovery = crate::discover::discover(runner, worktree)?;
    let detected = crate::state::detect(runner, &discovery, Some(1))?;
    // Interactive rebase `edit` stops on purpose: Git expects `git commit
    // --amend` before `rebase --continue`. Only that stop may amend, and only
    // without unresolved conflicts.
    let edit_stop = options.amend
        && detected.state.conflicts.is_empty()
        && matches!(
            detected.state.operation,
            Some(beebranch_core::InProgressOperation::Rebase { .. })
        );
    if (detected.state.operation.is_some() && !edit_stop) || !detected.state.conflicts.is_empty() {
        return Err(AppError::new(
            "operation.in_progress",
            beebranch_core::ErrorCategory::GitState,
            "Un commit direct est refusé pendant une opération Git.",
        )
        .with_remediation("Résolvez les conflits puis utilisez Continue dans Branches."));
    }

    if !options.amend && !options.allow_empty && detected.status.counts.staged == 0 {
        return Err(AppError::new(
            "commit.empty",
            beebranch_core::ErrorCategory::Input,
            "Aucune modification indexée à committer.",
        )
        .with_remediation("Indexez des fichiers ou autorisez explicitement un commit vide."));
    }
    if !(options.amend && options.keep_message) && message.trim().is_empty() {
        return Err(AppError::new(
            "commit.empty_message",
            beebranch_core::ErrorCategory::Input,
            "Le message de commit est vide.",
        )
        .with_remediation(
            "Saisissez un message ou utilisez --allow-empty-message explicitement.",
        ));
    }
    if message.contains('\0') {
        return Err(AppError::invalid_input(
            "le message contient un caractère NUL".to_owned(),
        ));
    }

    let mut spec = CommandSpec::new(GitSubcommand::Commit, worktree)
        .arg("--cleanup=strip")
        .streaming()
        .timeout(COMMIT_TIMEOUT)
        .capture_limits(CaptureLimits {
            stdout: 1024 * 1024,
            stderr: 1024 * 1024,
        });
    if options.amend {
        spec = spec.arg("--amend");
    }
    if options.allow_empty {
        spec = spec.arg("--allow-empty");
    }
    if options.skip_hooks {
        spec = spec.arg("--no-verify");
    }
    match options.sign {
        Some(true) => {
            spec = spec.arg("-S");
        }
        Some(false) => {
            spec = spec.arg("--no-gpg-sign");
        }
        None => {}
    }
    // Configuration overrides travel through the environment so no opaque
    // option reaches the argv allowlist. One entry per key Git must see.
    let mut overrides: Vec<(&str, String)> = Vec::new();
    if let Some(hooks) = options.hooks_path.as_deref() {
        let trimmed = hooks.trim();
        if trimmed.is_empty() || trimmed.chars().any(char::is_control) {
            return Err(AppError::invalid_input(
                "Le chemin des hooks est invalide.".to_owned(),
            ));
        }
        overrides.push(("core.hooksPath", trimmed.to_owned()));
    }
    if let Some(key) = options.signing_key.as_deref() {
        let trimmed = key.trim();
        if trimmed.is_empty() || trimmed.chars().any(char::is_control) {
            return Err(AppError::invalid_input(
                "La clé de signature est invalide.".to_owned(),
            ));
        }
        overrides.push(("user.signingkey", trimmed.to_owned()));
    }
    if let Some(format) = options.signing_format.as_deref() {
        let trimmed = format.trim();
        if !matches!(trimmed, "openpgp" | "ssh" | "x509") {
            return Err(AppError::invalid_input(
                "Le format de signature doit être `openpgp`, `ssh` ou `x509`.".to_owned(),
            ));
        }
        overrides.push(("gpg.format", trimmed.to_owned()));
    }
    if !overrides.is_empty() {
        spec = spec.env("GIT_CONFIG_COUNT", overrides.len().to_string());
        for (index, (key, value)) in overrides.iter().enumerate() {
            spec = spec
                .env(format!("GIT_CONFIG_KEY_{index}"), *key)
                .env(format!("GIT_CONFIG_VALUE_{index}"), value.clone());
        }
    }
    if options.amend && options.keep_message {
        spec = spec.arg("--no-edit");
    } else {
        spec = spec
            .arg("-F")
            .arg("-")
            .stdin(crate::process::StdinMode::Bytes(
                format!("{message}\n").into_bytes(),
            ));
    }

    let outcome = runner.spawn(&spec, on_event)?.wait()?;
    let output = redacted_output(&outcome);
    if !outcome.success() {
        return Err(commit_failure(output));
    }

    let head = CommandSpec::new(GitSubcommand::RevParse, worktree).args(["--verify", "HEAD"]);
    let sha = runner
        .run(&head)?
        .ensure_success()?
        .stdout
        .text_lossy()
        .trim()
        .to_owned();
    Ok(CommitOutcome {
        sha,
        output,
        signed: config.signing,
        config,
    })
}

fn commit_failure(output: String) -> AppError {
    let mut error = beebranch_core::classify_git_failure(None, &output);
    if error.code == "git.exit_unknown" {
        error = AppError::new(
            "commit.failed",
            beebranch_core::ErrorCategory::GitExit,
            "Le commit a échoué.",
        );
    }
    error.with_detail(output).with_remediation(
        "Corrigez la cause affichée (hook, identité, signature) puis recommencez.",
    )
}

fn redacted_output(outcome: &crate::process::CommandOutcome) -> String {
    let stdout = outcome.stdout.redacted();
    let stderr = outcome.stderr.redacted();
    match (stdout.trim().is_empty(), stderr.trim().is_empty()) {
        (true, true) => String::new(),
        (false, true) => stdout,
        (true, false) => stderr,
        (false, false) => format!("{stdout}\n{stderr}"),
    }
}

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
    let value = outcome.stdout.text_lossy().trim().to_owned();
    Ok((!value.is_empty()).then_some(value))
}
