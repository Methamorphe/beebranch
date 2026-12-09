//! Worktree-scoped sparse checkout with literal user-selected paths.

use std::path::Path;

use beebranch_core::{AppError, ErrorCategory};
use serde::Serialize;

use crate::process::{CaptureLimits, CommandSpec, GitRunner, StdinMode};
use crate::GitSubcommand;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SparseView {
    pub enabled: bool,
    pub rules: Vec<String>,
    pub paths: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SparsePreview {
    pub hidden_count: usize,
    pub examples: Vec<String>,
    pub collisions: Vec<String>,
}

pub fn validate(paths: &[String]) -> Result<Vec<String>, AppError> {
    let mut result = Vec::new();
    if paths.len() > 2000 {
        return Err(AppError::invalid_input(
            "Trop de chemins dans l’extraction sélective.",
        ));
    }
    for path in paths {
        let path = path.trim().trim_end_matches('/');
        crate::diff::validate_relative_path(path)?;
        if path
            .split('/')
            .any(|part| part == "." || part.eq_ignore_ascii_case(".git"))
            || path
                .chars()
                .any(|character| character.is_control() || character == '\\')
        {
            return Err(AppError::invalid_input("Chemin d’extraction invalide."));
        }
        result.push(path.to_owned());
    }
    result.sort_unstable();
    result.dedup();
    Ok(result)
}

fn included(path: &str, paths: &[String]) -> bool {
    !path.contains('/')
        || paths.iter().any(|chosen| {
            chosen == path
                || path
                    .strip_prefix(chosen)
                    .is_some_and(|tail| tail.starts_with('/'))
        })
}

pub fn view(runner: &GitRunner, worktree: &Path) -> Result<SparseView, AppError> {
    let status = runner.run(&CommandSpec::new(GitSubcommand::Config, worktree).args([
        "--bool",
        "--get",
        "core.sparseCheckout",
    ]))?;
    let enabled = status.success() && status.stdout.text_lossy().trim() == "true";
    let rules: Vec<String> = if enabled {
        runner
            .run(&CommandSpec::new(GitSubcommand::SparseCheckout, worktree).arg("list"))?
            .ensure_success()?
            .stdout
            .text_lossy()
            .lines()
            .map(str::to_owned)
            .collect()
    } else {
        Vec::new()
    };
    let paths = if enabled {
        literal_paths(&rules)
    } else {
        Some(Vec::new())
    };
    Ok(SparseView {
        enabled,
        rules,
        paths,
    })
}

fn literal_rules(paths: &[String]) -> String {
    let mut rules = String::from("/*\n!/*/\n");
    for path in paths {
        rules.push('/');
        for character in path.chars() {
            if matches!(character, '*' | '?' | '[' | ']' | ' ') {
                rules.push('\\');
            }
            rules.push(character);
        }
        rules.push('\n');
    }
    rules
}

fn literal_paths(rules: &[String]) -> Option<Vec<String>> {
    if rules.first().map(String::as_str) != Some("/*")
        || rules.get(1).map(String::as_str) != Some("!/*/")
    {
        return None;
    }
    let paths: Vec<String> = rules[2..]
        .iter()
        .map(|rule| rule.strip_prefix('/').map(|path| path.replace('\\', "")))
        .collect::<Option<_>>()?;
    let paths = validate(&paths).ok()?;
    literal_rules(&paths)
        .lines()
        .eq(rules.iter().map(String::as_str))
        .then_some(paths)
}

pub fn preview(
    runner: &GitRunner,
    worktree: &Path,
    paths: &[String],
) -> Result<SparsePreview, AppError> {
    let paths = validate(paths)?;
    let tracked = runner
        .run(
            &CommandSpec::new(GitSubcommand::LsFiles, worktree)
                .args(["-t", "-z"])
                .capture_limits(CaptureLimits {
                    stdout: 64 * 1024 * 1024,
                    stderr: 16 * 1024,
                }),
        )?
        .ensure_success()?;
    if tracked.stdout.truncated() {
        return Err(AppError::invalid_input(
            "La liste des fichiers à masquer est trop longue.",
        ));
    }
    let text = tracked.stdout.text_lossy();
    let hidden = text.split_terminator('\0').filter_map(|line| {
        line.split_once(' ')
            .filter(|(status, path)| *status != "S" && !included(path, &paths))
            .map(|(_, path)| path)
    });
    let hidden_count = hidden.clone().count();
    let examples = hidden.take(12).map(str::to_owned).collect();
    let status = crate::status::read_status(runner, worktree, None)?;
    let collisions = status
        .entries
        .into_iter()
        .filter(|entry| {
            !included(&entry.path, &paths)
                || entry
                    .orig_path
                    .as_deref()
                    .is_some_and(|old| !included(old, &paths))
        })
        .map(|entry| entry.path)
        .collect();
    Ok(SparsePreview {
        hidden_count,
        examples,
        collisions,
    })
}

pub fn set(runner: &GitRunner, worktree: &Path, paths: &[String]) -> Result<SparseView, AppError> {
    crate::history::ensure_idle(runner, worktree)?;
    let paths = validate(paths)?;
    let change = preview(runner, worktree, &paths)?;
    if !change.collisions.is_empty() {
        return Err(AppError::new(
            "sparse.local_changes",
            ErrorCategory::GitState,
            "Des modifications locales risquent d’être masquées.",
        )
        .with_detail(change.collisions.join("\n")));
    }
    // Git's sparse update consults the stat cache and can leave an unchanged
    // file visible after its original bytes were written back. Refresh only
    // index metadata. A visible dirty file may make refresh exit non-zero.
    runner.run(
        &CommandSpec::new(GitSubcommand::Add, worktree)
            .arg("--refresh")
            .path("."),
    )?;
    let rules = literal_rules(&paths);
    runner
        .run(
            &CommandSpec::new(GitSubcommand::SparseCheckout, worktree)
                .args(["set", "--no-cone", "--stdin"])
                .stdin(StdinMode::Bytes(rules.into_bytes())),
        )?
        .ensure_success()?;
    view(runner, worktree)
}

pub fn update(runner: &GitRunner, worktree: &Path, disable: bool) -> Result<SparseView, AppError> {
    crate::history::ensure_idle(runner, worktree)?;
    let status = crate::status::read_status(runner, worktree, Some(0))?;
    if status.counts.is_dirty() {
        return Err(AppError::new(
            "sparse.local_changes",
            ErrorCategory::GitState,
            "Sauvegardez vos modifications avant de réappliquer les règles existantes.",
        ));
    }
    let verb = if disable { "disable" } else { "reapply" };
    runner
        .run(&CommandSpec::new(GitSubcommand::SparseCheckout, worktree).arg(verb))?
        .ensure_success()?;
    view(runner, worktree)
}
