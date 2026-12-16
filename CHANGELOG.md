# Changelog

## [2.3.0] — 2026-12-16

### Added

- **Status sections fold and resize**: each section of the Files panel (To stage, Ready to commit, Conflicts, Ignored, New commit) folds from its chevron or title while keeping its count, selection box and bulk action; a separator resizes open sections by mouse or keyboard, double-click restores defaults, sizes are stored as weights (`ui.status.sections`), and New commit fills the remaining height.
- **The commit draft survives a restart**: the message is kept per repository in `ui.commitDraft.<repoId>` and restored on reopen; an empty draft clears it.
- **Files stage from the keyboard**: Space or Enter stages or unstages the focused file — the whole selection when it is part of it — and focus moves to the next file of the same group; conflicting files keep Enter for Conflicts.
- **Git shortcuts and commit helpers**: Fetch `⌘⇧R`, Pull `⌘⇧L`, Push `⌘⇧P`, Stash `⌘⇧S` and Go to HEAD `⌘⇧H` join the palette; a Type menu prefixes or replaces a Conventional Commit type, Recent lists the last ten messages committed from the panel per repository, and the home screen links Azure DevOps.
- **Find yourself in the graph**: a HEAD button and shortcut reveal the checked-out commit, and *Highlight my commits* dims commits whose author is not the repository's `user.email`; long folder paths truncate from the start so the folder next to the file stays visible.
- **Conflict resolution workspace and editor**: conflicts get their own workspace, the output editor shows line numbers, scrolls to the active conflict and selects it, and after manual edits the focus goes to the first remaining `<<<<<<<` marker.
- **Guided, resumable Gitflow**: enable Gitflow per repository and start feature, release and hotfix branches; the plan previews target SHAs, records progress before each merge, tags the production SHA for a release or hotfix, resumes after a conflict from Git settings, recognises completed steps by their Git result, offers to delete the source branch after success and re-checks branch tips.
- **Interactive history plans**: prepare a cherry-pick series and continue, skip or abort it; prepare a squash merge in the index and leave the final commit to the user; rebase a contiguous linear range after reviewing its SHAs; check conflicts against a target branch without touching the repository.
- **Sparse checkout and custom Git**: configure sparse checkout when cloning or in repository settings, preview hidden paths and block applying rules that would touch local changes; validate and persist a custom Git executable, fall back to system Git when it becomes unavailable, and show the Git in use in settings.
- **Pull keeps local changes**: local modifications are stashed around a pull and the index is restored afterwards, a stash is kept when restoration conflicts, and grouped pulls follow the same path.
- **Reviewed pull and shared strategy**: the pull strategy is shared between the toolbar, the sync panel and the palette; the branch is fetched before pulling, risky integrations are confirmed and pinned to the reviewed SHA with one preview refresh if the branch moved.
- **Discards are recoverable**: discarding a file or hunk writes a durable recovery point first; the patch is reversible through Undo/Redo with file and mode checks, can be exported from recovery — even after a restart — and its data leaves the active stack when the journal entry expires.
- **Stashes restore one file and can be renamed**: restore a tracked or untracked file from a stash without touching the index or dropping the stash, detect collisions before restoring and re-check at write time, and rename stashes per repository and SHA across worktrees.
- **Commit templates and push after commit**: a Git `commit.template` or a local BeeBranch template per repository pre-fills the message; an optional push after commit pins the created SHA, keeps the commit when the push fails, and offers retry or rejection resolution.
- **Fetch updates every remote**: the toolbar and palette Fetch commands run `git fetch` on all remotes while the sync panel still offers a single-remote fetch; auto-fetch defaults to one minute for new repositories.
- **Commit leaves the editor**: after a commit the central editor closes and a toast offers the SHA, Copy and Undo; hook output stays while the commit runs or if it failed.
- **Operation durations** appear in the activity log, the status-bar operations list and the recovery journal; ten seconds or more stay in the main text colour.
- **Side-by-side diffs scroll like two editors**: equal panes with their own scrollbars stay in sync, line numbers stay pinned and the minimap is hidden.
- **Staging selects the next file**: + opens the file below — or above when it was last — and − does the same in Ready to commit.
- **Missing workspace repositories can be removed** from the warning toast when their worktree no longer exists.
- **Pipeline status keeps one forge** when a repository is linked to several forges, preferring a matching fetch remote then GitLab.

### Changed

- **The commit composer is a section of the Files panel**: its message field takes the available height instead of a fixed 132 px and the native textarea resize handle is gone; the form stays visible when the status cannot be read.
- **Confirmation dialogs float**: shared confirmations sit above the content without moving it, and the alert colour is reserved for risky actions.

### Fixed

- **Pull from the context menu follows the upstream branch**: after changing a branch's upstream, Pull (fast-forward only) uses the upstream remote and branch instead of the local name, and the confirmation names the right branch.
- **Cherry-pick and revert a merge commit**: a selection containing a merge passes `-m 1` and applies relative to the first parent; the allowlist accepts `-m`/`--mainline` on cherry-pick and revert, and the preview diffs a merge against its first parent.
- **Create a patch from any commit**: `patch::create` uses `git diff-tree --patch -r --root`, including merges against their first parent, instead of the disallowed `git show --patch`.
- **Right-click opens the branch menu in the chip popover**: the `+N` list suppresses the WebView menu, opens the same branch menu on right click and keyboard (`ContextMenu`, `Shift+F10`), and inactive rows use `aria-disabled` so the current branch is reachable.
- **The WIP marker links to HEAD**: when another lane occupies HEAD's column, the WIP moves to the first free lane right of it and a dashed line in HEAD's colour runs from the top of the history to HEAD; when the column is free the marker stays above HEAD's lane.
- **Every remote branch is fetched on opening a repository** even for single-branch refspecs (`--refmap=`), and remotes are fetched when activating a repository tab.

### Security

- **Dependency advisories remediated**: Tauri updater 2.14.1 and ZIP 9.9.0, cookie 0.18.3, and the upstream GLib fix backported to the vendored 0.18.5 crate.

## [2.2.0] — 2026-11-26

### Added

- **Right-click acts on the staged selection**: with several files to stage selected, the context menu stages, unstages, discards or ignores the whole selection, and an *Ignore* that covers a tracked file stays disabled with the reason in its title.
- **Azure DevOps**: connect with a personal access token, or reuse the Git credential for that host. The token lives in the same durable secret file as GitLab and GitHub, with a keychain mirror. Pull requests, reviews, votes, completion and builds are available next to GitLab and GitHub, and a repository can stay linked to more than one forge.
- **Hovering a commit ghosts its branch**: the closest branch label appears at low opacity in the refs column, including on commits that are not themselves a tip.

### Changed

- **The graph keeps its columns on a small screen**: a narrow history pane scrolls sideways instead of dropping the branch labels, the author or the date.
- **Staging a file no longer prints a status line**: the file moving between *To stage* and *Ready to commit* is the confirmation; discard, ignore and similar actions still say what happened.
- **The history graph uses a smaller type**: commit subjects, authors, dates and branch chips sit at 12/11 px so more of the row stays readable.
- **The repository explorer collapses to an icon rail**: a chevron next to the repository name folds Local / Remote / Tags / Stash to icons with their counts; clicking a list icon opens a flyout with the same tree. Search, pipelines, merge requests, pull requests, worktrees and submodules keep that rail, like the history: the chevron still opens the full tree if needed.
- **Toasts share one card**: each notice is 340 px with a tinted background, a Lucide icon and at most two ellipsized lines; a timer bar runs along the bottom for the fade, pauses on hover, and Git detail stays behind *Details*.
- **Adding or editing a remote opens a dialog**: the explorer keeps the remote list; *+* and the remote folder menu use the same 460 px chrome as a tag or a worktree, with a short hint and Cancel / Add.
- **Explorer tools use the center pane**: Search, pipelines, merge requests, pull requests, worktrees and submodules replace the graph instead of squeezing into the column; they appear as icon rows in the explorer, not as fake folders, and they do not force the explorer open. Creating a worktree or a submodule uses the same dialog as a remote. Synchronisation, the log and Tools stay beside the graph.
- **Dragging a branch near the edge of the history scrolls it**: the graph moves up or down while the pointer stays in the top or bottom band, so a drop can reach commits that were off-screen.
- **Explorer tools drop the code look**: section labels stay sentence case, worktree and submodule paths use the interface font, merge requests use a quiet list plus a full-pane empty state, and Search puts the field on its own row.
- **Segmented controls stay in the track**: the selected item (Search type, review scope, history/blame, …) keeps the same size as its neighbours, with gold text on a tinted surface instead of a gold stamp at the default button padding.
- **Conflict resolution drops the leftover chrome**: no left stripes on the two sides or the output, Both / Line by line sit in the conflict header, and the stash banner is gone — the column names already say which side is which.
- **Conflict comparison and output keep a 55/45 split**: the comparison pane shrinks to the hunk and never exceeds 55 %, each pane scrolls in place, and the output no longer grows or shrinks with the selected hunk. The file path sits in the hunk header instead of a second title bar.
- **The conflict output follows the selected hunk**: it shows that conflict and a little surrounding context instead of the whole file, a conflict that has been chosen is marked *Resolved*, and *Continue* only becomes the primary action once no file is left.
- **Graph branch pills fold remotes into one label**: `develop`, `origin/develop` and `gitlab/develop` on the same commit share one chip. Extra branch names stay behind `+N` and the hover list, so the row does not repeat them. A local branch shows the laptop mark, then each remote uses its forge mark (GitLab, GitHub, Azure) from the remote URL, then its name.

### Fixed

- **Dropping on a commit with several branches picks the destination**: the list is one row per branch. If a local sits on the same commit as its remotes, the drop lands on the local; remote logos show where that branch also lives. Moving through the picker no longer retargets onto a chip underneath, and another pill on the same commit keeps the same list. The picker only opens when two branch names share the commit.
- **Pipeline history Load more keeps the list**: a repository `generation` tick no longer clears loaded pages and fetches page 1 again; extra pages append, duplicate ids are ignored, and a missing next-page header on a full page still offers the following page.
- **Diff view mode is remembered**: *Side by side*, *Unified* and *Changes* stay selected when the file refreshes, after the viewer remounts, and across sessions (`ui.diff.mode`).
- **Forge tokens survive an update**: GitLab and GitHub tokens live in a stable secret file instead of the keychain entry a new version of the macOS binary often loses, and a session that is still valid is no longer deleted when an OAuth refresh fails.
- **The Azure connection shows its error**: the connection request carries the `7.1-preview` flag Azure DevOps requires, the panel scrolls to the message instead of pushing it below the fold, and the personal access token also authenticates fetch and push over HTTPS to the host instead of leaving the SSH prompt open.
- **An installed macOS build asks for the notification permission**: pipeline failure notifications go through the system dialog once instead of the deprecated call that printed nothing.

## [2.1.0] — 2026-11-18

### Added

- **History dates follow the system language**: absolute dates in the graph, the commit detail, search, comparison, diff and file history use the system language instead of the interface language; the relative format keeps “ago” in the application language and then falls back to the system date, and the graph date column widens for 12-hour times.
- **Commit files group by folder**: the commit inspector reuses the comparison tree, collapses folders, shows a chain of single-child folders on one line, and the *Path* button returns to the flat list.
- **The checkout stash is reapplied on demand**: Settings → Git → *Local changes on checkout* keeps the stash (the previous behaviour) or reapplies it on the destination branch; a conflicting reapplication keeps the stash and says so, and cancelling the checkout restores the previous branch and the changes.
- **Pipeline failures raise a notification**: Settings → Git → *Pipeline failure*, off by default, sends a system notification when an open repository's pipeline turns red, through the same macOS and Windows plugin; only the already connected forge is polled, the same failure warns once, and opening the application does not alert for pipelines that were already red. On Windows the installed application is required.
- **A failing pipeline shows where it fails**: the pipeline menu follows the application style, with a title, a *Commit* / *Repository* selector and cards; a failing or cancelled pipeline loads its jobs straight away and names the stage and the job — the step on GitHub —, and the row links to the job on the forge.
- **Files to stage are selected from the keyboard**: Shift+click and Shift+arrows select a range of files to stage or unstage, Ctrl+click or Cmd+click adds or removes one file without clearing the rest, Ctrl+A or Cmd+A selects the visible list — the text when the caret is in a field —, and the repositories of a workspace follow the same gestures.
- **Push and merge target several remotes**: the *Push* menu lists every remote, and pushing to a remote that already holds the branch leaves the tracking untouched; publishing offers to make that remote the tracking only when there is none; merge and rebase accept a `refs/remotes/…` revision while the checked-out branch stays local, and drag-and-drop accepts a remote end.

