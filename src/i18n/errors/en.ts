/**
 * English copy for every backend error code declared in `fr.ts`.
 *
 * The record is typed on `keyof typeof fr`: a code without an English entry
 * fails the build, so the English interface can never fall back to French
 * silently for a known error. Placeholders mirror the French entry one for
 * one.
 */

import type fr from './fr'
import type { ErrorCopy } from './types'

const errors: Record<keyof typeof fr, ErrorCopy> = {
  // Generic and IPC.
  'op.cancelled': { message: 'The operation was cancelled.' },
  'input.invalid': { message: 'The provided data is invalid.' },
  'resource.not_found': { message: 'The requested resource was not found.' },
  'app.internal': { message: 'An internal error occurred.' },
  'ipc.unavailable': { message: 'The backend is unavailable.' },

  // Git failures classified from the command output.
  'repo.safe_directory': {
    message: 'Git refuses this folder because it belongs to another account.',
    remediation:
      'If you trust this folder, add it to safe.directory explicitly. The command is in the details.',
  },
  'repo.busy': {
    message: 'Another Git program is using this repository.',
    remediation:
      'Wait for it to finish, then try again. The lock file is never removed automatically.',
  },
  'repo.bare': {
    message: 'This operation needs a working copy.',
    remediation: 'Open a working folder linked to this repository.',
  },
  'repo.not_git': {
    message: 'This folder is not a Git repository.',
    remediation: 'Check the path, or create a repository.',
  },
  'auth.host_key': {
    message: 'This SSH server is not recognised yet.',
    remediation: 'Check its fingerprint, then accept it once.',
  },
  'auth.ssh_key': {
    message: 'The SSH key was rejected.',
    remediation: 'Unlock the key or add it to the agent, then try again. The commands are in the details.',
  },
  'auth.failed': {
    message: 'Git authentication failed.',
    remediation: 'Check the token or the saved credential for this host.',
  },
  'git.untracked_collision': {
    message: 'Untracked files would be overwritten.',
    remediation: 'Move or rename those files, then try again.',
  },
  'git.dirty_worktree': {
    message: 'Modified files would be overwritten.',
    remediation: 'Save them in a commit or a stash, then try again.',
  },
  'git.unrelated_histories': {
    message: 'These histories share no commit.',
    remediation: 'Merge them only if you decide to. The Git option is in the details.',
  },
  'git.pull_not_fast_forward': {
    message: 'The local branch and the remote branch have diverged.',
    remediation: 'Bring in the remote commits, then try again.',
  },
  'git.pull_strategy_missing': {
    message: 'Git does not know how to combine these diverged branches.',
    remediation: 'Choose a pull strategy in BeeBranch.',
  },
  'git.non_fast_forward': {
    message: 'The remote branch has commits you do not have.',
    remediation: 'Bring them in, then send your branch again.',
  },
  'git.push_lease_stale': {
    message: 'Someone changed the remote branch during the send.',
    remediation: 'Send again: the remote reference is read just before.',
  },
  'git.push_rejected': {
    message: 'The server refused the send.',
    remediation: 'Read the reason in the details: a protected branch or a hook can block the send.',
  },
  'history.preview_outdated': { message: 'The branches changed after the preview.' },
  'git.pull_preview_outdated': { message: 'The repository changed after the pull preview.', remediation: 'Run Pull again to review the changes.' },
  'git.pull_stash_restore_failed': {
    message: 'Pull completed, but local changes remain in stash {sha}.',
    remediation: 'Resolve conflicts or finish the current operation, then check the stash before reapplying it.',
  },
  'git.pull_stash_retained': {
    message: 'Pull interrupted. Local changes are saved in stash {sha}.',
    remediation: 'Resolve conflicts or finish the current operation, then check the stash before reapplying it.',
  },
  'git.unresolved_conflicts': {
    message: 'Some conflicts are still unresolved.',
    remediation: 'Fix the listed files, then continue the operation.',
  },
  'git.conflict': {
    message: 'The operation stopped on a conflict.',
    remediation: 'Resolve the conflicts, then continue or abort the operation.',
  },
  'git.identity_missing': {
    message: 'Git does not know your name or email.',
    remediation: 'Enter them in Profiles, then try again.',
  },
  'git.signing_failed': {
    message: 'Signing the commit failed.',
    remediation: 'Check the signing key and the agent that holds it.',
  },
  'git.remote_missing': {
    message: 'This remote repository does not exist.',
    remediation: 'Check the remote name in the configuration.',
  },
  'git.pathspec': {
    message: 'This path does not match any file.',
    remediation: 'Check the path, including special characters.',
  },
  'git.detached': {
    message: 'You are not on a branch.',
    remediation: 'Create a branch, then try again.',
  },
  'git.bad_ref': {
    message: 'This reference is unknown.',
    remediation: 'Check the branch name, the tag or the commit.',
  },
  'git.shallow_unsupported': {
    message: 'This repository only has part of its history.',
    remediation: 'Fetch the full history, then try again. The command is in the details.',
  },
  'git.exit_unknown': {
    message: 'The Git operation failed.',
    remediation: 'The Git message is in the details.',
  },

  // Git process layer.
  'git.program_not_found': {
    message: 'Git was not found or is not executable.',
    remediation: 'Install Git 2.34 or later and check your PATH.',
  },
  'git.unavailable': {
    message: 'Git was not found on this machine.',
    remediation: 'Install Git, then restart the application.',
  },
  'git.spawn_failed': {
    message: 'The Git process could not be started.',
    remediation: 'Check that Git is installed and executable, then restart BeeBranch.',
  },
  'git.invalid_argument': {
    message: 'The Git argument was rejected.',
  },
  'git.invalid_environment': {
    message: 'The Git environment variable was rejected.',
  },
  'git.io': {
    message: 'An I/O error occurred while running Git.',
  },
  'git.timeout': {
    message: 'Git was stopped after {seconds} s.',
    remediation: 'Check the network or the repository, then try again.',
  },
  'git.exit_failure': {
    message: 'The Git operation failed.',
    remediation: 'The Git message is in the details.',
  },
  'git.version_unsupported': {
    message: 'Unsupported Git version (2.34 minimum required).',
    remediation: 'Update Git to version 2.34 or later.',
  },
  'git.version_unparsable': {
    message: 'The Git version could not be determined.',
  },
  'git.internal': {
    message: 'Internal error in the Git engine.',
  },

  // Repository, branches, tags, remotes and worktrees.
  'repo.not_open': {
    message: 'The repository is not open.',
    remediation: 'Open the repository before reading its state.',
  },
  'branch.current_delete': {
    message: 'The current branch cannot be deleted.',
  },
  'tag.missing': {
    message: 'The tag was not found.',
    remediation: 'Refresh the tag list: it may have been deleted.',
  },
  'push.remote_ref_missing': {
    message: 'The remote branch was not found for --force-with-lease.',
    remediation: 'Fetch the remote branch and check the remote.',
  },
  'workspace.no_remote': {
    message: 'This repository has no remote.',
  },
  'workspace.detached': {
    message: 'The pull requires a branch with an upstream.',
  },
  'workspace.no_upstream': {
    message: 'The branch has no upstream.',
  },
  'worktree.dirty': {
    message: 'This worktree contains uncommitted changes.',
    remediation:
      'Commit or discard the changes, or use the forced removal after confirmation.',
  },

  // Undo and redo.
  'undo.empty': {
    message: 'There is nothing to undo.',
  },
  'undo.precondition': {
    message: 'The repository changed since this operation.',
  },
  'undo.verify_failed': {
    message: 'The restored state does not match the expected state.',
  },
  'undo.worktree_dirty': {
    message: 'Uncommitted local changes would be overwritten.',
    remediation: 'Commit or stash your changes, then try again. Nothing was changed.',
  },
  'undo.stale': {
    message: 'This operation is no longer the latest one on the stack.',
    remediation: 'Nothing was changed.',
  },
  'undo.stash_missing': {
    message: 'The stash recorded for this operation was not found.',
    remediation: 'Nothing was changed. Inspect `git stash list`.',
  },
  'undo.object_missing': {
    message: 'The Git object of this tag no longer exists.',
  },
  'redo.empty': {
    message: 'There is nothing to redo.',
  },
  'redo.unsupported': {
    message: 'This operation cannot be redone.',
  },

  // External tools, patches and updates.
  'tool.missing': {
    message: 'The tool {tool} was not found.',
    remediation: 'Install the tool or specify its absolute path.',
  },
  'tool.spawn_failed': {
    message: '{program} could not be started.',
  },
  'patch.too_large': {
    message: 'The patch exceeds the 16 MiB limit.',
  },
  'patch.exists': {
    message: 'The export file already exists; choose another name.',
  },
  'patch.write_failed': {
    message: 'The patch could not be exported.',
  },
  'update.invalid_endpoint': {
    message: 'The update endpoint is invalid.',
  },
  'update.rollback_unconfigured': {
    message: 'No rollback endpoint is configured.',
  },
  'update.signature_invalid': {
    message: 'The update signature is invalid.',
    remediation: 'No file was installed. Download the version from the official page.',
  },
  'update.tls': {
    message: 'The secure connection to the update server failed.',
    remediation: 'Check the network and the certificate, then try again.',
  },
  'update.timeout': {
    message: 'The update server did not answer in time.',
    remediation: 'Check the network, then try again.',
  },
  'update.failed': {
    message: 'The update could not be installed.',
    remediation: 'No file was changed. Try again, or install the version from the official page.',
  },
  'update.none': {
    message: 'No update is available.',
  },
  'update.rollback_unavailable': {
    message: 'No earlier signed version is available.',
  },

  // Local store and keychain.
  'store.database': {
    message: "The application's data could not be read.",
    remediation: 'Close the other BeeBranch windows, then try again.',
  },
  'store.io': {
    message: "An application file could not be read or written.",
    remediation: 'Check that the data folder is accessible, then try again.',
  },
  'store.keychain': {
    message: 'The system keychain refused access to the secret.',
    remediation: 'Unlock the keychain, or allow BeeBranch to use it.',
  },
  'store.invalid': {
    message: 'Saved data could not be read.',
    remediation: 'The technical detail says what is wrong.',
  },

  // Profiles.
  'profile.no_repo': {
    message: 'No repository is open.',
  },
  'profile.gitlab_unconfigured': {
    message: 'This profile is not linked to any GitLab instance.',
  },

  // Explicit confirmation of a destructive action.
  'confirmation.required': {
    message: 'Explicit confirmation is required.',
    remediation: 'Confirm the action and its consequences explicitly.',
  },

  // Authentication, network and TLS, shared by Git, GitLab and GitHub.
  'tls.ca_required': {
    message: 'The secure connection failed.',
    remediation: "Import the authority's certificate in the settings, then try again.",
  },
  'tls.ca_invalid': {
    message: 'The imported CA certificate is invalid.',
    remediation: "Import the PEM certificate of the instance's internal authority.",
  },
  'network.unreachable': {
    message: 'The server cannot be reached.',
    remediation: 'Check the address, the proxy and the connection, then try again.',
  },

  // GitLab client and commands.
  'gitlab.not_configured': {
    message: 'No GitLab instance is configured.',
    remediation: 'Enter the instance URL and a personal access token.',
  },
  'gitlab.invalid_url': {
    message: 'The GitLab instance address is invalid.',
  },
  'gitlab.insecure_url': {
    message: 'The http scheme is refused. Use https to reach GitLab.',
  },
  'gitlab.url_credentials': {
    message: 'The GitLab address must not contain credentials.',
  },
  'gitlab.configuration': {
    message: 'The GitLab client configuration is invalid.',
  },
  'gitlab.invalid_response': {
    message: 'The GitLab response could not be read.',
  },
  'gitlab.forbidden': {
    message: 'GitLab denied access: the token lacks the required permissions.',
  },
  'gitlab.not_found': {
    message: 'The requested GitLab resource was not found.',
  },
  'gitlab.conflict': {
    message: 'Conflict with the current state of the GitLab resource.',
  },
  'gitlab.validation': {
    message: 'GitLab rejected the request: a field is invalid.',
  },
  'gitlab.rate_limited': {
    message: 'GitLab is temporarily rate limiting requests.',
    remediation: 'Wait before retrying the request.',
  },
  'gitlab.server': {
    message: 'The GitLab server encountered an error.',
  },
  'gitlab.request_failed': {
    message: 'The GitLab request failed.',
  },
  'gitlab.auth_failed': {
    message: 'GitLab rejected the token.',
    remediation:
      'Check the personal access token, its permissions (api, read_user) and its expiry date.',
  },
  'gitlab.git_credential_rejected': {
    message: 'The token found via {source} was rejected.',
    remediation: 'Update the Git credentials, or enter a personal access token.',
  },
  'gitlab.no_git_credential': {
    message: 'No Git credential is configured for {host}.',
    remediation:
      'Authenticate once with Git for this host, or enter a personal access token.',
  },
  'gitlab.no_remote': {
    message: 'No usable Git remote is configured.',
    remediation: 'Add an SSH or HTTPS remote pointing to the GitLab instance.',
  },
  'gitlab.project_not_found': {
    message: 'No GitLab project matches the repository remotes.',
    remediation: 'Check the remote URL or link the project manually.',
  },
  'gitlab.project_not_linked': {
    message: 'No GitLab project is linked to the repository.',
  },
  'gitlab.branch_not_pushed': {
    message: 'The branch {branch} is not present on the remote {remote}.',
    remediation: 'Push the branch before creating the merge request.',
  },
  'gitlab.discussion_invalid': {
    message: 'GitLab rejected the discussion (422).',
    remediation:
      'Check that the `diff_refs` SHAs and the targeted line still exist in the merge request.',
  },
  'gitlab.merge_not_allowed': {
    message: 'The merge request cannot be merged in its current state.',
    remediation:
      'Check the required checks, conflicts, draft status and your rights on the project.',
  },
  'gitlab.merge_conflict': {
    message: 'GitLab reports that the branch cannot be merged (406).',
    remediation: 'Update the branch and resolve the conflicts.',
  },
  'gitlab.merge_stale': {
    message: 'The merge request changed since you read it (409).',
    remediation: 'Reload the merge request, then try the merge again.',
  },
  'gitlab.token_missing': {
    message: 'No token is available for this instance.',
  },

  // GitHub client and commands.
  'github.auth_failed': {
    message: 'GitHub rejected the token.',
    remediation:
      'Check the personal access token, its permissions (repo, read:user) and its expiry date.',
  },
  'github.git_credential_rejected': {
    message: 'The token found via {source} was rejected.',
    remediation: 'Update the Git credentials, or enter a personal access token.',
  },
  'github.not_configured': {
    message: 'No GitHub instance is configured.',
    remediation: 'Enter the instance URL and a personal access token.',
  },
  'github.invalid_url': {
    message: 'The GitHub instance address is invalid.',
  },
  'github.insecure_url': {
    message: 'The http scheme is refused. Use https to reach GitHub.',
  },
  'github.url_credentials': {
    message: 'The GitHub address must not contain credentials.',
  },
  'github.configuration': {
    message: 'The GitHub client configuration is invalid.',
  },
  'github.invalid_response': {
    message: 'The GitHub response could not be read.',
  },
  'github.forbidden': {
    message: 'GitHub denied access: the token lacks the required permissions.',
  },
  'github.not_found': {
    message: 'The requested GitHub resource was not found.',
  },
  'github.conflict': {
    message: 'Conflict with the current state of the GitHub resource.',
  },
  'github.validation': {
    message: 'GitHub rejected the request: a field is invalid.',
  },
  'github.rate_limited': {
    message: 'GitHub is temporarily rate limiting requests.',
    remediation: 'Wait before retrying the request.',
  },
  'github.server': {
    message: 'The GitHub server encountered an error.',
  },
  'github.request_failed': {
    message: 'The GitHub request failed.',
  },
  'github.not_allowed': {
    message: 'GitHub refuses this operation in the current state of the resource.',
  },
  'github.no_git_credential': {
    message: 'No Git credential is configured for {host}.',
    remediation:
      'Authenticate once with Git for this host, or enter a personal access token.',
  },
  'github.no_remote': {
    message: 'No usable Git remote is configured.',
    remediation: 'Add an SSH or HTTPS remote pointing to GitHub.',
  },
  'github.project_not_found': {
    message: 'No GitHub repository matches the repository remotes.',
    remediation: 'Check the remote URL or link the repository manually.',
  },
  'github.project_not_linked': {
    message: 'No GitHub repository is linked to the repository.',
  },
  'github.branch_not_pushed': {
    message: 'The branch {branch} is not present on the remote {remote}.',
    remediation: 'Push the branch before creating the pull request.',
  },
  'github.discussion_invalid': {
    message: 'GitHub rejected the comment (422).',
    remediation:
      'Check that the targeted commit, path and line still exist in the pull request.',
  },
  'github.merge_not_allowed': {
    message: 'The pull request cannot be merged in its current state.',
    remediation:
      'Check the required checks, conflicts, draft status and your rights on the repository.',
  },
  'github.merge_stale': {
    message: 'The pull request changed since you read it (409).',
    remediation: 'Reload the pull request, then try the merge again.',
  },
  'github.merge_conflict': {
    message: 'GitHub reports that the branch cannot be merged (422).',
    remediation: 'Update the branch and resolve the conflicts.',
  },
  'github.unsupported': {
    message: 'Resolving a thread is not exposed by the GitHub REST API.',
    remediation: 'Resolve the thread from the GitHub interface.',
  },
  'github.auto_merge_unsupported': {
    message: 'GitHub does not expose auto-merge through the REST API in use.',
    remediation: 'Merge manually or enable auto-merge in GitHub.',
  },
  'github.remove_branch_unsupported': {
    message:
      'GitHub deletes the source branch according to the repository settings, not at merge time.',
    remediation: 'Configure automatic deletion in the GitHub repository settings.',
  },
  'github.device_flow_unavailable': {
    message: 'The built-in OAuth sign-in only covers github.com.',
  },
  'github.device_flow_missing': {
    message: 'No GitHub OAuth sign-in is in progress.',
  },
  'github.device_flow_expired': {
    message: 'The GitHub sign-in code has expired. Start the sign-in again.',
  },
  'github.device_flow_denied': {
    message: 'The GitHub sign-in was denied.',
  },
  'github.device_flow_disabled': {
    message: 'The device flow is not enabled for this GitHub OAuth app.',
  },
  'github.oauth_not_configured': {
    message: 'GitHub OAuth sign-in is not configured in this build.',
  },
  'github.oauth_configuration': {
    message: 'The GitHub OAuth configuration is invalid.',
  },
  'blame.binary': { message: 'Blame is not available for a binary file.' },
  'blame.failed': { message: 'Blame failed.' },
  'blame.too_large': { message: 'The file is too large for blame.' },
  'branch.integration_blocked': { message: 'The integration cannot start.', remediation: 'Resolve the reported condition, then run the preview again.' },
  'branch.invalid_name': { message: 'The branch name is invalid.', remediation: 'Choose a name without spaces, `..` or special characters (~ ^ : ? * [), that does not start with “-”.' },
  'branch.not_merged': { message: 'The branch is not merged into HEAD.', remediation: 'Use the forced deletion with explicit confirmation.' },
  'branch.source_missing': { message: 'Source branch {source} does not exist.', remediation: 'Refresh the branch list: it may have been renamed or deleted.' },
  'branch.target_missing': { message: 'Target branch {target} does not exist.', remediation: 'Refresh the branch list: it may have been renamed or deleted.' },
  'clone.askpass_failed': { message: 'Could not prepare HTTPS authentication for the clone.' },
  'clone.destination_exists': { message: 'The destination already exists.', remediation: 'Choose a folder that does not exist to avoid overwriting files.' },
  'clone.destination_missing': { message: 'The clone finished without a readable worktree.' },
  'clone.host_key': { message: 'The server’s SSH host key is not verified.', remediation: 'Add the host fingerprint to known_hosts, or clone over HTTPS with the GitLab connection.' },
  'clone.https_auth': { message: 'HTTPS authentication for the repository failed.', remediation: 'Connect the GitLab instance to use its token, or choose SSH with a declared key.' },
  'clone.not_a_repository': { message: 'The cloned folder is not a worktree.' },
  'clone.ssh_auth': { message: 'The SSH server rejected the public key.', remediation: 'Load the key into the SSH agent, check that the public key is declared in GitLab, or use HTTPS.' },
  'commit.empty': { message: 'No staged change to commit.', remediation: 'Stage some files or explicitly allow an empty commit.' },
  'commit.empty_message': { message: 'The commit message is empty.', remediation: 'Enter a message or explicitly use --allow-empty-message.' },
  'commit.failed': { message: 'The commit failed.', remediation: 'Fix the reported cause (hook, identity, signature) and try again.' },
  'conflict.markers_remaining': { message: 'The resolution still contains conflict markers.' },
  'conflict.too_large': { message: 'The resolution exceeds the 8 MiB limit.' },
  'conflict.write_failed': { message: 'The resolution could not be written.' },
  'discard.stale': { message: 'The file changed since the diff was displayed.', remediation: 'Reload the diff and discard again.' },
  'discard.untracked': { message: 'An untracked file is never deleted by the application.', remediation: 'Add it to .gitignore or delete it explicitly in your file manager.' },
  'git.merge_not_fast_forward': { message: 'Fast-forward is impossible: the target has commits the source lacks.', remediation: 'Choose a merge commit, or rebase the source branch onto the target.' },
  'git.operation_failed': { message: 'The Git operation failed.', remediation: 'Read the output, check the repository state, then try again.' },
  'git.revision_missing': { message: 'The revision was not found.', remediation: 'The commit may have been removed by Git garbage collection; this action can no longer be undone automatically.' },
  'history.failed': { message: 'The file history could not be read.' },
  'hooks.unresolved': { message: 'Could not resolve the Git hooks directory.', remediation: 'Check core.hooksPath and the repository state.' },
  'ignore.symlink': { message: 'The repository’s .gitignore is a symbolic link.', remediation: 'Edit the target file explicitly; the application does not write through a link.' },
  'index.mixed_selection': { message: 'A request cannot mix whole files and hunks.', remediation: 'Run the two actions separately to keep the index consistent.' },
  'index.newline_partial': { message: 'A hunk without a trailing newline cannot be partially staged.', remediation: 'Select the whole hunk or the whole file.' },
  'index.patch_conflict': { message: 'The patch no longer applies to the current content.', remediation: 'Refresh the status and try again; nothing was applied.' },
  'index.patch_too_large': { message: 'The patch exceeds the safety limit.', remediation: 'Stage the whole file or smaller hunks.' },
  'index.path_not_changed': { message: 'The selected path does not appear in the diff.', remediation: 'Stage the whole file to preserve the rename.' },
  'index.rename_unsupported': { message: 'Partial staging of a rename is not supported.', remediation: 'Stage the whole file to preserve the rename.' },
  'init.already_repository': { message: 'This folder already contains a Git repository.', remediation: 'Open that repository instead of initializing it.' },
  'init.destination_missing': { message: 'Repository creation finished without a readable folder.' },
  'init.destination_not_directory': { message: 'The destination exists but is not a folder.', remediation: 'Choose another location.' },
  'init.not_a_repository': { message: 'The created folder is not a Git repository.' },
  'init.parent_missing': { message: 'The parent folder does not exist.', remediation: 'Create the parent folder or choose another location.' },
  'operation.abort_failed': { message: 'The operation could not be aborted.', remediation: 'Inspect the repository state before doing anything else.' },
  'operation.in_progress': { message: 'A Git operation is already in progress.', remediation: 'Finish it (continue/abort) before starting another one.' },
  'operation.none': { message: 'No Git operation is in progress.' },
  'operation.skip_unsupported': { message: 'This operation cannot be skipped.' },
  'patch.apply_failed': { message: 'The patch passed verification but could not be applied.' },
  'patch.binary_unsupported': { message: 'Binary patches are not supported.', remediation: 'Copy the file explicitly or commit it: BeeBranch does not carry binaries in a patch.' },
  'patch.conflict': { message: 'The patch does not apply to the current state; the worktree is unchanged.' },
  'patch.create_failed': { message: 'The patch could not be generated.' },
  'patch.empty': { message: 'No change matches this source.' },
  'rebase.candidates_failed': { message: 'The list of commits to rebase could not be read.' },
  'rebase.message_failed': { message: 'The commit message could not be read.' },
  'rebase.nothing_to_do': { message: 'No commit can be rebased onto this base.', remediation: 'The branch already contains this base: choose another base.' },
  'rebase.plan_invalid': { message: 'Invalid rebase plan ({what}): {reason}.' },
  'remote.add_failed': { message: 'The remote could not be added.' },
  'remote.prune_failed': { message: 'Pruning the remote failed.' },
  'remote.remove_failed': { message: 'The remote could not be removed.' },
  'remote.set_url_failed': { message: 'The remote URL could not be changed.' },
  'remote.url_has_credentials': { message: 'The remote URL must not contain a password.', remediation: 'Use a credential helper or an SSH key; no secret is stored in the URL.' },
  'repo.closed': { message: 'The repository session is closed.', remediation: 'Reopen the repository from the home screen.' },
  'search.content_failed': { message: 'The content search failed.' },
  'stash.file_collision': { message: 'The file {path} already contains local changes.' },
  'stash.apply_failed': { message: 'The stash could not be applied.', remediation: 'Resolve the repository state, then try again.' },
  'submodule.url_has_credentials': { message: 'The submodule URL must not contain a password.' },
  'tag.create_failed': { message: 'The tag could not be created.', remediation: 'Check that the name is valid and not already used; the details contain Git’s output.' },
  'tag.delete_failed': { message: 'The tag could not be deleted.', remediation: 'Refresh the tag list and try again; the details contain Git’s output.' },
  'tag.identity_missing': { message: 'No Git identity is configured to sign the tag.', remediation: 'Set user.name and user.email in a profile, or with `git config`.' },
  'tag.push_failed': { message: 'Pushing the tag failed.', remediation: 'Check the connection and your rights on the remote; a tag already on the remote is not overwritten.' },
  'undo.file_unreadable': { message: 'An affected file could not be read.' },
  'undo.index_unmerged': { message: 'The index contains unresolved conflicts.' },
  'undo.locked': { message: 'A Git lock prevents the undo.', remediation: 'Wait for the Git process to finish, then try again.' },
  'undo.operation_in_progress': { message: 'A Git operation is in progress.', remediation: 'Finish or explicitly abort the operation before undoing.' },
  'undo.remote_missing': { message: 'The remote was not found.' },
  'undo.stash_not_exact': { message: 'The applied stash does not exactly match the expected state; it was not dropped.' },
  'undo.untracked_conflict': { message: 'Untracked files would be overwritten by the restoration.', remediation: 'Move, rename or commit these files, then try again. Nothing was applied.' },
  'undo.unsupported': { message: 'Aborting a bisect cannot be undone.' },
  'worktree.missing': { message: 'The worktree is no longer present on disk.', remediation: 'Prune the worktrees to remove the entry, or repair them if the folder was moved.' },
  'worktree.path_exists': { message: 'The new worktree path already exists.', remediation: 'Choose a folder that does not exist yet.' },
  'worktree.unknown': { message: 'This worktree does not belong to this repository.', remediation: 'Refresh the worktree list.' },
  'file.changed_on_disk': { message: 'The file changed on disk since it was opened.', remediation: 'Reload the file before saving it.' },
  'file.encoding_unsupported': { message: 'The character `{character}` does not exist in Windows-1252.' },
  'squash.invalid_selection': { message: 'Squash impossible: {reason}.' },
  'squash.unknown_commit': { message: 'The selected commits could not be read.', remediation: 'Refresh the history and make the selection again.' },
  'sync.fetch_all_failed': { message: 'No remote could be fetched.', remediation: 'Check the network connection and the authentication of each remote.' },
  'tag.delete_remote_failed': { message: 'The tag could not be deleted from the remote.', remediation: 'Check the connection and your delete rights on the remote.' },
  'tag.not_fast_forward': { message: 'A tag can only move forward to a descendant commit.' },
  'tag.unknown_target': { message: 'The tag target was not found.', remediation: 'Check the revision you entered (SHA, branch or tag).' },
  'worktree.detached_with_branch': { message: 'A detached worktree cannot create a branch: choose one or the other.' },
  'github.created_with_warnings': { message: 'Pull request #{number} created, but {failures}.' },
  'github.graphql': { message: '{message}' },
  'github.run_finished': { message: 'The run has already finished: it cannot be cancelled.' },
  'github.run_not_finished': { message: 'The run has not finished: it cannot be re-run.' },
  'gitlab.device_flow_denied': { message: 'The GitLab sign-in was denied.' },
  'gitlab.device_flow_disabled': { message: 'The device flow is not enabled on the GitLab OAuth application.', remediation: 'Tick “Device authorization grant” in the application settings on gitlab.com.' },
  'gitlab.device_flow_expired': { message: 'The GitLab sign-in code expired. Start the sign-in again.' },
  'gitlab.device_flow_missing': { message: 'No GitLab OAuth sign-in is in progress.', remediation: 'Start the GitLab sign-in again.' },
  'gitlab.device_flow_unavailable': { message: 'The built-in OAuth sign-in only covers gitlab.com.', remediation: 'For a self-hosted instance, create an OAuth application on the instance or use a Personal Access Token.' },
  'gitlab.oauth_configuration': { message: 'The GitLab OAuth configuration is invalid.' },
  'gitlab.oauth_not_configured': { message: 'The GitLab.com OAuth sign-in is not configured.', remediation: 'Create an OAuth application on gitlab.com (scopes api, read_user, read_repository; public client), then set BEEBRANCH_GITLAB_CLIENT_ID.' },
  'gitlab.oauth_refresh_failed': { message: 'The GitLab session expired. Reconnect the instance.' },
  'gitlab.oauth_scope': { message: 'The GitLab OAuth application does not allow the requested scopes (api, read_user, read_repository).' },
  'gitlab.unsupported': { message: 'GitLab does not support requesting changes.', remediation: 'Comment on the merge request or remove your approval.' },
  'profile.name_empty': { message: 'The profile name is empty.' },
  'profile.name_control': { message: 'The profile name contains a control character.' },
  'profile.name_too_long': { message: 'The profile name exceeds 80 characters.' },
  'profile.git_name_empty': { message: 'The Git name is empty.' },
  'profile.git_name_control': { message: 'The Git name contains a control character.' },
  'profile.git_name_too_long': { message: 'The Git name exceeds 120 characters.' },
  'profile.email_empty': { message: 'The Git email is empty.' },
  'profile.email_control': { message: 'The Git email contains a control character.' },
  'profile.email_too_long': { message: 'The Git email exceeds 200 characters.' },
  'profile.email_invalid': { message: 'The Git email does not contain `@`.' },
  'profile.pull_invalid': { message: 'The pull strategy must be `merge`, `rebase` or `ffOnly`.' },
  'profile.gitlab_empty': { message: 'The GitLab instance id is empty.' },
  'profile.github_invalid': { message: 'The GitHub account is invalid.' },
  'profile.name_taken': { message: 'A profile already uses this name.' },
  'profile.limit': { message: 'The maximum number of profiles (20) has been reached.' },
  'profile.not_found': { message: 'Profile not found.' },
  'profile.gitlab_taken': { message: 'This GitLab instance is already linked to another profile.' },
  'profile.github_taken': { message: 'This GitHub account is already linked to another profile.' },
  'notify.send_failed': {
    message: 'The notification could not be shown.',
    remediation: 'On Mac, allow BeeBranch in System Settings → Notifications. On Windows, launch the installed application: the Start menu shortcut registers the toast identity.',
  },
  'azure.auth_failed': {
    message: 'Azure DevOps rejected the token.',
    remediation:
      'Check the personal access token, its scopes (Code, Build, Project and team) and its expiry.',
  },
  'azure.git_credential_rejected': {
    message: 'The token found via {source} was rejected.',
    remediation: 'Update the Git credentials, or enter a personal access token.',
  },
  'azure.not_configured': {
    message: 'No Azure DevOps organisation is configured.',
    remediation: 'Enter the organisation URL and a personal access token.',
  },
  'azure.no_git_credential': {
    message: 'No Git credential is configured for {host}.',
    remediation: 'Authenticate once with Git for this host, or enter a personal access token.',
  },
  'azure.invalid_url': { message: 'The Azure DevOps organisation address is invalid.' },
  'azure.insecure_url': { message: 'The http scheme is refused. Use https to reach Azure DevOps.' },
  'azure.url_credentials': { message: 'The Azure DevOps address must not contain credentials.' },
  'azure.forbidden': { message: 'Azure DevOps refused access: the token lacks the required scopes.' },
  'azure.not_found': { message: 'The requested Azure DevOps resource was not found.' },
  'azure.conflict': { message: 'The request conflicts with the current Azure DevOps resource.' },
  'azure.validation': { message: 'Azure DevOps rejected the request: a field is invalid.' },
  'azure.rate_limited': { message: 'Azure DevOps is temporarily limiting requests.' },
  'azure.unsupported': { message: 'Azure DevOps does not support this operation.' },
}

export default errors
