mod common;

use std::path::Path;

use beebranch_core::PageRequest;
use beebranch_git::branches;
use beebranch_git::commit::{self, CommitOptions};
use beebranch_git::diff::{read_diff, DiffLimits, DiffTarget};
use beebranch_git::history::{self, MergeFastForward};
#[cfg(unix)]
use beebranch_git::hooks::{self, HookPoint};
use beebranch_git::index::{self, Fingerprint, HunkSelection, PathSelection};
use beebranch_git::search::{self, SearchMode, SearchQuery};
use beebranch_git::stash;
use beebranch_git::sync::{self, PullStrategy, PushRequest, SyncKind};
use beebranch_git::{CommandSpec, GitSubcommand};

use common::{dirty_fixture, Fixture};

fn diff(repo: &Path, target: DiffTarget) -> beebranch_git::diff::DiffReport {
    let runner = beebranch_git::GitRunner::detect().expect("git");
    read_diff(&runner, repo, &target, &[], DiffLimits::default()).expect("diff")
}

fn file_content(fixture: &Fixture, spec: &str) -> String {
    let outcome = fixture
        .runner()
        .run(
            &CommandSpec::new(GitSubcommand::Show, fixture.path())
                .arg(spec)
                .capture_limits(beebranch_git::CaptureLimits {
                    stdout: 1024 * 1024,
                    stderr: 1024,
                }),
        )
        .expect("show");
    assert!(outcome.success(), "show {spec}");
    String::from_utf8_lossy(outcome.stdout.bytes()).into_owned()
}

#[test]
fn stages_a_single_line_and_leaves_the_rest_unstaged() {
    let fixture = dirty_fixture();
    fixture.commit("lines.txt", "one\ntwo\nthree\n", "lines");
    fixture.write("lines.txt", "one\nTWO\nthree\nfour\n");

    let working = diff(fixture.path(), DiffTarget::WorkingTree);
    let file = &working.files[0];
    let hunk = &file.hunks[0];
    let added = hunk
        .lines
        .iter()
        .position(|line| {
            line.kind == beebranch_git::diff::DiffLineKind::Added && line.content == "TWO"
        })
        .expect("TWO line");

    let selection = PathSelection {
        path: "lines.txt".into(),
        hunks: vec![HunkSelection {
            hunk: 0,
            lines: Some(vec![added]),
        }],
    };
    index::stage(fixture.runner(), fixture.path(), &[selection]).expect("stage line");

    let staged = diff(fixture.path(), DiffTarget::Index);
    let text: String = staged.files[0]
        .hunks
        .iter()
        .flat_map(|hunk| &hunk.lines)
        .filter(|line| line.kind == beebranch_git::diff::DiffLineKind::Added)
        .map(|line| line.content.clone())
        .collect::<Vec<_>>()
        .join("\n");
    assert_eq!(text, "TWO");
    assert_eq!(
        file_content(&fixture, ":lines.txt"),
        "one\ntwo\nTWO\nthree\n"
    );

    let unstaged = diff(fixture.path(), DiffTarget::WorkingTree);
    let added_unstaged: Vec<&str> = unstaged.files[0]
        .hunks
        .iter()
        .flat_map(|hunk| &hunk.lines)
        .filter(|line| line.kind == beebranch_git::diff::DiffLineKind::Added)
        .map(|line| line.content.as_str())
        .collect();
    assert_eq!(added_unstaged, vec!["four"]);
}

#[test]
fn stages_and_unstages_a_whole_hunk() {
    let fixture = dirty_fixture();
    let base: String = (1..=30).map(|index| format!("line {index}\n")).collect();
    fixture.commit("large.txt", &base, "large");
    let modified = base
        .replace("line 2\n", "line two\n")
        .replace("line 25\n", "line twenty-five\n");
    fixture.write("large.txt", &modified);

    let working = diff(fixture.path(), DiffTarget::WorkingTree);
    assert_eq!(working.files[0].hunks.len(), 2);
    let selection = PathSelection {
        path: "large.txt".into(),
        hunks: vec![HunkSelection {
            hunk: 0,
            lines: None,
        }],
    };
    index::stage(fixture.runner(), fixture.path(), &[selection]).expect("stage hunk");
    let staged = diff(fixture.path(), DiffTarget::Index);
    assert_eq!(staged.files[0].hunks.len(), 1);
    assert!(staged.files[0].hunks[0]
        .lines
        .iter()
        .any(|line| line.content == "line two"));
    assert!(!staged.files[0]
        .lines()
        .iter()
        .any(|line| line.content == "line twenty-five"));

    let unstage = PathSelection {
        path: "large.txt".into(),
        hunks: vec![HunkSelection {
            hunk: 0,
            lines: None,
        }],
    };
    index::unstage(fixture.runner(), fixture.path(), &[unstage]).expect("unstage line");
    assert!(diff(fixture.path(), DiffTarget::Index).files.is_empty());
}

trait Lines {
    fn lines(&self) -> &[beebranch_git::diff::DiffLine];
}

impl Lines for beebranch_git::diff::FileDiff {
    fn lines(&self) -> &[beebranch_git::diff::DiffLine] {
        self.hunks
            .first()
            .map(|hunk| hunk.lines.as_slice())
            .unwrap_or(&[])
    }
}

#[test]
fn discard_requires_the_displayed_fingerprint() {
    let fixture = dirty_fixture();
    fixture.write("a.txt", "changed\n");
    let report = diff(fixture.path(), DiffTarget::WorkingTree);
    let fingerprint = report.files[0].fingerprint.clone().expect("fingerprint");
    let selection = PathSelection {
        path: "a.txt".into(),
        hunks: Vec::new(),
    };
    let expected = vec![Fingerprint {
        path: "a.txt".into(),
        sha256: Some(fingerprint),
    }];

    fixture.write("a.txt", "changed again\n");
    let error = index::discard(
        fixture.runner(),
        fixture.path(),
        std::slice::from_ref(&selection),
        &expected,
    )
    .expect_err("stale");
    assert_eq!(error.code, "discard.stale");
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("a.txt")).unwrap(),
        "changed again\n"
    );

    let current = diff(fixture.path(), DiffTarget::WorkingTree).files[0]
        .fingerprint
        .clone()
        .expect("fingerprint");
    index::discard(
        fixture.runner(),
        fixture.path(),
        &[selection],
        &[Fingerprint {
            path: "a.txt".into(),
            sha256: Some(current),
        }],
    )
    .expect("discard");
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("a.txt")).unwrap(),
        "base\n"
    );
}

#[test]
fn discard_patch_roundtrips_binary_and_deleted_files_without_touching_other_changes() {
    let fixture = dirty_fixture();
    let binary = fixture.path().join("blob.bin");
    std::fs::write(&binary, [0, 1, 200]).unwrap();
    fixture.run(GitSubcommand::Add, &["blob.bin"], &[]);
    fixture
        .runner()
        .run(
            &CommandSpec::new(GitSubcommand::Commit, fixture.path())
                .args(["-F", "-"])
                .stdin(beebranch_git::StdinMode::Bytes(b"binary\n".to_vec())),
        )
        .unwrap()
        .ensure_success()
        .unwrap();
    std::fs::write(&binary, [0, 2, 255]).unwrap();
    std::fs::remove_file(fixture.path().join("a.txt")).unwrap();
    let draft = fixture.path().join("draft.txt");
    std::fs::write(&draft, "unrelated\n").unwrap();
    let selections: Vec<_> = ["blob.bin", "a.txt"]
        .into_iter()
        .map(|path| PathSelection {
            path: path.into(),
            hunks: Vec::new(),
        })
        .collect();
    let paths = selections
        .iter()
        .map(|selection| selection.path.clone())
        .collect::<Vec<_>>();
    let expected = index::fingerprints(fixture.path(), &paths).unwrap();
    let (_, patch) =
        index::prepare_discard(fixture.runner(), fixture.path(), &selections, &expected).unwrap();

    index::apply_worktree_patch(fixture.runner(), fixture.path(), &patch, true).unwrap();
    assert_eq!(std::fs::read(&binary).unwrap(), [0, 1, 200]);
    assert!(fixture.path().join("a.txt").is_file());
    index::apply_worktree_patch(fixture.runner(), fixture.path(), &patch, false).unwrap();
    assert_eq!(std::fs::read(&binary).unwrap(), [0, 2, 255]);
    assert!(!fixture.path().join("a.txt").exists());
    assert_eq!(std::fs::read_to_string(draft).unwrap(), "unrelated\n");
}