### Fixed

- **Errors show a cause, a remediation and the Git detail**: the classifier reads the push reason before the summary line, so a hook or protected-branch refusal is no longer reported as an impossible fast-forward; an unreachable host, a timeout or a missing certificate become retryable network errors; `AppError` carries parameters interpolated by the French and English catalogues; GitLab and GitHub have their own authentication codes instead of `auth.failed`; the toast and the sync, clone, commit, amend and refused-push screens show a title, a remediation and a collapsible Git detail, and *Retry* replays the same command when it is retryable.
- **A clone joins the workspace before its tab opens**: membership is written before the tab changes, the workspaces screen no longer reloads too early, and from the workspace screen the clone no longer changes the active repository.

## [2.0.0] — 2026-11-10

### Added

- **Workspaces group repositories**: an opened, cloned or created tab joins the active workspace, and closing the tab keeps it in the group; each workspace carries a Lucide icon, an image or a monogram, and a grouped fetch uses the same credentials as a single-repository fetch, so private HTTPS remotes no longer fail with `auth.failed` merely because the action is grouped.
- **A single Integrations screen**: GitLab and GitHub share one page with a forge tab per provider showing its logo and state, then *Repositories*, *Reviews* and *Connection*; the selected sub-tab no longer jumps when the forge changes.
- **Repositories group by group or organisation**: a remembered checkbox collapses GitLab groups or GitHub organisations into accordions with a repository count.
- **Link a folder to its remote project**: *Use for this folder* records which remote project the open folder maps to, without touching Git; the matched row, including an automatic match from the remote URL, shows *Project of this folder*, choosing another row replaces it, and there is no button to clear the link.
- **The commit tree dates are configurable**: Settings → Appearance offers *Relative, then date and time* (the previous behaviour, “ago” for seven days), then short, numeric or ISO dates with or without the time; the choice is remembered and follows the interface language.
- **Profiles remember a GitHub account**: a profile can hold the connected GitHub account the way it already holds a GitLab instance.

### Changed

- **Navigation is the same with or without a repository**: the sidebar stays visible with a repository open, collapsing to an icon rail beside the graph browser and expanding back to the full list; *Home* reopens the map without closing the last tab, and one catalogue feeds the sidebar and the command menu, so conflicts, search and synchronisation no longer change group depending on where they are opened.
- **Repository-only screens leave the left menu**: stash, search, worktrees, tags, remotes, submodules, merge requests, pull requests and pipelines already live in the repository browser; the left menu keeps history, workspaces, conflicts, synchronisation, terminal, rebase, patches, file history, tools, log and recovery. An entry that needs a repository shows *Open a repository* and opens the picker instead of a greyed button.
- **Forge connection moves under one entry**: GitLab and GitHub are no longer a single button that preferred GitLab; the bottom of the sidebar has one *Integrations* entry with the number of connected forges, and the avatar leaves the top bar for below *Settings* (the wheel opens appearance, the avatar opens profiles).
- **The workspace selector keeps its width**: fixed at 168 px, it no longer changes size between *Home* and *History*.
- **History owns the repository bar**: Fetch / Pull / Push / branch / stash / undo live in the history instead of the window frame, so switching between *Home* and *History* no longer shifts the whole interface.
- **Merging always creates a merge commit**: *Merge* by drag-and-drop or from a branch menu passes `--no-ff`; *Fast-forward* remains the action that moves the branch without a commit.
- **The terminal opens in place or full screen**: the *Terminal* button in the history bar opens an integrated panel at the bottom, closed by a second click or its cross, with a draggable edge; *Terminal* in the left menu opens the same terminal full screen.
- **The clone form is shared**: cloning from *Home* and from a workspace use the same form.
- **Synchronisation announces its scope**: the button reads *Pull all* or *Pull 3* (and the same for Fetch) before the click, including in the menu and the confirmation; no ticked box still means every repository.

### Fixed

- **Clicking a repository tab leaves Settings**: from Settings or an integration page, activating a repository tab returns to the graph through the navigation guard, so an unsaved draft still refuses the click instead of being lost.
- **A tab click returns to the tree**: opening a repository tab or switching workspace no longer reopens the *Conflicts* screen or the in-progress operation on the next repository.
- **Workspace and profile errors follow the interface language**: known error codes are translated.
- **Overflowing tabs stay reachable**: the tab strip has a visible scrollbar and a menu for the hidden tabs.

## [1.11.0] — 2026-11-09

### Added

- **Branches gather into folders**: *Local* and *Remote* group refs by their `/` prefix into collapsible folders with a count, remotes nesting under their name. A toggle beside the filter returns to the flat list and the choice is remembered; the current branch's folder stays open, a folder opened or closed by hand keeps its state, and filtering opens every folder that contains a match.
- **Settings split into categories**: *Appearance*, *General*, *Git*, *Profiles* and *Shortcuts* sit in a side rail with the selected tab remembered, and the panel fills the whole area to the right of the menu instead of stopping at 900 px.
- **Stage only what is ticked**: the header of *To stage* and *Ready to commit* gains a checkbox that selects the whole group; unchecking files then *Stage selection* / *Unstage selection* acts only on the remaining ticked ones. With nothing ticked, *Stage all* / *Unstage all* keep their behaviour. Beyond 500 displayed files the header checkbox covers the visible list only.

### Changed

- **One icon set**: toolbar, sidebar, file status, refs, stash, work-in-progress marker, hunks and commit options draw Lucide glyphs, in the React chrome and on the graph canvas; the stash node keeps a permanent outline and takes a dashed accent when selected.
- **Selection reads as a pill**: selected rows drop the yellow left edge for a soft background pill across history, work-in-progress, branches and profiles.
- **Context submenus open as flyouts**: nested entries unfold beside their parent menu on hover instead of replacing it.
- **Fewer confirmations**: a remote-branch checkout Git would accept switches at once, and a clean stash *Pop* applies immediately; the bar remains only for a checkout Git would refuse or a pop predicted to conflict.

### Fixed

- **GitHub OAuth tokens renew themselves**: an expiring token keeps its refresh token, expiry and client ID in the keychain, and a background refresher renews it two minutes before expiry, re-reading the wall clock every 30 s so sleep does not stop it. The rotated refresh token is saved before the shared client swaps its access token, push / fetch / pull read the current one, and a rejected refresh drops the session and warns the panel instead of leaving it “connected” through 401s. Tokens issued before this version carry no refresh token, so one reconnection from the GitHub panel is required.
- **The commit diff no longer opens a second file list**: the diff viewer hides its rail when the commit detail already lists the files, and the detail marks the file currently shown, scrolling it into view — image diffs included.
- **Stash *Pop* from the repo bar works**: it enables as soon as the stash list arrives, finds its entry by SHA so a double click cannot pop the next stash, and a failed diff or `merge-tree` preview no longer disables it.
- **Programmatic focus stops painting the workspace**: the skip link's focus target no longer draws a yellow ring around the whole workbench.

## [1.10.0] — 2026-11-06

### Added

- **Automatic fetch, offered on first open**: the first repository opened shows a single banner proposing a background fetch interval (off, 1, 5, 15 or 30 minutes). The question is asked once per installation, including on installs that predate it, and answering *Later* counts as an answer, so the banner never returns. The same preference now also lives in Settings (*Automatic fetch*) and in the Sync panel; changing it restarts the background timer immediately instead of at the next repository open.
- **Graph chips are tied to their commit**: every decorated commit draws a stem in its lane colour between the last ref chip and its node, and the local-changes marker sits on HEAD's lane instead of the middle of the graph column.

### Changed

- **Repo tabs keep the full header height**: the tab strip hides the system overlay scrollbar and paints a thin thumb that fades in on hover and while dragging, so the tabs line up with the rest of the chrome; the strip pans with the wheel.
- **Graph contrast follows the current branch**: a chip-to-node stem stays solid only for HEAD, the hovered row and the focused branch; every other stem drops to 20 % opacity.

### Fixed

- **The file list keeps the arrow keys**: ↑/↓ and Home/End walk *To stage* then *Ready to commit* whenever the panel is open, instead of only when the focus already sits inside it. Pressing ↓ from the graph or the diff opens the next file instead of moving the focus ring around the canvas, and ←/→ collapse or expand a folder in tree mode.

## [1.9.0] — 2026-11-05

### Changed

- **Readability ships by default**: history rows and file rows sit on a 32 px height on the 8 px grid, file rows carry pencil / plus / minus glyphs with a grey folder and a path in the interface sans font, and the commit detail spells out its title and lays its Author / Date / Parents / Signature grid. Only three controls take an outline — creating a local branch (`+`), closing an inspector (`×`) and the default action menu (`···`). The accent yellow is unchanged.

### Fixed

- **Changes panel keyboard navigation**: ↑/↓ (and Home/End) walk the rows of *To stage* / *Ready to commit* and move the focus onto the file path before opening its diff; ↓ from the filter opens the first file and ↑ from the first file returns to it, while ←/→ collapse or expand a folder in tree mode. The row checkbox, the +/− control and `···` stay reachable with the mouse and Tab but no longer capture the arrows.
- **Upstream selector lists this branch's remotes only**: right-clicking a local branch offers the remote-tracking copies of that branch (`main` → `origin/main`, `github/main`) instead of every remote branch. Symbolic refs stay out, the current upstream is marked in its full `refs/remotes/…` form, and the empty state says this branch has no remote copy yet (fetch or publish).

## [1.8.1] — 2026-11-05

### Added

- **Stage detail and job logs**: the navigator's pipeline view shows every stage with its own state, and opening a job reads its log inside the application (paged, with the forge link for the full job) instead of sending the user to GitLab.

## [1.8.0] — 2026-11-05

### Added

- **Pipeline history and detail**: the repository navigator gains a *Pipelines* section listing the linked project's pipelines across every ref, newest first, with pagination. Selecting one shows its jobs by stage with their status and duration inside the tool, and each job or the pipeline opens on the forge.

### Changed

- **A branch switch runs without asking**: checking out a local branch or a commit from the branch menus, the graph, a review request or the status bar switches directly when Git would accept it; only a checkout Git would refuse (operation in progress, unresolved conflicts) or one that would move an existing local branch onto a remote branch reads its summary first. Local changes are stashed by the switch and restored by its undo.
- **Repository CI in the pipeline panel**: the panel now declares a *Commit* / *Repository* scope. The repository scope lists the linked project's recent pipelines across every ref — branches, tags, merge requests — with the ref and commit, expandable jobs and a link to the forge; the toolbar indicator still reports the checked-out commit.

## [1.7.0] — 2026-11-04

### Changed

- **Merge applies immediately**: dropping a branch onto another one, or using a branch's menu, merges it at once instead of first asking for a merge strategy. The choice it used to ask is its own menu action — *Avance rapide* (`--ff-only`) when the target can be fast-forwarded — and a rebase keeps its single confirmation.
- **Plain pushes no longer ask**: a push Git can send as a fast-forward goes straight to the remote. The summary bar stays for a push the remote would refuse (it moved ahead), and a force push now asks exactly once: its warning bar replaces the summary instead of preceding it.

### Fixed

- **Commit CI appears without an explicit association**: a repository whose remote points at the connected GitLab or GitHub instance is now associated automatically, so the toolbar indicator and its pipelines show up without opening the forge panel first. A project renamed on the forge is resolved through its redirect and its cached path refreshed; only remotes on the instance host are considered, so another forge's repository never borrows a same-named project.

## [1.6.1] — 2026-11-04

### Changed

