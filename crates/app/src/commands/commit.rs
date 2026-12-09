//! Commit and amend commands.

use crate::error::{join_error, store_error};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use beebranch_core::AppError;
use beebranch_git::commit::{self, CommitConfigView, CommitOptions, CommitOutcome};
use beebranch_git::session::InvalidationArea;
use beebranch_git::undo::{self, RestoreMode};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;

use crate::commands::util::{
    announce_hooks, begin_operation, finish_operation, new_operation_id, operation_progress,
    run_undoable_mutation, MutationResult, UndoDraft, UndoMeta,
};
use crate::state::AppState;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitRequest {
    pub repo_id: String,
    pub message: String,
    #[serde(default)]
    pub amend: bool,
    #[serde(default)]
    pub keep_message: bool,
    #[serde(default)]
    pub allow_empty: bool,
    /// Skip every commit hook for this commit only.
    #[serde(default)]
    pub skip_hooks: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum TemplateMode {
    #[default]
    Git,
    Custom,
    Off,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitTemplateSettings {
    mode: TemplateMode,
    text: String,
    strip_comments: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitTemplateView {
    settings: CommitTemplateSettings,
    effective: String,
    unreadable: bool,
}

fn repository_preference_key(
    prefix: &str,
    session: &beebranch_git::session::RepoSession,
) -> String {
    let dir = Sha256::digest(
        session
            .discovery()
            .common_dir
            .as_os_str()
            .as_encoded_bytes(),
    );
    format!("{prefix}.{}", URL_SAFE_NO_PAD.encode(dir))
}

fn template_key(session: &beebranch_git::session::RepoSession) -> String {
    repository_preference_key("git.commitTemplate", session)
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum SigningMode {
    #[default]
    Application,
    Git,
    Always,
    Never,
}

#[derive(Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryCommitSettings {
    // None inherits BeeBranch, an empty string follows Git.
    hooks_path: Option<String>,
    signing: SigningMode,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryCommitSettingsView {
    settings: RepositoryCommitSettings,
    git_hooks_path: String,
    git_signing: bool,
    application_hooks_path: Option<String>,
    application_signing: Option<bool>,
}

fn read_repository_commit_settings(
    store: &beebranch_store::Store,
    session: &beebranch_git::session::RepoSession,
) -> Result<RepositoryCommitSettings, AppError> {
    let raw = store
        .preference(&repository_preference_key("git.repositoryCommit", session))
        .map_err(store_error)?;
    raw.map(|value| {
        serde_json::from_str(&value).map_err(|error| AppError::internal(error.to_string()))
    })
    .transpose()
    .map(Option::unwrap_or_default)
}

fn application_hooks_path(store: &beebranch_store::Store) -> Option<String> {
    store
        .preference("git.hooksPath")
        .ok()
        .flatten()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

fn application_signing(store: &beebranch_store::Store) -> Option<bool> {
    match store
        .preference("git.signCommits")
        .ok()
        .flatten()
        .as_deref()
    {
        Some("true") => Some(true),
        Some("false") => Some(false),
        _ => None,
    }
}

fn commit_overrides(
    store: &beebranch_store::Store,
    settings: &RepositoryCommitSettings,
) -> CommitOptions {
    let hooks_path = match settings.hooks_path.as_deref() {
        None => application_hooks_path(store),
        Some("") => None,
        Some(path) => Some(path.to_owned()),
    };
    let sign = match settings.signing {
        SigningMode::Application => application_signing(store),
        SigningMode::Git => None,
        SigningMode::Always => Some(true),
        SigningMode::Never => Some(false),
    };
    let (signing_key, signing_format) = if settings.signing == SigningMode::Git {
        (None, None)
    } else {
        let key = store
            .preference("git.signingKey")
            .ok()
            .flatten()
            .map(|value| value.trim().to_owned())
            .filter(|value| !value.is_empty());
        let format = store
            .preference("git.signingFormat")
            .ok()
            .flatten()
            .filter(|value| matches!(value.as_str(), "openpgp" | "ssh" | "x509"));
        (key, format)
    };
    CommitOptions {
        hooks_path,
        sign,
        signing_key,
        signing_format,
        ..CommitOptions::default()
    }
}

#[tauri::command]
pub async fn repository_commit_settings(
    state: State<'_, AppState>,
    repo_id: String,
) -> Result<RepositoryCommitSettingsView, AppError> {
    let session = state.session(&repo_id)?;
    let store = state.store.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = read_repository_commit_settings(&store, &session)?;
        let git_hooks_path = beebranch_git::hooks::directory(session.runner(), session.worktree())?
            .to_string_lossy()
            .into_owned();
        let git_signing = commit::read_signing_enabled(session.runner(), session.worktree())?;
        Ok(RepositoryCommitSettingsView {
            settings,
            git_hooks_path,
            git_signing,
            application_hooks_path: application_hooks_path(&store),
            application_signing: application_signing(&store),
        })
    })
    .await
    .map_err(join_error)?
}

#[tauri::command]
pub async fn repository_commit_settings_save(
    state: State<'_, AppState>,
    repo_id: String,
    mut settings: RepositoryCommitSettings,
) -> Result<(), AppError> {
    let session = state.session(&repo_id)?;
    if let Some(path) = &mut settings.hooks_path {
        *path = path.trim().to_owned();
        if path.chars().any(char::is_control) {
            return Err(AppError::invalid_input(
                "Le chemin des hooks est invalide.".to_owned(),
            ));
        }
    }
    let store = state.store.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let raw = serde_json::to_string(&settings)
            .map_err(|error| AppError::internal(error.to_string()))?;
        store
            .set_preference(
                &repository_preference_key("git.repositoryCommit", &session),
                &raw,
            )
            .map_err(store_error)
    })
    .await
    .map_err(join_error)?
}

#[tauri::command]
pub async fn commit_template(
    state: State<'_, AppState>,
    repo_id: String,
) -> Result<CommitTemplateView, AppError> {
    let session = state.session(&repo_id)?;
    let store = state.store.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings: CommitTemplateSettings = store
            .preference(&template_key(&session))
            .map_err(store_error)?
            .and_then(|value| serde_json::from_str(&value).ok())
            .unwrap_or_default();
        let (raw, unreadable) = match settings.mode {
            TemplateMode::Git => {
                match commit::read_template(session.runner(), session.worktree()) {
                    Ok(value) => (value.unwrap_or_default(), false),
                    Err(_) => (String::new(), true),
                }
            }
            TemplateMode::Custom => (settings.text.clone(), false),
            TemplateMode::Off => (String::new(), false),
        };
        let effective = if settings.strip_comments {
            commit::strip_template_comments(session.runner(), session.worktree(), &raw)
        } else {
            raw
        };
        Ok(CommitTemplateView {
            settings,
            effective,
            unreadable,
        })
    })
    .await
    .map_err(join_error)?
}

