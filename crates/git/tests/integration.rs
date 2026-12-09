mod common;

use beebranch_git::history::{self, MergeFastForward};
use beebranch_git::integration::{self, IntegrationMode};
use beebranch_git::{worktree, CommandSpec, GitSubcommand};
use common::Fixture;

fn current_branch(fixture: &Fixture) -> String {
    let outcome = fixture
        .runner()
        .run(
            &CommandSpec::new(GitSubcommand::RevParse, fixture.path())
                .arg("--abbrev-ref")
                .arg("HEAD"),
        )
        .expect("branch");
    outcome.stdout.text_lossy().trim().to_owned()
}

#[test]
fn merge_preview_and_start_are_consistent() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    fixture.commit("b.txt", "feature\n", "feature");
    fixture.switch(&main);

    let preview = integration::preview(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Merge,
    )
    .expect("preview");
    assert!(preview.applicable);
    assert_eq!(preview.ahead, 1);
    assert_eq!(preview.behind, 0);
    assert!(preview.fast_forward);
    assert!(!preview.requires_checkout);

    let result = integration::start(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Merge,
        MergeFastForward::Auto,
    )
    .expect("merge");
    assert!(!result.outcome.conflicted);
    assert!(fixture.path().join("b.txt").exists());
    assert_eq!(current_branch(&fixture), main);
    assert_eq!(
        fixture.rev_parse(&["--verify", "HEAD"]),
        fixture.rev_parse(&["--verify", "feature"]),
        "without --no-ff the target fast-forwards and no merge commit exists"
    );
}

#[test]
fn never_merge_creates_a_merge_commit_even_when_fast_forward_is_possible() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    let feature = fixture.commit("b.txt", "feature\n", "feature");
    fixture.switch(&main);

    let preview = integration::preview(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Merge,
    )
    .expect("preview");
    assert!(preview.fast_forward);

    let result = integration::start(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Merge,
        MergeFastForward::Never,
    )
    .expect("merge");
    assert!(!result.outcome.conflicted);
    assert_eq!(current_branch(&fixture), main);
    assert_eq!(
        fixture.rev_parse(&["--verify", "HEAD^2"]),
        feature,
        "HEAD is a merge commit whose second parent is the source branch"
    );
}

#[test]
fn fast_forward_is_explicit_and_ignores_a_merge_ff_false_configuration() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    fixture.config(&["merge.ff", "false"]);
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    let feature = fixture.commit("b.txt", "feature\n", "feature");
    fixture.switch(&main);

    integration::start(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Merge,
        MergeFastForward::Auto,
    )
    .expect("merge");
    assert_eq!(
        fixture.rev_parse(&["--verify", "HEAD"]),
        feature,
        "an explicit --ff fast-forwards even when merge.ff=false is configured"
    );
}

#[test]
fn ff_only_fast_forwards_when_possible() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    let feature = fixture.commit("b.txt", "feature\n", "feature");
    fixture.switch(&main);

    let result = integration::start(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Merge,
        MergeFastForward::Only,
    )
    .expect("fast-forward");
    assert!(!result.outcome.conflicted);
    assert_eq!(fixture.rev_parse(&["--verify", "HEAD"]), feature);
    fixture.run_failure(GitSubcommand::RevParse, &["--verify", "HEAD^2"]);
}

#[test]
fn merge_preview_when_target_is_ahead_source_has_nothing_to_integrate() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    let develop = current_branch(&fixture);
    fixture.switch_new("release/test");
    fixture.commit("b.txt", "release\n", "release");
    fixture.switch(&develop);

    let preview = integration::preview(
        fixture.runner(),
        fixture.path(),
        &develop,
        "release/test",
        IntegrationMode::Merge,
    )
    .expect("preview");
    assert!(preview.applicable);
    assert_eq!(preview.ahead, 0, "source adds no commits to target");
    assert_eq!(preview.behind, 1, "target has commits source lacks");
    assert!(
        !preview.fast_forward,
        "fast-forward merge of source into target is impossible"
    );
}

