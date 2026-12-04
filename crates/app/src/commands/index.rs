//! Index commands: fingerprints, staging, unstaging, discard and ignore.

use crate::error::store_error;
use base64::{engine::general_purpose::STANDARD, Engine};
use beebranch_core::{AppError, Confirmation, DestructiveAction};
use beebranch_git::index::{self as patch, Fingerprint, IndexResult, PathSelection};
use beebranch_git::session::InvalidationArea;
use beebranch_git::undo::{self, ReversibleAction};
use beebranch_store::{NewUndoRecord, UndoState};
use serde::Deserialize;
use tauri::{AppHandle, State};

use crate::commands::util::{
    begin_destructive, finish_destructive, new_operation_id, run_mutation, MutationResult,
};
use crate::state::AppState;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageRequest {
    pub repo_id: String,
    pub selections: Vec<PathSelection>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscardRequest {
    pub repo_id: String,
    pub selections: Vec<PathSelection>,
    pub expected: Vec<Fingerprint>,
    #[serde(default)]
    pub confirmation: Confirmation,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IgnoreRequest {
    pub repo_id: String,
    pub pattern: String,
    /// Tracked paths the pattern now covers; they leave the index but stay on
    /// disk, otherwise Git would keep tracking them despite the pattern.
    #[serde(default)]
    pub untrack: Vec<String>,
}

#[tauri::command]
pub async fn file_fingerprints(
    state: State<'_, AppState>,
    repo_id: String,
    paths: Vec<String>,
) -> Result<Vec<Fingerprint>, AppError> {
    let session = state.session(&repo_id)?;
    tauri::async_runtime::spawn_blocking(move || patch::fingerprints(session.worktree(), &paths))
        .await
        .map_err(crate::error::join_error)?
}

#[tauri::command]
pub async fn index_stage(
    state: State<'_, AppState>,
    request: StageRequest,
) -> Result<MutationResult<IndexResult>, AppError> {
    let session = state.session(&request.repo_id)?;
    run_mutation(state.store.clone(), session, move |runner, discovery| {
        let worktree = discovery.worktree()?;
        let result = patch::stage(runner, worktree, &request.selections)?;
        Ok((
            result,
            vec![InvalidationArea::Index, InvalidationArea::Worktree],
        ))
    })
    .await
}

#[tauri::command]
pub async fn index_unstage(
    state: State<'_, AppState>,
    request: StageRequest,
) -> Result<MutationResult<IndexResult>, AppError> {
    let session = state.session(&request.repo_id)?;
    run_mutation(state.store.clone(), session, move |runner, discovery| {
        let worktree = discovery.worktree()?;
        let result = patch::unstage(runner, worktree, &request.selections)?;
        Ok((
            result,
            vec![InvalidationArea::Index, InvalidationArea::Worktree],
        ))
    })
    .await
}

#[tauri::command]
pub async fn index_discard(
    app: AppHandle,
    state: State<'_, AppState>,
    request: DiscardRequest,
) -> Result<MutationResult<IndexResult>, AppError> {
    let action = if request
        .selections
        .iter()
        .any(|selection| !selection.hunks.is_empty())
    {
        DestructiveAction::DiscardHunk
    } else {
        DestructiveAction::DiscardFile
    };
    request.confirmation.verify(action)?;

    let session = state.session(&request.repo_id)?;
    let operation_id = new_operation_id("discard");
    let paths: Vec<String> = request
        .selections
        .iter()
        .map(|selection| selection.path.clone())
        .collect();
    let detail = format!(
        "{} · {} fichier(s) · {} hunk(s)",
        action.code(),
        paths.len(),
        request
            .selections
            .iter()
            .map(|selection| selection.hunks.len())
            .sum::<usize>()
    );
    begin_destructive(
        &state,
        &operation_id,
        action.code(),
        &request.repo_id,
        &session.worktree().display().to_string(),
    )?;

    let store = state.store.clone();
    let result = run_mutation(store.clone(), session, move |runner, discovery| {
        let worktree = discovery.worktree()?;
        let (data, bytes) =
            patch::prepare_discard(runner, worktree, &request.selections, &request.expected)?;
        let before = undo::capture(runner, discovery, &[], &paths)?;
        let mode_before = undo::worktree_modes(worktree, &paths)?;
        let encoded = STANDARD.encode(&bytes);
        let serialize = |action: &ReversibleAction| {
            serde_json::to_string(action).map_err(|error| AppError::internal(error.to_string()))
        };
        let before_json = serde_json::to_string(&before)
            .map_err(|error| AppError::internal(error.to_string()))?;
        let checkpoint = store
            .prepare_discard_undo(NewUndoRecord {
                repo_id: &request.repo_id,
                kind: "discard.patch",
                label: "Abandon de modifications",
                // Before completion the entry is only exportable, never replayable.
                undo_json: &serialize(&ReversibleAction::DiscardPatch {
                    encoded: encoded.clone(),
                    reverse: false,
                    expected_modes: Default::default(),
                })?,
                redo_json: None,
                before_json: &before_json,
                after_json: &before_json,
                touched_refs_json: "[]",
            })
            .map_err(store_error)?;
        let finish = || -> Result<(), AppError> {
            // Refuse to discard if state moved while persisting the checkpoint.
            let fresh = undo::capture(runner, discovery, &[], &paths)?;
            undo::Fingerprint::compare_with(&before, &fresh, undo::Guard::default())
                .map_err(AppError::invalid_input)?;
            if undo::worktree_modes(worktree, &paths)? != mode_before {
                return Err(AppError::invalid_input("Le mode d’un fichier a changé."));
            }

            patch::apply_worktree_patch(runner, worktree, &bytes, true)?;
            let after = undo::capture(runner, discovery, &[], &paths)?;
            let after_json = serde_json::to_string(&after)
                .map_err(|error| AppError::internal(error.to_string()))?;
            let undo_json = serialize(&ReversibleAction::DiscardPatch {
                encoded: encoded.clone(),
                reverse: false,
                expected_modes: undo::worktree_modes(worktree, &paths)?,
            })?;
            let redo_json = serialize(&ReversibleAction::DiscardPatch {
                encoded,
                reverse: true,
                expected_modes: mode_before,
            })?;
            store
                .complete_discard_undo(&checkpoint.id, &after_json, &undo_json, &redo_json)
                .map_err(store_error)?;
            Ok(())
        };
        if let Err(error) = finish() {
            store
                .set_undo_state(
                    &checkpoint.id,
                    UndoState::RestoreFailed,
                    Some("discard-patch"),
                    None,
                    Some(&error.message),
                    None,
                )
                .map_err(store_error)?;
            return Err(
                error.with_remediation("Le patch original est disponible dans la récupération.")
            );
        }
        Ok(((data, checkpoint.id), vec![InvalidationArea::Worktree]))
    })
    .await
    .map(|result| MutationResult {
        data: result.data.0,
        undo_id: Some(result.data.1),
        state: result.state,
        generation: result.generation,
    });

    match &result {
        Ok(_) => {
            finish_destructive(&state, &operation_id, &detail, None)?;
            crate::commands::util::emit_operation(
                &app,
                "destructive://done",
                serde_json::json!({ "operationId": operation_id, "action": action.code(), "detail": detail }),
            );
        }
        Err(error) => {
            finish_destructive(&state, &operation_id, &detail, Some(error))?;
        }
    }
    result
}

#[tauri::command]
pub async fn index_ignore(
    state: State<'_, AppState>,
    request: IgnoreRequest,
) -> Result<MutationResult<String>, AppError> {
    let session = state.session(&request.repo_id)?;
    run_mutation(state.store.clone(), session, move |runner, discovery| {
        let worktree = discovery.worktree()?;
        let pattern = patch::add_ignore_pattern(worktree, &request.pattern)?;
        if request.untrack.is_empty() {
            return Ok((pattern, vec![InvalidationArea::Worktree]));
        }
        patch::untrack(runner, worktree, &request.untrack)?;
        Ok((
            pattern,
            vec![InvalidationArea::Index, InvalidationArea::Worktree],
        ))
    })
    .await
}
