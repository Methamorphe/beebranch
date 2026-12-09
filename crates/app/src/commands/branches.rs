//! Branch lifecycle commands.

use beebranch_core::{AppError, Confirmation, DestructiveAction, InProgressOperation};
use beebranch_git::branches::{self, BranchComparison, BranchPreflight};
use beebranch_git::history::MergeFastForward;
use beebranch_git::integration::{
    self, AutoStashOutcome, BranchIntegrationPreview, IntegrationMode,
};
use beebranch_git::session::InvalidationArea;
use beebranch_git::undo::{self, Fingerprint, RestoreMode, ReversibleAction};
use serde::Deserialize;
use tauri::State;

use crate::commands::util::{
    begin_destructive, finish_destructive, new_operation_id, run_mutation, run_undoable_mutation,
    MutationResult, UndoDraft, UndoMeta,
};
use crate::state::AppState;

fn checkout_inverse(fingerprint: &Fingerprint) -> ReversibleAction {
    ReversibleAction::Checkout {
        target: undo::head_target(fingerprint),
    }
}

fn checkout_stash_inverse(
    before: &Fingerprint,
    after: &Fingerprint,
    inverse: ReversibleAction,
    redo: ReversibleAction,
    stash: Option<&branches::CheckoutAutoStash>,
) -> (ReversibleAction, Option<ReversibleAction>) {
    match stash {
        // The changes are already in the worktree and the stash entry is
        // gone. Clean that worktree, restore the previous checkout, then
        // reapply the stash commit which `pop` left reachable by its SHA.
        Some(stash) if stash.popped => {
            let mut actions = Vec::new();
            if after.head_sha.is_some() {
                actions.push(ReversibleAction::RestoreHead {
                    target: undo::head_target(after),
                    sha: after.head_sha.clone(),
                    mode: RestoreMode::HardBeforeStash,
                    index_tree: after.head_sha.clone(),
                });
            }
            actions.push(inverse);
            actions.push(ReversibleAction::ApplyStash {
                selector: stash.selector.clone(),
                expected_sha: stash.sha.clone(),
                drop: false,
                expected_status_hash: None,
            });
            (sequence(actions), None)
        }
        Some(stash) => (
            sequence(vec![
                inverse,
                ReversibleAction::ApplyStash {
                    selector: stash.selector.clone(),
                    expected_sha: stash.sha.clone(),
                    drop: true,
                    expected_status_hash: Some(before.status_hash.clone()),
                },
            ]),
            None,
        ),
        None => (inverse, Some(redo)),
    }
}

const CHECKOUT_STASH_PREFERENCE: &str = "git.checkoutStash";

fn checkout_reapplies_stash(store: &beebranch_store::Store) -> bool {
    store
        .preference(CHECKOUT_STASH_PREFERENCE)
        .ok()
        .flatten()
        .as_deref()
        == Some("reapply")
}