#[test]
fn restores_one_stash_path_and_keeps_stash_and_index() {
    let fixture = dirty_fixture();
    fixture.write("a.txt", "stashed tracked\n");
    fixture.write("draft.txt", "stashed untracked\n");
    stash::create(fixture.runner(), fixture.path(), "two files", true, &[]).unwrap();
    let entries = stash::list(fixture.runner(), fixture.path()).unwrap();
    let sha = &entries[0].sha;
    let tracked = stash::file_preview(fixture.runner(), fixture.path(), sha, "a.txt").unwrap();
    assert!(!tracked.collision);
    stash::restore_file(
        fixture.runner(),
        fixture.path(),
        sha,
        "a.txt",
        tracked.fingerprint.as_deref(),
    )
    .unwrap();
    assert_eq!(file_content(&fixture, ":a.txt"), "base\n");
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("a.txt")).unwrap(),
        "stashed tracked\n"
    );
    assert!(!fixture.path().join("draft.txt").exists());
    fixture.write("draft.txt", "colliding draft\n");
    let error =
        stash::restore_file(fixture.runner(), fixture.path(), sha, "draft.txt", None).unwrap_err();
    assert_eq!(error.code, "stash.file_collision");
    std::fs::remove_file(fixture.path().join("draft.txt")).unwrap();
    stash::restore_file(fixture.runner(), fixture.path(), sha, "draft.txt", None).unwrap();
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("draft.txt")).unwrap(),
        "stashed untracked\n"
    );
    assert_eq!(
        stash::list(fixture.runner(), fixture.path()).unwrap(),
        entries
    );
}

#[test]
fn never_discards_an_untracked_file() {
    let fixture = dirty_fixture();
    fixture.write("untracked.txt", "keep me\n");
    let selection = PathSelection {
        path: "untracked.txt".into(),
        hunks: Vec::new(),
    };
    let fingerprint = index::fingerprint(fixture.path(), "untracked.txt").unwrap();
    let error = index::discard(
        fixture.runner(),
        fixture.path(),
        &[selection],
        &[Fingerprint {
            path: "untracked.txt".into(),
            sha256: fingerprint,
        }],
    )
    .expect_err("untracked");
    assert_eq!(error.code, "discard.untracked");
    assert!(fixture.path().join("untracked.txt").exists());
}

#[test]
fn preserves_crlf_and_missing_final_newline() {
    let fixture = dirty_fixture();
    fixture.write_bytes("crlf.txt", b"one\r\ntwo\r\nthree\r\n");
    fixture.add_all();
    fixture.commit_staged("crlf");
    fixture.write_bytes("crlf.txt", b"one\r\nTWO\r\nthree\r\n");
    let selection = PathSelection {
        path: "crlf.txt".into(),
        hunks: vec![HunkSelection {
            hunk: 0,
            lines: None,
        }],
    };
    index::stage(fixture.runner(), fixture.path(), &[selection]).expect("crlf stage");
    assert_eq!(
        file_content(&fixture, ":crlf.txt"),
        "one\r\nTWO\r\nthree\r\n"
    );

    fixture.write_bytes("nonewline.txt", b"first\nsecond");
    fixture.add_all();
    fixture.commit_staged("nonewline");
    fixture.write_bytes("nonewline.txt", b"first\nSECOND");
    index::stage(
        fixture.runner(),
        fixture.path(),
        &[PathSelection {
            path: "nonewline.txt".into(),
            hunks: vec![HunkSelection {
                hunk: 0,
                lines: None,
            }],
        }],
    )
    .expect("no newline stage");
    assert_eq!(file_content(&fixture, ":nonewline.txt"), "first\nSECOND");
}

#[test]
fn stages_a_unicode_and_executable_file() {
    let fixture = dirty_fixture();
    fixture.write("café.sh", "#!/bin/sh\necho base\n");
    fixture.add_all();
    fixture.commit_staged("script");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(
            fixture.path().join("café.sh"),
            std::fs::Permissions::from_mode(0o755),
        )
        .unwrap();
    }
    fixture.write("café.sh", "#!/bin/sh\necho changed\n");
    index::stage(
        fixture.runner(),
        fixture.path(),
        &[PathSelection {
            path: "café.sh".into(),
            hunks: Vec::new(),
        }],
    )
    .expect("stage unicode");
    let staged = diff(fixture.path(), DiffTarget::Index);
    assert_eq!(staged.files[0].new_path, "café.sh");
    #[cfg(unix)]
    {
        let mode = CommandSpec::new(GitSubcommand::LsFiles, fixture.path())
            .arg("--stage")
            .arg("--");
        let outcome = fixture.runner().run(&mode).expect("ls-files");
        assert!(outcome.stdout.text_lossy().contains("100755"));
    }
}

#[test]
fn stages_rename_as_a_whole_file() {
    let fixture = dirty_fixture();
    fixture.commit("old.txt", "content\n", "old");
    std::fs::rename(
        fixture.path().join("old.txt"),
        fixture.path().join("new.txt"),
    )
    .unwrap();
    index::stage(
        fixture.runner(),
        fixture.path(),
        &[
            PathSelection {
                path: "old.txt".into(),
                hunks: Vec::new(),
            },
            PathSelection {
                path: "new.txt".into(),
                hunks: Vec::new(),
            },
        ],
    )
    .expect("stage rename");
    let status = fixture
        .runner()
        .run(&CommandSpec::new(GitSubcommand::Status, fixture.path()).args(["--porcelain=v2"]))
        .expect("status");
    assert!(!status.stdout.text_lossy().starts_with("1"));
}

#[cfg(unix)]
#[test]
fn commit_can_skip_hooks_for_one_commit() {
    let fixture = dirty_fixture();
    fixture.write("a.txt", "next\n");
    fixture.add_all();
    use std::os::unix::fs::PermissionsExt;
    let hook = fixture.path().join(".git/hooks/pre-commit");
    std::fs::write(&hook, "#!/bin/sh\necho hook failure\nexit 1\n").unwrap();
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();

    let skipped = commit::create(
        fixture.runner(),
        fixture.path(),
        &CommitOptions {
            message: "skipped".into(),
            skip_hooks: true,
            ..CommitOptions::default()
        },
    )
    .expect("hooks are skipped");
    assert!(!skipped.output.contains("hook failure"));
    assert_ne!(skipped.sha, fixture.rev_parse(&["HEAD~1"]));

    // The next commit runs the hooks again: skipping is never persisted.
    fixture.write("a.txt", "again\n");
    fixture.add_all();
    let error = commit::create(
        fixture.runner(),
        fixture.path(),
        &CommitOptions {
            message: "runs hooks".into(),
            ..CommitOptions::default()
        },
    )
    .expect_err("hook must run again");
    assert!(error.detail.unwrap_or_default().contains("hook failure"));
}

#[cfg(unix)]
#[test]
fn commit_honours_a_hooks_path_override() {
    let fixture = dirty_fixture();
    fixture.write("a.txt", "next\n");
    fixture.add_all();
    use std::os::unix::fs::PermissionsExt;
    let hooks = fixture.path().join("custom-hooks");
    std::fs::create_dir_all(&hooks).unwrap();
    let hook = hooks.join("pre-commit");
    std::fs::write(&hook, "#!/bin/sh\necho custom hook ran\n").unwrap();
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();

    let outcome = commit::create(
        fixture.runner(),
        fixture.path(),
        &CommitOptions {
            message: "custom hooks".into(),
            hooks_path: Some(hooks.display().to_string()),
            ..CommitOptions::default()
        },
    )
    .expect("commit with custom hooks path");
    assert!(
        outcome.output.contains("custom hook ran"),
        "{}",
        outcome.output
    );

    // `commit.empty` answers before the option checks: stage a change so the
    // refusal below is the one under test.
    fixture.write("a.txt", "after custom hooks\n");
    fixture.add_all();
    let invalid = commit::create(
        fixture.runner(),
        fixture.path(),
        &CommitOptions {
            message: "invalid hooks".into(),
            hooks_path: Some("bad\npath".into()),
            ..CommitOptions::default()
        },
    )
    .expect_err("control characters refused");
    assert_eq!(invalid.code, "input.invalid");
}