#[test]
fn ff_only_refuses_a_diverged_target_without_mutating_the_repository() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    fixture.commit("b.txt", "feature\n", "feature");
    fixture.switch(&main);
    fixture.commit("c.txt", "main\n", "main");
    let diverged = fixture.rev_parse(&["--verify", "HEAD"]);

    let preview = integration::preview(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Merge,
    )
    .expect("preview");
    assert_eq!(preview.behind, 1);
    assert!(
        !preview.fast_forward,
        "the target has a commit the source lacks"
    );

    let error = integration::start(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Merge,
        MergeFastForward::Only,
    )
    .expect_err("fast-forward must be refused");
    assert_eq!(error.code, "git.merge_not_fast_forward", "{error:?}");
    assert!(
        error
            .remediation
            .as_deref()
            .is_some_and(|text| text.contains("commit de fusion")),
        "{error:?}"
    );
    assert_eq!(current_branch(&fixture), main);
    assert_eq!(fixture.rev_parse(&["--verify", "HEAD"]), diverged);
    assert!(
        !fixture.path().join("b.txt").exists(),
        "the refused merge left the worktree untouched"
    );
}

#[test]
fn merge_conflict_keeps_a_typed_abort_path() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    fixture.commit("a.txt", "feature\n", "feature");
    fixture.switch(&main);
    fixture.commit("a.txt", "main\n", "main");

    let result = integration::start(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Merge,
        MergeFastForward::Auto,
    )
    .expect("conflicted merge is an outcome");
    assert!(result.outcome.conflicted);
    assert!(result.outcome.state.operation.is_some());
    assert_eq!(current_branch(&fixture), main);

    history::abort_operation(fixture.runner(), fixture.path()).expect("abort");
    let state = fixture.detect();
    assert!(state.operation.is_none());
    assert!(state.conflicts.is_empty());
}

#[test]
fn rebase_drop_moves_source_onto_target_without_moving_target() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    fixture.commit("b.txt", "feature\n", "feature");
    fixture.switch(&main);
    fixture.commit("c.txt", "main\n", "main");
    let before = fixture.rev_parse(&["--verify", "HEAD"]);

    let preview = integration::preview(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Rebase,
    )
    .expect("preview");
    assert!(preview.applicable);
    assert_eq!(preview.ahead, 1);
    assert_eq!(preview.behind, 1);
    assert!(preview.requires_checkout);

    let result = integration::start(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Rebase,
        MergeFastForward::Auto,
    )
    .expect("rebase");
    assert!(!result.outcome.conflicted);
    assert_eq!(current_branch(&fixture), "feature");
    assert_eq!(fixture.rev_parse(&["--verify", &main]), before);
    assert_eq!(fixture.rev_parse(&["HEAD^"]), before);
    assert_ne!(fixture.rev_parse(&["HEAD"]), before);
    assert!(fixture.path().join("b.txt").exists());
    assert!(fixture.path().join("c.txt").exists());
}

#[test]
fn reviewed_rebase_refuses_a_moved_base_without_checking_out_the_source() {
    let fixture = Fixture::new();
    fixture.commit("base.txt", "base\n", "base");
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    fixture.commit("feature.txt", "feature\n", "feature");
    fixture.switch(&main);
    let runner = fixture.runner();
    let preview = integration::preview(
        runner,
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Rebase,
    )
    .unwrap();
    fixture.commit("main.txt", "new base\n", "move base");
    let error = integration::start_reviewed(
        runner,
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Rebase,
        MergeFastForward::Auto,
        Some((&preview.source_sha, &preview.target_sha)),
    )
    .unwrap_err();
    assert_eq!(error.code, "history.preview_outdated");
    assert_eq!(current_branch(&fixture), main);
    assert_eq!(fixture.rev_parse(&["feature"]), preview.source_sha);
}

#[test]
fn rebase_drop_preserves_base_when_feature_is_already_ahead() {
    for start_on_source in [false, true] {
        let fixture = Fixture::new();
        fixture.commit("base.txt", "base\n", "base");
        let main = current_branch(&fixture);
        let base = fixture.rev_parse(&["HEAD"]);
        fixture.switch_new("feature");
        fixture.commit("feature.txt", "feature\n", "feature");
        let feature = fixture.rev_parse(&["HEAD"]);
        if !start_on_source {
            fixture.switch(&main);
        }
        let result = integration::start(
            fixture.runner(),
            fixture.path(),
            "feature",
            &main,
            IntegrationMode::Rebase,
            MergeFastForward::Auto,
        )
        .expect("rebase");
        assert_eq!(result.preview.requires_checkout, !start_on_source);
        assert_eq!(current_branch(&fixture), "feature");
        assert_eq!(fixture.rev_parse(&[&main]), base);
        assert_eq!(fixture.rev_parse(&["feature"]), feature);
    }
}

