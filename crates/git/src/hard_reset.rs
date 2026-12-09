//! Reviewed hard reset with a durable snapshot of staged and unstaged work.

use std::{collections::BTreeSet, path::Path};

use beebranch_core::{AppError, ErrorCategory};
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::{
    discover::RepoDiscovery,
    history::{self, HistoryOutcome},
    process::{CaptureLimits, CommandSpec},
    status::{self, EntryKind},
    undo, GitRunner, GitSubcommand,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardResetPreview {
    pub branch: String,
    pub target: String,
    pub staged: Vec<String>,
    pub unstaged: Vec<String>,
    pub collisions: Vec<String>,
    pub token: String,
}

pub struct HardResetOutcome {
    pub history: HistoryOutcome,
    pub stash: Option<String>,
    pub recovery_ref: String,
}

pub fn preview(
    runner: &GitRunner,
    discovery: &RepoDiscovery,
    revision: &str,
) -> Result<HardResetPreview, AppError> {
    let path = discovery.worktree()?;
    crate::log::validate_revision(revision)?;
    history::ensure_idle(runner, path)?;
    let checked = git_output(
        runner,
        path,
        GitSubcommand::RevParse,
        &["--verify", &format!("{revision}^{{commit}}")],
    )?;
    let target = checked.trim().to_owned();
    let fingerprint = undo::capture(runner, discovery, &[], &[])?;
    let branch = fingerprint.head_branch.as_ref().ok_or_else(|| {
        blocked("Le reset hard nécessite une branche locale extraite avec un commit.")
    })?;
    if fingerprint.index_tree.is_none() {
        return Err(blocked("L’index ne peut pas être sauvegardé."));
    }
    let index = git_output(runner, path, GitSubcommand::LsFiles, &["-v", "-z"])?;
    if index.split('\0').any(|entry| {
        entry
            .as_bytes()
            .first()
            .is_some_and(|flag| *flag == b'S' || flag.is_ascii_lowercase())
    }) {
        return Err(blocked("L’index contient des fichiers ignorés par le suivi des modifications (sparse checkout ou assume-unchanged)."));
    }
    let staged_tree = fingerprint
        .index_tree
        .as_deref()
        .expect("index verified above");
    let head = fingerprint
        .head_sha
        .as_deref()
        .expect("branch with a commit");
    let target_links = submodule_paths(runner, path, &target)?;
    if target_links != submodule_paths(runner, path, staged_tree)?
        || target_links != submodule_paths(runner, path, head)?
    {
        return Err(blocked(
            "Le reset modifierait l’emplacement d’un sous-module.",
        ));
    }

    let status = status::read_status(runner, path, None)?;
    if status.truncated {
        return Err(blocked(
            "La liste des modifications est trop grande pour être vérifiée.",
        ));
    }
    let mut staged = Vec::new();
    let mut unstaged = Vec::new();
    for entry in status.entries {
        if matches!(entry.kind, EntryKind::Untracked | EntryKind::Ignored) {
            continue;
        }
        if entry
            .submodule
            .as_ref()
            .is_some_and(|value| value.starts_with('S') && value != "S...")
        {
            return Err(blocked(
                "Un sous-module contient des modifications locales.",
            ));
        }
        if entry.index != '.' {
            staged.push(entry.path.clone());
        }
        if entry.worktree != '.' {
            unstaged.push(entry.path);
        }
    }

    Ok(HardResetPreview {
        branch: branch.clone(),
        collisions: collisions(runner, path, &target)?,
        token: undo::hex(&Sha256::digest(format!("{target}\n{fingerprint:?}"))),
        target,
        staged,
        unstaged,
    })
}

pub fn apply(
    runner: &GitRunner,
    discovery: &RepoDiscovery,
    revision: &str,
    token: &str,
    recovery_id: &str,
) -> Result<HardResetOutcome, AppError> {
    let reviewed = checked_preview(runner, discovery, revision, token)?;
    let path = discovery.worktree()?;
    let recovery_ref = format!("refs/beebranch/hard-reset/{recovery_id}");
    let stash = if reviewed.staged.is_empty() && reviewed.unstaged.is_empty() {
        None
    } else {
        let snapshot = git_output(
            runner,
            path,
            GitSubcommand::Stash,
            &["create", "BeeBranch hard reset"],
        )?;
        let sha = snapshot.trim().to_owned();
        if sha.is_empty() {
            return Err(blocked(
                "Git n’a pas pu sauvegarder les modifications locales.",
            ));
        }
        Some(sha)
    };
    let backup = stash.as_deref().unwrap_or("HEAD");
    git_output(
        runner,
        path,
        GitSubcommand::UpdateRef,
        &[&recovery_ref, backup],
    )?;

    // Check once more after creating the snapshot. A concurrent edit must
    // have its own preview, even if it leaves the same status letters.
    checked_preview(runner, discovery, revision, token)?;
    let history = history::run_stateful(
        runner,
        path,
        CommandSpec::new(GitSubcommand::Reset, path).args([
            "--hard",
            "--no-recurse-submodules",
            reviewed.target.as_str(),
        ]),
    )
    .map_err(|error| {
        error.with_remediation(format!("La sauvegarde est disponible dans {recovery_ref}."))
    })?;
    Ok(HardResetOutcome {
        history,
        stash,
        recovery_ref,
    })
}

fn checked_preview(
    runner: &GitRunner,
    discovery: &RepoDiscovery,
    revision: &str,
    token: &str,
) -> Result<HardResetPreview, AppError> {
    let current = preview(runner, discovery, revision)?;
    if !current.collisions.is_empty() {
        return Err(blocked(
            "Des fichiers non suivis ou ignorés occupent un chemin du commit cible.",
        )
        .with_detail(
            current
                .collisions
                .iter()
                .take(10)
                .cloned()
                .collect::<Vec<_>>()
                .join(", "),
        ));
    }
    if current.token != token {
        return Err(AppError::new(
            "history.preview_outdated",
            ErrorCategory::GitState,
            "Le dépôt a changé depuis l’aperçu du reset.",
        )
        .with_remediation("Rouvrez l’aperçu du reset hard."));
    }
    Ok(current)
}

/// Include ignored files: Git can overwrite them even with reset --keep.
pub(crate) fn collisions(
    runner: &GitRunner,
    path: &Path,
    target: &str,
) -> Result<Vec<String>, AppError> {
    let others = git_output(runner, path, GitSubcommand::LsFiles, &["--others", "-z"])?;
    if others.is_empty() {
        return Ok(Vec::new());
    }
    let tree = git_output(
        runner,
        path,
        GitSubcommand::LsTree,
        &["-r", "-z", "--name-only", target],
    )?;
    let tracked: BTreeSet<String> = paths(&tree).map(str::to_lowercase).collect();
    Ok(paths(&others)
        .filter(|file| {
            let name = file.to_lowercase();
            let prefix = format!("{name}/");
            tracked.contains(&name)
                || name
                    .match_indices('/')
                    .any(|(index, _)| tracked.contains(&name[..index]))
                || tracked
                    .range(prefix.clone()..)
                    .next()
                    .is_some_and(|entry| entry.starts_with(&prefix))
        })
        .map(str::to_owned)
        .collect())
}

fn paths(output: &str) -> impl Iterator<Item = &str> {
    output
        .split('\0')
        .map(|name| name.trim_end_matches('/'))
        .filter(|name| !name.is_empty())
}

fn submodule_paths(
    runner: &GitRunner,
    path: &Path,
    revision: &str,
) -> Result<Vec<String>, AppError> {
    let tree = git_output(runner, path, GitSubcommand::LsTree, &["-r", "-z", revision])?;
    Ok(tree
        .split('\0')
        .filter_map(|entry| {
            let (metadata, path) = entry.split_once('\t')?;
            metadata.starts_with("160000 ").then(|| path.to_owned())
        })
        .collect())
}

fn git_output(
    runner: &GitRunner,
    path: &Path,
    command: GitSubcommand,
    args: &[&str],
) -> Result<String, AppError> {
    let outcome = runner
        .run(
            &CommandSpec::new(command, path)
                .args(args.iter().copied())
                .capture_limits(CaptureLimits {
                    stdout: status::STATUS_STDOUT_LIMIT,
                    stderr: 16 * 1024,
                }),
        )?
        .ensure_success()?;
    if outcome.stdout.truncated() {
        return Err(blocked(
            "La sortie Git est trop grande pour vérifier tous les fichiers.",
        ));
    }
    String::from_utf8(outcome.stdout.bytes().to_vec()).map_err(|_| {
        blocked("Le dépôt contient des chemins dont l’encodage ne peut pas être vérifié.")
    })
}

fn blocked(message: &str) -> AppError {
    AppError::new(
        "history.hard_reset_blocked",
        ErrorCategory::GitState,
        message.to_owned(),
    )
}