#[cfg(unix)]
#[test]
fn commit_runs_hooks_and_keeps_the_message_on_failure() {
    let fixture = dirty_fixture();
    fixture.write("a.txt", "next\n");
    fixture.add_all();
    let hook = fixture.path().join(".git/hooks/pre-commit");
    use std::os::unix::fs::PermissionsExt;
    std::fs::write(&hook, "#!/bin/sh\necho hook failure\nexit 1\n").unwrap();
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    let options = CommitOptions {
        message: "should not commit".into(),
        ..CommitOptions::default()
    };
    let error =
        commit::create(fixture.runner(), fixture.path(), &options).expect_err("hook must fail");
    assert!(error.message.contains("commit") || error.detail.is_some());
    assert!(error.detail.unwrap_or_default().contains("hook failure"));
    let head = fixture.rev_parse(&["HEAD"]);
    assert_eq!(head, fixture.rev_parse(&["HEAD"]));
    assert_eq!(fixture.detect().worktree.staged, 1);

    std::fs::write(&hook, "#!/bin/sh\necho hook ok\n").unwrap();
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    let outcome = commit::create(fixture.runner(), fixture.path(), &options).expect("commit");
    assert!(outcome.output.contains("hook ok"));
    assert_ne!(outcome.sha, "base");
    assert_eq!(fixture.detect().worktree.staged, 0);
}

#[cfg(unix)]
#[test]
fn hooks_active_honours_hooks_path_and_executable_bit() {
    use std::os::unix::fs::PermissionsExt;

    let fixture = dirty_fixture();
    let hook = fixture.path().join(".git/hooks/pre-commit");
    std::fs::write(&hook, "#!/bin/sh\nexit 0\n").unwrap();

    // Git ignores a hook without the executable bit, so discovery must too.
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o644)).unwrap();
    assert!(
        hooks::active(fixture.runner(), fixture.path(), HookPoint::Commit)
            .expect("hooks")
            .is_empty()
    );

    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    let active = hooks::active(fixture.runner(), fixture.path(), HookPoint::Commit).expect("hooks");
    assert_eq!(active.len(), 1);
    assert_eq!(active[0].name, "pre-commit");
    assert!(active[0].path.ends_with(".git/hooks/pre-commit"));

    // A relative core.hooksPath is resolved from the worktree, like Git does.
    let custom = fixture.path().join("custom-hooks");
    std::fs::create_dir_all(&custom).unwrap();
    std::fs::write(custom.join("pre-commit"), "#!/bin/sh\nexit 0\n").unwrap();
    std::fs::set_permissions(
        custom.join("pre-commit"),
        std::fs::Permissions::from_mode(0o755),
    )
    .unwrap();
    fixture.config(&["core.hooksPath", "custom-hooks"]);

    let active = hooks::active(fixture.runner(), fixture.path(), HookPoint::Commit).expect("hooks");
    assert_eq!(active.len(), 1);
    assert!(active[0].path.ends_with("custom-hooks/pre-commit"));
    // Only hooks for the requested point are reported.
    assert!(
        hooks::active(fixture.runner(), fixture.path(), HookPoint::Push)
            .expect("hooks")
            .is_empty()
    );
}

#[cfg(unix)]
#[test]
fn commit_streams_hook_output_live() {
    use std::os::unix::fs::PermissionsExt;

    let fixture = dirty_fixture();
    fixture.write("a.txt", "next\n");
    fixture.add_all();
    let hook = fixture.path().join(".git/hooks/pre-commit");
    std::fs::write(&hook, "#!/bin/sh\necho hook: lint passed\n").unwrap();
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();

    let events = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let sink = events.clone();
    let outcome = commit::create_streaming(
        fixture.runner(),
        fixture.path(),
        &CommitOptions {
            message: "streamed".into(),
            ..CommitOptions::default()
        },
        move |event| {
            if let beebranch_git::ProcessEvent::Stdout(line)
            | beebranch_git::ProcessEvent::Stderr(line) = event
            {
                sink.lock().unwrap().push(line);
            }
        },
    )
    .expect("commit");

    assert_ne!(outcome.sha, "base");
    let lines = events.lock().unwrap().clone();
    assert!(
        lines.iter().any(|line| line.contains("hook: lint passed")),
        "hook output must be streamed: {lines:?}"
    );
}

#[test]
fn refuses_missing_identity_and_empty_index() {
    let fixture = dirty_fixture();
    fixture.config(&["user.email", ""]);
    fixture.write("a.txt", "next\n");
    fixture.add_all();
    let error = commit::create(
        fixture.runner(),
        fixture.path(),
        &CommitOptions {
            message: "no identity".into(),
            ..CommitOptions::default()
        },
    )
    .expect_err("identity");
    assert_eq!(error.code, "git.identity_missing");

    fixture.config(&["user.email", "alice@example.test"]);
    fixture.run(GitSubcommand::Restore, &["--staged", "--", "a.txt"], &[]);
    let error = commit::create(
        fixture.runner(),
        fixture.path(),
        &CommitOptions {
            message: "empty".into(),
            ..CommitOptions::default()
        },
    )
    .expect_err("empty");
    assert_eq!(error.code, "commit.empty");
}

#[test]
fn branch_preflight_and_delete_rules() {
    let fixture = dirty_fixture();
    fixture.branch("feature");
    let preflight =
        branches::preflight(fixture.runner(), fixture.path(), "feature").expect("preflight");
    assert!(preflight.merged);
    assert!(!preflight.current);

    fixture.switch_new("unmerged");
    fixture.commit("b.txt", "feature work\n", "feature work");
    fixture.switch("main");

    let unmerged =
        branches::preflight(fixture.runner(), fixture.path(), "unmerged").expect("preflight");
    assert!(!unmerged.merged);
    let error = branches::delete(fixture.runner(), fixture.path(), "unmerged", false)
        .expect_err("unmerged without force");
    assert_eq!(error.code, "branch.not_merged");
    let current = branches::preflight(fixture.runner(), fixture.path(), "main").expect("preflight");
    assert!(current.current);
    let error =
        branches::delete(fixture.runner(), fixture.path(), "main", true).expect_err("current");
    assert_eq!(error.code, "branch.current_delete");

    let sha =
        branches::delete(fixture.runner(), fixture.path(), "unmerged", true).expect("force delete");
    assert_eq!(sha.len(), 40);
}

#[test]
fn checkout_refuses_to_overwrite_local_changes() {
    let fixture = dirty_fixture();
    fixture.switch_new("feature");
    fixture.commit("a.txt", "feature\n", "feature");
    fixture.switch("main");
    fixture.write("a.txt", "dirty\n");
    let error = branches::checkout(fixture.runner(), fixture.path(), Some("feature"), None)
        .expect_err("dirty checkout");
    assert!(matches!(
        error.code,
        "git.dirty_worktree" | "git.exit_unknown"
    ));
}

#[test]
fn checkout_reset_moves_a_behind_branch_and_refuses_overwrites() {
    let fixture = dirty_fixture();
    fixture.switch_new("remote-work");
    let remote = fixture.commit("a.txt", "remote\n", "remote");
    fixture.switch("main");
    fixture.branch("feature");
    fixture.commit("a.txt", "main\n", "main");
    fixture.run(
        GitSubcommand::UpdateRef,
        &["refs/remotes/origin/feature", &remote],
        &[],
    );
    assert_ne!(
        fixture.rev_parse(&["--verify", "refs/heads/feature"]),
        remote,
        "the local branch starts behind the remote tip"
    );

    fixture.write("a.txt", "dirty\n");
    let error = branches::checkout_reset(
        fixture.runner(),
        fixture.path(),
        "feature",
        "refs/remotes/origin/feature",
    )
    .expect_err("dirty checkout reset");
    assert!(matches!(
        error.code,
        "git.dirty_worktree" | "git.exit_unknown"
    ));
    assert_eq!(
        fixture.rev_parse(&["--abbrev-ref", "HEAD"]),
        "main",
        "a refused reset leaves HEAD untouched"
    );

    fixture.run(GitSubcommand::Restore, &["a.txt"], &[]);
    branches::checkout_reset(
        fixture.runner(),
        fixture.path(),
        "feature",
        "refs/remotes/origin/feature",
    )
    .expect("clean checkout reset");
    assert_eq!(fixture.rev_parse(&["--abbrev-ref", "HEAD"]), "feature");
    assert_eq!(
        fixture.rev_parse(&["--verify", "refs/heads/feature"]),
        remote
    );
    assert_eq!(file_content(&fixture, "HEAD:a.txt"), "remote\n");
}