#[tauri::command]
pub async fn commit_template_save(
    state: State<'_, AppState>,
    repo_id: String,
    settings: CommitTemplateSettings,
) -> Result<(), AppError> {
    let session = state.session(&repo_id)?;
    if settings.text.len() > 64 * 1024 || settings.text.contains('\0') {
        return Err(AppError::invalid_input(
            "Le modèle de commit dépasse les limites de texte.",
        ));
    }
    let store = state.store.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let raw = serde_json::to_string(&settings)
            .map_err(|error| AppError::internal(error.to_string()))?;
        store
            .set_preference(&template_key(&session), &raw)
            .map_err(store_error)
    })
    .await
    .map_err(join_error)?
}

#[tauri::command]
pub async fn commit_config(
    state: State<'_, AppState>,
    repo_id: String,
) -> Result<CommitConfigView, AppError> {
    let session = state.session(&repo_id)?;
    let store = state.store.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = read_repository_commit_settings(&store, &session)?;
        let options = commit_overrides(&store, &settings);
        commit::read_commit_config_with_options(session.runner(), session.worktree(), &options)
    })
    .await
    .map_err(join_error)?
}

#[tauri::command]
pub async fn commit_create(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    request: CommitRequest,
) -> Result<MutationResult<CommitOutcome>, AppError> {
    let session = state.session(&request.repo_id)?;
    let settings = read_repository_commit_settings(&state.store, &session)?;
    let overrides = commit_overrides(&state.store, &settings);
    let operation_id = new_operation_id(if request.amend { "amend" } else { "commit" });
    begin_operation(
        &state,
        &operation_id,
        if request.amend { "amend" } else { "commit" },
        &request.repo_id,
        &session.worktree().display().to_string(),
    )?;
    let options = CommitOptions {
        message: request.message,
        amend: request.amend,
        keep_message: request.keep_message,
        allow_empty: request.allow_empty,
        skip_hooks: request.skip_hooks,
        ..overrides
    };
    let amend = options.amend;
    let store = state.store.clone();
    let progress_operation = operation_id.clone();
    let progress_repo = request.repo_id.clone();
    let result = run_undoable_mutation(
        session,
        store,
        UndoMeta {
            kind: if amend { "commit.amend" } else { "commit" },
            label: if amend {
                "amend du commit".to_owned()
            } else {
                "commit".to_owned()
            },
            touched_refs: Vec::new(),
            affected_files: Vec::new(),
        },
        move |runner, discovery| {
            let worktree = discovery.worktree()?;
            // Informational only: failing to list hooks must not block the
            // commit, Git runs them anyway.
            let mut hooks = beebranch_git::hooks::active_with_path(
                runner,
                worktree,
                beebranch_git::hooks::HookPoint::Commit,
                options.hooks_path.as_deref(),
            )
            .unwrap_or_default();
            if options.skip_hooks {
                hooks.retain(|hook| hook.name == "prepare-commit-msg");
            }
            announce_hooks(&app, &progress_operation, &progress_repo, &hooks);
            let outcome = commit::create_streaming(
                runner,
                worktree,
                &options,
                operation_progress(&app, &progress_operation, &progress_repo),
            )?;
            let short = outcome.sha.chars().take(10).collect::<String>();
            let label = if amend {
                format!("amend du commit {short}")
            } else {
                format!("commit {short}")
            };
            let builder = Box::new(
                move |before: &beebranch_git::undo::Fingerprint,
                      after: &beebranch_git::undo::Fingerprint| {
                    UndoDraft {
                        kind: if amend { "commit.amend" } else { "commit" }.to_owned(),
                        label,
                        undo: undo::restore_to(before, RestoreMode::Soft),
                        redo: Some(undo::restore_to(after, RestoreMode::Soft)),
                    }
                },
            );
            Ok((
                outcome,
                vec![
                    InvalidationArea::Head,
                    InvalidationArea::Refs,
                    InvalidationArea::Index,
                    InvalidationArea::Worktree,
                    InvalidationArea::State,
                ],
                builder,
            ))
        },
    )
    .await;
    finish_operation(&state, &operation_id, result.as_ref().err())?;
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use beebranch_git::session::{RepoSession, SessionOptions};
    use beebranch_git::{CommandSpec, GitRunner, GitSubcommand};

    #[test]
    fn repository_commit_preferences_persist_and_follow_the_common_git_directory() {
        let root = tempfile::tempdir().unwrap();
        let runner = GitRunner::detect().unwrap();
        let first = root.path().join("first");
        let second = root.path().join("second");
        let linked = root.path().join("linked");
        for path in [&first, &second] {
            std::fs::create_dir(path).unwrap();
            runner
                .run(&CommandSpec::new(GitSubcommand::Init, path).arg("--initial-branch=main"))
                .unwrap()
                .ensure_success()
                .unwrap();
        }
        let first = RepoSession::open(&runner, &first, SessionOptions::default()).unwrap();
        let second = RepoSession::open(&runner, &second, SessionOptions::default()).unwrap();
        for (key, value) in [
            ("user.name", "Bee"),
            ("user.email", "bee@example.test"),
            ("commit.gpgsign", "true"),
        ] {
            runner
                .run(&CommandSpec::new(GitSubcommand::Config, first.worktree()).args([key, value]))
                .unwrap()
                .ensure_success()
                .unwrap();
        }
        commit::create(
            &runner,
            first.worktree(),
            &CommitOptions {
                allow_empty: true,
                message: String::from("Initial commit"),
                sign: Some(false),
                ..CommitOptions::default()
            },
        )
        .unwrap();
        beebranch_git::worktree::add(
            &runner,
            first.worktree(),
            linked.to_str().unwrap(),
            "HEAD",
            None,
            true,
        )
        .unwrap();
        let linked = RepoSession::open(&runner, &linked, SessionOptions::default()).unwrap();

        let path = root.path().join("preferences.sqlite");
        {
            let store = beebranch_store::Store::open(&path).unwrap();
            store
                .set_preference("git.hooksPath", "shared-hooks")
                .unwrap();
            store.set_preference("git.signCommits", "true").unwrap();
            let settings = RepositoryCommitSettings {
                hooks_path: Some("repo-hooks".to_owned()),
                signing: SigningMode::Never,
            };
            store
                .set_preference(
                    &repository_preference_key("git.repositoryCommit", &first),
                    &serde_json::to_string(&settings).unwrap(),
                )
                .unwrap();
        }
        let store = beebranch_store::Store::open(&path).unwrap();
        for session in [&first, &linked] {
            let settings = read_repository_commit_settings(&store, session).unwrap();
            let options = commit_overrides(&store, &settings);
            assert_eq!(options.hooks_path.as_deref(), Some("repo-hooks"));
            assert_eq!(options.sign, Some(false));
        }
        let inherited = read_repository_commit_settings(&store, &second).unwrap();
        let options = commit_overrides(&store, &inherited);
        assert_eq!(options.hooks_path.as_deref(), Some("shared-hooks"));
        assert_eq!(options.sign, Some(true));

        let settings = read_repository_commit_settings(&store, &first).unwrap();
        let outcome = commit::create(
            &runner,
            first.worktree(),
            &CommitOptions {
                allow_empty: true,
                message: String::from("Repository override"),
                ..commit_overrides(&store, &settings)
            },
        )
        .unwrap();
        assert!(!outcome.signed);
        assert!(commit::read_signing_enabled(&runner, first.worktree()).unwrap());

        let git = commit_overrides(
            &store,
            &RepositoryCommitSettings {
                hooks_path: Some(String::new()),
                signing: SigningMode::Git,
            },
        );
        assert_eq!(git.hooks_path, None);
        assert_eq!(git.sign, None);
    }
}
