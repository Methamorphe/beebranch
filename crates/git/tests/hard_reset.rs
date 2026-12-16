mod common;

use beebranch_git::hard_reset;
use beebranch_git::undo::{self, RestoreMode, ReversibleAction};
use beebranch_git::GitSubcommand;

use common::Fixture;

#[test]
fn reset_saves_both_versions_of_a_file_and_restores_them_after_reopening() {
    let fixture = Fixture::new();
    let target = fixture.commit("file", "base\n", "base");
    fixture.commit("file", "committed\n", "second");
    fixture.write("file", "staged\n");
    fixture.run(GitSubcommand::Add, &["file"], &[]);
    fixture.write("file", "unstaged\n");
    fixture.write("notes", "untracked\n");

    let git = fixture.runner();
    let discovery = fixture.discover();
    let before = undo::capture(git, &discovery, &[], &[]).expect("before");
    let preview = hard_reset::preview(git, &discovery, &target).expect("preview");
    assert_eq!(preview.staged, ["file"]);
    assert_eq!(preview.unstaged, ["file"]);
    assert!(preview.collisions.is_empty());
    let result =
        hard_reset::apply(git, &discovery, &target, &preview.token, "test").expect("reset");
    let stash = result.stash.expect("snapshot");
    assert_eq!(fixture.rev_parse(&["HEAD"]), target);
    assert_eq!(fixture.rev_parse(&[&result.recovery_ref]), stash);
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("notes")).unwrap(),
        "untracked\n"
    );
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("file")).unwrap(),
        "base\n"
    );

    let action = ReversibleAction::Sequence {
        actions: vec![
            undo::restore_to(&before, RestoreMode::Hard),
            ReversibleAction::ApplyStash {
                selector: result.recovery_ref,
                expected_sha: stash,
                drop: false,
                expected_status_hash: None,
            },
        ],
    };
    let encoded = serde_json::to_string(&action).unwrap();
    let action = serde_json::from_str(&encoded).unwrap();
    let reopened = fixture.discover();
    undo::apply(git, &reopened, &action, &mut |_| Ok(())).expect("recover");
    let restored = undo::capture(git, &reopened, &[], &[]).expect("after");
    assert_eq!(before, restored);
}

#[test]
fn reset_lists_an_ignored_file_under_an_incoming_file_and_refuses_to_delete_it() {
    let fixture = Fixture::new();
    let target = fixture.commit("build", "tracked file\n", "base");
    fixture.run(GitSubcommand::Rm, &["build"], &[]);
    fixture.write(".gitignore", "build/\n");
    fixture.run(GitSubcommand::Add, &[".gitignore"], &[]);
    let current = fixture.commit_staged("delete build");
    fixture.write("build/output", "local data\n");

    let git = fixture.runner();
    let discovery = fixture.discover();
    let preview = hard_reset::preview(git, &discovery, &target).unwrap();
    assert_eq!(preview.collisions, ["build/output"]);
    let error = hard_reset::apply(git, &discovery, &target, &preview.token, "test")
        .err()
        .unwrap();
    assert_eq!(error.code, "history.hard_reset_blocked");
    assert_eq!(fixture.rev_parse(&["HEAD"]), current);
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("build/output")).unwrap(),
        "local data\n"
    );
}

#[test]
fn reset_refuses_new_content_under_the_same_status() {
    let fixture = Fixture::new();
    let target = fixture.commit("file", "base\n", "base");
    fixture.write("file", "first edit\n");
    let discovery = fixture.discover();
    let git = fixture.runner();
    let preview = hard_reset::preview(git, &discovery, &target).unwrap();
    fixture.write("file", "later edit\n");
    let error = hard_reset::apply(git, &discovery, &target, &preview.token, "test")
        .err()
        .unwrap();
    assert_eq!(error.code, "history.preview_outdated");
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("file")).unwrap(),
        "later edit\n"
    );
}

#[test]
fn reset_only_moves_the_checked_out_branch_of_the_linked_worktree() {
    let fixture = Fixture::new();
    let target = fixture.commit("file", "base\n", "base");
    let main = fixture.commit("file", "current\n", "second");
    let parent = tempfile::tempdir().unwrap();
    let worktree = parent.path().join("linked");
    fixture.run(
        GitSubcommand::Worktree,
        &["add", "-b", "linked", worktree.to_str().unwrap(), "HEAD"],
        &[],
    );

    let git = fixture.runner();
    let discovery = beebranch_git::discover::discover(git, &worktree).unwrap();
    let preview = hard_reset::preview(git, &discovery, &target).unwrap();
    assert_eq!(preview.branch, "linked");
    let result = hard_reset::apply(git, &discovery, &target, &preview.token, "test").unwrap();
    assert!(result.stash.is_none());
    assert_eq!(fixture.rev_parse(&["linked"]), target);
    assert_eq!(fixture.rev_parse(&["main"]), main);
    assert_eq!(fixture.rev_parse(&[&result.recovery_ref]), main);
    assert_eq!(
        std::fs::read_to_string(worktree.join("file")).unwrap(),
        "base\n"
    );
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("file")).unwrap(),
        "current\n"
    );
}

#[test]
fn reset_is_blocked_while_a_merge_is_in_progress() {
    let fixture = Fixture::new();
    let target = fixture.commit("file", "base\n", "base");
    fixture.branch("feature");
    fixture.commit("file", "main\n", "main change");
    fixture.switch("feature");
    fixture.commit("file", "feature\n", "feature change");
    fixture.switch("main");
    fixture.run_failure(GitSubcommand::Merge, &["--no-edit", "feature"]);

    let error = hard_reset::preview(fixture.runner(), &fixture.discover(), &target).unwrap_err();
    assert_eq!(error.code, "operation.in_progress");
}