#[test]
fn merge_conflict_can_be_resolved_and_continued() {
    let fixture = dirty_fixture();
    fixture.switch_new("feature");
    fixture.commit("a.txt", "feature\n", "feature");
    fixture.switch("main");
    fixture.commit("a.txt", "main\n", "main");

    let outcome = history::merge(
        fixture.runner(),
        fixture.path(),
        "feature",
        MergeFastForward::Auto,
    )
    .expect("merge");
    assert!(outcome.conflicted);
    assert!(!outcome.state.conflicts.files.is_empty());

    let refused = commit::create(
        fixture.runner(),
        fixture.path(),
        &CommitOptions {
            message: "bypass".into(),
            ..CommitOptions::default()
        },
    )
    .expect_err("commit during merge must be refused");
    assert_eq!(refused.code, "operation.in_progress");

    fixture.write("a.txt", "resolved\n");
    history::mark_resolved(fixture.runner(), fixture.path(), "a.txt").expect("resolve");
    let continued =
        history::continue_operation(fixture.runner(), fixture.path()).expect("continue");
    assert!(continued.state.operation.is_none());
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("a.txt")).unwrap(),
        "resolved\n"
    );
}

#[test]
fn merge_abort_restores_the_previous_state() {
    let fixture = dirty_fixture();
    fixture.switch_new("feature");
    fixture.commit("a.txt", "feature\n", "feature");
    fixture.switch("main");
    fixture.commit("a.txt", "main\n", "main");
    let before = fixture.rev_parse(&["HEAD"]);

    let outcome = history::merge(
        fixture.runner(),
        fixture.path(),
        "feature",
        MergeFastForward::Auto,
    )
    .expect("merge");
    assert!(outcome.conflicted);
    let aborted = history::abort_operation(fixture.runner(), fixture.path()).expect("abort");
    assert!(aborted.state.operation.is_none());
    assert!(aborted.state.conflicts.is_empty());
    assert_eq!(fixture.rev_parse(&["HEAD"]), before);
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("a.txt")).unwrap(),
        "main\n"
    );
}

#[test]
fn stash_create_pop_and_drop_keep_work_recoverable() {
    let fixture = dirty_fixture();
    fixture.write("a.txt", "stashed change\n");
    stash::create(fixture.runner(), fixture.path(), "wip", false, &[]).expect("stash");
    assert_eq!(fixture.detect().worktree.unstaged, 0);
    let entries = stash::list(fixture.runner(), fixture.path()).expect("list");
    assert_eq!(entries.len(), 1);
    assert!(entries[0].message.contains("wip"));

    let outcome = stash::pop(fixture.runner(), fixture.path(), &entries[0].selector).expect("pop");
    assert!(outcome.applied);
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("a.txt")).unwrap(),
        "stashed change\n"
    );
    assert!(stash::list(fixture.runner(), fixture.path())
        .unwrap()
        .is_empty());

    stash::create(fixture.runner(), fixture.path(), "again", false, &[]).expect("stash again");
    let entry = stash::list(fixture.runner(), fixture.path())
        .unwrap()
        .remove(0);
    let sha = stash::drop(fixture.runner(), fixture.path(), &entry.selector).expect("drop");
    assert_eq!(sha, entry.sha);
}

#[test]
fn stash_pop_conflict_leaves_the_stash_intact() {
    let fixture = dirty_fixture();
    fixture.write("a.txt", "stashed\n");
    stash::create(fixture.runner(), fixture.path(), "conflict", false, &[]).expect("stash");
    fixture.write("a.txt", "committed\n");
    fixture.add_all();
    fixture.commit_staged("conflicting");

    let entries = stash::list(fixture.runner(), fixture.path()).unwrap();
    let outcome = stash::pop(fixture.runner(), fixture.path(), &entries[0].selector).expect("pop");
    assert!(!outcome.conflicts.is_empty());
    assert_eq!(
        stash::list(fixture.runner(), fixture.path()).unwrap().len(),
        1
    );
}

#[test]
fn search_is_bounded_and_filters_by_message_author_and_sha() {
    let fixture = dirty_fixture();
    fixture.commit("one.txt", "1\n", "alpha feature");
    fixture.commit("two.txt", "2\n", "beta fix");
    let sha = fixture.rev_parse(&["HEAD"]);

    let mut query = SearchQuery::new("alpha", SearchMode::Message);
    query.request = PageRequest::first(10);
    let result = search::run(fixture.runner(), fixture.path(), &query, 1).expect("search");
    assert_eq!(result.commits.len(), 1);
    assert!(result.commits[0].subject.contains("alpha"));

    let mut author = SearchQuery::new("Alice", SearchMode::Author);
    author.request = PageRequest::first(10);
    assert_eq!(
        search::run(fixture.runner(), fixture.path(), &author, 1)
            .unwrap()
            .commits
            .len(),
        3
    );

    let mut by_sha = SearchQuery::new(&sha, SearchMode::Sha);
    by_sha.request = PageRequest::first(10);
    let found = search::run(fixture.runner(), fixture.path(), &by_sha, 1).unwrap();
    assert_eq!(found.commits.len(), 1);
    assert_eq!(found.commits[0].sha, sha);

    let mut bounded = SearchQuery::new("", SearchMode::Message);
    bounded.depth = 1;
    bounded.text = "a".into();
    bounded.request = PageRequest::first(1);
    let result = search::run(fixture.runner(), fixture.path(), &bounded, 1).unwrap();
    assert!(result.truncated || result.next.is_none());
}

#[test]
fn ignore_pattern_is_written_once() {
    let fixture = dirty_fixture();
    index::add_ignore_pattern(fixture.path(), "*.log").expect("ignore");
    index::add_ignore_pattern(fixture.path(), "*.log").expect("ignore twice");
    let content = std::fs::read_to_string(fixture.path().join(".gitignore")).unwrap();
    assert_eq!(content.matches("*.log").count(), 1);
    assert!(index::add_ignore_pattern(fixture.path(), "../escape").is_err());
    assert!(index::add_ignore_pattern(fixture.path(), "//absolute").is_err());
    index::add_ignore_pattern(fixture.path(), "/build/").expect("anchored pattern");
}

#[test]
fn ignoring_a_tracked_file_untracks_it_and_keeps_it_on_disk() {
    let fixture = dirty_fixture();
    fixture.commit("config/.DS_Store", "junk\n", "track junk");
    index::add_ignore_pattern(fixture.path(), "/config/.DS_Store").expect("ignore");
    index::untrack(
        fixture.runner(),
        fixture.path(),
        &["config/.DS_Store".to_owned()],
    )
    .expect("untrack");
    assert!(fixture.path().join("config/.DS_Store").exists());
    let tracked = fixture
        .runner()
        .run(&CommandSpec::new(GitSubcommand::LsFiles, fixture.path()).path("config"))
        .expect("ls-files")
        .stdout
        .text_lossy();
    assert!(tracked.trim().is_empty(), "still tracked: {tracked}");
    assert!(index::untrack(fixture.runner(), fixture.path(), &["../x".to_owned()]).is_err());
}

#[test]
fn stash_create_can_target_a_single_path() {
    let fixture = dirty_fixture();
    fixture.commit("b.txt", "b\n", "b");
    fixture.write("a.txt", "kept\n");
    fixture.write("b.txt", "stashed\n");
    stash::create(
        fixture.runner(),
        fixture.path(),
        "only b",
        false,
        &["b.txt".to_owned()],
    )
    .expect("stash");
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("a.txt")).unwrap(),
        "kept\n"
    );
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("b.txt")).unwrap(),
        "b\n"
    );
    assert_eq!(
        stash::list(fixture.runner(), fixture.path()).unwrap().len(),
        1
    );
}

