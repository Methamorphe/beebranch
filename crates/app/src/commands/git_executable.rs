use beebranch_core::AppError;
use serde::Serialize;
use tauri::State;

use crate::error::{join_error, store_error};
use crate::state::{validate_git_executable, AppState, GIT_EXECUTABLE_PREFERENCE};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitExecutableView {
    configured: Option<String>,
    active: Option<String>,
    version: Option<String>,
    fallback: bool,
}

#[tauri::command]
pub fn git_executable(state: State<'_, AppState>) -> Result<GitExecutableView, AppError> {
    Ok(GitExecutableView {
        configured: state
            .store
            .preference(GIT_EXECUTABLE_PREFERENCE)
            .map_err(store_error)?
            .filter(|value| !value.is_empty()),
        active: state
            .runner()
            .ok()
            .map(|runner| runner.program().path().display().to_string()),
        version: state
            .capability
            .as_ref()
            .map(|capability| capability.version.to_string()),
        fallback: state.git_executable_fallback.is_some(),
    })
}

#[tauri::command]
pub async fn git_executable_save(
    state: State<'_, AppState>,
    path: Option<String>,
) -> Result<Option<String>, AppError> {
    let store = state.store.clone();
    let data_dir = state.paths.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let path = path
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty());
        let version = path
            .map(|value| {
                validate_git_executable(std::path::Path::new(value), &data_dir)
                    .map(|(_, capability)| capability.version.to_string())
            })
            .transpose()?;
        store
            .set_preference(GIT_EXECUTABLE_PREFERENCE, path.unwrap_or_default())
            .map_err(store_error)?;
        Ok(version)
    })
    .await
    .map_err(join_error)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn validates_a_real_git_and_rejects_an_invalid_path() {
        let directory = tempfile::tempdir().unwrap();
        let system = beebranch_git::GitRunner::detect().unwrap();
        let (_, capability) =
            validate_git_executable(system.program().path(), directory.path()).unwrap();
        assert!(capability.version.is_supported());
        assert!(validate_git_executable(std::path::Path::new("git"), directory.path()).is_err());
        assert!(
            validate_git_executable(&directory.path().join("missing-git"), directory.path())
                .is_err()
        );
    }

    #[test]
    fn startup_recovers_from_a_missing_custom_executable() {
        let directory = tempfile::tempdir().unwrap();
        let store = Arc::new(beebranch_store::Store::open_in_memory().unwrap());
        store
            .set_preference(
                GIT_EXECUTABLE_PREFERENCE,
                directory.path().join("missing").to_str().unwrap(),
            )
            .unwrap();
        let state = crate::state::build_state(
            crate::state::AppPaths {
                data_dir: directory.path().to_path_buf(),
            },
            store,
            Arc::new(beebranch_store::MemorySecretStore::new()),
        );
        assert!(state.git_executable_fallback.is_some());
        assert!(state.runner().is_ok());
    }
}