#[test]
fn rebase_checks_source_worktree_ownership_instead_of_base() {
    for source_elsewhere in [false, true] {
        let fixture = Fixture::new();
        fixture.commit("base.txt", "base\n", "base");
        let main = current_branch(&fixture);
        fixture.switch_new("feature");
        fixture.switch_new("other");
        let path = fixture.path().join("other-worktree");
        let branch = if source_elsewhere { "feature" } else { &main };
        worktree::add(
            fixture.runner(),
            fixture.path(),
            &path.display().to_string(),
            branch,
            None,
            false,
        )
        .expect("worktree");
        let preview = integration::preview(
            fixture.runner(),
            fixture.path(),
            "feature",
            &main,
            IntegrationMode::Rebase,
        )
        .expect("preview");
        assert_eq!(preview.applicable, !source_elsewhere);
        assert_eq!(preview.checked_out_elsewhere.is_some(), source_elsewhere);
    }
}

#[test]
fn preview_allows_a_dirty_merge_but_not_a_dirty_rebase() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    fixture.switch(&main);

    let same = integration::preview(
        fixture.runner(),
        fixture.path(),
        &main,
        &main,
        IntegrationMode::Merge,
    )
    .expect("same");
    assert!(!same.applicable);

    fixture.write("a.txt", "dirty\n");
    let dirty = integration::preview(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Merge,
    )
    .expect("dirty");
    assert!(dirty.applicable);
    assert!(dirty.worktree_dirty);
    assert!(dirty.stash_required);
    let rebase = integration::preview(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Rebase,
    )
    .expect("dirty rebase");
    assert!(!rebase.applicable);
    fixture.write("a.txt", "base\n");

    let target = fixture.path().join("wt-feature");
    worktree::add(
        fixture.runner(),
        fixture.path(),
        &target.display().to_string(),
        "feature",
        None,
        false,
    )
    .expect("worktree");
    let extracted = integration::preview(
        fixture.runner(),
        fixture.path(),
        "feature",
        "feature",
        IntegrationMode::Merge,
    )
    .expect("extracted");
    assert!(!extracted.applicable);
}

#[test]
fn merge_with_dirty_worktree_stashes_then_restores_tracked_changes() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    fixture.commit("notes.txt", "note\n", "note");
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    fixture.commit("b.txt", "feature\n", "feature");
    fixture.switch(&main);

    fixture.write("notes.txt", "note changed\n");
    fixture.write("a.txt", "staged change\n");
    fixture.run(GitSubcommand::Add, &["a.txt"], &[]);
    let before = fixture.detect();
    assert_eq!(before.worktree.staged, 1);
    assert_eq!(before.worktree.unstaged, 1);

    let result = integration::start(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Merge,
        MergeFastForward::Auto,
    )
    .expect("merge");
    assert!(!result.outcome.conflicted);
    assert!(result.outcome.state.operation.is_none());
    let stash = result.auto_stash.expect("auto stash");
    assert!(stash.popped);
    assert!(stash.conflicts.is_empty());
    assert!(
        beebranch_git::stash::list(fixture.runner(), fixture.path())
            .expect("stash list")
            .is_empty(),
        "the automatic stash is popped"
    );
    assert_eq!(current_branch(&fixture), main);
    assert!(fixture.path().join("b.txt").exists());
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("a.txt")).expect("a.txt"),
        "staged change\n"
    );
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("notes.txt")).expect("notes.txt"),
        "note changed\n"
    );
    let after = fixture.detect();
    assert_eq!(after.worktree.staged, 1);
    assert_eq!(after.worktree.unstaged, 1);
}

#[test]
fn merge_requiring_checkout_restores_the_stash_on_the_target() {
    let fixture = Fixture::new();
    fixture.commit("shared.txt", "base\n", "base");
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    fixture.switch_new("other");
    fixture.commit("other.txt", "other\n", "other");
    fixture.switch("feature");
    fixture.write("shared.txt", "local work\n");

    let result = integration::start(
        fixture.runner(),
        fixture.path(),
        "other",
        &main,
        IntegrationMode::Merge,
        MergeFastForward::Auto,
    )
    .expect("merge");
    assert!(result.checked_out_target);
    assert!(!result.outcome.conflicted);
    assert!(result.auto_stash.expect("auto stash").popped);
    assert_eq!(current_branch(&fixture), main);
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("shared.txt")).expect("shared.txt"),
        "local work\n"
    );
    assert!(fixture.path().join("other.txt").exists());
}