#[test]
fn fetch_and_push_stream_against_a_local_bare_remote() {
    let fixture = dirty_fixture();
    let bare = tempfile::tempdir().expect("bare");
    fixture
        .runner()
        .run(
            &CommandSpec::new(GitSubcommand::Init, bare.path())
                .arg("--quiet")
                .arg("--bare")
                .arg("--initial-branch=main"),
        )
        .expect("init bare")
        .ensure_success()
        .expect("bare init");
    fixture.run(
        GitSubcommand::Remote,
        &["add", "origin", bare.path().to_str().unwrap()],
        &[],
    );
    fixture.run(GitSubcommand::Push, &["-u", "origin", "main"], &[]);
    let first_sha = fixture.rev_parse(&["HEAD"]);

    fixture.commit("b.txt", "second\n", "second");
    let second_sha = fixture.rev_parse(&["HEAD"]);
    fixture.run(GitSubcommand::Push, &["origin", "main"], &[]);

    let push = PushRequest {
        remote: "origin".into(),
        branch: "main".into(),
        set_upstream: false,
        force_with_lease: None,
    };
    let command = sync::spawn_push(
        fixture.runner(),
        fixture.path(),
        &push,
        &beebranch_git::OperationContext::default(),
        |_| {},
    )
    .expect("spawn push");
    let outcome = sync::finish(command, SyncKind::Push, || None).expect("push");
    assert!(!outcome.output.is_empty());

    let bare_head = fixture
        .runner()
        .run(&CommandSpec::new(GitSubcommand::RevParse, bare.path()).args(["--verify", "HEAD"]))
        .expect("rev-parse bare");
    assert_eq!(bare_head.stdout.text_lossy().trim(), second_sha);
    assert_ne!(first_sha, second_sha);

    fixture.run(GitSubcommand::Reset, &["--hard", "HEAD~1"], &[]);
    let command = sync::spawn_fetch(
        fixture.runner(),
        fixture.path(),
        "origin",
        &beebranch_git::OperationContext::default(),
        |_| {},
    )
    .expect("spawn fetch");
    sync::finish(command, SyncKind::Fetch, || None).expect("fetch");
    let remote = fixture
        .runner()
        .run(
            &CommandSpec::new(GitSubcommand::RevParse, fixture.path())
                .args(["--verify", "refs/remotes/origin/main"]),
        )
        .expect("remote ref");
    assert_eq!(remote.stdout.text_lossy().trim(), second_sha);

    let clean = fixture.rev_parse(&["HEAD"]);
    pull_from_origin(&fixture, PullStrategy::FfOnly).expect("pull");
    assert_ne!(fixture.rev_parse(&["HEAD"]), clean);
}

/// Local repository tracking `origin/main` on a bare remote, plus a second
/// clone that plays the colleague pushing to the same branch.
fn synced_fixture() -> (Fixture, tempfile::TempDir, tempfile::TempDir) {
    let fixture = dirty_fixture();
    let bare = tempfile::tempdir().expect("bare");
    fixture
        .runner()
        .run(
            &CommandSpec::new(GitSubcommand::Init, bare.path())
                .arg("--quiet")
                .arg("--bare")
                .arg("--initial-branch=main"),
        )
        .expect("init bare")
        .ensure_success()
        .expect("bare init");
    fixture.run(
        GitSubcommand::Remote,
        &["add", "origin", bare.path().to_str().unwrap()],
        &[],
    );
    fixture.run(GitSubcommand::Push, &["-u", "origin", "main"], &[]);

    let peer = tempfile::tempdir().expect("peer");
    let clone_target = peer.path().join("peer");
    fixture
        .runner()
        .run(
            &CommandSpec::new(GitSubcommand::Clone, peer.path())
                .arg(bare.path())
                .arg(&clone_target),
        )
        .expect("clone peer")
        .ensure_success()
        .expect("peer clone");
    fixture
        .runner()
        .run(
            &CommandSpec::new(GitSubcommand::Config, &clone_target)
                .arg("user.email")
                .arg("bob@example.test"),
        )
        .expect("peer email")
        .ensure_success()
        .expect("peer email set");
    fixture
        .runner()
        .run(
            &CommandSpec::new(GitSubcommand::Config, &clone_target)
                .arg("user.name")
                .arg("Bob"),
        )
        .expect("peer name")
        .ensure_success()
        .expect("peer name set");
    (fixture, bare, peer)
}

#[test]
fn fetch_all_branches_ignores_single_branch_refspecs() {
    let (fixture, bare, _) = synced_fixture();
    fixture.run(
        GitSubcommand::Push,
        &["origin", "HEAD:refs/heads/topic"],
        &[],
    );
    let stale = fixture.rev_parse(&["refs/remotes/origin/topic"]);
    fixture.commit("latest.txt", "latest\n", "latest");
    let latest = fixture.rev_parse(&["HEAD"]);
    // Update the branch directly on the remote, leaving origin/topic stale.
    fixture.run(
        GitSubcommand::Push,
        &[bare.path().to_str().unwrap(), "HEAD:refs/heads/topic"],
        &[],
    );
    // `git push <path>` moves origin/topic on recent Git releases; put the
    // tracking ref back to the stale commit this test is about.
    fixture.run(
        GitSubcommand::UpdateRef,
        &["refs/remotes/origin/topic", &stale],
        &[],
    );
    fixture.run(
        GitSubcommand::Config,
        &[
            "remote.origin.fetch",
            "+refs/heads/main:refs/remotes/origin/main",
        ],
        &[],
    );
    assert_ne!(fixture.rev_parse(&["refs/remotes/origin/topic"]), latest);
    let command = sync::spawn_fetch_all_branches(
        fixture.runner(),
        fixture.path(),
        "origin",
        &beebranch_git::OperationContext::default(),
        |_| {},
    )
    .expect("spawn fetch");
    sync::finish(command, SyncKind::Fetch, || None).expect("fetch");
    assert_eq!(fixture.rev_parse(&["refs/remotes/origin/topic"]), latest);
    assert_eq!(fixture.rev_parse(&["HEAD"]), latest);
}

fn pull_from_origin(
    fixture: &Fixture,
    strategy: PullStrategy,
) -> Result<sync::SyncOutcome, beebranch_core::AppError> {
    let runner = fixture.runner();
    sync::pull(
        runner,
        &fixture.discover(),
        "origin",
        "main",
        strategy,
        &beebranch_git::OperationContext::default(),
        |spec| sync::finish(runner.spawn(spec, |_| {})?, SyncKind::Pull, || None),
    )
}

fn push_peer_file(fixture: &Fixture, peer: &Path, path: &str, content: &str) {
    std::fs::write(peer.join(path), content).expect("write peer file");
    for spec in [
        CommandSpec::new(GitSubcommand::Add, peer).arg("-A"),
        CommandSpec::new(GitSubcommand::Commit, peer)
            .args(["-F", "-"])
            .stdin(beebranch_git::StdinMode::Bytes(b"remote work\n".to_vec())),
        CommandSpec::new(GitSubcommand::Push, peer).args(["origin", "main"]),
    ] {
        fixture
            .runner()
            .run(&spec)
            .unwrap()
            .ensure_success()
            .unwrap();
    }
}

#[test]
fn pull_restores_index_worktree_and_untracked_files() {
    let (fixture, _bare, peer) = synced_fixture();
    push_peer_file(
        &fixture,
        &peer.path().join("peer"),
        "remote.txt",
        "remote\n",
    );

    let path = fixture.path().join("draft.txt");
    std::fs::write(&path, "earlier work\n").unwrap();
    stash::create(
        fixture.runner(),
        fixture.path(),
        "previous stash",
        true,
        &[],
    )
    .unwrap();
    let previous = stash::list(fixture.runner(), fixture.path()).unwrap();

    std::fs::write(&path, "staged\n").unwrap();
    fixture.run(GitSubcommand::Add, &["draft.txt"], &[]);
    std::fs::write(&path, "unstaged\n").unwrap();
    let untracked = fixture.path().join("untracked.txt");
    std::fs::write(&untracked, "untracked\n").unwrap();

    let outcome = pull_from_origin(&fixture, PullStrategy::FfOnly).unwrap();

    assert!(outcome.local_changes_restored);
    assert_eq!(file_content(&fixture, ":draft.txt"), "staged\n");
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "unstaged\n");
    assert_eq!(std::fs::read_to_string(&untracked).unwrap(), "untracked\n");
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("remote.txt")).unwrap(),
        "remote\n"
    );
    assert_eq!(
        stash::list(fixture.runner(), fixture.path()).unwrap(),
        previous
    );
}

