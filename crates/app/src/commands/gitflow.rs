use std::path::Path;
use std::sync::Mutex;

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use beebranch_core::{AppError, ErrorCategory, InProgressOperation};
use beebranch_git::history::{self, MergeFastForward};
use beebranch_git::session::{InvalidationArea, RepoSession};
use beebranch_git::{branches, refs_admin, status, CommandSpec, GitRunner, GitSubcommand};
use beebranch_store::Store;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;

use crate::commands::util::{run_mutation, MutationResult};
use crate::error::{join_error, store_error};
use crate::state::AppState;

// Worktrees of the same repository share branch refs and the Gitflow plan.
static WRITER: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    enabled: bool,
    production: String,
    integration: String,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            enabled: false,
            production: "main".into(),
            integration: "develop".into(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum BranchKind {
    Feature,
    Release,
    Hotfix,
}

impl BranchKind {
    fn prefix(self) -> &'static str {
        match self {
            Self::Feature => "feature/",
            Self::Release => "release/",
            Self::Hotfix => "hotfix/",
        }
    }

    fn from_branch(branch: &str) -> Option<Self> {
        [Self::Feature, Self::Release, Self::Hotfix]
            .into_iter()
            .find(|kind| branch.starts_with(kind.prefix()))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct MergeStep {
    branch: String,
    before: String,
    after: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FinishPlan {
    source: String,
    source_sha: String,
    steps: Vec<MergeStep>,
    tag: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Job {
    owner: String,
    plan: FinishPlan,
    in_flight: Option<usize>,
    done: bool,
    source_deleted: bool,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitflowView {
    settings: Settings,
    job: Option<Job>,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum GitflowAction {
    Configure {
        enabled: bool,
        production: String,
        integration: String,
    },
    Start {
        category: BranchKind,
        name: String,
    },
    Finish {
        plan: FinishPlan,
    },
    Resume,
    ClosePlan,
    DeleteSource,
}

fn key(session: &RepoSession) -> String {
    let dir = Sha256::digest(
        session
            .discovery()
            .common_dir
            .as_os_str()
            .as_encoded_bytes(),
    );
    format!("git.flow.{}", URL_SAFE_NO_PAD.encode(dir))
}

fn read(store: &Store, key: &str) -> Result<GitflowView, AppError> {
    store
        .preference(key)
        .map_err(store_error)?
        .map(|value| {
            serde_json::from_str(&value).map_err(|error| AppError::internal(error.to_string()))
        })
        .transpose()
        .map(Option::unwrap_or_default)
}

fn save(store: &Store, key: &str, view: &GitflowView) -> Result<(), AppError> {
    let value =
        serde_json::to_string(view).map_err(|error| AppError::internal(error.to_string()))?;
    store.set_preference(key, &value).map_err(store_error)
}

fn refusal(message: impl Into<String>) -> AppError {
    AppError::new("gitflow.precondition", ErrorCategory::GitState, message)
}

fn oid(runner: &GitRunner, worktree: &Path, revision: &str) -> Result<Option<String>, AppError> {
    let output = runner.run(
        &CommandSpec::new(GitSubcommand::RevParse, worktree)
            .args(["--quiet", "--verify", revision]),
    )?;
    if output.success() {
        Ok(Some(output.stdout.text_lossy().trim().to_owned()))
    } else {
        Ok(None)
    }
}

fn tip(runner: &GitRunner, worktree: &Path, branch: &str) -> Result<String, AppError> {
    branches::validate_branch_name(runner, worktree, branch)?;
    oid(runner, worktree, &format!("refs/heads/{branch}"))?
        .ok_or_else(|| refusal(format!("La branche locale {branch} est introuvable.")))
}

fn clean(runner: &GitRunner, worktree: &Path) -> Result<(), AppError> {
    history::ensure_idle(runner, worktree)?;
    let status = status::read_status(runner, worktree, Some(0))?;
    if status.counts.staged > 0 || status.counts.unstaged > 0 {
        return Err(refusal(
            "Sauvegardez vos modifications locales avant de poursuivre Gitflow.",
        ));
    }
    Ok(())
}

fn ancestor(
    runner: &GitRunner,
    worktree: &Path,
    before: &str,
    after: &str,
) -> Result<bool, AppError> {
    let result = runner
        .run(
            &CommandSpec::new(GitSubcommand::RevList, worktree)
                .arg("--max-count=1")
                .arg(format!("{after}..{before}")),
        )?
        .ensure_success()?;
    Ok(result.stdout.bytes().is_empty())
}

fn plan(
    runner: &GitRunner,
    worktree: &Path,
    settings: &Settings,
    source: &str,
    tag: Option<&str>,
) -> Result<FinishPlan, AppError> {
    if !settings.enabled {
        return Err(refusal("Activez Gitflow dans les réglages du dépôt."));
    }
    let kind = BranchKind::from_branch(source)
        .ok_or_else(|| refusal("Choisissez une branche feature/, release/ ou hotfix/."))?;
    if source == settings.production || source == settings.integration {
        return Err(refusal(
            "La branche source doit être distincte des branches cibles.",
        ));
    }
    let source_sha = tip(runner, worktree, source)?;
    let targets: Vec<&str> = match kind {
        BranchKind::Feature => vec![&settings.integration],
        BranchKind::Release | BranchKind::Hotfix => {
            vec![&settings.production, &settings.integration]
        }
    };
    let tag = if kind == BranchKind::Feature {
        None
    } else {
        let tag = tag
            .map(str::trim)
            .filter(|tag| !tag.is_empty())
            .ok_or_else(|| refusal("Renseignez le tag de version avant de terminer."))?;
        refs_admin::validate_tag_name(runner, worktree, tag)?;
        if oid(runner, worktree, &format!("refs/tags/{tag}"))?.is_some() {
            return Err(refusal(format!("Le tag {tag} existe déjà.")));
        }
        Some(tag.to_owned())
    };
    let steps = targets
        .into_iter()
        .map(|branch| {
            Ok(MergeStep {
                branch: branch.to_owned(),
                before: tip(runner, worktree, branch)?,
                after: None,
            })
        })
        .collect::<Result<_, AppError>>()?;
    Ok(FinishPlan {
        source: source.to_owned(),
        source_sha,
        steps,
        tag,
    })
}

fn resume(
    runner: &GitRunner,
    worktree: &Path,
    store: &Store,
    key: &str,
    view: &mut GitflowView,
) -> Result<(), AppError> {
    let Some(mut job) = view.job.clone() else {
        return Err(refusal("Aucun plan Gitflow à reprendre."));
    };
    if job.done {
        return Ok(());
    }
    if tip(runner, worktree, &job.plan.source)? != job.plan.source_sha {
        return Err(refusal("La branche source a changé depuis l’aperçu."));
    }
    for position in 0..job.plan.steps.len() {
        let step = &job.plan.steps[position];
        if step.after.is_some() {
            continue;
        }
        let current = tip(runner, worktree, &step.branch)?;
        let discovery = beebranch_git::discover::discover(runner, worktree)?;
        let detected = beebranch_git::state::detect(runner, &discovery, Some(0))?;
        if detected.state.operation == Some(InProgressOperation::Merge)
            && job.in_flight == Some(position)
            && detected.status.branch.head.as_deref() == Some(step.branch.as_str())
            && oid(runner, worktree, "MERGE_HEAD")?.as_deref() == Some(job.plan.source_sha.as_str())
        {
            // The native conflict editor owns the merge from here. Resuming
            // after it completes observes the new tip instead of merging twice.
            return Ok(());
        }
        clean(runner, worktree)?;
        let merged = current != step.before
            && job.in_flight == Some(position)
            && ancestor(runner, worktree, &step.before, &current)?
            && ancestor(runner, worktree, &job.plan.source_sha, &current)?;
        if !merged {
            if current != step.before {
                return Err(refusal(format!(
                    "La branche {} a changé depuis l’aperçu.",
                    step.branch
                )));
            }
            branches::checkout(runner, worktree, Some(&step.branch), None)?;
            if tip(runner, worktree, &step.branch)? != step.before {
                return Err(refusal(format!(
                    "La branche {} a changé pendant le checkout.",
                    step.branch
                )));
            }
            // Persist first, so a crash after Git commits is recoverable by
            // checking ancestry against the reviewed tips.
            job.in_flight = Some(position);
            view.job = Some(job.clone());
            save(store, key, view)?;
            let result = history::merge(
                runner,
                worktree,
                &job.plan.source_sha,
                MergeFastForward::Never,
            )?;
            if result.conflicted {
                return Ok(());
            }
        }
        let after = tip(runner, worktree, &job.plan.steps[position].branch)?;
        job.plan.steps[position].after = Some(after);
        job.in_flight = None;
        view.job = Some(job.clone());
        save(store, key, view)?;
    }
    if let Some(tag) = &job.plan.tag {
        let production = job
            .plan
            .steps
            .first()
            .and_then(|step| step.after.as_deref())
            .ok_or_else(|| refusal("Le commit de production est introuvable."))?;
        match oid(runner, worktree, &format!("refs/tags/{tag}^{{commit}}"))? {
            Some(existing) if existing == production => (),
            Some(_) => return Err(refusal(format!("Le tag {tag} cible déjà un autre commit."))),
            None => {
                refs_admin::create_tag(runner, worktree, tag, None, Some(production), false)?;
            }
        }
    }
    job.done = true;
    view.job = Some(job);
    save(store, key, view)
}

#[tauri::command]
pub async fn gitflow_view(
    state: State<'_, AppState>,
    repo_id: String,
) -> Result<GitflowView, AppError> {
    let session = state.session(&repo_id)?;
    read(&state.store, &key(&session))
}

#[tauri::command]
pub async fn gitflow_preview(
    state: State<'_, AppState>,
    repo_id: String,
    source: String,
    tag: Option<String>,
) -> Result<FinishPlan, AppError> {
    let session = state.session(&repo_id)?;
    let settings = read(&state.store, &key(&session))?.settings;
    tauri::async_runtime::spawn_blocking(move || {
        plan(
            session.runner(),
            session.worktree(),
            &settings,
            &source,
            tag.as_deref(),
        )
    })
    .await
    .map_err(join_error)?
}

#[tauri::command]
pub async fn gitflow_run(
    state: State<'_, AppState>,
    repo_id: String,
    action: GitflowAction,
) -> Result<MutationResult<GitflowView>, AppError> {
    let session = state.session(&repo_id)?;
    let store = state.store.clone();
    let key = key(&session);
    run_mutation(store.clone(), session, move |runner, discovery| {
        let _lock = WRITER
            .lock()
            .map_err(|_| AppError::internal("verrou Gitflow empoisonné"))?;
        let worktree = discovery.worktree()?;
        let mut view = read(&store, &key)?;
        if view
            .job
            .as_ref()
            .is_some_and(|job| !job.done && job.owner != repo_id)
        {
            return Err(refusal("Reprenez ce plan dans son worktree d’origine."));
        }
        match action {
            GitflowAction::Configure {
                enabled,
                production,
                integration,
            } => {
                if view.job.as_ref().is_some_and(|job| !job.done) {
                    return Err(refusal(
                        "Terminez ou fermez le plan en cours avant de changer les branches cibles.",
                    ));
                }
                if enabled {
                    if production == integration {
                        return Err(refusal("Choisissez deux branches cibles distinctes."));
                    }
                    tip(runner, worktree, &production)?;
                    tip(runner, worktree, &integration)?;
                }
                view.settings = Settings {
                    enabled,
                    production,
                    integration,
                };
                save(&store, &key, &view)?;
            }
            GitflowAction::Start { category, name } => {
                if !view.settings.enabled || view.job.as_ref().is_some_and(|job| !job.done) {
                    return Err(refusal("Activez Gitflow et terminez le plan en cours."));
                }
                clean(runner, worktree)?;
                let branch = format!("{}{}", category.prefix(), name.trim());
                let base = if category == BranchKind::Hotfix {
                    &view.settings.production
                } else {
                    &view.settings.integration
                };
                let base = tip(runner, worktree, base)?;
                branches::create(runner, worktree, &branch, Some(&base), true)?;
            }
            GitflowAction::Finish { plan: reviewed } => {
                if view.job.as_ref().is_some_and(|job| !job.done) {
                    return Err(refusal("Un plan Gitflow est déjà en cours."));
                }
                clean(runner, worktree)?;
                let fresh = plan(
                    runner,
                    worktree,
                    &view.settings,
                    &reviewed.source,
                    reviewed.tag.as_deref(),
                )?;
                if fresh != reviewed {
                    return Err(refusal("Les branches ont changé depuis l’aperçu."));
                }
                view.job = Some(Job {
                    owner: repo_id,
                    plan: reviewed,
                    in_flight: None,
                    done: false,
                    source_deleted: false,
                });
                save(&store, &key, &view)?;
                resume(runner, worktree, &store, &key, &mut view)?;
            }
            GitflowAction::Resume => resume(runner, worktree, &store, &key, &mut view)?,
            GitflowAction::ClosePlan => {
                history::ensure_idle(runner, worktree)?;
                view.job = None;
                save(&store, &key, &view)?;
            }
            GitflowAction::DeleteSource => {
                let job = view.job.as_mut().filter(|job| job.done).ok_or_else(|| {
                    refusal("Terminez le plan avant de supprimer la branche source.")
                })?;
                let source = &job.plan.source;
                if tip(runner, worktree, source)? != job.plan.source_sha {
                    return Err(refusal("La branche source a changé depuis le plan."));
                }
                for step in &job.plan.steps {
                    let target = tip(runner, worktree, &step.branch)?;
                    if !ancestor(runner, worktree, &job.plan.source_sha, &target)? {
                        return Err(refusal(format!(
                            "La branche {} ne contient plus la fusion.",
                            step.branch
                        )));
                    }
                }
                branches::delete(runner, worktree, source, false)?;
                job.source_deleted = true;
                save(&store, &key, &view)?;
            }
        }
        Ok((view, InvalidationArea::ALL.to_vec()))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use beebranch_git::StdinMode;

    fn run(runner: &GitRunner, dir: &Path, command: GitSubcommand, args: &[&str]) {
        runner
            .run(&CommandSpec::new(command, dir).args(args.iter().copied()))
            .unwrap()
            .ensure_success()
            .unwrap();
    }

    fn commit(runner: &GitRunner, dir: &Path, content: &str) {
        std::fs::write(dir.join("story.txt"), content).unwrap();
        run(runner, dir, GitSubcommand::Add, &["story.txt"]);
        runner
            .run(
                &CommandSpec::new(GitSubcommand::Commit, dir)
                    .args(["-F", "-"])
                    .stdin(StdinMode::Bytes(b"story\n".to_vec())),
            )
            .unwrap()
            .ensure_success()
            .unwrap();
    }

    #[test]
    fn release_resumes_after_conflict_and_reuses_the_production_merge() {
        let directory = tempfile::tempdir().unwrap();
        let data = tempfile::tempdir().unwrap();
        let worktree = directory.path();
        let runner = GitRunner::detect().unwrap();
        run(
            &runner,
            worktree,
            GitSubcommand::Init,
            &["--initial-branch=main"],
        );
        run(
            &runner,
            worktree,
            GitSubcommand::Config,
            &["user.name", "Bee"],
        );
        run(
            &runner,
            worktree,
            GitSubcommand::Config,
            &["user.email", "bee@example.test"],
        );
        commit(&runner, worktree, "base\n");
        let base = tip(&runner, worktree, "main").unwrap();
        branches::create(&runner, worktree, "develop", Some(&base), true).unwrap();
        commit(&runner, worktree, "integration\n");
        branches::create(&runner, worktree, "release/1.0", Some(&base), true).unwrap();
        commit(&runner, worktree, "release\n");

        let path = data.path().join("gitflow.sqlite3");
        let store = Store::open(&path).unwrap();
        let settings = Settings {
            enabled: true,
            production: "main".into(),
            integration: "develop".into(),
        };
        let plan = plan(&runner, worktree, &settings, "release/1.0", Some("v1.0")).unwrap();
        let mut view = GitflowView {
            settings,
            job: Some(Job {
                owner: "repo".into(),
                plan,
                in_flight: None,
                done: false,
                source_deleted: false,
            }),
        };
        save(&store, "repo", &view).unwrap();
        resume(&runner, worktree, &store, "repo", &mut view).unwrap();
        let paused = view.job.unwrap();
        let production = paused.plan.steps[0].after.clone().unwrap();
        assert_eq!(paused.in_flight, Some(1));
        assert!(oid(&runner, worktree, "refs/tags/v1.0").unwrap().is_none());
        drop(store);

        let store = Store::open(&path).unwrap();
        let mut view = read(&store, "repo").unwrap();
        assert_eq!(view.job.as_ref().unwrap().in_flight, Some(1));
        std::fs::write(worktree.join("story.txt"), "resolved\n").unwrap();
        run(&runner, worktree, GitSubcommand::Add, &["story.txt"]);
        history::continue_operation(&runner, worktree).unwrap();
        let integration = tip(&runner, worktree, "develop").unwrap();
        resume(&runner, worktree, &store, "repo", &mut view).unwrap();
        let done = view.job.as_ref().unwrap();
        assert!(done.done);
        assert_eq!(
            done.plan.steps[1].after.as_deref(),
            Some(integration.as_str())
        );
        assert_eq!(tip(&runner, worktree, "main").unwrap(), production);
        assert_eq!(
            oid(&runner, worktree, "refs/tags/v1.0").unwrap().unwrap(),
            production
        );
        assert!(tip(&runner, worktree, "release/1.0").is_ok());
    }
}