- The commit message in the graph's `// WIP` row is now edited on double-click; a single click anywhere on the row opens the changed files, so selecting the row never lands in a text field.

## [1.6.0] — 2026-11-04

### Added

- **Commit CI in the repository toolbar**: an indicator shows the state of the pipelines attached to the checked-out commit, for the forge the repository is linked to (GitLab pipelines, GitHub Actions runs), with the finished/total count. Clicking it lists each pipeline, expands its jobs, opens the forge page and refreshes every 30 seconds; it stays hidden until a forge project is linked and connected.
- **Built-in terminal**: a terminal view opens a PTY in the repository folder with the user's shell, streams output, forwards keys and resizes, and closes the shell when the view closes. The renderer never chooses the program; the backend owns the PTY and the existing capability set is unchanged.
- **Multi-file selection in the changes panel**: ⌘/Ctrl+click adds or removes a file, Maj+click selects every file between the last clicked row and the clicked one, and the bulk bar stages, unstages or discards them in one call. Right-clicking a row that belongs to the selection opens grouped actions (stage, unstage, discard, copy paths) for every selected file; right-clicking elsewhere keeps the single-file menu.
- **Per-region conflict resolution**: a conflicted file whose working copy still has markers is split into regions, and each region names its sides from the operation (the checked-out branch, the incoming commit, the stash) instead of ours and theirs. Every region offers either side, both, or the base, and every line of either side can be checked individually; the result written to the editor contains no markers, while a region left undecided keeps its markers. Whole-file accept and free-form editing remain available.
- **Image diffs**: an image (PNG, JPEG, GIF, WebP, AVIF, BMP) now shows both revisions side by side with their dimensions and size instead of only “binary file”. The bytes are read at the diff revision through the same worktree-scoped, size-bounded path as text files; the renderer receives a `data:` URL already allowed by the CSP, never filesystem access.
- **Editable WIP node**: the draft commit message is edited directly in the graph's `// WIP` row. Typing there or in the commit panel edits the same draft, so the message written in the graph is the one committed; the badge still opens the panel.
- **Summary before an operation**: pull, push, merge, rebase, cherry-pick, reset, stash pop and checkout now ask once in the action bar. The bar shows the commits, files and lines involved, predicts conflicts with `git merge-tree`, names the files that would conflict, and explains why the operation would refuse. Cancelling changes nothing.
- **Notifications**: results and errors of actions now appear as notifications at the bottom of the window instead of banners stacked above the workspace. A success disappears after a few seconds; an error stays until it is closed and keeps its remediation.
- **Keyboard shortcut reference**: press `?` outside a text field, or use the command palette, to list every shortcut, including the ones you customised.
- **Relative dates**: commits from the last week show their age (“3 hours ago”, “yesterday”) in the history and the commit detail.
- **Visible undo**: every action that can be undone is confirmed by a notification with an *Undo* button, and an undo by “Undone: …” with a *Redo* button. When the next undo or redo cannot run, its buttons are disabled and their tooltip says why.

### Changed

- An operation in progress (merge, rebase…) is announced once, by the banner above the workspace, with a single action to resolve or manage it.
- The workspaces, GitLab, GitHub, profiles and recovery pages no longer show the repository toolbar and references, which did not apply to them.
- The repository panel only lists the review requests of the repository's forge (merge requests for GitLab, pull requests for GitHub), or of the connected forges when the repository is not linked.
- The command palette shows your customised shortcuts instead of the default ones.

### Fixed

- **Git errors on a non-English system**: Git now always reports its messages in English to BeeBranch, so failures are recognised whatever the system language. On a French macOS, for example, a pull refused as non-fast-forward was reported as an unknown Git error. Only the message language changes: the character encoding of paths, hooks and editors is kept.
- **Error messages**: 23 error codes had no English wording and showed French text in the English interface. Errors on branches, tags, worktrees, squash, fetch-all and Git start-up now say what to do next.
- **Undo never discards uncommitted work**: undoing a merge, rebase, cherry-pick or revert is refused while tracked files have uncommitted changes (stash or commit them first), and never overwrites an untracked file.
- Several commits can be undone in a row; the undone changes stay staged. An undo is no longer blocked by unrelated changes (a new untracked file, an edit elsewhere, a background fetch): undoing a branch, tag or remote operation only checks what it restores.
- Redo after several undos re-applies the most recent undo first. A change made outside the undo history (stage, discard, pull…) now clears the redo instead of leaving a redo that fails.
- Undoing the deletion of an annotated tag restores the original tag (same message, tagger and signature) instead of a rebuilt one.
- Redoing the first commit of a repository works.
- Pressing undo twice quickly undoes two operations instead of failing. The commit panel's *Undo the commit* only undoes that commit and disappears once another operation is recorded.
- An undo blocked by an untracked file is now refused before it runs, with the file names and a way out, instead of being recorded as a failed restoration. Undoing a mixed reset no longer greys out late: the button state matches what the undo will do.
- Undo labels of commits and amends are translated in English.
- Removing a worktree with local changes is no longer offered as undoable, since its changes cannot be restored; undoing the creation of a worktree also deletes the branch it created. Redoing a worktree removal never forces it (edits made in the restored worktree are kept) and deletes the branch again when the removal did.
- Undoing a branch drop that stashed local changes, or an operation stopped on conflicts, is refused once those files were edited again (including a conflict resolution in progress), instead of losing the edits. The automatic stash is dropped by its commit, so a stash pushed in between is never removed.
- An annotated tag whose object Git has since pruned is rebuilt on its commit when its deletion is undone.

## [1.5.0] — 2026-11-03

### Added

- **Richer file context menu**: an *Ignore* submenu offers the file itself, every file with the same name, every file with the same extension, or its folder. Ignoring a tracked file adds the pattern to `.gitignore` and untracks the file after a confirmation; it stays on disk and its removal is staged. The menu can also stash a single file, open it in the external diff tool or its default program, show it in Finder or the file manager, save its changes as a patch, open its history, and edit it in-app.
- **Keyboard shortcuts**: Escape closes the central editor (diff, tool) and then the inspector, one panel per press. `Mod+W` closes the active repository tab through the existing close confirmation. On macOS, `Cmd+W` no longer quits the application.
- **Action bar for confirmations**: confirmations (force push, push rejection, merge or rebase by drag and drop, branch publication, deletions, discards, aborts…) now appear in a bar above the workspace with their actions inline, instead of a modal dialog. Destructive actions take two steps in the same bar: the action, then an explicit warning with Confirm / Cancel, where focus starts on Cancel. Escape cancels.
- **Publishing a local branch**: creating a branch the remote does not know yet now asks for confirmation in the action bar instead of leaving the user in the sync panel. Confirming pushes it to `origin/<branch>` with `--set-upstream`. The same confirmation appears when pushing a branch without upstream from its menu or the toolbar, so the first push creates the remote branch and records its upstream in one explicit step.

### Changed

- Destructive actions no longer require typing the branch, tag, path or `abort`: the backend policy only requires an explicit acknowledgement, and the two-step bar replaces the typed text.
- **Diff toolbar**: actions, display modes and navigation are grouped. Hunk and file navigation carry a visible label, and word wrap shows when it is on.
- **Changes panel**: the checkbox, stage and `···` controls of a file row appear on hover, keyboard focus or selection, and every checkbox stays visible during a multi-selection. *Discard the selection…* is disabled until something is selected.
- **Error banners** in the workspace can be dismissed and share the layout of the application banner.

## [1.4.0] — 2026-11-02

### Added