#[test]
fn pull_keeps_stash_if_untracked_file_cannot_be_restored() {
    let (fixture, _bare, peer) = synced_fixture();
    let path = fixture.path().join("overlap.txt");
    std::fs::write(&path, "local\n").unwrap();
    push_peer_file(
        &fixture,
        &peer.path().join("peer"),
        "overlap.txt",
        "upstream\n",
    );

    let error = pull_from_origin(&fixture, PullStrategy::FfOnly).unwrap_err();

    assert_eq!(error.code, "git.pull_stash_restore_failed");
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "upstream\n");
    let entries = stash::list(fixture.runner(), fixture.path()).unwrap();
    assert_eq!(entries.len(), 1);
    assert_eq!(
        file_content(&fixture, &format!("{}^3:overlap.txt", entries[0].sha)),
        "local\n"
    );
}

#[test]
fn pull_leaves_stash_untouched_while_merge_conflicts_are_pending() {
    let (fixture, _bare, peer) = synced_fixture();
    push_peer_file(&fixture, &peer.path().join("peer"), "a.txt", "upstream\n");
    fixture.commit("a.txt", "local commit\n", "local work");
    let draft = fixture.path().join("draft.txt");
    std::fs::write(&draft, "local draft\n").unwrap();

    let error = pull_from_origin(&fixture, PullStrategy::Merge).unwrap_err();

    assert_eq!(error.code, "git.pull_stash_retained");
    let detected =
        beebranch_git::state::detect(fixture.runner(), &fixture.discover(), None).unwrap();
    assert!(matches!(
        detected.state.operation,
        Some(beebranch_core::InProgressOperation::Merge)
    ));
    assert_eq!(detected.status.conflicts(), ["a.txt"]);
    let entries = stash::list(fixture.runner(), fixture.path()).unwrap();
    assert_eq!(entries.len(), 1);
    assert!(!draft.exists());
    assert_eq!(
        file_content(&fixture, &format!("{}^3:draft.txt", entries[0].sha)),
        "local draft\n"
    );
}

#[test]
fn reviewed_pull_integrates_only_the_fetched_commit() {
    let (fixture, _bare, peer) = synced_fixture();
    let peer = peer.path().join("peer");
    push_peer_file(&fixture, &peer, "remote.txt", "reviewed\n");
    fixture.run(GitSubcommand::Fetch, &["origin"], &[]);
    let runner = fixture.runner();
    let reviewed = beebranch_git::preview::pull_heads(runner, fixture.path(), "origin", "main")
        .expect("reviewed heads");
    push_peer_file(&fixture, &peer, "remote.txt", "unreviewed\n");
    std::fs::write(fixture.path().join("draft.txt"), "keep\n").unwrap();

    let result = sync::pull(
        runner,
        &fixture.discover(),
        ".",
        &reviewed.remote,
        PullStrategy::FfOnly,
        &beebranch_git::OperationContext::default(),
        |spec| sync::finish(runner.spawn(spec, |_| {})?, SyncKind::Pull, || None),
    )
    .expect("local pull accepts the reviewed SHA");

    assert_eq!(fixture.rev_parse(&["HEAD"]), reviewed.remote);
    assert_eq!(file_content(&fixture, "HEAD:remote.txt"), "reviewed\n");
    assert!(result.local_changes_restored);
}

#[test]
fn push_after_commit_can_pin_a_sha_to_a_different_remote_branch() {
    let (fixture, bare, _peer) = synced_fixture();
    fixture.commit("a.txt", "publish this\n", "candidate");
    let source = fixture.rev_parse(&["HEAD"]);
    fixture.commit("a.txt", "do not publish yet\n", "next");
    let runner = fixture.runner();
    let command = sync::spawn_push_from(
        runner,
        fixture.path(),
        &PushRequest {
            remote: "origin".into(),
            branch: "review".into(),
            set_upstream: false,
            force_with_lease: None,
        },
        Some(&source),
        &beebranch_git::OperationContext::default(),
        |_| {},
    )
    .unwrap();
    sync::finish(command, SyncKind::Push, || None).unwrap();
    let output = runner
        .run(
            &CommandSpec::new(GitSubcommand::RevParse, bare.path())
                .args(["--verify", "refs/heads/review"]),
        )
        .unwrap()
        .ensure_success()
        .unwrap();
    assert_eq!(output.stdout.text_lossy().trim(), source);
}

#[test]
fn interactive_cherry_pick_reorders_rewords_and_drops_commits() {
    use history::{RebaseAction, RebaseStep};
    let fixture = dirty_fixture();
    fixture.run(GitSubcommand::Switch, &["-c", "source"], &[]);
    fixture.commit("first", "first\n", "first");
    let first = fixture.rev_parse(&["HEAD"]);
    fixture.commit("second", "second\n", "second");
    let second = fixture.rev_parse(&["HEAD"]);
    fixture.commit("third", "third\n", "third");
    let third = fixture.rev_parse(&["HEAD"]);
    fixture.run(GitSubcommand::Switch, &["main"], &[]);
    let start = fixture.rev_parse(&["HEAD"]);
    let selected = vec![first.clone(), second.clone(), third.clone()];
    let invalid = [
        RebaseStep {
            sha: first.clone(),
            action: RebaseAction::Drop,
            message: None,
        },
        RebaseStep {
            sha: second.clone(),
            action: RebaseAction::Squash,
            message: None,
        },
        RebaseStep {
            sha: third.clone(),
            action: RebaseAction::Drop,
            message: None,
        },
    ];
    let error = history::cherry_pick_interactive(
        fixture.runner(),
        fixture.path(),
        &start,
        &selected,
        &invalid,
    )
    .unwrap_err();
    assert_eq!(error.code, "rebase.plan_invalid");
    assert_eq!(fixture.rev_parse(&["HEAD"]), start);
    let result = history::cherry_pick_interactive(
        fixture.runner(),
        fixture.path(),
        &start,
        &selected,
        &[
            RebaseStep {
                sha: third.clone(),
                action: RebaseAction::Reword,
                message: Some("reviewed third".into()),
            },
            RebaseStep {
                sha: second,
                action: RebaseAction::Drop,
                message: None,
            },
            RebaseStep {
                sha: first,
                action: RebaseAction::Pick,
                message: None,
            },
        ],
    )
    .unwrap();
    assert!(result.state.operation.is_none());
    assert!(fixture.path().join("first").exists());
    assert!(fixture.path().join("third").exists());
    assert!(!fixture.path().join("second").exists());
    assert_eq!(fixture.rev_parse(&["source"]), third);
    let output = fixture
        .runner()
        .run(
            &CommandSpec::new(GitSubcommand::Log, fixture.path())
                .args(["--format=%s", "--max-count=2"]),
        )
        .unwrap()
        .ensure_success()
        .unwrap();
    assert_eq!(output.stdout.text_lossy().trim(), "first\nreviewed third");
}

#[test]
fn interactive_cherry_pick_conflict_can_abort_to_original_tip() {
    use history::{RebaseAction, RebaseStep};
    let fixture = dirty_fixture();
    fixture.run(GitSubcommand::Switch, &["-c", "source"], &[]);
    fixture.commit("a.txt", "source\n", "source");
    let sha = fixture.rev_parse(&["HEAD"]);
    fixture.run(GitSubcommand::Switch, &["main"], &[]);
    fixture.commit("a.txt", "local\n", "local");
    let start = fixture.rev_parse(&["HEAD"]);
    let outcome = history::cherry_pick_interactive(
        fixture.runner(),
        fixture.path(),
        &start,
        std::slice::from_ref(&sha),
        &[RebaseStep {
            sha: sha.clone(),
            action: RebaseAction::Pick,
            message: None,
        }],
    )
    .unwrap();
    assert!(outcome.conflicted);
    assert!(outcome.state.operation.is_some());
    history::abort_operation(fixture.runner(), fixture.path()).unwrap();
    assert_eq!(fixture.rev_parse(&["HEAD"]), start);
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("a.txt")).unwrap(),
        "local\n"
    );
}