#[test]
fn conflicting_merge_keeps_the_auto_stash_until_abort() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    fixture.commit("notes.txt", "note\n", "note");
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    fixture.commit("a.txt", "feature\n", "feature");
    fixture.switch(&main);
    fixture.commit("a.txt", "main\n", "main");
    fixture.write("notes.txt", "local work\n");

    let result = integration::start(
        fixture.runner(),
        fixture.path(),
        "feature",
        &main,
        IntegrationMode::Merge,
        MergeFastForward::Auto,
    )
    .expect("conflicted merge is an outcome");
    assert!(result.outcome.conflicted);
    let stash = result.auto_stash.expect("auto stash");
    assert!(!stash.popped);
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("notes.txt")).expect("notes.txt"),
        "note\n",
        "local changes wait in the stash during the conflict"
    );
    let entries = beebranch_git::stash::list(fixture.runner(), fixture.path()).expect("stash list");
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].sha, stash.sha);

    history::abort_operation(fixture.runner(), fixture.path()).expect("abort");
    beebranch_git::stash::pop(fixture.runner(), fixture.path(), &stash.selector).expect("pop");
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("notes.txt")).expect("notes.txt"),
        "local work\n"
    );
}

/// `upstream/main` is a remote-tracking ref, not a second local branch.
fn publish_remote_main(fixture: &Fixture, sha: &str) {
    fixture.run(
        GitSubcommand::UpdateRef,
        &["refs/remotes/upstream/main", sha],
        &[],
    );
}

#[test]
fn merge_of_a_remote_tracking_ref_stays_on_the_local_branch() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    fixture.commit("b.txt", "feature\n", "feature");
    fixture.switch(&main);
    let main_sha = fixture.commit("c.txt", "main\n", "main");
    publish_remote_main(&fixture, &main_sha);
    fixture.switch("feature");

    let preview = integration::preview(
        fixture.runner(),
        fixture.path(),
        "refs/remotes/upstream/main",
        "feature",
        IntegrationMode::Merge,
    )
    .expect("preview");
    assert!(preview.applicable, "{:?}", preview.blocked_reason);
    assert_eq!(preview.source, "refs/remotes/upstream/main");
    assert!(!preview.requires_checkout);

    integration::start(
        fixture.runner(),
        fixture.path(),
        "refs/remotes/upstream/main",
        "feature",
        IntegrationMode::Merge,
        MergeFastForward::Never,
    )
    .expect("merge");
    assert_eq!(current_branch(&fixture), "feature");
    assert!(fixture.path().join("c.txt").exists());
    assert!(fixture.path().join("b.txt").exists());
}

#[test]
fn rebase_onto_a_remote_tracking_ref_rewrites_the_local_branch() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    let main = current_branch(&fixture);
    fixture.switch_new("feature");
    fixture.commit("b.txt", "feature\n", "feature");
    fixture.switch(&main);
    let main_sha = fixture.commit("c.txt", "main\n", "main");
    publish_remote_main(&fixture, &main_sha);
    fixture.switch("feature");

    let preview = integration::preview(
        fixture.runner(),
        fixture.path(),
        "feature",
        "upstream/main",
        IntegrationMode::Rebase,
    )
    .expect("preview");
    assert!(preview.applicable, "{:?}", preview.blocked_reason);
    assert_eq!(preview.target, "refs/remotes/upstream/main");

    integration::start(
        fixture.runner(),
        fixture.path(),
        "feature",
        "upstream/main",
        IntegrationMode::Rebase,
        MergeFastForward::Auto,
    )
    .expect("rebase");
    assert_eq!(current_branch(&fixture), "feature");
    assert!(fixture.path().join("c.txt").exists());
    assert!(fixture.path().join("b.txt").exists());
}

#[test]
fn merging_into_a_remote_tracking_ref_is_refused() {
    let fixture = Fixture::new();
    fixture.commit("a.txt", "base\n", "base");
    let main_sha = fixture.rev_parse(&["--verify", "HEAD"]);
    publish_remote_main(&fixture, &main_sha);
    fixture.switch_new("feature");
    fixture.commit("b.txt", "feature\n", "feature");

    let preview = integration::preview(
        fixture.runner(),
        fixture.path(),
        "feature",
        "refs/remotes/upstream/main",
        IntegrationMode::Merge,
    )
    .expect("preview");
    assert!(!preview.applicable);
    assert!(
        preview
            .blocked_reason
            .as_deref()
            .unwrap_or("")
            .contains("branche distante"),
        "{:?}",
        preview.blocked_reason
    );
    let error = integration::start(
        fixture.runner(),
        fixture.path(),
        "feature",
        "refs/remotes/upstream/main",
        IntegrationMode::Merge,
        MergeFastForward::Never,
    )
    .expect_err("remote target");
    assert_eq!(error.code, "branch.integration_blocked");
    assert_eq!(current_branch(&fixture), "feature");
}