- **File context menu** (#26): right-click a file in the changes panel to reach the same actions as the row `···` menu — stage or unstage, open in the configured editor, ignore an untracked file by file/extension/folder, discard unstaged edits, and copy the path. One shared action list feeds both menus, so the row menu keeps every action keyboard-reachable.
- **File deletion** (#26): delete a file from the working tree after an explicit confirmation. Directories and paths that resolve outside the worktree are refused, symbolic links are unlinked without being followed, and the deletion is journaled as a destructive operation. A tracked file can be restored from the index; an untracked file is permanently lost.
- **Find in the history graph** (#23): `Mod+F` opens a find bar over the loaded commits. Matches on subject, author and SHA prefix are revealed with Enter or ↑/↓; Escape closes the bar. Deep Search stays on `Mod+Shift+F`, and focused editors or inputs keep their own `Mod+F`.
- **Keyboard navigation between diff files** (#25): `←`/`→` and `↑`/`↓` move between files of a multi-file diff while the active file stays scrolled into view. Editable fields, dialogs and menus keep those keys. Opening a file from the commit detail loads the full commit diff and selects that file instead of filtering the report to it.

## [1.3.1] — 2026-11-02

### Fixed

- The default macOS SSH transport saves a verified key passphrase in the macOS Keychain and adds the key to the running SSH agent. Later connections can reuse it without another passphrase prompt. Explicit custom SSH transports retain precedence.
- Force push reads the remote branch once and uses that same SHA for its journal and `--force-with-lease`. A remote change after that snapshot still rejects the push.
- SSH and network errors during force-push preflight now remain visible instead of being reported as a missing remote branch.
- Remote branch checks allow enough time to complete the native passphrase dialog.

## [1.3.0] — 2026-11-02

### Added

- Hover over a branch badge for 450 ms to focus its history. Commits outside its ancestry, along with their graph lines and labels, fade into the background. Shared ancestors and merged history remain visible. Moving away, scrolling, pressing Escape or starting a drag clears the focus. The branch popover supports the same preview.
- Drag a branch from the graph onto a local branch in the repository tree to open the merge or rebase preview. Pointer capture keeps the drag active across the graph boundary; cancelling or releasing outside a valid target leaves the repository unchanged.
- On macOS, SSH network operations can open a native dialog to unlock an encrypted private key when no askpass helper is configured. Passphrase input is masked, host-key confirmation defaults to No, and existing SSH helpers and explicit policies take precedence. BeeBranch does not store the passphrase or add the key to the agent.

### Fixed

- Dropping a source branch onto a target and choosing Rebase now rebases the source onto the target, leaving the target unchanged. The preview, worktree checks and confirmation describe the branch that will actually change.
- Undo and redo restore the rebased source branch as well as the original checkout, including when the operation started on a different branch.
- Merge previews explain when a fast-forward is impossible and why a merge commit is required.
- SSH authentication errors now explain how to unlock a key or add it to the SSH agent.

## [1.2.2] — 2026-10-30

### Added

- **Summary character counter**: the commit panel — and the amend dialog — now
  show how many characters remain for the first line of the message, capped at
  the conventional 72-character Git subject. The count turns into a warning once
  the limit is exceeded; the body stays free-form.

### Changed

- **Reference pills (graph)**: branch, remote and tag pills keep the hue of the
  rail they sit on but are filled solid instead of a 20–32 % tint, with the
  label and glyph in whichever ink — near-black or near-white — has the higher
  WCAG ratio on that fill. Two light-theme lanes sat between the two inks, so
  those pills are darkened just enough to clear AA: the floor is 4.65:1 in the
  light palette and 6.0:1 in the dark one (locked by
  `scripts/reference-pill-check.ts`). A branch badge now reads as the same
  colour as its line in the history, instead of a near-background wash that was
  hard to pick out.

### Fixed

- **Tag rows in the repository tree**: picking a tag now focuses — and scrolls
  to — the commit it points at. An annotated tag stores a tag object, and that
  oid is not a row of the graph, so the selection landed nowhere and the
  inspector stayed empty. `for-each-ref` now also reports the peeled commit
  (`%(*objectname)`), and a tag row selects that oid; lightweight tags keep
  pointing at their commit directly.

## [1.2.1] — 2026-10-30

### Fixed

- **Custom wallpaper on Windows**: the image was read and persisted but never
  displayed. Chromium — WebView2 on Windows — silently discards CSS custom
  property values above 2 MiB, less than the base64 of an ordinary photo, so
  `--app-bg-image` was dropped while WebKit accepted it. The image is now
  written as a `background-image` on its own layer; the custom splash screen,
  which showed nothing but its veil, gets the same fix.
- **“Create a token” link on Windows**: it opened a File Explorer window
  instead of the forge page. The URL was launched through `explorer.exe`, which
  splits its arguments on commas and treats them as filesystem items — the
  GitLab and GitHub token pages carry comma-separated scopes. Links now go
  through `ShellExecuteW`, the registered `https` handler.

## [1.2.0] — 2026-10-30

### Added

- **Local author avatars (graph)**: at comfortable density every commit node of
  the graph column becomes an initials disc — fill derived from a stable hash
  of the normalised author email over the `--lane-*` palette, lane colour as
  outer ring, label contrast kept at WCAG ≥ 4.5:1 in both themes. Compact
  density and stash nodes keep their original dots.
- **Author tooltip on the graph column**: hovering the graph column sets the
  canvas title to the author name and email of the commit under the pointer.

### Changed

- The author column lists plain author names again; the initials discs live in
  the graph column only. No third-party avatar URL and no CSP change: the
  application stays local-first.

## [1.1.0] — 2026-10-30

### Added

- **Automatic stash on checkout**: switching to a local branch, remote branch
  or detached commit saves staged, unstaged and untracked work in a named stash.
  A failed switch restores the local work; Undo switches back and restores it
  with its staged state. The stash stays available for manual reapplication
  after a successful switch.
- **Favourite repositories**: a dedicated section on the start screen lists up
  to nine favourites, reorderable with explicit up/down actions, each openable
  by click or with `Ctrl/⌘+Alt+1…9`; a star on every recent repository adds or
  removes it. Favourites are also palette entries, and an empty or missing slot
  is reported without opening anything else.
- **Command palette completion**: executed commands are remembered and ranked
  first, an empty palette opens on the most recently used ones, the commands of
  the current view come before the rest, and an unavailable command now states
  why inline. `Fetch every remote` joins the list, so every repository action
  the shell can perform is reachable from the palette.
- **Branch panel**: the history view gains a left-hand list of local and remote
  branches with a search field, so a branch is one click away instead of a
  scroll through the graph. It is toggled from the graph toolbar and starts
  docked only on windows wide enough to keep a readable commit column. The
  current branch is pinned on top, symbolic `origin/HEAD` entries are dropped, a
  local click checks it out and a remote click creates the local branch tracking
  it.
- **Request filters and checkout**: the review list accepts
  `author:`, `label:`, `reviewer:` and `state:`, prefixed with `-` to exclude,
  with completion taken from the loaded requests and an explicit report for an
  unknown token instead of a silently ignored one. Checking out a request
  fetches its branch first — a local switch when it exists, the remote-tracking
  branch promoted to a named local branch otherwise, or a dialog to add the
  fork remote — and can create a new worktree for it.
- **GitLab job control and approval notes**: retry a failed job or cancel a
  running one after confirmation, choose which pipeline the jobs tab shows,
  and attach an optional note to an approval (the approval is kept when the
  note fails).
- **GitHub check badges and run control**: one GraphQL request fills the check
  badge of the whole list page, the run detail lists its jobs and steps with a
  per-step log slice, and a finished run can re-run its failed jobs or cancel a
  running one — refused with a stable code when the run state does not allow it.
- **Review diff and suggestions**: the request detail gains a Diff tab rendered
  by the same viewer as local diffs, so a pull or merge request is read without
  leaving the app. A gutter button on every line composes an inline comment
  anchored on the displayed line number (renames keep the right path on each
  side), GitHub added lines start with a ```` ```suggestion ```` fence, and
  comments queue locally before being published one by one — a failed send stays
  in the queue with its reason instead of disappearing.
- **Refused push recovery**: a push Git rejects no longer stops at an error.
  BeeBranch fetches the target, states how many commits each side is missing,
  then offers the decision Git cannot make — pull (`--rebase`, `--merge` or
  `--ff-only`) immediately followed by the push, a plain retry when nothing is
  missing remotely, or a `--force-with-lease` push behind a typed confirmation
  of the branch name. The expected remote SHA is read right before every send,
  and a lease lost mid-flight is reported as its own error instead of a
  generic non-fast-forward.
- **Squash a selection**: the graph selection bar combines a contiguous range
  into one commit, with the combined messages editable before confirmation.
  Merge commits, gaps and non-descendant ranges are refused with an explicit
  reason; the operation is undoable.
- **Tag lifecycle**: annotate an existing lightweight tag, fast-forward a tag to
  a descendant commit (annotation preserved), and filter tags by name or
  message.
- **Worktrees**: repair moved worktree metadata, remove a worktree together
  with its branch, prune with an expiry and a report of the removed entries,
  and filter the list by path or branch.
- **Submodules**: optional automatic update after a successful fetch or pull,
  recursive option honoured by single-entry actions, explicit `--force` on add
  (never implied), and nested entries indented.
- **Synchronization**: fetch every remote in one action with per-remote
  results, configurable automatic fetch interval, persisted pull strategy, and
  outcome details (tip before/after, remaining distance to upstream).
- **Activity log**: a new panel lists every action the interface issues, with
  its duration and outcome, scoped to the current repository or to the
  application. It is in-memory, bounded to 2000 entries, filterable and
  clearable, and never stores arguments.
- **Commit hooks**: a *Skip hooks* option disables every hook for one commit
  without persisting the choice, and a `git.hooksPath` preference overrides the
  hooks directory for the commit without touching the repository configuration.
- **File preferences**: the read encoding (UTF-8, UTF-16 LE, Windows-1252 or
  automatic detection) is configurable and applied when opening a file; writing
  never re-encodes. Settings expose the hooks path next to it.
- **Shortcuts**: a stored map with duplicate bindings no longer falls back
  silently — the conflicting actions return to their default and the settings
  panel lists them.
- **File history**: a base revision selector, an author colour that is stable
  across reloads, a *View diff* action at the chosen revision, and a per-file
  history entry in the commit panel.
- **Search**: live results after a short debounce (a newer query cancels the
  previous one), and saved searches per repository, creatable, applicable and
  removable from the panel.
- **Diff viewer**: word wrap (persisted; disabled above 600 lines because the
  virtualised renderer needs fixed row heights, with the reason in the tooltip),
  a mini-map showing the viewport and jumping on click, and previous/next file
  navigation.
- **Reference visibility**: hide or show a branch, tag or remote branch from the
  graph; the checked-out branch always stays visible. The isolated filter and
  the hidden references are stored per repository and restored on restart.
  Hiding never touches the repository.
- **Commit signing**: the settings choose to inherit, always or never sign, with
  an optional signing key and format (OpenPGP, SSH, X.509) applied to the
  commits created in the application only. The commit panel shows Git's
  verification code (`G`, `B`, `U`, `N`, …) instead of guessing.
- **In-app file editing**: editing a file opened from a working-tree diff
  switches the diff viewer itself into a full-pane editor — no dialog, no page
  change. The editor is **CodeMirror 6**: syntax highlighting for
  TypeScript/JavaScript (JSX/TSX), Python, Rust, JSON, Markdown, shell and YAML
  (plain text otherwise), line numbers, active line, bracket matching, search,
  tab indentation and a local undo history, themed from the application palette.
  Saving keeps the editor open (the saved bytes become the new baseline) and the
  file's original line endings are re-applied, so a CRLF file stays CRLF. The
  write is atomic, keeps the configured encoding (UTF-8, UTF-16 LE,
  Windows-1252 — an unrepresentable character is refused rather than mangled),
  and carries the SHA-256 of the bytes the editor started from so a file
  modified outside the application is refused instead of overwritten. Markdown
  files get a preview toggle; binary and truncated files are read-only.
  CodeMirror lives in its own chunk, loaded on the first edit.
- **Workspaces**: pick the repositories a batch acts on, choose the pull
  strategy applied to the batch, open the selection in the configured editor,
  export the workspace as a `.code-workspace` document, and import one — invalid
  folders are reported, never guessed. Cloning a missing repository stays manual:
  a workspace stores paths, not remotes.
- **Review workflow**: a pull request can be closed and reopened, have its title
  and description edited, be converted to draft and back, receive a "request
  changes" review with its reason, and be created with reviewers, assignees and
  labels. GitHub exposes the draft toggle through GraphQL only, so that mutation
  is sent there and its refusals are reported verbatim; GitLab has no "request
  changes" state, so the action is disabled there instead of being approximated.
  Approvals list the reviewers who asked for changes.

### Changed

- Development and contributions on `dev`, with local validation and checks on
  PRs to `dev`/`main`. Development pushes no longer start CI.
- Publication after a successful CI run of a push to `main`, at the validated
  commit, only for a version without an existing tag; manual re-run kept from
  `main` for a tag of that branch.
- Pull strategy `pull.rebase=merges` is honoured as `--rebase=merges` instead
  of falling back to a merge.
- Graph: a local branch whose remote-tracking ref sits on the same commit is
  still one pill, and that pill now carries both glyphs (fork and cloud) with a
  tooltip naming the pair — the sync is visible without a second badge.

### Fixed

- **HTTPS synchronization (#8)**: fetch, pull, push and remote SHA checks reuse
  connected GitLab/GitHub credentials when native Git helpers have none. Tokens
  are restricted to their HTTPS host and port, kept in private temporary files,
  and removed after the operation. GitLab OAuth tokens are also reused.

- Interactive rebase: the replacement messages are written inside the Git
  directory and kept until the operation ends, so a paused rebase (conflict,
  `edit` stop) resumes instead of failing on a deleted message file. An `edit`
  stop can now be amended from the rebase panel and finished with Continue.
- Synchronization: Pull and Push emit their operation identifier like Fetch, so
  the cancel button is usable; the branch field now states that Pull integrates
  the chosen remote branch into the current branch and Push publishes the
  current branch under that remote name.
- Worktrees: a detached worktree can no longer be created together with a new
  branch (Git refuses the combination); the form disables the field and the
  backend rejects it with an explicit error.
- Patches: `git apply --3way` implies `--index`, so the confirmation, the
  report and the notice now state that the change is staged.
- Remote URLs: `ssh://git@host/repo` and `https://user@host/repo` are accepted;
  a password configured outside the application is masked before display.
- Tags: the tag can be deleted from a chosen remote without deleting it
  locally; an unknown field on the local deletion is rejected instead of
  silently ignored.
- Submodules: open a submodule as its own repository, and remove it
  (deinit, index, `.gitmodules`, working tree) with a typed confirmation.
- Workspaces: a late status response from a previously selected workspace can
  no longer replace the current one.
- Stash: a `pop` that conflicts reports the conflicts and states that the stash
  was kept.
- Search: path and content results expose their next page like commits.
- File history: the diff view opens the history of the visible file.
- GitLab: inline review comments accept the payload the interface sends
  (`camelCase`); `rebase_merge` is no longer offered since GitLab applies it
  through a separate asynchronous call.
- GitHub: a pull request found outside the cached repositories opens in its own
  repository; CI badges use the loaded checks; discussions and jobs expose
  their next page.
- Clone into an existing parent directory (for example `Dev`): automatic
  creation of the subdirectory named after the repository, with the path
  preview updated according to the project or URL. The other repositories in
  the parent stay untouched; an already populated target subdirectory is still
  refused by Git.

## [1.0.1] — 2026-10-30

### Corrigé

- **Authentification HTTPS (#8)** : fetch, pull, push et la lecture du SHA distant
  réutilisent les identifiants GitLab/GitHub connectés lorsque les helpers Git
  existants n’en fournissent pas. Les tokens PAT et OAuth restent limités à leur
  hôte et port HTTPS, dans des fichiers temporaires privés supprimés après
  l’opération.

## [1.0.0] — 2026-10-29

### Added

- **Internationalized interface (French / English)**: all interface text goes
  through a typed catalogue (`src/i18n/`) — no visible string hard-coded in
  components. The language follows the system on first launch (English outside
  French-speaking systems), is set in Settings → General and persists under
  `ui.language` without restart. Dates and numbers use the active language
  format. Backend error messages are translated by their stable code, and the
  undo/redo labels stored in the database are translated through their
  templates. The splash and the `lang` attribute follow the same language.
- **Workspace selector**: the active workspace stays visible in the tab bar and
  a selector (dropdown or `⌘⇧W`, also present in the command palette) opens the
  repositories of the chosen workspace at once, in the recorded order. An
  already open repository is reused instead of duplicated; tabs specific to
  other workspaces are closed, while a tab with a running Git operation or
  conflicts stays open. The last active repository of the workspace regains
  focus on return, otherwise the first. The active workspace and the last
  repository are persisted (`ui.activeWorkspace`, `ui.workspaceLastRepo`).
- **Public repository under AGPL-3.0**: `LICENSE`, license metadata in
  `Cargo.toml` and `package.json`, public `README`, `CONTRIBUTING.md`,
  `SECURITY.md`, `CODE_OF_CONDUCT.md`, issue and PR templates, Dependabot and
  dependency review.
- **Releases in the main repository**: the `publish` job creates the release in
  `github.repository` with the Actions `GITHUB_TOKEN`; no more mirror
  repository, no more `RELEASE_REPO_TOKEN`. The compiled endpoint and the local
  build fallback point to the same `releases/latest/download/latest.json` URL.
- **GitLab / GitHub onboarding without a new token**: connecting queries
  `git credential fill` for the instance host and reuses the macOS keychain,
  the Windows Credential Manager or `gh auth git-credential`. A "Use my Git
  credentials" button connects an instance without a Personal Access Token; the
  secret stays managed by Git (never copied into the application keychain,
  SQLite or logs). The request is bounded to 5 s, with no terminal prompt or
  GCM window. The form also offers the token creation page with the required
  scopes pre-filled.
- **GitHub sign-in via OAuth device flow**: "Sign in with GitHub" shows a code
  to enter in the browser (`repo read:user` scopes) and only exchanges the
  `device_code` on the backend. The `gho_` token is validated then stored in
  the keychain. The public client ID of the BeeBranch OAuth App (Device Flow
  enabled) is embedded; `BEEBRANCH_GITHUB_CLIENT_ID` points to another app
  (fork, local test). Limited to `github.com`: GHES requires its own OAuth App.
- **GitLab.com sign-in via OAuth device flow**: "Sign in with GitLab.com" shows
  a code to enter in the browser (`api`, `read_user`, `read_repository` scopes)
  and never returns the `device_code` to the frontend. Tokens are stored
  together in the keychain and the access token (2 h) is renewed in the
  background via the refresh token, with rotation; a session expired for good
  emits `gitlab://auth-expired` and returns to the sign-in screen. Enabled via
  `BEEBRANCH_GITLAB_CLIENT_ID` (public Application ID). Limited to gitlab.com:
  a self-hosted instance requires its own OAuth application.

### Changed

- **Sanitization before publication**: removal of the private key archive
  `src-tauri/keys.zip`, anonymization of the self-hosted GitLab instance and of
  local paths in the review evidence.
- **Secondary screens aligned with history**: Merge requests, Pull requests,
  Search, Interactive rebase, File history, Worktrees, Tags, Remotes,
  Submodules, Patches and Synchronization switch to the same visual language
  as the graph. Each screen becomes a full-width surface with a toolbar, dense
  rows separated by a hairline and a tinted selection with an accent bar;
  floating cards and duplicated titles disappear in favor of the view bar.
  Action stacks become intent/control rows, statuses always pair a label with
  their pill, and errors stay displayed instead of scrolling away.
- **Review creation dialog**: creating a merge request or a pull request leaves
  the thread for a dedicated dialog (source, target, title, description, draft,
  merge options), which frees space for the detail.
- **Confirmed destructive actions**: interactive rebase, worktree prune and
  worktree locking require an explicit confirmation; the lock reason is entered
  in the dialog instead of a global field.
- **Search**: filters grouped in a dedicated bar, displayed scope, dense
  results (SHA, paths, lines) and persistent pagination.
- **Synchronization**: progress becomes a full-height side panel with a
  scrolling console and cancellation in the same place.

### Fixed

- **Stashes in the graph**: each stash is now inserted at its date in the
  history instead of being stacked at the top; a stash from last month no
  longer appears above this week's commits. The context menu of a stash row
  offers Apply, Apply and drop and Delete (irreversible confirmation), and the
  stash detail also lists the untracked files, stored in Git's `untracked`
  snapshot.
- **Explicit fast-forward on merge**: merging a branch whose target is an
  ancestor of the source now advances the target to the last source commit,
  without a merge commit. The dialog offers "Fast-forward" or "Merge commit
  (`--no-ff`)", with fast-forward selected when possible; otherwise the reason
  is displayed (the target has N commit(s) missing from the source) and the
  merge commit stays available. The engine passes `--ff`, `--ff-only` or
  `--no-ff` explicitly: `merge.ff=false` in the Git configuration no longer
  turns a requested fast-forward into a merge commit, and `--ff-only` refuses
  before any checkout when the target has diverged
  (`git.merge_not_fast_forward`, alternatives announced).
- **Middle click on the "Open a repository" tab**: the tab now closes on middle
  click, like repository tabs. The launcher was rendered separately and did not
  listen for `auxclick`; it now shares the same gesture and will also block the
  middle-button autoscroll.

## [0.7.2] — 2026-10-29

### Added

- **Custom wallpaper**: Preferences → General accepts an image or an animated
  GIF (png, jpg, gif, webp, avif, bmp, 32 MB maximum) via the native picker.
  The file is never exposed to the webview: the backend reads it and inlines it
  as a `data:` URL, only the path is persisted. Fit (cover, contain, tile), dim
  and blur settings; panels become semi-transparent for as long as the image
  stays readable. The GIF is animated by the webview, with no decoding code.
- **Custom splash screen**: Preferences → General offers a background for the
  launch window, with the same formats, limit and settings (fit, dim, blur) as
  the wallpaper. The splash window reads the `ui.splash` preference over IPC and
  receives the image as a `data:` URL; it stays hidden until the mode is
  resolved, so the default logo never flashes before a custom image. An
  unreadable file at launch silently falls back to the logo, and the selection
  is validated on save.

### Fixed

- **Unusable repository on Windows**: "The repository is not open. Open the
  repository before reading its status." appeared as soon as a repository was
  opened. The session registry was indexed by the path returned by
  `fs::canonicalize` (`\\?\C:\Dev\repo`) while the identifier returned to the
  interface came from `git rev-parse --show-toplevel` (`C:/Dev/repo`): the two
  hashes differed, so state, status, refs and graph never found their session
  again. The registry is now indexed by the session identifier, and
  `RepoId::from_path` normalizes the verbatim prefix, the separator and the
  drive letter case — POSIX paths stay unchanged, so already persisted
  macOS/Linux identifiers are preserved.

## [0.7.1] — 2026-10-29

### Added

- **Repository opening tab**: ⌘/Ctrl + T (and the `+` button) opens the home tab
  with the recent repositories search field focused and a reset query; the
  filter covers the name and the path, the list shows "N of M repositories",
  Enter opens the first result and no match is reported. The shortcut appears
  in Preferences → Shortcuts and in the palette.

### Fixed

- **Fetch, pull and push reported as successful while Git was failing**: the
  engine did not check the exit code of synchronization commands, so a refused
  pull (diverged branch, impossible fast-forward, refused credentials, untracked
  file in the way) displayed "Pull complete." with no error and no change. The
  exit status is now checked and the failure surfaces with the Git output and a
  remediation (`git.pull_not_fast_forward`, `git.pull_strategy_missing`,
  `git.dirty_worktree`, `git.untracked_collision`, `auth.*`…).
- **Visible pull result**: the toolbar states what the pull actually did
  (`Pull: already up to date.`, `Pull: abc1234 → def5678.`, or
  `Incomplete pull: N commits still behind.`) instead of the same
  "Pull complete." in all cases. This message is cleared when switching tabs:
  it no longer describes another repository.
- **Pull strategy respected**: `branch.<name>.rebase` is read before
  `pull.rebase`, then `pull.ff`, as Git does; previously only `pull.rebase` was
  consulted and `--no-rebase` was imposed, which forced a merge on users
  configured for rebase or `pull.ff=only`.

## [0.7.0] — 2026-10-29

### Added

- **Splash screen**: a small frameless window (460 × 280) plays the BeeBranch
  logo animation at launch, then gives way to the main window as soon as the
  interface has performed its first render — the main window stays hidden
  during the animation, with no empty-window flash. The splash screen is styled
  from its first frame, displayed for at least 2.4 s (reduced animation if
  `prefers-reduced-motion`), and an 8 s safety timeout guarantees the main
  window opens even if the frontend does not respond.
- **GitHub integration**: connection to github.com or GitHub Enterprise Server
  via a Personal Access Token (stored in the `beebranch.github` keychain),
  repository listing and search, repository ↔ GitHub project matching, pull
  requests (my PRs, to review, assigned, project), creation, reviews and
  approvals, review comments, CI checks and Actions job logs. The graph badges
  and the clone picker support GitHub in addition to GitLab, without ever
  mixing the two providers (`gh_` instance identifiers, separate session and
  keychain). Limitations accepted from the REST API: thread resolution,
  auto-merge and branch deletion on merge stay in the GitHub interface.
- **Repository opening screen**: the `+` button of the tabs opens an "Open a
  repository" tab that reuses the home screen as in the benchmark client — recent
  repositories, opening a local folder, creating a repository and cloning. The
  clone form is displayed in that tab (the separate clone dialog disappears);
  Escape or the cross close the tab and focus returns to the `+` button.
- **Browser-style repository tabs**: middle click closes the tab, drag and drop
  reorders repositories (insertion indicator, Escape cancels) and the order is
  kept from one session to the next via `ui.openRepos`.
- **Multiple file selection**: checkboxes in "To stage" and "Ready to commit",
  range with Shift+click, grouped Stage / Unstage / Discard actions, and a
  detailed confirmation before a multiple discard.
- **Changed files tree**: "To stage", "Ready to commit" and "Conflicts" group
  by collapsible directory, with single-child directories compacted (`a/b/c`)
  and the file count of each directory. The view option is remembered
  (`ui.status.view`); ignored files remain a flat list.
- **Interactive status bar**: branch, counters, conflicts, running operation
  and GitLab status are clickable; the Operations menu shows the recent journal
  and allows undoing the last operation.
- **Commit from the keyboard**: ⌘/Ctrl + Enter creates the commit from the
  message; the success return allows copying the SHA or undoing the commit.
- **Drawer inspector**: below 1120 px, the commit detail, the comparison and
  the commit preparation are displayed as an overlay without compressing or
  stacking the graph. Escape closes the drawer.
- **Stashes in the graph**: each stash is a node at the top of the history,
  drawn like the benchmark client (rounded dotted square medallion with a chest) and
  labeled with the entered message; its `index` and `untracked` snapshots no
  longer pollute the tree.
- **Full right-click menu on the graph**: the menu of a commit and that of a
  branch cover checkout (list expanded in the menu), worktree, cherry-pick,
  soft or mixed reset, revert, copying the SHA and web links, creating or
  copying a patch, lightweight and annotated tags, fast-forward pull, push,
  upstream, fast-forward / merge / rebase between branches, local, remote or
  both deletions, copying the branch name, pinning to the left, solo and
  opening a merge request. The reset only exposes reversible modes (`--hard`
  stays refused).
- **Pin to the left**: a pinned branch keeps its lane in the first graph column
  from its tip, and the choice is kept per repository (`ui.graph.pins`).
  **Solo** isolates a branch in the graph filter without touching the
  repository.
- **Worktree, tags and patch from the graph**: two dedicated dialogs create a
  worktree at the clicked reference or a tag (annotated with its message) on
  the targeted commit. A commit patch can be saved via the native dialog or
  copied for sharing — no network send.

### Changed

- **Bounded interface zoom**: ⌘/Ctrl + `+` or `-` adjusts the zoom in 10% steps
  between 50% and 200%, ⌘/Ctrl + `0` resets it. The wheel and pinch no longer
  change the zoom, even with ⌘/Ctrl.
- **Graph rounding direction**: a branch that joins its parent keeps its column
  up to the parent line and curves above the median, instead of leaving its
  column on the starting commit line. Only a secondary parent opens a column
  under the commit. The drawing takes the direction of the benchmark client's junctions.
- **Progressive toolbar**: Fetch, Pull and Push keep their labels; secondary
  actions switch to icons then into the Actions menu. The "Search" button
  becomes "Commands" to distinguish it from Git search.
- **Feedback**: short flash on staging, operation-change animation and
  discreet appearance of commit success.

## [0.6.4] — 2026-10-28

### Added

- **Local repository creation**: "Create a local repository…" initializes a
  Git repository in a new or existing unversioned folder, with optional initial
  branch and path preview. Present files stay untracked; an existing repository
  (worktree or bare) is refused. The repository opens immediately in a new tab.
- **Interface zoom**: ⌘/Ctrl + `+` or `-` adjusts the native zoom in 20% steps,
  ⌘/Ctrl + `0` resets it. Ctrl + wheel also works on macOS and Linux; the
  shortcuts are recalled in the settings.

## [0.6.3] — 2026-10-28

### Added

- **Amend from the graph or the diff**: the context menu of a HEAD commit and
  its name in the diff offer "Amend this commit…". The dialog reuses the
  message (editable), includes staged files, signals the history rewrite and
  goes through the existing amend flow (hooks, signature, undo). The action
  only appears for HEAD and outside a Git operation.
- **Rendered Markdown files**: in the diff of a `.md` file, the "Rendered"
  button displays the formatted document (headings, lists, tables, code)
  instead of the patch. The content is read at the diff revision — working
  copy, index, commit or end of a comparison — and the return to "Diff" is
  immediate. Raw HTML is ignored, images stay blocked and only `https` links
  open in the system browser.

### Changed

- **A→B comparison: the graph footer fades out**: during a comparison, the
  status row under the commits disappears to leave the full useful height to
  the inspector and the patch, then returns when the comparison closes.

### Fixed

- **Release notes rendered as Markdown**: the signed manifest carries the notes
  from `docs/releases/*.md`, but the settings displayed them as-is. They are now
  rendered: headings, lists, bold and code, without ever injecting raw HTML.
- **Double-click on a remote branch of a shared commit**: double-clicking in
  the graph activated the first reference decorating the line instead of the
  targeted badge, so sometimes another local branch at its current commit. The
  badge under the cursor is now resolved; a lagging local tracking branch is
  still placed back on the remote commit before checkout.
- **A clicked file in a commit opens its own diff**: the path was correctly
  passed by the commit detail, but the diff command ignored it for the `commit`
  target and returned the whole commit patch, whose view always displayed the
  first file. The path now filters the output, root commit without parent
  included.

## [0.6.2] — 2026-10-28

### Added

- **Comparison of two commits only (⌘/Ctrl+click)**: after clicking a commit,
  ⌘+click (Ctrl+click on Windows/Linux) on another opens the A → B diff between
  those two trees, even if commits lie between them. The comparison lists only
  the two endpoints and the selection contains only them, which also applies to
  Cherry-pick and Revert; Shift+click keeps the range selection.

### Changed

- **Compact branch list on hover**: the header (SHA) and the footer disappear,
  the type label leaves each row and only the icon and the name remain, on
  24 px rows and a width adjusted to the longest name (260 px maximum). The
  type and the double-click remain available in the tooltip and the accessible
  label of each row.

### Fixed

- **A→B comparison diff finally readable**: the patch is no longer rendered
  under the file list, in the narrow inspector where the header, the commits
  and the list left it only a few pixels. The list now fills the inspector
  height and scrolls.
- **Clicking a compared file opens its diff in the central region**, in place
  of the graph, with the file path and its close button; a second click on the
  same row, the × button or a click on a commit brings the graph back. The
  comparison and its list stay displayed on the right.
- **`origin/HEAD` no longer decorates commits**: this symbolic reference
  designates the remote default branch, already displayed on the same commit;
  Git nevertheless includes it in its decorations. The badges and the hover
  list now hide it, which removes a misleading "remote" row.

## [0.6.1] — 2026-10-28

### Added

- **Commit range selection**: after a click, Shift+click on another commit
  selects all commits between the two, from the anchor toward the click;
  Shift+↑/↓ extends the range from the keyboard. The selection is ordered from
  oldest to newest, which is the application order of Cherry-pick and Revert,
  and the A→B diff opens on the range.

### Changed

- **Comparison panel readable like the benchmark client**: the header announces the
  number of selected commits and "Diff of N commits", then lists each compared
  commit (subject, date, author, SHA) from newest to oldest. Files go from a
  flat list to a collapsible tree, single-child directories compacted
  (`src/app/components`), with a Path / Tree toggle; the open file keeps its
  path and its statistics above the diff. In Unified mode, changed words are
  now underlined as in Side by side.
- **"Compare" on the whole selection**: beyond two checked commits, the button
  compares the selection from oldest to newest instead of requiring exactly
  two commits; the order list compacts to `N commits · sha…sha` so it no longer
  displays one chip per commit.

## [0.6.0] — 2026-10-28

### Added

- **Update installed from the header**: a notification offers the signed
  version as soon as it is published, with the real download progress and a
  possible postponement; the update icon in the top bar launches the signed
  package directly then the restart. The Profiles page keeps its explicit flow
  with confirmation.
- **A→B comparison in the history**: Shift+click on a second commit (or
  "Compare A→B" in multiple selection) opens the diff in the inspector, to the
  right of the graph, without leaving the History view. A↔B inversion and
  full-screen opening remain available.
- **Date and time in the history**: the Date column displays the local commit
  time in addition to the day (`Oct 28, 2026 14:32`). Default width raised to
  128 px and floor to 112 px so the timestamp fits on one line; still
  resizable and resettable.

### Changed

- **Graph at benchmark level**: constant 22 px spacing and a column widened
  with the history (up to 420 px) instead of squeezing eighteen lanes into
  150 px. Parent edges leave the dot horizontally and join their lane through
  a 7 px rounded elbow, instead of an S curve crossing the whole row. Each lane
  carries its endpoints (`rails`): it opens on the commit that creates it and
  stops on the one it reaches. 11 px commit dots, saturated eight-lane palette
  (contrast ≥ 4.9:1 on the dark background as well as the light one) and
  drawing bounded to the graph column.
- **Commit tooltip**: hovering no longer opens a popup when the subject fits in
  the column; it only appears if the subject is truncated at render time, after
  each resize.

### Fixed

- **Merge reduced to a fast-forward**: "Merge" advanced the target without
  creating a merge commit as soon as a fast-forward was possible, so the graph
  did not show that the branch had joined the other. "Merge" now passes
  `--no-ff` and produces a real merge commit; the "Fast-forward" entry stays
  available for an explicit fast-forward. The confirmation preview announces
  which of the two will happen.
- **Double-click on a desynchronized remote branch**: if a local branch already
  tracks that reference, its tip is placed back on the remote commit before
  checkout, then the branch is activated — including when it is already the
  current branch. The operation remains undoable (previous tip and active
  branch restored). A checkout that would overwrite local changes is refused
  by Git.
- **Update progress**: the plugin reports the size of each received fragment,
  not the total; fragments are now accumulated to display an exact percentage.

## [0.5.1] — 2026-10-28

### Added

- **Compare two commits with Shift+click**: after selecting a commit,
  Shift+click on a second one directly opens the A → B diff in the Comparison
  view, without going through "Multiple selection". The first selected commit
  (or the last checked) serves as the base; the pair stays selected in the
  graph.

### Changed

- **History graph redrawn**: branch colors stay confined to the graph column.
  The tinted bands that colored the whole row disappear; selection is marked by
  a slight surface relief and the accent marker on the left of the row. Lanes
  are drawn with a single continuous stroke, without stacked transparency:
  forks no longer form darker patches where a curve covered a lane. Parent
  curves are smoothed, commit dots are drawn after all edges (no lane covers
  them any more) and the light grey halo around each dot is replaced by a ring
  in the background color, which cleanly interrupts the lane.

### Fixed

- **Current branch label (HEAD) unreadable in the graph**: the text and the
  icon were painted in the accent yellow on an accent yellow background
  (contrast ≈ 1.2:1). They now use `--accent-contrast`, like all accent-filled
  controls in the application (contrast ≈ 10:1).

### Distribution

- **Signed and notarized macOS build**: `Developer ID Application` signature
  with hardened runtime, Apple notarization and stapling of the app and the
  DMG. Gatekeeper no longer requires a workaround on first launch.
- CI notarization uses an App Store Connect API key
  (`APPLE_API_KEY` / `APPLE_API_ISSUER` / `APPLE_API_KEY_P8`) instead of an
  app-specific password.
- The signing identity changes compared with previous versions: macOS may ask
  again for keychain and chosen folder access on first launch.

### Internal

- The headless visual proof (`scripts/ui-smoke.mjs`) renders a two-lane history
  with a merge every six rows: forks, curves and dots are covered by the
  captures, no longer a single straight row.

## [0.5.0] — 2026-10-28

### Added

- **Resizable interface**: drag the separators to adjust the navigation
  (180–420 px), the References column, the graph width, the Author and Date
  columns, as well as the commit detail or preparation panel (300–760 px).
  Columns reset by double-clicking a separator or via "Reset columns"; all
  widths are remembered and re-clamped to the window size. ←/→ arrow keys on a
  separator.
- **Comparison between two commits in the history**: select a commit then
  Shift+click on a second one: the diff opens immediately in the Comparison
  view. With "Multiple selection" enabled, check two commits then click
  "Compare A → B". The diff direction follows the selection order (first
  commit → second commit), without mutating the repository.
- **Date column in the history**: the commit date (committer, not the author)
  is always displayed to the right of the author. The former "Date" display
  option disappears.
- **GitLab connection inherited from Git**: at startup, HTTPS credentials
  already configured for Git are detected read-only
  (`url.<base>.insteadOf` and `store` helper files, including
  `~/.git-credentials`). An existing `glpat-` is therefore enough to list
  projects and clone without re-entering a token; the secret stays in memory,
  is neither copied into the keychain nor logged. A GitHub credential is never
  confused with GitLab, and a configured instance is never switched to another
  host.
- **Native folder picker for cloning**: the destination field offers
  "Browse…" (the OS folder picker) and appends the repository name to the
  chosen folder; manual entry remains possible.

### Changed

- **Merge possible with pending changes**: dragging one branch onto another
  now merges even with uncommitted modifications. Tracked changes are stashed
  automatically (`BeeBranch auto-stash …`), the merge runs, then the stash is
  reapplied immediately. If the merge or the reapplication conflicts, the stash
  is kept and its picker is displayed; undo reapplies the stash instead of
  losing the modifications. Rebase stays refused on a dirty worktree.
- **Graph and branches as close as possible to the benchmark client**: each commit is a
  band tinted with its branch color, references become pills colored by type
  (local branch, remote, tag, HEAD), several references are displayed side by
  side with a `+N` for the rest, nodes have a ring that detaches them from the
  lanes (accent halo for HEAD) and the branch column adapts to label length
  without crushing the message.

### Fixed

- **Local changes visible without fetch**: the file watcher now invalidates the
  repository state, not only the working copy, for every file write and every
  index modification. The "Local changes" summary (staged/modified/new) and the
  status bar therefore refresh as soon as a file is modified or an external
  `git add` is run, without manual refresh.

### Verified

- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D
  warnings`, `cargo test --workspace`: 367 tests green.
- `npm run build`, `npm run lint`, `npm run ui:smoke`: resizable and remembered
  columns, Date column, multiple selection and A → B comparison, summary
  refresh after a `repo://changed` of type worktree, graph and diff captures.
- `npm run audit:telemetry`: no telemetry reference.
- `./target/debug/beebranch --version` answers `BeeBranch 0.5.0`.

## [0.4.4] — 2026-10-28

### Verified

- Second control release, with no functional change: confirms on a real machine
  the update icon in the header (it did not appear in 0.4.3, which was already
  the latest published version), the automatic restart after installation and
  the persistence of keychain authorization from one version to the next.

## [0.4.3] — 2026-10-28

### Verified

- Control release with no functional change: validates on a real machine the
  update icon in the header, the automatic restart after installation, the
  persistence of keychain authorization beyond an update, and the signed
  rollback to 0.4.2.

## [0.4.2] — 2026-10-28

### Added

- **Update in the header**: a download icon appears in the top bar as soon as a
  version is published (accent dot, accessible label). The click opens
  Settings → Updates. Silent check at startup, on focus return and every six
  hours.
- **Automatic restart after installation**: the application relaunches itself
  on the new version; the button shows "Restarting…" during the switch. Same
  for rollback.

### Changed

- **macOS signing**: bundle signed with the team's Apple Distribution identity,
  hence stable from one build to the next. Keychain authorizations are
  remembered: no more keychain password request on each launch. The package
  remains unnotarized.

## [0.4.1] — 2026-10-28

### Changed

- **Graph references**: a local branch and its remote mirror placed on the same
  commit (`main`, `origin/main`) count as a single reference — no more `+1` or
  hover menu, the name and type remaining in the tooltip. Badge and menu
  distinguish local, remote and tag by an icon (fork, cloud, label). A branch
  ahead or behind stays displayed on both commits concerned, each with its
  badge.

## [Unreleased] — action bar, branches in the graph, commit detail

### Changed

- **History / commit input**: canvas kept in the viewport by sticky
  positioning, without deferred translation after scrolling. Avoids shifted
  transient images during repaints of the commit panel. Regression checked
  before the next redraw and during input.

- **Settings / Profiles**: saved profiles presented separately, identity and
  preferences grouped in a two-column form, aligned controls and actions at the
  bottom of the form. Editing with direct access to the form, cancellation and
  field preservation on failure. Captures after scrolling and
  creation/editing checks at three widths.

- **Navigation and secondary screens**: History placed first in the navigation
  and the palette. Contextual headers, panels, forms, selections and tabs
  harmonized with History. Persistent labels for Stash, Synchronization, Tools
  and workspace creation; stash actions in French, guided empty states and
  adaptation to narrow windows.
- **UI verification**: captures of the 17 secondary screens at 1440, 1024 and
  390 px, horizontal overflow and active navigation checks.

- **Repository action bar**: 46 px, icon + label actions on a single row, compact
  repository/branch selectors. Labels switch to icons below 1060 px; no
  horizontal scrollbar at 960 px.
- **GitLab connection**: the page stacks the connection and the projects (two
  columns) then the merge requests full width. Cards are no longer crushed at
  34 px and the MR creation form breathes.
- **Commit detail**: sha / references / subject / metadata header, message body
  without repeating the subject, files with status badge, directory truncated
  before the name, aligned additions/deletions and commit total.
- **Branch drag and drop**: dropping a reference onto another local branch
  opens a menu (fast-forward when possible, merge, rebase, compare). A preview
  (commits ahead/behind, fast-forward, branch checkout, modified worktree)
  precedes any mutation; Escape or a repository outside the target cancels.
  Halo on the target and drag label during the operation.
- **Comparison / code**: commit header (sha, subject, author, date), file bar
  (status, path, +/−, hunk count), file list that no longer overflows, syntax
  highlighting (Dart included), old and new line numbers in unified mode,
  separate "Old / New" columns in side by side, changed words highlighted,
  sticky hunk headers, horizontal scrolling instead of an ellipsis, mode labels
  in French and a clean footer.

### Removed

- **"Branches" view**: removed from the navigation, the shortcut and the
  palette. Creation happens in the tree (`+` button of the Branches / tags
  column, context menu of a commit, ⌘B) and branch actions (checkout, rename,
  delete local/remote, merge into current, compare to HEAD) are in the context
  menu of a reference.

### Fixed

- **Update endpoint**: the signed manifest URL is now a single source
  (`BEEBRANCH_UPDATE_ENDPOINT`, injected by CI) used by display, verification,
  download and rollback; previously only the display followed the variable and
  the request came from `tauri.conf.json`. A non-HTTPS endpoint outside
  loopback is refused (`update.invalid_endpoint`). Manifests are hosted on
  GitHub Releases.
- **Fetch without flicker**: a repository refresh keeps the commit page and the
  inspector on screen during reloading (stale-while-revalidate) instead of
  emptying the graph and displaying "Loading commit…". Switching repository,
  filter or branch still empties the previous page.
- Unified diff context rows display their content again (they were empty) and
  carry both line numbers.
- No more fleeting scrollbars when clicking a tab: the press return no longer
  uses `transform`, focus is a `box-shadow` ring and banners only scroll on one
  axis.

## [0.4.0] — 2026-10-27

### Added — P3

- **Explicit undo / redo**: complete Git matrix (commit, amend, checkout,
  branches, tags, remotes, stash create, worktrees, merge/rebase/cherry-pick/
  revert finished or in progress via typed abort, soft/mixed reset).
  Fingerprints of HEAD/index/status/refs/affected files, preconditions, no
  application backups, bounded redo, SQLite journal of the steps, recovery
  panel with command and SHA, interrupted restoration not retried at startup.
  Irreversible actions (discard, reset --hard, stash drop/apply/pop, fetch,
  push, submodule update) are never offered.
- **Drag & drop**: branch onto branch (merge/rebase) with preview (commits,
  fast-forward, worktree, concurrent extraction), mandatory confirmation,
  cancellation without mutation, visible conflicts; reordering of the rebase
  plan commits by drag and drop.
- **Design system**: spacing/typography/depth/motion tokens, compact or
  comfortable density, light/dark/system themes, dialog and button primitives,
  short animations disabled by `prefers-reduced-motion`.
- **Large repositories**: `git log` streamed by the graph, `index:sha` cursor;
  deep pages no longer walk the prefix. `linear-1m` PERF-03: 38.6 s → 18 ms
  for 10 pages (local measurement).
- **Workspaces**: local groups bounded to 20 repositories, multi-repository
  fetch/pull (4 workers), per-repository result, isolated failure, sessions
  closed after the action, explicit pull confirmation.
- **Accessibility**: skip link, visible focus, focus trap/restore in all
  dialogs, roles and labels, error announcements, verified contrasts (text
  ≥ 7:1, muted ≥ 4.5:1, lanes ≥ 3:1) in both themes, automated audit of the
  main views.
- **Distribution**: Windows/macOS/Linux packaging, macOS signing/notarization,
  Windows signing, signed update artifacts, `latest.json` manifest, signed
  rollback via `rollback.json`, release notes, anti-telemetry audit. A missing
  or invalid signature is refused.

### Verified

- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -D
  warnings`, `cargo test --workspace`.
- `npm run build`, `npm run lint`, `npm run ui:smoke`: 113 UX checks including
  undo, drag & drop, preview without mutation, workspaces, density, contrasts,
  a11y audit, signed updates.
- `node scripts/audit-no-telemetry.mjs`: no telemetry reference.
- PERF-03 benchmark before/after on `linear-100k` and `linear-1m`.

### Known limitations

- Rollback and installation on a clean machine are exercised by the release CI
  matrix; the development environment cannot sign or install a production
  bundle.
- The log stream keeps one `git log` process per active session; it is
  cancelled when the session closes.

# Changelog

## [0.3.0] — 2026-10-27

### Added — P2

- **Interactive rebase**: plan generated by the application (pick/reword/
  squash/fixup/edit/drop), reordering, custom messages via
  `GIT_SEQUENCE_EDITOR` + `commit --amend -F`, visible conflicts,
  continue/skip/abort, strict validation of the plan against
  `rev-list upstream..HEAD`.
- **3-panel conflicts**: base/ours/theirs + editable result, acceptance of one
  version, combination, raw editing, marker detection, explicit refusal of
  binaries and files > 8 MiB, atomic write preserving CRLF/LF, marking resolved
  in the index.
- **Cherry-pick / revert**: ordered selection, range, conflicts,
  continue/skip/abort, refusal of a concurrent operation or dirty worktree.
- **Worktrees**: list with status per worktree, creation, opening in a tab,
  lock/unlock, prune, confirmed deletion (path entry if dirty).
- **File history and blame**: rename tracking, limits (500 commits /
  2,000 lines), navigation to the commit.
- **Deep search**: message, author, SHA, path, bounded and cancellable content
  (`git grep` 20 s), date/author/path filters, displayed scope.
- **Command palette and shortcuts**: fuzzy search, unavailable actions
  explained, configurable shortcuts without silent duplicates, help.
- **Advanced GitLab**: inline discussions anchored on `diff_refs` (creation,
  reply, resolution), approvals with feature detection, merge by SHA
  (405/406/409 explained), bounded jobs and logs.
- **Submodules**: statuses, add, bounded recursive init/update, sync, explicit
  pointer.
- **Tags and remotes**: annotated tags (message/tagger), explicit deletion and
  push, remote management, refusal of URLs containing a password, prune.
- **Profiles**: Git identity, preferences, GitLab instance per profile, tokens
  isolated in the keychain, application of the identity to the repository.
- **Patches**: creation from worktree/index/commit/range, visible provenance,
  verified application without alteration in case of conflict, binaries
  refused, explicit export.
- **Secrets**: development builds store the GitLab token in a 0600 file
  (`secrets-dev.json`) instead of the macOS keychain, whose ACL is invalidated
  on every unsigned recompilation ("Always allow" asked again on every launch).
  A one-shot migration copies the existing token then no longer reads the
  keychain. Release builds keep the keychain.
- **Cloning**: home screen without marketing copy, choice of a local repository
  or clone of a GitLab project accessible to the user (search, SSH/HTTPS URL
  filled automatically), optional branch/depth/submodules, validated absolute
  destination, no overwriting of an existing folder.
  HTTPS uses the GitLab token via a temporary `GIT_ASKPASS` helper (0600),
  never in the URL/argv; SSH errors (known_hosts, publickey) and HTTPS are
  explained separately.
- **Design**: complete redesign of the shell and screens after the reference
  mockup (palette, density, panels, command palette, themes).
  **Bundled Geist / Geist Mono typography**, 13 px base, secondary text
  contrast raised to ≥ 7:1 in both themes (verified by the smoke test).

### Verified

- `cargo test --workspace`: 313 tests green (including 18 P2 Git scenarios and
  10 advanced GitLab contracts).
- `npm run build`, `npm run lint`, `npm run ui:smoke`: graph, diff, staging,
  P1 navigation and 9 P2 screens (conflicts, rebase, worktrees, tags, remotes,
  submodules, patches, blame, profiles) with conflict resolution exercised,
  Geist font loaded and side contrast ≥ 7:1 in dark/light.

### Known limitations

- Rebase drag & drop stays in P3; reordering is done with the arrow keys.
- The 3-way merge of a patch may still fail after `--check` on extreme drift;
  the error is explicit and the patch is not replayed.
- P2-T01 to T14 are covered in behaviour and tests; human dogfooding remains to
  be scheduled.

## [0.2.0] — 2026-10-27

### Added — P1

- **Index**: staging/unstaging per file, hunk and line via a patch engine
  (`git diff` → reduced patch → `git apply --check` → `git apply`), SHA-256
  fingerprints, confirmed irreversible discard, explicit `.gitignore`. CRLF,
  missing final newline, executable mode, Unicode and renames covered.
- **Commit**: message on stdin, amend with or without keeping the message, Git
  hooks executed and output displayed, identity preflight, signing delegated
  to Git (`commit.gpgsign`, `user.signingkey`, `gpg.format`), no `--no-verify`.
- **Branches**: creation, checkout, rename, local/remote deletion, upstream,
  ahead/behind comparison, preflight merged/current/worktree.
- **Synchronization**: streamed fetch/pull/push, pull depth (`pull.rebase`),
  explicit `--force-with-lease` with expected SHA, cancellation, remote
  revalidation after a cancelled push, auth/SSH/non-fast-forward errors.
- **History**: merge/rebase, conflicts, `continue`/`skip`/`abort`, marking
  resolved, recovery after restart, refusal of a second operation.
- **Stash**: creation (explicit untracked), list, apply/pop, conflicting pop
  leaving the stash intact, confirmed drop with recoverable SHA.
- **Multi-repository**: tabs, isolated sessions, closing with confirmation if
  an operation/conflict is running, restoration of the tabs and of the active
  tab.
- **Search**: message/author/SHA, explicit depth, pagination, cancellation, no
  implicit full read.
- **Graph**: branch/all refs (stash) filters, context menu
  checkout/branch/comparison/copy SHA/MR, MR/CI badges, refresh.
- **GitLab**: MR list (scopes), detail, creation with verification of the
  pushed branch, browser opening, pipelines and CI badge, 30 s polling active
  only when the window is visible, repository ↔ project matching.
- **Destructive safety**: centralized policy (`Confirmation`, name entry),
  SQLite journal of actions, no application backups.
- **External tools**: editor/terminal/diff/merge detection, argv configuration
  without a shell, opening at the right worktree, diff/merge with placeholders.
- **Benchmarks**: PERF-07 (partial staging) and PERF-10 (fetch + refresh)
  measurable and integrated into the reduced set.

### Verified

- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -D
  warnings`, `cargo test --workspace` (dedicated P1 tests included).
- `npm run lint`, `npm run build`, `npm run ui:smoke` (graph, diff, line
  staging, P1 navigation).
- PERF-07 and PERF-10 scenarios measured (`target/bench-perf07.json`,
  `target/bench-perf10.json`).
- Full automated workflow: branch → partial staging → commit → stash → push →
  conflicting merge → resolution → continue → fetch.

### Known limitations

- P1-T14 (dogfooding by three developers) is not executed in this environment:
  the report and the protocol are in `docs/reviews/p1-dogfooding.md`.
- The `--all-reduced --assert` baseline keeps PERF-05/06 measured on a calmer
  machine; the new P1 scenarios comply with their absolute budgets.


## [0.1.0] — 2026-10-27

### Added — P0

- Rust workspace (`core`, `git`, `gitlab`, `store`, `app`, `bench`) and a
  Tauri 2 / React 19.3 shell with a restrictive CSP.
- Single Git CLI engine: argv allowlist, controlled environment, bounded
  capture, streaming, cancellation, timeouts, centralized redaction, capability
  detection (Git ≥ 2.34).
- Worktree-aware sessions: discovery (worktree, common dir, bare, submodule),
  intermediate state (merge, rebase, cherry-pick, revert, sequence, bisect,
  conflicts, locks), watcher with debounce and targeted invalidation,
  serialized mutation queue, generations.
- Read model: refs, `--porcelain=v2 -z` status, paginated log, commit detail,
  unified diff with limits, binary files, CRLF, Unicode, missing final newline.
- Frontend prototypes: virtualized canvas graph with Rust lanes and frame
  timing, hunk/inline/split diff with windowing and limited highlighting.
- Self-hosted GitLab REST v4: URL normalization, PAT in the keychain (native
  `apple-native`/`windows-native`/`sync-secret-service` features), `GET /user`
  validation, internal CA, paginated projects, ETag cache, error mapping
  401/403/404/409/422/429/5xx. Validated live on GitLab 19.2.9.
- Errors and recovery: `AppError` taxonomy, mapping of known Git errors,
  SQLite journal, detection of interrupted operations, recovery panel, redacted
  diagnostics export.
- Benchmark harness: deterministic corpus (10k→1M commits, branches, merges,
  files, diff, CRLF, worktrees), PERF-01..12 scenarios (07 and 10 declared P1),
  versioned JSON reports, baseline and CI thresholds, nightly job.

### Verified

- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -D
  warnings`, `cargo test --workspace`, `npm run lint`, `npm run build`.
- Reduced benchmark set under the thresholds of the versioned baseline.
## [0.3.0] — 2026-10-27

### Added — P2

- **Interactive rebase**: plan generated by the application (pick/reword/
  squash/fixup/edit/drop), reordering, custom messages via
  `GIT_SEQUENCE_EDITOR` + `commit --amend -F`, visible conflicts,
  continue/skip/abort, strict validation of the plan against
  `rev-list upstream..HEAD`.
- **3-panel conflicts**: base/ours/theirs + editable result, acceptance of one
  version, combination, raw editing, marker detection, explicit refusal of
  binaries and files > 8 MiB, atomic write preserving CRLF/LF, marking resolved
  in the index.
- **Cherry-pick / revert**: ordered selection, range, conflicts,
  continue/skip/abort, refusal of a concurrent operation or dirty worktree.
- **Worktrees**: list with status per worktree, creation, opening in a tab,
  lock/unlock, prune, confirmed deletion (path entry if dirty).
- **File history and blame**: rename tracking, limits (500 commits /
  2,000 lines), navigation to the commit.
- **Deep search**: message, author, SHA, path, bounded and cancellable content
  (`git grep` 20 s), date/author/path filters, displayed scope.
- **Command palette and shortcuts**: fuzzy search, unavailable actions
  explained, configurable shortcuts without silent duplicates, help.
- **Advanced GitLab**: inline discussions anchored on `diff_refs` (creation,
  reply, resolution), approvals with feature detection, merge by SHA
  (405/406/409 explained), bounded jobs and logs.
- **Submodules**: statuses, add, bounded recursive init/update, sync, explicit
  pointer.
- **Tags and remotes**: annotated tags (message/tagger), explicit deletion and
  push, remote management, refusal of URLs containing a password, prune.
- **Profiles**: Git identity, preferences, GitLab instance per profile, tokens
  isolated in the keychain, application of the identity to the repository.
- **Patches**: creation from worktree/index/commit/range, visible provenance,
  verified application without alteration in case of conflict, binaries
  refused, explicit export.
- **Secrets**: development builds store the GitLab token in a 0600 file
  (`secrets-dev.json`) instead of the macOS keychain, whose ACL is invalidated
  on every unsigned recompilation ("Always allow" asked again on every launch).
  A one-shot migration copies the existing token then no longer reads the
  keychain. Release builds keep the keychain.
- **Cloning**: home screen without marketing copy, choice of a local repository
  or clone of a GitLab project accessible to the user (search, SSH/HTTPS URL
  filled automatically), optional branch/depth/submodules, validated absolute
  destination, no overwriting of an existing folder.
  HTTPS uses the GitLab token via a temporary `GIT_ASKPASS` helper (0600),
  never in the URL/argv; SSH errors (known_hosts, publickey) and HTTPS are
  explained separately.
- **Design**: complete redesign of the shell and screens after the reference
  mockup (palette, density, panels, command palette, themes).
  **Bundled Geist / Geist Mono typography**, 13 px base, secondary text
  contrast raised to ≥ 7:1 in both themes (verified by the smoke test).

### Verified

- `cargo test --workspace`: 313 tests green (including 18 P2 Git scenarios and
  10 advanced GitLab contracts).
- `npm run build`, `npm run lint`, `npm run ui:smoke`: graph, diff, staging,
  P1 navigation and 9 P2 screens (conflicts, rebase, worktrees, tags, remotes,
  submodules, patches, blame, profiles) with conflict resolution exercised,
  Geist font loaded and side contrast ≥ 7:1 in dark/light.

### Known limitations

- Rebase drag & drop stays in P3; reordering is done with the arrow keys.
- The 3-way merge of a patch may still fail after `--check` on extreme drift;
  the error is explicit and the patch is not replayed.
- P2-T01 to T14 are covered in behaviour and tests; human dogfooding remains to
  be scheduled.

## [0.2.0] — 2026-10-27

### Added — P1

- **Index**: staging/unstaging per file, hunk and line via a patch engine
  (`git diff` → reduced patch → `git apply --check` → `git apply`), SHA-256
  fingerprints, confirmed irreversible discard, explicit `.gitignore`. CRLF,
  missing final newline, executable mode, Unicode and renames covered.
- **Commit**: message on stdin, amend with or without keeping the message, Git
  hooks executed and output displayed, identity preflight, signing delegated
  to Git (`commit.gpgsign`, `user.signingkey`, `gpg.format`), no `--no-verify`.
- **Branches**: creation, checkout, rename, local/remote deletion, upstream,
  ahead/behind comparison, preflight merged/current/worktree.
- **Synchronization**: streamed fetch/pull/push, pull depth (`pull.rebase`),
  explicit `--force-with-lease` with expected SHA, cancellation, remote
  revalidation after a cancelled push, auth/SSH/non-fast-forward errors.
- **History**: merge/rebase, conflicts, `continue`/`skip`/`abort`, marking
  resolved, recovery after restart, refusal of a second operation.
- **Stash**: creation (explicit untracked), list, apply/pop, conflicting pop
  leaving the stash intact, confirmed drop with recoverable SHA.
- **Multi-repository**: tabs, isolated sessions, closing with confirmation if
  an operation/conflict is running, restoration of the tabs and of the active
  tab.
- **Search**: message/author/SHA, explicit depth, pagination, cancellation, no
  implicit full read.
- **Graph**: branch/all refs (stash) filters, context menu
  checkout/branch/comparison/copy SHA/MR, MR/CI badges, refresh.
- **GitLab**: MR list (scopes), detail, creation with verification of the
  pushed branch, browser opening, pipelines and CI badge, 30 s polling active
  only when the window is visible, repository ↔ project matching.
- **Destructive safety**: centralized policy (`Confirmation`, name entry),
  SQLite journal of actions, no application backups.
- **External tools**: editor/terminal/diff/merge detection, argv configuration
  without a shell, opening at the right worktree, diff/merge with placeholders.
- **Benchmarks**: PERF-07 (partial staging) and PERF-10 (fetch + refresh)
  measurable and integrated into the reduced set.

### Verified

- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -D
  warnings`, `cargo test --workspace` (dedicated P1 tests included).
- `npm run lint`, `npm run build`, `npm run ui:smoke` (graph, diff, line
  staging, P1 navigation).
- PERF-07 and PERF-10 scenarios measured (`target/bench-perf07.json`,
  `target/bench-perf10.json`).
- Full automated workflow: branch → partial staging → commit → stash → push →
  conflicting merge → resolution → continue → fetch.

### Known limitations

- P1-T14 (dogfooding by three developers) is not executed in this environment:
  the report and the protocol are in `docs/reviews/p1-dogfooding.md`.
- The `--all-reduced --assert` baseline keeps PERF-05/06 measured on a calmer
  machine; the new P1 scenarios comply with their absolute budgets.


## [0.1.0] — 2026-10-27

### Added — P0

- Rust workspace (`core`, `git`, `gitlab`, `store`, `app`, `bench`) and a
  Tauri 2 / React 19.3 shell with a restrictive CSP.
- Single Git CLI engine: argv allowlist, controlled environment, bounded
  capture, streaming, cancellation, timeouts, centralized redaction, capability
  detection (Git ≥ 2.34).
- Worktree-aware sessions: discovery (worktree, common dir, bare, submodule),
  intermediate state (merge, rebase, cherry-pick, revert, sequence, bisect,
  conflicts, locks), watcher with debounce and targeted invalidation,
  serialized mutation queue, generations.
- Read model: refs, `--porcelain=v2 -z` status, paginated log, commit detail,
  unified diff with limits, binary files, CRLF, Unicode, missing final newline.
- Frontend prototypes: virtualized canvas graph with Rust lanes and frame
  timing, hunk/inline/split diff with windowing and limited highlighting.
- Self-hosted GitLab REST v4: URL normalization, PAT in the keychain (native
  `apple-native`/`windows-native`/`sync-secret-service` features), `GET /user`
  validation, internal CA, paginated projects, ETag cache, error mapping
  401/403/404/409/422/429/5xx. Validated live on GitLab 19.2.9.
- Errors and recovery: `AppError` taxonomy, mapping of known Git errors,
  SQLite journal, detection of interrupted operations, recovery panel, redacted
  diagnostics export.
- Benchmark harness: deterministic corpus (10k→1M commits, branches, merges,
  files, diff, CRLF, worktrees), PERF-01..12 scenarios (07 and 10 declared P1),
  versioned JSON reports, baseline and CI thresholds, nightly job.

### Verified

- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -D
  warnings`, `cargo test --workspace`, `npm run lint`, `npm run build`.
- Reduced benchmark set under the thresholds of the versioned baseline.