#[test]
fn squash_merge_prepares_index_and_abort_restores_original_worktree() {
    use beebranch_git::undo::{self, ReversibleAction};
    let fixture = dirty_fixture();
    fixture.run(GitSubcommand::Switch, &["-c", "source"], &[]);
    fixture.commit("squashed", "local change\n", "squashed");
    let source = fixture.rev_parse(&["HEAD"]);
    fixture.run(GitSubcommand::Switch, &["main"], &[]);
    let head = fixture.rev_parse(&["HEAD"]);
    let discovery = fixture.discover();
    let runner = fixture.runner();
    let outcome = history::squash_merge(runner, fixture.path(), &source).unwrap();
    assert!(!outcome.conflicted);
    assert_eq!(fixture.rev_parse(&["HEAD"]), head);
    assert_eq!(file_content(&fixture, ":squashed"), "local change\n");
    let after = undo::capture(runner, &discovery, &[], &[]).unwrap();
    let action = ReversibleAction::AbortSquash { head };
    fixture.write("squashed", "later change\n");
    assert!(undo::preview_preconditions(runner, &discovery, &action, &after).is_err());
    fixture.write("squashed", "local change\n");
    undo::preview_preconditions(runner, &discovery, &action, &after).unwrap();
    undo::apply(runner, &discovery, &action, &mut |_| Ok(())).unwrap();
    assert!(!fixture.path().join("squashed").exists());
}

#[test]
fn rebase_range_replays_only_the_selected_linear_tip_onto_destination() {
    let fixture = dirty_fixture();
    let base = fixture.rev_parse(&["HEAD"]);
    fixture.run(GitSubcommand::Switch, &["-c", "destination"], &[]);
    fixture.commit("remote", "destination\n", "new base");
    let target = fixture.rev_parse(&["HEAD"]);
    fixture.run(GitSubcommand::Switch, &["main"], &[]);
    fixture.commit("one", "one\n", "first selected");
    let first = fixture.rev_parse(&["HEAD"]);
    fixture.commit("two", "two\n", "second selected");
    let second = fixture.rev_parse(&["HEAD"]);
    assert!(history::rebase_range(
        fixture.runner(),
        fixture.path(),
        &base,
        &target,
        std::slice::from_ref(&first)
    )
    .is_err());
    let outcome = history::rebase_range(
        fixture.runner(),
        fixture.path(),
        &base,
        &target,
        &[first, second],
    )
    .unwrap();
    assert!(!outcome.conflicted);
    assert_eq!(fixture.rev_parse(&["HEAD~2"]), target);
    assert!(fixture.path().join("remote").exists());
    assert!(fixture.path().join("one").exists());
    assert!(fixture.path().join("two").exists());
}

#[test]
fn sparse_checkout_keeps_root_files_and_refuses_to_hide_local_changes() {
    let fixture = dirty_fixture();
    for dir in ["one", "two"] {
        std::fs::create_dir(fixture.path().join(dir)).unwrap();
    }
    fixture.commit("one/[literal].txt", "selected\n", "selected");
    fixture.commit("one/other.txt", "hidden sibling\n", "sibling");
    fixture.commit("two/hide.txt", "hidden\n", "hidden");
    let paths = vec!["one/[literal].txt".to_owned()];
    fixture.write("two/hide.txt", "local edit\n");
    let runner = fixture.runner();
    let preview = beebranch_git::sparse::preview(runner, fixture.path(), &paths).unwrap();
    assert_eq!(preview.hidden_count, 2);
    assert_eq!(preview.collisions, ["two/hide.txt"]);
    assert!(beebranch_git::sparse::set(runner, fixture.path(), &paths).is_err());
    fixture.write("two/hide.txt", "hidden\n");
    let view = beebranch_git::sparse::set(runner, fixture.path(), &paths).unwrap();
    assert!(view.enabled);
    assert_eq!(view.paths.as_deref(), Some(paths.as_slice()));
    let reapplied = beebranch_git::sparse::update(runner, fixture.path(), false).unwrap();
    assert_eq!(reapplied.paths.as_deref(), Some(paths.as_slice()));
    assert!(fixture.path().join("a.txt").is_file());
    assert!(fixture.path().join("one/[literal].txt").is_file());
    assert!(!fixture.path().join("one/other.txt").exists());
    assert!(!fixture.path().join("two/hide.txt").exists());
    let full = beebranch_git::sparse::update(runner, fixture.path(), true).unwrap();
    assert!(!full.enabled);
    assert_eq!(full.paths, Some(Vec::new()));
    assert!(fixture.path().join("two/hide.txt").is_file());
}

#[test]
fn commit_template_uses_git_configuration_and_comment_marker() {
    let fixture = dirty_fixture();
    fixture.write("my template.txt", "Subject\n; guidance\n# literal\n");
    fixture.config(&["commit.template", "my template.txt"]);
    fixture.config(&["core.commentChar", ";"]);
    let template = commit::read_template(fixture.runner(), fixture.path())
        .unwrap()
        .unwrap();
    assert_eq!(template, "Subject\n; guidance\n# literal\n");
    assert_eq!(
        commit::strip_template_comments(fixture.runner(), fixture.path(), &template),
        "Subject\n# literal\n"
    );
}

#[test]
fn pull_strategy_follows_branch_then_pull_then_ff_config() {
    let fixture = dirty_fixture();
    let resolve = |requested: PullStrategy| {
        sync::resolve_pull_strategy(fixture.runner(), fixture.path(), "main", requested)
            .expect("resolve")
    };

    // An empty local value means "no strategy configured": the developer
    // machine's global `pull.rebase` must not decide what these cases assert.
    fixture.config(&["pull.rebase", ""]);
    assert_eq!(resolve(PullStrategy::Auto), PullStrategy::Merge);

    fixture.config(&["pull.ff", "only"]);
    assert_eq!(resolve(PullStrategy::Auto), PullStrategy::FfOnly);

    fixture.config(&["pull.rebase", "true"]);
    assert_eq!(resolve(PullStrategy::Auto), PullStrategy::Rebase);

    // `branch.<name>.rebase` wins over `pull.rebase`, as in Git itself.
    fixture.config(&["branch.main.rebase", "false"]);
    assert_eq!(resolve(PullStrategy::Auto), PullStrategy::Merge);

    // An explicit request is never overridden by configuration.
    assert_eq!(resolve(PullStrategy::FfOnly), PullStrategy::FfOnly);
}

#[test]
fn pull_refuses_to_merge_when_pull_ff_is_only() {
    let (fixture, _bare, peer) = synced_fixture();
    let peer = peer.path().join("peer");
    std::fs::write(peer.join("remote.txt"), "remote\n").expect("write");
    let runner = fixture.runner();
    for spec in [
        CommandSpec::new(GitSubcommand::Add, &peer).arg("-A"),
        CommandSpec::new(GitSubcommand::Commit, &peer)
            .args(["-F", "-"])
            .stdin(beebranch_git::StdinMode::Bytes(b"remote work\n".to_vec())),
    ] {
        runner
            .run(&spec)
            .expect("peer git")
            .ensure_success()
            .expect("peer");
    }
    runner
        .run(&CommandSpec::new(GitSubcommand::Push, &peer).args(["origin", "main"]))
        .expect("peer push")
        .ensure_success()
        .expect("peer push");

    fixture.commit("local.txt", "local\n", "local work");
    fixture.config(&["pull.rebase", ""]);
    fixture.config(&["pull.ff", "only"]);
    let head = fixture.rev_parse(&["HEAD"]);

    std::fs::write(fixture.path().join("draft.txt"), "keep me\n").expect("write draft");
    let error = pull_from_origin(&fixture, PullStrategy::Auto)
        .expect_err("ff-only must refuse a diverged pull");
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("draft.txt")).unwrap(),
        "keep me\n"
    );
    assert!(stash::list(runner, fixture.path()).unwrap().is_empty());
    assert_eq!(error.code, "git.pull_not_fast_forward", "{error:?}");
    assert_eq!(fixture.rev_parse(&["HEAD"]), head);
}

