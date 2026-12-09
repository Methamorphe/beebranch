use beebranch_core::AppError;
use beebranch_git::session::InvalidationArea;
use beebranch_git::sparse::{self, SparsePreview, SparseView};
use serde::Deserialize;
use tauri::State;

use crate::commands::util::{run_mutation, MutationResult};
use crate::error::join_error;
use crate::state::AppState;

#[tauri::command]
pub async fn sparse_view(
    state: State<'_, AppState>,
    repo_id: String,
) -> Result<SparseView, AppError> {
    let session = state.session(&repo_id)?;
    tauri::async_runtime::spawn_blocking(move || sparse::view(session.runner(), session.worktree()))
        .await
        .map_err(join_error)?
}

#[tauri::command]
pub async fn sparse_preview(
    state: State<'_, AppState>,
    repo_id: String,
    paths: Vec<String>,
) -> Result<SparsePreview, AppError> {
    let session = state.session(&repo_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        sparse::preview(session.runner(), session.worktree(), &paths)
    })
    .await
    .map_err(join_error)?
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SparseUpdate {
    Set { paths: Vec<String> },
    Reapply,
    Disable,
}

#[tauri::command]
pub async fn sparse_update(
    state: State<'_, AppState>,
    repo_id: String,
    update: SparseUpdate,
) -> Result<MutationResult<SparseView>, AppError> {
    let session = state.session(&repo_id)?;
    run_mutation(state.store.clone(), session, move |runner, discovery| {
        let worktree = discovery.worktree()?;
        let view = match update {
            SparseUpdate::Set { paths } => sparse::set(runner, worktree, &paths),
            SparseUpdate::Reapply => sparse::update(runner, worktree, false),
            SparseUpdate::Disable => sparse::update(runner, worktree, true),
        }?;
        Ok((view, InvalidationArea::ALL.to_vec()))
    })
    .await
}