fn checkout_result(stash: &Option<branches::CheckoutAutoStash>) -> CheckoutResult {
    match stash {
        Some(stash) if stash.popped => CheckoutResult {
            stash_popped: true,
            stash_kept: false,
            stash_conflicts: Vec::new(),
        },
        Some(stash) => CheckoutResult {
            stash_popped: false,
            stash_kept: true,
            stash_conflicts: stash.conflicts.clone(),
        },
        None => CheckoutResult {
            stash_popped: false,
            stash_kept: false,
            stash_conflicts: Vec::new(),
        },
    }
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckoutResult {
    pub stash_popped: bool,
    pub stash_kept: bool,
    pub stash_conflicts: Vec<String>,
}

fn sequence(mut actions: Vec<ReversibleAction>) -> ReversibleAction {
    if actions.len() == 1 {
        actions.remove(0)
    } else {
        ReversibleAction::Sequence { actions }
    }
}

fn ref_sha(fingerprint: &Fingerprint, reference: &str) -> Option<String> {
    fingerprint
        .refs
        .get(reference)
        .filter(|value| *value != "absent")
        .cloned()
}

/// Inverse plan for a checkout that moves a branch tip.
///
/// The branch keeps its upstream when it already existed. A branch created by
/// the same switch is deleted again, and a branch that was checked out returns
/// to its previous tip with `git switch -C`.
fn checkout_reset_inverse(
    name: &str,
    reference: &str,
    before: &Fingerprint,
    after: &Fingerprint,
) -> (ReversibleAction, ReversibleAction) {
    let previous = ref_sha(before, reference);
    let current = ref_sha(after, reference);
    let undo = match (previous.as_deref(), current.as_deref()) {
        (Some(previous), Some(_)) if before.head_branch.as_deref() == Some(name) => {
            ReversibleAction::CheckoutReset {
                branch: name.to_owned(),
                sha: previous.to_owned(),
            }
        }
        (Some(previous), Some(current)) => sequence(vec![
            checkout_inverse(before),
            ReversibleAction::UpdateRef {
                reference: reference.to_owned(),
                expected: current.to_owned(),
                sha: previous.to_owned(),
            },
        ]),
        (None, Some(current)) => sequence(vec![
            checkout_inverse(before),
            ReversibleAction::DeleteRef {
                reference: reference.to_owned(),
                expected: current.to_owned(),
            },
        ]),
        _ => checkout_inverse(before),
    };
    let redo = match current {
        Some(sha) => ReversibleAction::CheckoutReset {
            branch: name.to_owned(),
            sha,
        },
        None => checkout_inverse(after),
    };
    (undo, redo)
}

/// Inverse plan for a branch integration.
///
/// The merge itself is undone by aborting it or by restoring the captured
/// fingerprint. Local changes only live in the automatic stash, so they are
/// re-applied from their SHA even when the pop already dropped the entry. Redo
/// is deliberately unavailable: a hard restore would wipe those local changes.
fn integration_undo(
    before: &Fingerprint,
    after: &Fingerprint,
    target: &str,
    operation: Option<&InProgressOperation>,
    auto_stash: Option<&AutoStashOutcome>,
) -> (ReversibleAction, Option<ReversibleAction>) {
    let mut actions = Vec::new();
    match operation {
        Some(operation) => {
            actions.push(ReversibleAction::AbortOperation {
                operation: operation.clone(),
            });
            if before.head_branch.as_deref() != Some(target) {
                actions.push(checkout_inverse(before));
            }
        }
        None => actions.push(match (auto_stash, &before.head_sha) {
            // The staged state lives in the stash; the index must stay equal to
            // HEAD so that `stash apply --index` can run.
            // `reset --hard` is safe only here: the local changes it discards
            // are re-applied from the stash commit right after.
            (Some(_), Some(head)) => ReversibleAction::RestoreHead {
                target: undo::head_target(before),
                sha: Some(head.clone()),
                mode: RestoreMode::HardBeforeStash,
                index_tree: Some(head.clone()),
            },
            _ => undo::restore_to(before, RestoreMode::Hard),
        }),
    }
    // Restoring the original checkout only resets that branch. If the
    // integration switched branches, also restore the branch it modified.
    if operation.is_none() && before.head_branch.as_deref() != Some(target) {
        let reference = format!("refs/heads/{target}");
        if let (Some(previous), Some(current)) =
            (ref_sha(before, &reference), ref_sha(after, &reference))
        {
            if previous != current {
                actions.push(ReversibleAction::UpdateRef {
                    reference,
                    expected: current,
                    sha: previous,
                });
            }
        }
    }
    if let Some(stash) = auto_stash {
        actions.push(ReversibleAction::ApplyStash {
            selector: stash.selector.clone(),
            expected_sha: stash.sha.clone(),
            // A successful pop removed the entry; only a retained stash may be
            // dropped after the verified reapplication.
            drop: !stash.popped,
            expected_status_hash: if stash.popped {
                None
            } else {
                Some(before.status_hash.clone())
            },
        });
    }
    let redo = if operation.is_none() && auto_stash.is_none() {
        Some(undo::restore_to(after, RestoreMode::Hard))
    } else {
        None
    };
    (sequence(actions), redo)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateBranchRequest {
    pub repo_id: String,
    pub name: String,
    pub start: Option<String>,
    #[serde(default)]
    pub checkout: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationPreviewRequest {
    pub repo_id: String,
    pub source: String,
    pub target: String,
    pub mode: IntegrationMode,
}

/// Read-only preview of a branch drop. No mutation, no checkout.
#[tauri::command]
pub async fn branch_integration_preview(
    state: State<'_, AppState>,
    request: IntegrationPreviewRequest,
) -> Result<BranchIntegrationPreview, AppError> {
    let session = state.session(&request.repo_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        integration::preview(
            session.runner(),
            session.worktree(),
            &request.source,
            &request.target,
            request.mode,
        )
    })
    .await
    .map_err(crate::error::join_error)?
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationStartRequest {
    pub repo_id: String,
    pub source: String,
    pub target: String,
    pub mode: IntegrationMode,
    /// Merge behaviour: `auto` (`--ff`), `only` (`--ff-only`) or `never`
    /// (`--no-ff`). Ignored by a rebase.
    #[serde(default)]
    pub fast_forward: MergeFastForward,
    #[serde(default)]
    pub confirmation: Confirmation,
    pub expected: Option<IntegrationTips>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationTips {
    pub source_sha: String,
    pub target_sha: String,
}

/// Start a branch drop: merge source into target, or rebase source onto target.
#[tauri::command]
pub async fn branch_integration_start(
    state: State<'_, AppState>,
    request: IntegrationStartRequest,
) -> Result<MutationResult<beebranch_git::integration::BranchIntegrationOutcome>, AppError> {
    request
        .confirmation
        .verify(DestructiveAction::BranchIntegrate)?;
    let session = state.session(&request.repo_id)?;
    let store = state.store.clone();
    let branch_to_update = match request.mode {
        IntegrationMode::Merge => request.target.clone(),
        IntegrationMode::Rebase => request.source.clone(),
    };
    let target_ref = format!("refs/heads/{branch_to_update}");
    let label = match request.mode {
        IntegrationMode::Merge => format!("merge de {} dans {}", request.source, request.target),
        IntegrationMode::Rebase => format!("rebase de {} sur {}", request.source, request.target),
    };
    let source = request.source.clone();
    let target = request.target.clone();
    run_undoable_mutation(
        session,
        store,
        UndoMeta {
            kind: "branch.integrate",
            label: label.clone(),
            touched_refs: vec![target_ref],
            affected_files: Vec::new(),
        },
        move |runner, discovery| {
            let worktree = discovery.worktree()?;
            let result = integration::start_reviewed(
                runner,
                worktree,
                &source,
                &target,
                request.mode,
                request.fast_forward,
                request
                    .expected
                    .as_ref()
                    .map(|tips| (tips.source_sha.as_str(), tips.target_sha.as_str())),
            )?;
            let builder_label = label.clone();
            let target = branch_to_update.clone();
            let operation = result.outcome.state.operation.clone();
            let auto_stash = result.auto_stash.clone();
            let builder = Box::new(move |before: &Fingerprint, after: &Fingerprint| {
                let (undo, redo) = integration_undo(
                    before,
                    after,
                    &target,
                    operation.as_ref(),
                    auto_stash.as_ref(),
                );
                UndoDraft {
                    kind: "branch.integrate".to_owned(),
                    label: builder_label.clone(),
                    undo,
                    redo,
                }
            });
            Ok((
                result,
                vec![
                    InvalidationArea::Refs,
                    InvalidationArea::Head,
                    InvalidationArea::Index,
                    InvalidationArea::Worktree,
                    InvalidationArea::State,
                ],
                builder,
            ))
        },
    )
    .await
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckoutRequest {
    pub repo_id: String,
    pub name: Option<String>,
    pub detached_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckoutAtRequest {
    pub repo_id: String,
    pub name: String,
    pub start: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameBranchRequest {
    pub repo_id: String,
    pub old: String,
    pub new: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteBranchRequest {
    pub repo_id: String,
    pub name: String,
    #[serde(default)]
    pub confirmation: Confirmation,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteRemoteBranchRequest {
    pub repo_id: String,
    pub remote: String,
    pub branch: String,
    #[serde(default)]
    pub confirmation: Confirmation,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpstreamRequest {
    pub repo_id: String,
    pub branch: String,
    pub upstream: Option<String>,
}

#[tauri::command]
pub async fn branch_preflight(
    state: State<'_, AppState>,
    repo_id: String,
    name: String,
) -> Result<BranchPreflight, AppError> {
    let session = state.session(&repo_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        branches::preflight(session.runner(), session.worktree(), &name)
    })
    .await
    .map_err(crate::error::join_error)?
}

#[tauri::command]
pub async fn branch_create(
    state: State<'_, AppState>,
    request: CreateBranchRequest,
) -> Result<MutationResult<BranchPreflight>, AppError> {
    let session = state.session(&request.repo_id)?;
    let store = state.store.clone();
    let reference = format!("refs/heads/{}", request.name);
    let name = request.name.clone();
    let checkout = request.checkout;
    run_undoable_mutation(
        session,
        store,
        UndoMeta {
            kind: "branch.create",
            label: format!("création de la branche {name}"),
            touched_refs: vec![reference.clone()],
            affected_files: Vec::new(),
        },
        move |runner, discovery| {
            let worktree = discovery.worktree()?;
            let result =
                branches::create(runner, worktree, &name, request.start.as_deref(), checkout)?;
            let label = format!("création de la branche {name}");
            let ref_name = reference.clone();
            let sha = result.sha.clone().unwrap_or_default();
            let builder = Box::new(move |before: &Fingerprint, after: &Fingerprint| {
                let mut undo_actions = Vec::new();
                if checkout {
                    undo_actions.push(checkout_inverse(before));
                }
                if let Some(created) = ref_sha(after, &ref_name) {
                    undo_actions.push(ReversibleAction::DeleteRef {
                        reference: ref_name.clone(),
                        expected: created,
                    });
                }
                let mut redo_actions = vec![ReversibleAction::CreateRef {
                    reference: ref_name.clone(),
                    sha: sha.clone(),
                    upstream: None,
                }];
                if checkout {
                    redo_actions.push(checkout_inverse(after));
                }
                UndoDraft {
                    kind: "branch.create".to_owned(),
                    label,
                    undo: sequence(undo_actions),
                    redo: Some(sequence(redo_actions)),
                }
            });
            Ok((
                result,
                vec![
                    InvalidationArea::Refs,
                    InvalidationArea::Head,
                    InvalidationArea::State,
                ],
                builder,
            ))
        },
    )
    .await
}

#[tauri::command]
pub async fn branch_checkout(
    state: State<'_, AppState>,
    request: CheckoutRequest,
) -> Result<MutationResult<CheckoutResult>, AppError> {
    let session = state.session(&request.repo_id)?;
    let store = state.store.clone();
    let preferences = store.clone();
    let label = request
        .name
        .clone()
        .or_else(|| request.detached_at.clone())
        .unwrap_or_else(|| "HEAD".to_owned());
    run_undoable_mutation(
        session,
        store,
        UndoMeta {
            kind: "checkout",
            label: format!("checkout {label}"),
            touched_refs: vec!["refs/stash".to_owned()],
            affected_files: Vec::new(),
        },
        move |runner, discovery| {
            let worktree = discovery.worktree()?;
            let stash = branches::checkout_stashed(
                runner,
                worktree,
                request.name.as_deref(),
                request.detached_at.as_deref(),
                checkout_reapplies_stash(&preferences),
            )?;
            let label = format!("checkout {label}");
            let outcome = checkout_result(&stash);
            let builder = Box::new(move |before: &Fingerprint, after: &Fingerprint| {
                let (undo, redo) = checkout_stash_inverse(
                    before,
                    after,
                    checkout_inverse(before),
                    checkout_inverse(after),
                    stash.as_ref(),
                );
                UndoDraft {
                    kind: "checkout".to_owned(),
                    label,
                    undo,
                    redo,
                }
            });
            Ok((
                outcome,
                vec![
                    InvalidationArea::Refs,
                    InvalidationArea::Head,
                    InvalidationArea::Worktree,
                    InvalidationArea::Index,
                    InvalidationArea::State,
                ],
                builder,
            ))
        },
    )
    .await
}

/// Check out `name`, moving its tip to `start` (for example a remote-tracking
/// branch tip). An existing branch keeps its upstream.
#[tauri::command]
pub async fn branch_checkout_at(
    state: State<'_, AppState>,
    request: CheckoutAtRequest,
) -> Result<MutationResult<CheckoutResult>, AppError> {
    let session = state.session(&request.repo_id)?;
    let store = state.store.clone();
    let preferences = store.clone();
    let reference = format!("refs/heads/{}", request.name);
    let name = request.name.clone();
    let start = request.start.clone();
    run_undoable_mutation(
        session,
        store,
        UndoMeta {
            kind: "branch.checkout-at",
            label: format!("checkout de {name} sur {start}"),
            touched_refs: vec![reference.clone(), "refs/stash".to_owned()],
            affected_files: Vec::new(),
        },
        move |runner, discovery| {
            let worktree = discovery.worktree()?;
            let stash = branches::checkout_reset_stashed(
                runner,
                worktree,
                &name,
                &start,
                checkout_reapplies_stash(&preferences),
            )?;
            let label = format!("checkout de {name} sur {start}");
            let reference = reference.clone();
            let outcome = checkout_result(&stash);
            let builder = Box::new(move |before: &Fingerprint, after: &Fingerprint| {
                let (undo, redo) = checkout_reset_inverse(&name, &reference, before, after);
                let (undo, redo) =
                    checkout_stash_inverse(before, after, undo, redo, stash.as_ref());
                UndoDraft {
                    kind: "branch.checkout-at".to_owned(),
                    label,
                    undo,
                    redo,
                }
            });
            Ok((
                outcome,
                vec![
                    InvalidationArea::Refs,
                    InvalidationArea::Head,
                    InvalidationArea::Worktree,
                    InvalidationArea::Index,
                    InvalidationArea::State,
                ],
                builder,
            ))
        },
    )
    .await
}

#[tauri::command]
pub async fn branch_rename(
    state: State<'_, AppState>,
    request: RenameBranchRequest,
) -> Result<MutationResult<()>, AppError> {
    let session = state.session(&request.repo_id)?;
    let store = state.store.clone();
    let old = request.old.clone();
    let new = request.new.clone();
    run_undoable_mutation(
        session,
        store,
        UndoMeta {
            kind: "branch.rename",
            label: format!("renommage de {old} en {new}"),
            touched_refs: vec![format!("refs/heads/{old}"), format!("refs/heads/{new}")],
            affected_files: Vec::new(),
        },
        move |runner, discovery| {
            let worktree = discovery.worktree()?;
            branches::rename(runner, worktree, &old, &new)?;
            let label = format!("renommage de {old} en {new}");
            let builder = Box::new(
                move |_before: &Fingerprint, _after: &Fingerprint| UndoDraft {
                    kind: "branch.rename".to_owned(),
                    label,
                    undo: ReversibleAction::RenameRef {
                        from: new.clone(),
                        to: old.clone(),
                    },
                    redo: Some(ReversibleAction::RenameRef {
                        from: old.clone(),
                        to: new.clone(),
                    }),
                },
            );
            Ok(((), vec![InvalidationArea::Refs], builder))
        },
    )
    .await
}

#[tauri::command]
pub async fn branch_delete(
    state: State<'_, AppState>,
    request: DeleteBranchRequest,
) -> Result<MutationResult<String>, AppError> {
    request
        .confirmation
        .verify(DestructiveAction::BranchDelete)?;
    let session = state.session(&request.repo_id)?;
    let preflight = tauri::async_runtime::spawn_blocking({
        let session = session.clone();
        let name = request.name.clone();
        move || branches::preflight(session.runner(), session.worktree(), &name)
    })
    .await
    .map_err(crate::error::join_error)??;
    if preflight.current {
        return Err(AppError::new(
            "branch.current_delete",
            beebranch_core::ErrorCategory::GitState,
            "La branche courante ne peut pas être supprimée.",
        ));
    }
    let operation_id = new_operation_id("branch-delete");
    let detail = format!(
        "{} · mergée={} · sha={}",
        request.name,
        preflight.merged,
        preflight.sha.as_deref().unwrap_or("inconnu")
    );
    begin_destructive(
        &state,
        &operation_id,
        DestructiveAction::BranchDelete.code(),
        &request.repo_id,
        &session.worktree().display().to_string(),
    )?;
    let store = state.store.clone();
    let reference = format!("refs/heads/{}", request.name);
    let result = run_undoable_mutation(
        session,
        store,
        UndoMeta {
            kind: "branch.delete",
            label: format!("suppression de la branche {}", request.name),
            touched_refs: vec![reference.clone()],
            affected_files: Vec::new(),
        },
        {
            let name = request.name.clone();
            let sha = preflight.sha.clone();
            let upstream = preflight.upstream.clone();
            let ref_name = reference.clone();
            move |runner, discovery| {
                let worktree = discovery.worktree()?;
                let deleted = branches::delete(runner, worktree, &name, !preflight.merged)?;
                let label = format!("suppression de la branche {name}");
                let restore_sha = sha.clone().unwrap_or_else(|| deleted.clone());
                let upstream = upstream.clone();
                let ref_name = ref_name.clone();
                let builder =
                    Box::new(
                        move |_before: &Fingerprint, _after: &Fingerprint| UndoDraft {
                            kind: "branch.delete".to_owned(),
                            label,
                            undo: ReversibleAction::CreateRef {
                                reference: ref_name.clone(),
                                sha: restore_sha.clone(),
                                upstream: upstream.clone(),
                            },
                            redo: Some(ReversibleAction::DeleteRef {
                                reference: ref_name.clone(),
                                expected: restore_sha.clone(),
                            }),
                        },
                    );
                Ok((deleted, vec![InvalidationArea::Refs], builder))
            }
        },
    )
    .await;
    finish_destructive(&state, &operation_id, &detail, result.as_ref().err())?;
    result
}

#[tauri::command]
pub async fn branch_delete_remote(
    state: State<'_, AppState>,
    request: DeleteRemoteBranchRequest,
) -> Result<MutationResult<()>, AppError> {
    request
        .confirmation
        .verify(DestructiveAction::BranchDelete)?;
    let session = state.session(&request.repo_id)?;
    let operation_id = new_operation_id("branch-delete-remote");
    let detail = format!("{}/{}", request.remote, request.branch);
    begin_destructive(
        &state,
        &operation_id,
        "branch.delete_remote",
        &request.repo_id,
        &session.worktree().display().to_string(),
    )?;
    let result = run_mutation(state.store.clone(), session, move |runner, discovery| {
        let worktree = discovery.worktree()?;
        branches::delete_remote(runner, worktree, &request.remote, &request.branch)?;
        Ok(((), vec![InvalidationArea::Refs]))
    })
    .await;
    finish_destructive(&state, &operation_id, &detail, result.as_ref().err())?;
    result
}

#[tauri::command]
pub async fn branch_upstream(
    state: State<'_, AppState>,
    request: UpstreamRequest,
) -> Result<MutationResult<()>, AppError> {
    let session = state.session(&request.repo_id)?;
    run_mutation(state.store.clone(), session, move |runner, discovery| {
        let worktree = discovery.worktree()?;
        match request.upstream.as_deref() {
            Some(upstream) => {
                branches::set_upstream(runner, worktree, &request.branch, upstream)?;
            }
            None => branches::unset_upstream(runner, worktree, &request.branch)?,
        }
        Ok(((), vec![InvalidationArea::Refs]))
    })
    .await
}

#[tauri::command]
pub async fn branch_compare(
    state: State<'_, AppState>,
    repo_id: String,
    base: String,
    target: String,
) -> Result<BranchComparison, AppError> {
    let session = state.session(&repo_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        branches::compare(session.runner(), session.worktree(), &base, &target)
    })
    .await
    .map_err(crate::error::join_error)?
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteBranchesRequest {
    pub repo_id: String,
    pub names: Vec<String>,
    #[serde(default)]
    pub confirmation: Confirmation,
}

/// Delete several local branches under one explicit confirmation.
#[tauri::command]
pub async fn branch_delete_many(
    state: State<'_, AppState>,
    request: DeleteBranchesRequest,
) -> Result<MutationResult<Vec<String>>, AppError> {
    if request.names.is_empty() {
        return Err(AppError::invalid_input(
            "aucune branche sélectionnée".to_owned(),
        ));
    }
    request
        .confirmation
        .verify(DestructiveAction::BranchDeleteMany)?;
    let session = state.session(&request.repo_id)?;
    let names = request.names.clone();
    let preflights = tauri::async_runtime::spawn_blocking({
        let session = session.clone();
        let names = names.clone();
        move || {
            names
                .into_iter()
                .map(|name| branches::preflight(session.runner(), session.worktree(), &name))
                .collect::<Result<Vec<_>, AppError>>()
        }
    })
    .await
    .map_err(crate::error::join_error)??;
    if let Some(current) = preflights.iter().find(|preflight| preflight.current) {
        return Err(AppError::new(
            "branch.current_delete",
            beebranch_core::ErrorCategory::GitState,
            format!(
                "La branche courante {} ne peut pas être supprimée.",
                current.name
            ),
        ));
    }
    let operation_id = new_operation_id("branch-delete-many");
    let detail = format!(
        "{} branches · {}",
        preflights.len(),
        preflights
            .iter()
            .map(|preflight| format!("{}:{:?}", preflight.name, preflight.sha))
            .collect::<Vec<_>>()
            .join(", ")
    );
    begin_destructive(
        &state,
        &operation_id,
        DestructiveAction::BranchDeleteMany.code(),
        &request.repo_id,
        &session.worktree().display().to_string(),
    )?;
    let store = state.store.clone();
    let references: Vec<String> = names
        .iter()
        .map(|name| format!("refs/heads/{name}"))
        .collect();
    let result = run_undoable_mutation(
        session,
        store,
        UndoMeta {
            kind: "branch.deleteMany",
            label: format!("suppression de {} branches", names.len()),
            touched_refs: references.clone(),
            affected_files: Vec::new(),
        },
        {
            let names = names.clone();
            let restore: Vec<(String, String, Option<String>)> = names
                .iter()
                .zip(preflights.iter())
                .map(|(name, preflight)| {
                    (
                        format!("refs/heads/{name}"),
                        preflight.sha.clone().unwrap_or_default(),
                        preflight.upstream.clone(),
                    )
                })
                .collect();
            let label = format!("suppression de {} branches", names.len());
            move |runner, discovery| {
                let worktree = discovery.worktree()?;
                let mut deleted = Vec::new();
                for (name, preflight) in names.iter().zip(preflights.iter()) {
                    branches::delete(runner, worktree, name, !preflight.merged)?;
                    deleted.push(name.clone());
                }
                let restore = restore.clone();
                let label = label.clone();
                let builder = Box::new(move |_before: &Fingerprint, _after: &Fingerprint| {
                    let undo = restore
                        .iter()
                        .map(|(reference, sha, upstream)| ReversibleAction::CreateRef {
                            reference: reference.clone(),
                            sha: sha.clone(),
                            upstream: upstream.clone(),
                        })
                        .collect();
                    let redo = restore
                        .iter()
                        .map(|(reference, sha, _)| ReversibleAction::DeleteRef {
                            reference: reference.clone(),
                            expected: sha.clone(),
                        })
                        .collect();
                    UndoDraft {
                        kind: "branch.deleteMany".to_owned(),
                        label,
                        undo: sequence(undo),
                        redo: Some(sequence(redo)),
                    }
                });
                Ok((deleted, vec![InvalidationArea::Refs], builder))
            }
        },
    )
    .await;
    finish_destructive(&state, &operation_id, &detail, result.as_ref().err())?;
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use beebranch_git::discover::discover;
    use beebranch_git::integration::{self, IntegrationMode};
    use beebranch_git::stash;
    use beebranch_git::{CommandSpec, GitRunner, GitSubcommand, StdinMode};
    use std::path::Path;

    fn git(runner: &GitRunner, dir: &Path, subcommand: GitSubcommand, args: &[&str], stdin: &[u8]) {
        let outcome = runner
            .run(
                &CommandSpec::new(subcommand, dir)
                    .args(args.iter().copied())
                    .stdin(StdinMode::Bytes(stdin.to_vec())),
            )
            .expect("git");
        assert!(
            outcome.success(),
            "{subcommand} {args:?}: {}",
            outcome.stderr.text_lossy()
        );
    }

    fn repository(dir: &Path, runner: &GitRunner) {
        git(
            runner,
            dir,
            GitSubcommand::Init,
            &["--quiet", "--initial-branch=main"],
            &[],
        );
        git(
            runner,
            dir,
            GitSubcommand::Config,
            &["user.email", "a@b.c"],
            &[],
        );
        git(
            runner,
            dir,
            GitSubcommand::Config,
            &["user.name", "Alice"],
            &[],
        );
        // Keep fixtures byte-identical across platforms: Windows runners set
        // core.autocrlf=true, which would rewrite restored stash contents.
        git(
            runner,
            dir,
            GitSubcommand::Config,
            &["core.autocrlf", "false"],
            &[],
        );
        git(runner, dir, GitSubcommand::Config, &["core.eol", "lf"], &[]);
        std::fs::write(dir.join("a.txt"), "one\n").expect("write");
        std::fs::write(dir.join("notes.txt"), "note\n").expect("write");
        git(runner, dir, GitSubcommand::Add, &["-A"], &[]);
        git(runner, dir, GitSubcommand::Commit, &["-F", "-"], b"base\n");
        git(runner, dir, GitSubcommand::Switch, &["-c", "feature"], &[]);
        std::fs::write(dir.join("b.txt"), "feature\n").expect("write");
        git(runner, dir, GitSubcommand::Add, &["-A"], &[]);
        git(
            runner,
            dir,
            GitSubcommand::Commit,
            &["-F", "-"],
            b"feature\n",
        );
        git(runner, dir, GitSubcommand::Switch, &["main"], &[]);
    }

    fn read(dir: &Path, name: &str) -> String {
        std::fs::read_to_string(dir.join(name)).expect("read")
    }

    #[test]
    fn undo_checkout_restores_staged_unstaged_and_untracked_work() {
        for reset in [false, true] {
            let dir = tempfile::tempdir().expect("dir");
            let runner = GitRunner::detect().expect("git");
            repository(dir.path(), &runner);
            std::fs::write(dir.path().join("a.txt"), "staged\n").unwrap();
            git(&runner, dir.path(), GitSubcommand::Add, &["a.txt"], &[]);
            std::fs::write(dir.path().join("a.txt"), "unstaged\n").unwrap();
            std::fs::write(dir.path().join("new.txt"), "new\n").unwrap();
            let discovery = discover(&runner, dir.path()).unwrap();
            let refs = vec![
                "refs/stash".to_owned(),
                "refs/heads/remote-feature".to_owned(),
            ];
            let before = undo::capture(&runner, &discovery, &refs, &[]).unwrap();
            let stash = if reset {
                branches::checkout_reset_stashed(
                    &runner,
                    dir.path(),
                    "remote-feature",
                    "feature",
                    false,
                )
            } else {
                branches::checkout_stashed(&runner, dir.path(), Some("feature"), None, false)
            }
            .unwrap();
            let after = undo::capture(&runner, &discovery, &refs, &[]).unwrap();
            let (inverse, redo) = if reset {
                checkout_reset_inverse(
                    "remote-feature",
                    "refs/heads/remote-feature",
                    &before,
                    &after,
                )
            } else {
                (checkout_inverse(&before), checkout_inverse(&after))
            };
            let (action, redo) =
                checkout_stash_inverse(&before, &after, inverse, redo, stash.as_ref());
            assert!(redo.is_none());
            undo::apply(&runner, &discovery, &action, &mut |_| Ok(())).unwrap();
            let restored = undo::capture(&runner, &discovery, &refs, &[]).unwrap();
            assert_eq!(restored.head_branch, before.head_branch);
            assert_eq!(restored.status_hash, before.status_hash);
            assert_eq!(restored.index_tree, before.index_tree);
            assert_eq!(restored.refs, before.refs);
            assert_eq!(read(dir.path(), "a.txt"), "unstaged\n");
            assert_eq!(read(dir.path(), "new.txt"), "new\n");
        }
    }

    #[test]
    fn undo_rebase_restores_source_and_original_checkout_without_moving_main() {
        for start_on_source in [false, true] {
            let dir = tempfile::tempdir().expect("dir");
            let runner = GitRunner::detect().expect("git");
            repository(dir.path(), &runner);
            std::fs::write(dir.path().join("main.txt"), "main\n").unwrap();
            git(&runner, dir.path(), GitSubcommand::Add, &["-A"], &[]);
            git(
                &runner,
                dir.path(),
                GitSubcommand::Commit,
                &["-F", "-"],
                b"main\n",
            );
            if start_on_source {
                git(
                    &runner,
                    dir.path(),
                    GitSubcommand::Switch,
                    &["feature"],
                    &[],
                );
            }
            let discovery = discover(&runner, dir.path()).unwrap();
            let refs = vec![
                "refs/heads/feature".to_owned(),
                "refs/heads/main".to_owned(),
            ];
            let before = undo::capture(&runner, &discovery, &refs, &[]).unwrap();
            let result = integration::start(
                &runner,
                dir.path(),
                "feature",
                "main",
                IntegrationMode::Rebase,
                MergeFastForward::Auto,
            )
            .unwrap();
            let after = undo::capture(&runner, &discovery, &refs, &[]).unwrap();
            let (action, redo) = integration_undo(
                &before,
                &after,
                "feature",
                result.outcome.state.operation.as_ref(),
                None,
            );
            undo::apply(&runner, &discovery, &action, &mut |_| Ok(())).unwrap();
            let restored = undo::capture(&runner, &discovery, &refs, &[]).unwrap();
            assert_eq!(restored.head_branch, before.head_branch);
            assert_eq!(restored.head_sha, before.head_sha);
            assert_eq!(restored.refs, before.refs);
            undo::apply(&runner, &discovery, &redo.expect("redo"), &mut |_| Ok(())).unwrap();
            let redone = undo::capture(&runner, &discovery, &refs, &[]).unwrap();
            assert_eq!(redone.head_branch, after.head_branch);
            assert_eq!(redone.refs, after.refs);
        }
    }

    #[test]
    fn undo_of_an_integration_restores_the_automatic_stash() {
        let dir = tempfile::tempdir().expect("dir");
        let runner = GitRunner::detect().expect("git");
        repository(dir.path(), &runner);
        std::fs::write(dir.path().join("notes.txt"), "local work\n").expect("write");
        std::fs::write(dir.path().join("a.txt"), "staged local\n").expect("write");
        git(&runner, dir.path(), GitSubcommand::Add, &["a.txt"], &[]);

        let discovery = discover(&runner, dir.path()).expect("discover");
        let before = undo::capture(&runner, &discovery, &[], &[]).expect("capture");
        let result = integration::start(
            &runner,
            dir.path(),
            "feature",
            "main",
            IntegrationMode::Merge,
            MergeFastForward::Auto,
        )
        .expect("integration");
        assert!(dir.path().join("b.txt").exists());
        assert_eq!(read(dir.path(), "notes.txt"), "local work\n");
        let after = undo::capture(&runner, &discovery, &[], &[]).expect("capture");

        let (action, redo) = integration_undo(
            &before,
            &after,
            "main",
            result.outcome.state.operation.as_ref(),
            result.auto_stash.as_ref(),
        );
        assert!(redo.is_none(), "redo would wipe the restored local changes");
        undo::apply(
            &runner,
            &discovery,
            &action,
            &mut |_: &undo::RestoreStep| Ok(()),
        )
        .expect("undo");

        assert!(!dir.path().join("b.txt").exists());
        assert_eq!(read(dir.path(), "notes.txt"), "local work\n");
        assert_eq!(read(dir.path(), "a.txt"), "staged local\n");
        assert!(stash::list(&runner, dir.path())
            .expect("stash list")
            .is_empty());
        let restored = undo::capture(&runner, &discovery, &[], &[]).expect("capture");
        assert_eq!(restored.head_sha, before.head_sha);
        assert_eq!(restored.status_hash, before.status_hash);
        assert_eq!(restored.index_tree, before.index_tree);
    }

    fn rev_parse(dir: &Path, runner: &GitRunner, reference: &str) -> String {
        let outcome = runner
            .run(
                &CommandSpec::new(GitSubcommand::RevParse, dir)
                    .arg("--verify")
                    .arg(reference),
            )
            .expect("rev-parse");
        assert!(outcome.success(), "rev-parse {reference}");
        outcome.stdout.text_lossy().trim().to_owned()
    }

    fn current_branch(dir: &Path, runner: &GitRunner) -> String {
        let outcome = runner
            .run(
                &CommandSpec::new(GitSubcommand::RevParse, dir)
                    .arg("--abbrev-ref")
                    .arg("HEAD"),
            )
            .expect("rev-parse");
        assert!(outcome.success(), "rev-parse --abbrev-ref HEAD");
        outcome.stdout.text_lossy().trim().to_owned()
    }

    #[test]
    fn checkout_reset_moves_the_tracking_branch_and_is_reversible() {
        let dir = tempfile::tempdir().expect("dir");
        let runner = GitRunner::detect().expect("git");
        repository(dir.path(), &runner);
        let discovery = discover(&runner, dir.path()).expect("discover");
        let reference = "refs/heads/feature";
        let feature_sha = rev_parse(dir.path(), &runner, reference);
        let main_sha = rev_parse(dir.path(), &runner, "refs/heads/main");
        git(
            &runner,
            dir.path(),
            GitSubcommand::UpdateRef,
            &["refs/remotes/origin/feature", &main_sha],
            &[],
        );

        let touched = [reference.to_owned()];
        let before = undo::capture(&runner, &discovery, &touched, &[]).expect("capture");
        branches::checkout_reset(
            &runner,
            dir.path(),
            "feature",
            "refs/remotes/origin/feature",
        )
        .expect("checkout reset");
        assert_eq!(current_branch(dir.path(), &runner), "feature");
        assert_eq!(rev_parse(dir.path(), &runner, reference), main_sha);
        let after = undo::capture(&runner, &discovery, &touched, &[]).expect("capture");

        let (inverse, redo) = checkout_reset_inverse("feature", reference, &before, &after);
        undo::apply(&runner, &discovery, &inverse, &mut |_| Ok(())).expect("undo");
        assert_eq!(current_branch(dir.path(), &runner), "main");
        assert_eq!(rev_parse(dir.path(), &runner, reference), feature_sha);
        assert_eq!(rev_parse(dir.path(), &runner, "HEAD"), main_sha);

        undo::apply(&runner, &discovery, &redo, &mut |_| Ok(())).expect("redo");
        assert_eq!(current_branch(dir.path(), &runner), "feature");
        assert_eq!(rev_parse(dir.path(), &runner, reference), main_sha);

        // Now the moved branch is the current one: undo must reset it back and
        // restore the working tree in the same step.
        let before = undo::capture(&runner, &discovery, &touched, &[]).expect("capture");
        git(
            &runner,
            dir.path(),
            GitSubcommand::UpdateRef,
            &["refs/remotes/origin/feature", &feature_sha],
            &[],
        );
        branches::checkout_reset(
            &runner,
            dir.path(),
            "feature",
            "refs/remotes/origin/feature",
        )
        .expect("checkout reset");
        assert_eq!(rev_parse(dir.path(), &runner, reference), feature_sha);
        assert!(dir.path().join("b.txt").exists());
        let after = undo::capture(&runner, &discovery, &touched, &[]).expect("capture");

        let (inverse, redo) = checkout_reset_inverse("feature", reference, &before, &after);
        undo::apply(&runner, &discovery, &inverse, &mut |_| Ok(())).expect("undo");
        assert_eq!(current_branch(dir.path(), &runner), "feature");
        assert_eq!(rev_parse(dir.path(), &runner, reference), main_sha);
        assert!(!dir.path().join("b.txt").exists());

        undo::apply(&runner, &discovery, &redo, &mut |_| Ok(())).expect("redo");
        assert_eq!(rev_parse(dir.path(), &runner, reference), feature_sha);
        assert!(dir.path().join("b.txt").exists());
    }
}