#[test]
fn branch_position_reports_the_tip_and_the_distance_to_upstream() {
    let (fixture, _bare, peer) = synced_fixture();
    let position = sync::branch_position(fixture.runner(), fixture.path());
    assert_eq!(
        position.head.as_deref(),
        Some(fixture.rev_parse(&["HEAD"]).as_str())
    );
    assert_eq!(position.behind, Some(0));

    let peer = peer.path().join("peer");
    std::fs::write(peer.join("remote.txt"), "remote\n").expect("write");
    let runner = fixture.runner();
    for spec in [
        CommandSpec::new(GitSubcommand::Add, &peer).arg("-A"),
        CommandSpec::new(GitSubcommand::Commit, &peer)
            .args(["-F", "-"])
            .stdin(beebranch_git::StdinMode::Bytes(b"remote work\n".to_vec())),
        CommandSpec::new(GitSubcommand::Push, &peer).args(["origin", "main"]),
    ] {
        runner
            .run(&spec)
            .expect("peer git")
            .ensure_success()
            .expect("peer");
    }

    let command = sync::spawn_fetch(
        runner,
        fixture.path(),
        "origin",
        &beebranch_git::OperationContext::default(),
        |_| {},
    )
    .expect("spawn fetch");
    sync::finish(command, SyncKind::Fetch, || None).expect("fetch");
    assert_eq!(
        sync::branch_position(runner, fixture.path()).behind,
        Some(1)
    );
}

#[test]
fn amends_without_and_with_a_new_message() {
    let fixture = dirty_fixture();
    fixture.write("a.txt", "amended content\n");
    fixture.add_all();
    let first = commit::create(
        fixture.runner(),
        fixture.path(),
        &CommitOptions {
            message: "first subject\n\nbody".into(),
            ..CommitOptions::default()
        },
    )
    .expect("commit");

    fixture.write("b.txt", "more\n");
    fixture.add_all();
    let keep = commit::create(
        fixture.runner(),
        fixture.path(),
        &CommitOptions {
            message: String::new(),
            amend: true,
            keep_message: true,
            allow_empty: false,
            ..CommitOptions::default()
        },
    )
    .expect("amend keep");
    assert_ne!(keep.sha, first.sha);
    let detail = beebranch_git::commit::read_commit(fixture.runner(), fixture.path(), &keep.sha)
        .expect("detail");
    assert!(detail.message.starts_with("first subject"));

    let replaced = commit::create(
        fixture.runner(),
        fixture.path(),
        &CommitOptions {
            message: "replaced subject".into(),
            amend: true,
            ..CommitOptions::default()
        },
    )
    .expect("amend replace");
    let detail =
        beebranch_git::commit::read_commit(fixture.runner(), fixture.path(), &replaced.sha)
            .expect("detail");
    assert!(detail.message.starts_with("replaced subject"));
}

#[test]
fn compares_branches_and_reports_upstream() {
    let fixture = dirty_fixture();
    fixture.branch("feature");
    fixture.switch("feature");
    fixture.commit("b.txt", "feature\n", "feature");
    fixture.switch("main");
    fixture.commit("c.txt", "main\n", "main");

    let comparison =
        branches::compare(fixture.runner(), fixture.path(), "main", "feature").expect("compare");
    assert_eq!(comparison.ahead, 1);
    assert_eq!(comparison.behind, 1);

    branches::set_upstream(fixture.runner(), fixture.path(), "feature", "main").expect("upstream");
    let preflight =
        branches::preflight(fixture.runner(), fixture.path(), "feature").expect("preflight");
    assert_eq!(preflight.upstream.as_deref(), Some("main"));
}

#[test]
fn state_is_recovered_after_restart_during_a_conflict() {
    let fixture = dirty_fixture();
    fixture.switch_new("feature");
    fixture.commit("a.txt", "feature\n", "feature");
    fixture.switch("main");
    fixture.commit("a.txt", "main\n", "main");
    history::merge(
        fixture.runner(),
        fixture.path(),
        "feature",
        MergeFastForward::Auto,
    )
    .expect("merge");

    let session = beebranch_git::session::RepoSession::open(
        fixture.runner(),
        fixture.path(),
        beebranch_git::session::SessionOptions::default(),
    )
    .expect("reopen");
    assert!(session.state().operation.is_some());
    assert!(!session.state().conflicts.is_empty());
    session.shutdown();
}

#[test]
fn an_idle_operation_refuses_a_second_history_operation() {
    let fixture = dirty_fixture();
    fixture.switch_new("feature");
    fixture.commit("a.txt", "feature\n", "feature");
    fixture.switch("main");
    fixture.commit("a.txt", "main\n", "main");
    history::merge(
        fixture.runner(),
        fixture.path(),
        "feature",
        MergeFastForward::Auto,
    )
    .expect("merge");
    let error = history::rebase(fixture.runner(), fixture.path(), "feature").expect_err("busy");
    assert_eq!(error.code, "operation.in_progress");
}

#[test]
fn lists_ignored_files_only_on_request() {
    let fixture = dirty_fixture();
    index::add_ignore_pattern(fixture.path(), "*.log").expect("ignore");
    fixture.write("debug.log", "ignored\n");
    let without =
        beebranch_git::status::read_status_opts(fixture.runner(), fixture.path(), Some(100), false)
            .expect("status");
    assert!(without.ignored.is_empty());
    let with =
        beebranch_git::status::read_status_opts(fixture.runner(), fixture.path(), Some(100), true)
            .expect("status ignored");
    assert!(with.ignored.iter().any(|path| path == "debug.log"));
    assert!(with.entries.iter().any(|entry| entry.path == "debug.log"));
}

#[test]
fn unstages_and_discards_a_line_inside_a_mixed_hunk() {
    let fixture = dirty_fixture();
    fixture.commit("mixed.txt", "one\ntwo\nthree\n", "mixed");
    fixture.write("mixed.txt", "one\nTWO\nthree\nfour\n");

    let working = diff(fixture.path(), DiffTarget::WorkingTree);
    let two = working.files[0].hunks[0]
        .lines
        .iter()
        .position(|line| {
            line.kind == beebranch_git::diff::DiffLineKind::Added && line.content == "TWO"
        })
        .expect("TWO");
    index::stage(
        fixture.runner(),
        fixture.path(),
        &[PathSelection {
            path: "mixed.txt".into(),
            hunks: vec![HunkSelection {
                hunk: 0,
                lines: Some(vec![two]),
            }],
        }],
    )
    .expect("stage TWO");
    let staged = diff(fixture.path(), DiffTarget::Index);
    let staged_two = staged.files[0].hunks[0]
        .lines
        .iter()
        .position(|line| {
            line.kind == beebranch_git::diff::DiffLineKind::Added && line.content == "TWO"
        })
        .expect("staged TWO");
    index::unstage(
        fixture.runner(),
        fixture.path(),
        &[PathSelection {
            path: "mixed.txt".into(),
            hunks: vec![HunkSelection {
                hunk: 0,
                lines: Some(vec![staged_two]),
            }],
        }],
    )
    .expect("unstage TWO line");
    assert!(diff(fixture.path(), DiffTarget::Index).files.is_empty());

    let working = diff(fixture.path(), DiffTarget::WorkingTree);
    let four = working.files[0].hunks[0]
        .lines
        .iter()
        .position(|line| {
            line.kind == beebranch_git::diff::DiffLineKind::Added && line.content == "four"
        })
        .expect("four");
    let fingerprint = working.files[0].fingerprint.clone();
    index::discard(
        fixture.runner(),
        fixture.path(),
        &[PathSelection {
            path: "mixed.txt".into(),
            hunks: vec![HunkSelection {
                hunk: 0,
                lines: Some(vec![four]),
            }],
        }],
        &[Fingerprint {
            path: "mixed.txt".into(),
            sha256: fingerprint,
        }],
    )
    .expect("discard four");
    assert_eq!(
        std::fs::read_to_string(fixture.path().join("mixed.txt")).unwrap(),
        "one\nTWO\nthree\n"
    );
}

#[test]
fn rejects_mixed_whole_file_and_hunk_selections() {
    let fixture = dirty_fixture();
    fixture.write("a.txt", "changed\n");
    let error = index::stage(
        fixture.runner(),
        fixture.path(),
        &[
            PathSelection {
                path: "a.txt".into(),
                hunks: Vec::new(),
            },
            PathSelection {
                path: "a.txt".into(),
                hunks: vec![HunkSelection {
                    hunk: 0,
                    lines: None,
                }],
            },
        ],
    )
    .expect_err("mixed selection");
    assert_eq!(error.code, "index.mixed_selection");
}
