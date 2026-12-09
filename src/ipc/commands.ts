import { call } from './client'
import type { CheckoutResult } from '../lib/checkoutStash'
import type {
  AppInfo,
} from '../types/app'
import type {
  CommitDetail,
  DiffReport,
  FileContent,
  FileWriteReport,
  Generation,
  GitlabJob,
  GitlabProject,
  GitlabSession,
  GithubProject,
  GithubSession,
  GraphPage,
  HardResetPreview,
  OperationPreview,
  TerminalOpened,
  OperationRecord,
  Paged,
  RecentRepo,
  PreviewOperation,
  RefsSnapshot,
  RepoView,
  StatusReport,
  UndoEntry,
  UndoOutcome,
  UndoStatus,
  UpdateInfo,
  UpdateInstall,
  UpdateStatus,
  Workspace,
  WorkspaceRepoStatus,
  WorkspaceSyncResult,
} from '../types/git'

export function appInfo(): Promise<AppInfo> {
  return call<AppInfo>('app_info')
}

export type NotificationPermission = {
  granted: boolean
  prompt: 'system' | 'implicit'
  channel: 'un' | 'winrt' | 'plugin'
}

/** Asks the operating system when it has a real permission dialog. */
export function notificationPermission(): Promise<NotificationPermission> {
  return call<NotificationPermission>('notification_permission')
}

export function notificationShow(title: string, body: string): Promise<void> {
  return call<void>('notification_show', { request: { title, body } })
}

export function repoOpen(path: string): Promise<RepoView> {
  return call<RepoView>('repo_open', { path })
}

export type InitInput = {
  destination: string
  initialBranch?: string
}

export function repoInit(input: InitInput): Promise<RepoView> {
  return call<RepoView>('repo_init', { request: input })
}

export type CloneInput = {
  url: string
  destination: string
  branch?: string
  depth?: number
  recurseSubmodules?: boolean
  sparsePaths?: string[]
}

type SparseView = { enabled: boolean; rules: string[]; paths: string[] | null }
type SparsePreview = { hiddenCount: number; examples: string[]; collisions: string[] }
export type SparseUpdate = { kind: 'set'; paths: string[] } | { kind: 'reapply' | 'disable' }

export function sparseView(repoId: string) {
  return call<SparseView>('sparse_view', { repoId })
}

export function sparsePreview(repoId: string, paths: string[]) {
  return call<SparsePreview>('sparse_preview', { repoId, paths })
}

export function sparseUpdate(repoId: string, update: SparseUpdate) {
  return call<MutationResult<SparseView>>('sparse_update', { repoId, update })
}

export type GitflowCategory = 'feature' | 'release' | 'hotfix'
export type GitflowSettings = { enabled: boolean; production: string; integration: string }
export type GitflowPlan = {
  source: string
  sourceSha: string
  steps: { branch: string; before: string; after?: string | null }[]
  tag?: string | null
}
type GitflowView = {
  settings: GitflowSettings
  job?: { owner: string; plan: GitflowPlan; inFlight?: number | null; done: boolean; sourceDeleted: boolean } | null
}
export type GitflowAction =
  | ({ kind: 'configure' } & GitflowSettings)
  | { kind: 'start'; category: GitflowCategory; name: string }
  | { kind: 'finish'; plan: GitflowPlan }
  | { kind: 'resume' | 'closePlan' | 'deleteSource' }

export function gitflowView(repoId: string) {
  return call<GitflowView>('gitflow_view', { repoId })
}

export function gitflowPreview(repoId: string, source: string, tag: string) {
  return call<GitflowPlan>('gitflow_preview', { repoId, source, tag })
}

export function gitflowRun(repoId: string, action: GitflowAction) {
  return call<MutationResult<GitflowView>>('gitflow_run', { repoId, action })
}

export function gitExecutable() {
  return call<{ configured?: string | null; active?: string | null; version?: string | null; fallback: boolean }>('git_executable')
}

export function saveGitExecutable(path: string | null) {
  return call<string | null>('git_executable_save', { path })
}

export function repoClone(input: CloneInput): Promise<RepoView> {
  return call<RepoView>('repo_clone', { request: input })
}

export async function repoClose(repoId: string): Promise<boolean> {
  const closed = await call<boolean>('repo_close', { repoId })
  if (closed) clearPipelineOverviews(repoId)
  return closed
}

export async function repoCloseChecked(
  repoId: string,
  confirmation?: { acknowledged: boolean },
): Promise<boolean> {
  const closed = await call<boolean>('repo_close_checked', { repoId, confirmation })
  if (closed) clearPipelineOverviews(repoId)
  return closed
}

export function repoListOpen(): Promise<RepoView['repo'][]> {
  return call<RepoView['repo'][]>('repo_list_open')
}

export function repoListRecent(limit = 20): Promise<RecentRepo[]> {
  return call<RecentRepo[]>('repo_list_recent', { limit })
}

// Share concurrent reads of the same snapshot. Keep generations in the key
// so a refresh after a mutation cannot join a read started before it.
function shareRead<T>(pending: Map<string, Promise<T>>, key: string, read: () => Promise<T>): Promise<T> {
  const existing = pending.get(key)
  if (existing) return existing
  const result = read().finally(() => pending.delete(key))
  pending.set(key, result)
  return result
}

const pendingRefs = new Map<string, Promise<Generation<RefsSnapshot>>>()
const pendingStatuses = new Map<string, Promise<Generation<StatusReport>>>()
const pendingStashes = new Map<string, Promise<StashEntry[]>>()

export function repoGetState(repoId: string): Promise<RepoView> {
  return call<RepoView>('repo_get_state', { repoId })
}

export function repoRefresh(repoId: string): Promise<RepoView> {
  return call<RepoView>('repo_refresh', { repoId })
}

export function statusGet(
  repoId: string,
  maxEntries?: number,
  includeIgnored = false,
  generation?: number,
): Promise<Generation<StatusReport>> {
  const read = () => call<Generation<StatusReport>>('status_get', {
    repoId,
    maxEntries,
    includeIgnored,
  })
  return generation === undefined
    ? read()
    : shareRead(pendingStatuses, JSON.stringify([repoId, generation, maxEntries, includeIgnored]), read)
}

export function refsGet(repoId: string, generation?: number): Promise<Generation<RefsSnapshot>> {
  const read = () => call<Generation<RefsSnapshot>>('refs_get', { repoId })
  return generation === undefined ? read() : shareRead(pendingRefs, JSON.stringify([repoId, generation]), read)
}

export function graphPage(
  repoId: string,
  request: { after?: string; limit?: number },
  revision?: string,
  allRefs?: boolean,
): Promise<GraphPage> {
  return call<GraphPage>('graph_page', { repoId, request, revision, allRefs })
}

export function commitGet(repoId: string, sha: string): Promise<Generation<CommitDetail>> {
  return call<Generation<CommitDetail>>('commit_get', { repoId, sha })
}

export type DiffRequest = {
  target: 'worktree' | 'index' | 'commit' | 'range'
  base?: string
  targetRef?: string
  path?: string
  /**
   * UI-only: select this path after loading a multi-file report.
   * Unlike `path`, it does not filter the backend request.
   */
  focusPath?: string
  contextLines?: number
  untracked?: boolean
  /** Enables hunk/line staging controls in the diff view. */
  allowActions?: boolean
  /** UI-only: open `path` in the in-app editor instead of the diff. */
  edit?: boolean
}

export function diffGet(
  repoId: string,
  request: DiffRequest,
): Promise<Generation<DiffReport>> {
  return call<Generation<DiffReport>>('diff_get', { repoId, request })
}

/**
 * Read one text file for the in-app renderer.
 *
 * `revision` is `worktree` (default), `index`, `head`, or any Git revspec.
 */
export function fileContentGet(input: {
  repoId: string
  path: string
  revision?: string
  maxBytes?: number
  /** Inline supported images as a `data:` URL for the diff. */
  dataUrl?: boolean
}): Promise<FileContent> {
  return call<FileContent>('file_content_get', {
    repoId: input.repoId,
    request: {
      path: input.path,
      revision: input.revision,
      maxBytes: input.maxBytes,
      dataUrl: input.dataUrl,
    },
  })
}

/**
 * Write an edited file back to the worktree.
 *
 * `expectedSha256` is the hash the editor started from: a mismatch refuses the
 * write so an external modification is never overwritten silently.
 */
export function fileWrite(input: {
  repoId: string
  path: string
  content: string
  expectedSha256?: string
}): Promise<FileWriteReport> {
  return call<FileWriteReport>('file_write', {
    request: {
      repoId: input.repoId,
      path: input.path,
      content: input.content,
      expectedSha256: input.expectedSha256,
    },
  })
}

/** Delete one worktree file; the backend requires an explicit confirmation. */
export function fileDelete(
  repoId: string,
  path: string,
  confirmation: Confirmation,
): Promise<MutationResult<string>> {
  return call<MutationResult<string>>('file_delete', {
    request: { repoId, path, confirmation },
  })
}

export function recoveryList(): Promise<
  {
    operation: OperationRecord
    repoAvailable: boolean
    state?: unknown
    locks: string[]
    remediation: string
  }[]
> {
  return call('recovery_list')
}

export function diagnosticsExport(): Promise<string> {
  return call<string>('diagnostics_export')
}

export type GitlabConfigureInput = {
  baseUrl: string
  token: string
  caPem?: string
  displayName?: string
  allowInsecure?: boolean
}

export function gitlabConfigure(input: GitlabConfigureInput): Promise<GitlabSession> {
  return call<GitlabSession>('gitlab_configure', { input })
}

export type ForgeConnectFromGitInput = {
  baseUrl: string
  displayName?: string
}

export function gitlabConnectFromGit(
  input: ForgeConnectFromGitInput,
): Promise<GitlabSession> {
  return call<GitlabSession>('gitlab_connect_from_git', { input })
}

export type GitlabDeviceFlowStart = {
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

export type GitlabDeviceFlowPoll = {
  status: 'pending' | 'connected'
  interval?: number
  session?: GitlabSession
}

export function gitlabDeviceFlowStart(input: {
  baseUrl?: string
  displayName?: string
}): Promise<GitlabDeviceFlowStart> {
  return call<GitlabDeviceFlowStart>('gitlab_device_flow_start', { input })
}

export function gitlabDeviceFlowPoll(): Promise<GitlabDeviceFlowPoll> {
  return call<GitlabDeviceFlowPoll>('gitlab_device_flow_poll')
}

export function gitlabDeviceFlowCancel(): Promise<boolean> {
  return call<boolean>('gitlab_device_flow_cancel')
}

export function gitlabStatus(): Promise<GitlabSession> {
  return call<GitlabSession>('gitlab_status')
}

export function gitlabProjectsPage(input: {
  search?: string
  page?: number
  perPage?: number
}): Promise<Paged<GitlabProject>> {
  return call<Paged<GitlabProject>>('gitlab_projects_page', { input })
}

export function gitlabDisconnect(): Promise<boolean> {
  return call<boolean>('gitlab_disconnect')
}

import type {
  BranchComparison,
  BranchIntegrationOutcome,
  BranchIntegrationPreview,
  BranchPreflight,
  CommitConfigView,
  CommitOutcome,
  Confirmation,
  Fingerprint,
  GitlabMergeRequest,
  GitlabPipeline,
  HistoryOutcome,
  IndexResult,
  IntegrationMode,
  MergeFastForward,
  MutationResult,
  PathSelection,
  PipelineJob,
  PipelineHistory,
  PipelineOverview,
  PullStrategy,
  RemoteFetchOutcome,
  RepoLink,
  SearchMode,
  SearchResult,
  StashEntry,
  StashOutcome,
  SyncOutcome,
  ToolDescriptor,
  ToolKind,
  ToolsReport,
} from '../types/git'

export function fileFingerprints(
  repoId: string,
  paths: string[],
): Promise<Fingerprint[]> {
  return call<Fingerprint[]>('file_fingerprints', { repoId, paths })
}

export function indexStage(
  repoId: string,
  selections: PathSelection[],
): Promise<MutationResult<IndexResult>> {
  return call<MutationResult<IndexResult>>('index_stage', {
    request: { repoId, selections },
  })
}

export function indexUnstage(
  repoId: string,
  selections: PathSelection[],
): Promise<MutationResult<IndexResult>> {
  return call<MutationResult<IndexResult>>('index_unstage', {
    request: { repoId, selections },
  })
}

export function indexDiscard(
  repoId: string,
  selections: PathSelection[],
  expected: Fingerprint[],
  confirmation: Confirmation,
): Promise<MutationResult<IndexResult>> {
  return call<MutationResult<IndexResult>>('index_discard', {
    request: { repoId, selections, expected, confirmation },
  })
}

/** `untrack` lists tracked paths to drop from the index (kept on disk). */
export function indexIgnore(
  repoId: string,
  pattern: string,
  untrack: string[] = [],
): Promise<MutationResult<string>> {
  return call<MutationResult<string>>('index_ignore', {
    request: { repoId, pattern, untrack },
  })
}

export type CommitTemplateSettings = {
  mode: 'git' | 'custom' | 'off'
  text: string
  stripComments: boolean
}

export function commitTemplate(repoId: string) {
  return call<{ settings: CommitTemplateSettings; effective: string; unreadable: boolean }>(
    'commit_template', { repoId },
  )
}

export function saveCommitTemplate(repoId: string, settings: CommitTemplateSettings) {
  return call<void>('commit_template_save', { repoId, settings })
}

export type RepositoryCommitSettings = {
  hooksPath: string | null
  signing: 'application' | 'git' | 'always' | 'never'
}

export type RepositoryCommitSettingsView = {
  settings: RepositoryCommitSettings
  gitHooksPath: string
  gitSigning: boolean
  applicationHooksPath: string | null
  applicationSigning: boolean | null
}

export function repositoryCommitSettings(repoId: string): Promise<RepositoryCommitSettingsView> {
  return call('repository_commit_settings', { repoId })
}

export function saveRepositoryCommitSettings(repoId: string, settings: RepositoryCommitSettings): Promise<void> {
  return call('repository_commit_settings_save', { repoId, settings })
}

export function commitConfig(repoId: string): Promise<CommitConfigView> {
  return call<CommitConfigView>('commit_config', { repoId })
}

export function commitCreate(input: {
  repoId: string
  message: string
  amend?: boolean
  keepMessage?: boolean
  allowEmpty?: boolean
  /** Skip every commit hook for this commit only. */
  skipHooks?: boolean
}): Promise<MutationResult<CommitOutcome>> {
  return call<MutationResult<CommitOutcome>>('commit_create', {
    request: input,
  })
}

export function branchPreflight(
  repoId: string,
  name: string,
): Promise<BranchPreflight> {
  return call<BranchPreflight>('branch_preflight', { repoId, name })
}

export function branchCreate(input: {
  repoId: string
  name: string
  start?: string
  checkout?: boolean
}): Promise<MutationResult<BranchPreflight>> {
  return call<MutationResult<BranchPreflight>>('branch_create', { request: input })
}

export function branchCheckout(input: {
  repoId: string
  name?: string
  detachedAt?: string
}): Promise<MutationResult<CheckoutResult>> {
  return call<MutationResult<CheckoutResult>>('branch_checkout', { request: input })
}

export function branchCheckoutAt(input: {
  repoId: string
  name: string
  start: string
}): Promise<MutationResult<CheckoutResult>> {
  return call<MutationResult<CheckoutResult>>('branch_checkout_at', { request: input })
}

export function branchRename(input: {
  repoId: string
  old: string
  new: string
}): Promise<MutationResult<null>> {
  return call<MutationResult<null>>('branch_rename', { request: input })
}

export function branchDelete(input: {
  repoId: string
  name: string
  confirmation: Confirmation
}): Promise<MutationResult<string>> {
  return call<MutationResult<string>>('branch_delete', { request: input })
}

export function branchDeleteMany(input: {
  repoId: string
  names: string[]
  confirmation: Confirmation
}): Promise<MutationResult<string[]>> {
  return call<MutationResult<string[]>>('branch_delete_many', { request: input })
}

export function branchDeleteRemote(input: {
  repoId: string
  remote: string
  branch: string
  confirmation: Confirmation
}): Promise<MutationResult<null>> {
  return call<MutationResult<null>>('branch_delete_remote', { request: input })
}

export function branchUpstream(input: {
  repoId: string
  branch: string
  upstream?: string
}): Promise<MutationResult<null>> {
  return call<MutationResult<null>>('branch_upstream', { request: input })
}

export function branchCompare(
  repoId: string,
  base: string,
  target: string,
): Promise<BranchComparison> {
  return call<BranchComparison>('branch_compare', { repoId, base, target })
}

export function branchIntegrationPreview(input: {
  repoId: string
  source: string
  target: string
  mode: IntegrationMode
}): Promise<BranchIntegrationPreview> {
  return call<BranchIntegrationPreview>('branch_integration_preview', {
    request: input,
  })
}

/** Open a PTY in the repository worktree. */
export function terminalOpen(input: {
  repoId: string
  sessionId: string
  rows: number
  cols: number
}): Promise<TerminalOpened> {
  return call<TerminalOpened>('terminal_open', { request: input })
}

/** Send keyboard input to the PTY (base64-encoded UTF-8). */
export function terminalWrite(sessionId: string, data: string): Promise<void> {
  return call<void>('terminal_write', { sessionId, data })
}

export function terminalResize(sessionId: string, rows: number, cols: number): Promise<void> {
  return call<void>('terminal_resize', { sessionId, rows, cols })
}

export function terminalClose(sessionId: string): Promise<void> {
  return call<void>('terminal_close', { sessionId })
}

/** Commits, files and conflict risk before an operation runs. */
export function operationPreview(input: {
  repoId: string
  operation: PreviewOperation
}): Promise<OperationPreview> {
  return call<OperationPreview>('operation_preview', { request: input })
}

export function branchIntegrationStart(input: {
  repoId: string
  source: string
  target: string
  mode: IntegrationMode
  /** Merge behaviour; ignored by a rebase. Defaults to `auto`. */
  fastForward?: MergeFastForward
  expected?: { sourceSha: string; targetSha: string }
  confirmation: Confirmation
}): Promise<MutationResult<BranchIntegrationOutcome>> {
  return call<MutationResult<BranchIntegrationOutcome>>(
    'branch_integration_start',
    { request: input },
  )
}

const pendingSync = new Map<string, number>()

export function syncInProgress(repoId: string): boolean {
  return pendingSync.has(repoId)
}

async function trackSync<T>(repoId: string, run: () => Promise<T>): Promise<T> {
  pendingSync.set(repoId, (pendingSync.get(repoId) ?? 0) + 1)
  try {
    return await run()
  } finally {
    const remaining = (pendingSync.get(repoId) ?? 1) - 1
    if (remaining > 0) pendingSync.set(repoId, remaining)
    else pendingSync.delete(repoId)
  }
}

export function syncFetch(repoId: string, remote: string): Promise<MutationResult<SyncOutcome>> {
  return trackSync(repoId, () => call<MutationResult<SyncOutcome>>('sync_fetch', {
    request: { repoId, remote },
  }))
}

/** Fetch every remote; one failing remote does not abort the others. */
export function syncFetchAll(
  repoId: string,
): Promise<MutationResult<RemoteFetchOutcome[]>> {
  return trackSync(repoId, () => call<MutationResult<RemoteFetchOutcome[]>>('sync_fetch_all', {
    request: { repoId },
  }))
}

export function syncPull(input: {
  repoId: string
  remote: string
  branch: string
  strategy?: PullStrategy
  expectedHeads?: NonNullable<OperationPreview['pullHeads']>
  expectedLocalBranch?: string
}): Promise<MutationResult<SyncOutcome>> {
  return trackSync(input.repoId, () => call<MutationResult<SyncOutcome>>('sync_pull', { request: input }))
}

export function syncPush(input: {
  repoId: string
  remote: string
  branch: string
  source?: string
  setUpstream?: boolean
  force?: boolean
  confirmation?: Confirmation
}): Promise<MutationResult<SyncOutcome>> {
  return call<MutationResult<SyncOutcome>>('sync_push', { request: input })
}

export function operationCancel(operationId: string): Promise<boolean> {
  return call<boolean>('operation_cancel', { request: { operationId } })
}

type ReviewedHistoryRequest = {
  repoId: string
  branch: string
  head: string
  otherRef: string
  otherSha: string
}

export function historySquashMerge(request: ReviewedHistoryRequest) {
  return call<MutationResult<HistoryOutcome>>('history_squash_merge', { request })
}

export function historyRebaseRange(request: ReviewedHistoryRequest & { selected: string[]; base: string }) {
  return call<MutationResult<HistoryOutcome>>('history_rebase_range', { request })
}

export function historyMerge(input: {
  repoId: string
  target: string
  fastForward?: MergeFastForward
}): Promise<MutationResult<HistoryOutcome>> {
  return call<MutationResult<HistoryOutcome>>('history_merge', { request: input })
}

export function historyRebase(input: {
  repoId: string
  upstream: string
}): Promise<MutationResult<HistoryOutcome>> {
  return call<MutationResult<HistoryOutcome>>('history_rebase', { request: input })
}

/** Soft or mixed only: the backend refuses `--hard`, which is not undoable. */
export function historyReset(input: {
  repoId: string
  revision: string
  mode: 'soft' | 'mixed'
}): Promise<MutationResult<HistoryOutcome>> {
  return call<MutationResult<HistoryOutcome>>('history_reset', {
    request: input,
  })
}

export function historyHardResetPreview(repoId: string, revision: string): Promise<HardResetPreview> {
  return call<HardResetPreview>('history_hard_reset_preview', { request: { repoId, revision } })
}

export function historyHardReset(repoId: string, revision: string, token: string): Promise<MutationResult<HistoryOutcome>> {
  return call<MutationResult<HistoryOutcome>>('history_hard_reset', {
    request: { repoId, revision, token, confirmation: { acknowledged: true } },
  })
}

export function operationContinue(repoId: string): Promise<MutationResult<HistoryOutcome>> {
  return call<MutationResult<HistoryOutcome>>('operation_continue', { request: { repoId } })
}

export function operationSkip(repoId: string): Promise<MutationResult<HistoryOutcome>> {
  return call<MutationResult<HistoryOutcome>>('operation_skip', { request: { repoId } })
}

export function operationAbort(
  repoId: string,
  confirmation: Confirmation,
): Promise<MutationResult<HistoryOutcome>> {
  return call<MutationResult<HistoryOutcome>>('operation_abort', {
    request: { repoId, confirmation },
  })
}

export function conflictMarkResolved(
  repoId: string,
  path: string,
): Promise<MutationResult<null>> {
  return call<MutationResult<null>>('conflict_mark_resolved', {
    request: { repoId, path },
  })
}

export function stashList(repoId: string, generation?: number): Promise<StashEntry[]> {
  const read = () => call<StashEntry[]>('stash_list', { repoId })
  return generation === undefined ? read() : shareRead(pendingStashes, JSON.stringify([repoId, generation]), read)
}

export function stashCreate(input: {
  repoId: string
  message?: string
  includeUntracked?: boolean
  /** Stashes only these paths; omitted stashes everything. */
  paths?: string[]
}): Promise<MutationResult<string>> {
  return call<MutationResult<string>>('stash_create', { request: input })
}

export function stashRename(repoId: string, sha: string, name: string): Promise<void> {
  return call<void>('stash_rename', { repoId, sha, name })
}

export function stashFilePreview(repoId: string, sha: string, path: string) {
  return call<{ path: string; collision: boolean; fingerprint: string | null }>(
    'stash_file_preview', { repoId, sha, path },
  )
}

export function stashRestoreFile(repoId: string, sha: string, path: string, fingerprint: string | null) {
  return call<MutationResult<null>>('stash_restore_file', { repoId, sha, path, fingerprint })
}

export function stashApply(
  repoId: string,
  selector: string,
): Promise<MutationResult<StashOutcome>> {
  return call<MutationResult<StashOutcome>>('stash_apply', {
    request: { repoId, selector },
  })
}

export function stashPop(
  repoId: string,
  selector: string,
): Promise<MutationResult<StashOutcome>> {
  return call<MutationResult<StashOutcome>>('stash_pop', {
    request: { repoId, selector },
  })
}

export function stashDrop(
  repoId: string,
  selector: string,
  confirmation: Confirmation,
): Promise<MutationResult<string>> {
  return call<MutationResult<string>>('stash_drop', {
    request: { repoId, selector, confirmation },
  })
}

export function searchCommits(input: {
  repoId: string
  text: string
  mode: SearchMode
  revision?: string
  allRefs?: boolean
  depth?: number
  path?: string
  since?: string
  until?: string
  author?: string
  request?: { after?: string; limit?: number }
  operationId: string
}): Promise<SearchResult> {
  return call<SearchResult>('search_commits', { request: input })
}

export function preferenceGet(key: string): Promise<string | null> {
  return call<string | null>('preference_get', { key })
}

export function preferenceSet(key: string, value: string): Promise<void> {
  return call<void>('preference_set', { input: { key, value } })
}

/** Reads a wallpaper chosen by the user and returns it as a `data:` URL. */
export function backgroundRead(path: string): Promise<string> {
  return call<string>('background_read', { path })
}

export function toolsDetect(): Promise<ToolsReport> {
  return call<ToolsReport>('tools_detect')
}

export function toolConfigure(input: {
  kind: ToolKind
  program: string
  args: string[]
}): Promise<ToolDescriptor> {
  return call<ToolDescriptor>('tool_configure', { input })
}

export function toolOpen(input: {
  repoId: string
  kind: ToolKind
  path?: string
  base?: string
}): Promise<void> {
  return call<void>('tool_open', { input })
}

/** Opens a worktree file with its default application, or reveals it. */
export function pathOpen(input: {
  repoId: string
  path: string
  reveal?: boolean
}): Promise<void> {
  return call<void>('path_open', { input })
}

export function openExternalUrl(url: string): Promise<void> {
  return call<void>('open_external_url', { input: { url } })
}

export function gitlabRepoLink(repoId: string): Promise<RepoLink> {
  return call<RepoLink>('gitlab_repo_link', { repoId })
}

export function gitlabRepoLinkGet(repoId: string): Promise<RepoLink | null> {
  return call<RepoLink | null>('gitlab_repo_link_get', { repoId })
}

export function gitlabRepoLinkManual(
  repoId: string,
  projectId: number,
): Promise<RepoLink> {
  return call<RepoLink>('gitlab_repo_link_manual', { repoId, projectId })
}

export function gitlabMrPage(input: {
  projectId?: number
  scope: 'createdByMe' | 'assignedToMe' | 'reviewsForMe' | 'all'
  page?: number
  perPage?: number
  repoId?: string
}): Promise<Paged<GitlabMergeRequest>> {
  return call<Paged<GitlabMergeRequest>>('gitlab_mr_page', { input })
}

export function gitlabMrGet(
  projectId: number,
  iid: number,
): Promise<GitlabMergeRequest> {
  return call<GitlabMergeRequest>('gitlab_mr_get', { projectId, iid })
}

export function gitlabMrPipelines(
  projectId: number,
  iid: number,
): Promise<GitlabPipeline[]> {
  return call<GitlabPipeline[]>('gitlab_mr_pipelines', { projectId, iid })
}

export function gitlabMrCreate(input: {
  repoId: string
  projectId?: number
  sourceBranch: string
  targetBranch: string
  title: string
  description?: string
  draft?: boolean
  removeSourceBranch?: boolean
  squash?: boolean
  allowCollaboration?: boolean
  reviewers?: string[]
  assignees?: string[]
  labels?: string[]
}): Promise<GitlabMergeRequest> {
  return call<GitlabMergeRequest>('gitlab_mr_create', { input })
}

export function operationJournal(limit = 100): Promise<OperationRecord[]> {
  return call<OperationRecord[]>('operation_journal', { limit })
}

export function undoStatus(repoId: string): Promise<UndoStatus> {
  return call<UndoStatus>('undo_status', { repoId })
}

export function undoList(repoId: string, limit = 50): Promise<UndoEntry[]> {
  return call<UndoEntry[]>('undo_list', { repoId, limit })
}

export function undoExportDiscard(id: string, path: string): Promise<void> {
  return call<void>('undo_export_discard', { id, path })
}

export function undoFailed(limit = 50): Promise<UndoEntry[]> {
  return call<UndoEntry[]>('undo_failed', { limit })
}

export function undoAcknowledge(id: string): Promise<boolean> {
  return call<boolean>('undo_acknowledge', { id })
}

/**
 * Undo the latest operation. With `expectedId`, the backend refuses
 * (`undo.stale`) unless that record is still the top of the stack.
 */
export function undoApply(repoId: string, expectedId?: string): Promise<UndoOutcome> {
  return call<UndoOutcome>('undo_apply', { repoId, expectedId: expectedId ?? null })
}

export function redoApply(repoId: string, expectedId?: string): Promise<UndoOutcome> {
  return call<UndoOutcome>('redo_apply', { repoId, expectedId: expectedId ?? null })
}

export function updateStatus(): Promise<UpdateStatus> {
  return call<UpdateStatus>('update_status')
}

export function updateCheck(): Promise<UpdateInfo | null> {
  return call<UpdateInfo | null>('update_check')
}

export function updateInstall(): Promise<UpdateInstall> {
  return call<UpdateInstall>('update_install', {
    confirmation: { acknowledged: true },
  })
}

export function updateRollback(): Promise<UpdateInstall> {
  return call<UpdateInstall>('update_rollback', {
    confirmation: { acknowledged: true },
  })
}

export function workspaceList(): Promise<Workspace[]> {
  return call<Workspace[]>('workspace_list')
}

export function workspaceCreate(name: string): Promise<Workspace> {
  return call<Workspace>('workspace_create', { request: { name } })
}

export function workspaceRename(
  workspaceId: string,
  name: string,
): Promise<Workspace> {
  return call<Workspace>('workspace_rename', {
    request: { workspaceId, name },
  })
}

export function workspaceDelete(workspaceId: string): Promise<boolean> {
  return call<boolean>('workspace_delete', { request: { workspaceId } })
}

export function workspaceAddRepo(
  workspaceId: string,
  path: string,
): Promise<Workspace> {
  return call<Workspace>('workspace_add_repo', {
    request: { workspaceId, path },
  })
}

export function workspaceRemoveRepo(
  workspaceId: string,
  path: string,
): Promise<Workspace> {
  return call<Workspace>('workspace_remove_repo', {
    request: { workspaceId, path },
  })
}

export function workspaceStatus(
  workspaceId: string,
): Promise<WorkspaceRepoStatus[]> {
  return call<WorkspaceRepoStatus[]>('workspace_status', {
    request: { workspaceId },
  })
}

export function workspaceSetIcon(request: {
  workspaceId: string
  kind: 'none' | 'lucide' | 'image'
  key?: string
  pngBase64?: string
}): Promise<Workspace> {
  return call<Workspace>('workspace_set_icon', { request })
}

export function workspaceIconImage(workspaceId: string): Promise<string | null> {
  return call<string | null>('workspace_icon_image', {
    request: { workspaceId },
  })
}

/** Read a png, jpeg, webp or gif (1.5 MB max) and return a data URL. */
export function workspaceReadIcon(path: string): Promise<string> {
  return call<string>('workspace_read_icon', { path })
}

export function workspaceSync(
  workspaceId: string,
  action: 'fetch' | 'pull',
  confirmation?: Confirmation,
  options?: { repoPaths?: string[]; strategy?: PullStrategy },
): Promise<WorkspaceSyncResult[]> {
  return call<WorkspaceSyncResult[]>('workspace_sync', {
    request: {
      workspaceId,
      action,
      confirmation,
      repoPaths: options?.repoPaths?.length ? options.repoPaths : undefined,
      strategy: options?.strategy,
    },
  })
}

// --- P2 -------------------------------------------------------------------

import type {
  ApprovalsDto,
  BlameReport,
  ConflictView,
  ContentSearch,
  FileHistory,
  GitIdentity,
  GitlabDiffRefs,
  GitlabDiscussion,
  GitlabNote,
  GitlabPosition,
  GithubDiffRefs,
  GithubDiscussion,
  GithubMergeRequest,
  GithubNote,
  GithubPosition,
  JobLog,
  JobsDto,
  PatchApplyReport,
  PatchReport,
  PatchSource,
  PathSearch,
  ProfileGitlabState,
  ProfilesView,
  RebaseCandidates,
  RebaseStep,
  RemoteInfo,
  SquashPreview,
  SubmoduleReport,
  TagInfo,
  TagPushReport,
  WorktreePruneReport,
  WorktreeReport,
} from '../types/git'

export function worktreeList(
  repoId: string,
  includeStatus = true,
): Promise<WorktreeReport> {
  return call<WorktreeReport>('worktree_list', {
    request: { repoId, includeStatus },
  })
}

export function worktreeAdd(input: {
  repoId: string
  path: string
  reference: string
  newBranch?: string
  detach?: boolean
}): Promise<{ data: WorktreeReport; generation: number }> {
  return call('worktree_add', { request: input })
}

export function worktreeRemove(input: {
  repoId: string
  path: string
  force?: boolean
  /** Delete the branch that was checked out in the removed worktree. */
  deleteBranch?: boolean
  confirmation: { acknowledged: boolean }
}): Promise<{ data: WorktreeReport; generation: number }> {
  return call('worktree_remove', { request: input })
}

export function worktreeLock(input: {
  repoId: string
  path: string
  reason?: string
}): Promise<{ data: WorktreeReport; generation: number }> {
  return call('worktree_lock', { request: input })
}

export function worktreeUnlock(input: {
  repoId: string
  path: string
}): Promise<{ data: WorktreeReport; generation: number }> {
  return call('worktree_unlock', { request: input })
}

export function worktreePrune(input: {
  repoId: string
  dryRun?: boolean
  /** Git duration such as `3.days.ago`. */
  expire?: string
}): Promise<{ data: WorktreePruneReport; generation: number }> {
  return call('worktree_prune', { request: input })
}

/** Repair the metadata of moved worktrees. */
export function worktreeRepair(input: {
  repoId: string
  path?: string
}): Promise<{ data: WorktreeReport; generation: number }> {
  return call('worktree_repair', { request: input })
}

export function blameGet(input: {
  repoId: string
  path: string
  start?: number
  end?: number
  maxLines?: number
}): Promise<BlameReport> {
  return call<BlameReport>('blame_get', { request: input })
}

export function fileHistoryGet(input: {
  repoId: string
  path: string
  follow?: boolean
  maxEntries?: number
  revision?: string
}): Promise<FileHistory> {
  return call<FileHistory>('file_history_get', { request: input })
}

export function commitIdentity(repoId: string): Promise<GitIdentity> {
  return call<GitIdentity>('commit_identity', { repoId })
}

export function tagList(repoId: string): Promise<TagInfo[]> {
  return call<TagInfo[]>('tag_list', { repoId })
}

export function tagCreate(input: {
  repoId: string
  name: string
  message?: string
  target?: string
  force?: boolean
}): Promise<{ data: TagInfo; generation: number }> {
  return call('tag_create', { request: input })
}

export function tagDelete(input: {
  repoId: string
  name: string
  confirmation: { acknowledged: boolean }
}): Promise<{ data: TagInfo[]; generation: number }> {
  return call('tag_delete', { request: input })
}

export function tagPush(input: {
  repoId: string
  remote: string
  name: string
  confirmation: { acknowledged: boolean }
}): Promise<{ data: TagPushReport; generation: number }> {
  return call('tag_push', { request: input })
}

/** Delete the tag on the remote only; the local tag is kept. */
export function tagDeleteRemote(input: {
  repoId: string
  remote: string
  name: string
  confirmation: { acknowledged: boolean }
}): Promise<{ data: TagPushReport; generation: number }> {
  return call('tag_delete_remote', { request: input })
}

export function tagAnnotate(input: {
  repoId: string
  name: string
  message: string
}): Promise<{ data: TagInfo; generation: number }> {
  return call('tag_annotate', { request: input })
}

/** Move a tag to a descendant revision (fast-forward only). */
export function tagMove(input: {
  repoId: string
  name: string
  target: string
}): Promise<{ data: TagInfo; generation: number }> {
  return call('tag_move', { request: input })
}

export function remoteList(repoId: string): Promise<RemoteInfo[]> {
  return call<RemoteInfo[]>('remote_list', { repoId })
}

export function remoteAdd(input: {
  repoId: string
  name: string
  url: string
}): Promise<{ data: RemoteInfo[]; generation: number }> {
  return call('remote_add', { request: input })
}

export function remoteSetUrl(input: {
  repoId: string
  name: string
  url: string
  push?: boolean
}): Promise<{ data: RemoteInfo[]; generation: number }> {
  return call('remote_set_url', { request: input })
}

export function remoteRemove(input: {
  repoId: string
  name: string
  confirmation: { acknowledged: boolean }
}): Promise<{ data: RemoteInfo[]; generation: number }> {
  return call('remote_remove', { request: input })
}

export function remotePrune(input: {
  repoId: string
  name: string
}): Promise<{ data: RemoteInfo[]; generation: number }> {
  return call('remote_prune', { request: input })
}

export function submoduleList(repoId: string): Promise<SubmoduleReport> {
  return call<SubmoduleReport>('submodule_list', { repoId })
}

export function submoduleAdd(input: {
  repoId: string
  url: string
  path: string
  branch?: string
  /** Overwrite an existing path; never implied. */
  force?: boolean
}): Promise<{ data: SubmoduleReport; generation: number }> {
  return call('submodule_add', { request: input })
}

export function submoduleUpdate(input: {
  repoId: string
  path?: string
  init?: boolean
  recursive?: boolean
  remote?: boolean
}): Promise<{ data: SubmoduleReport; generation: number }> {
  return call('submodule_update', { request: input })
}

export function submoduleSync(input: {
  repoId: string
  path?: string
  recursive?: boolean
}): Promise<{ data: SubmoduleReport; generation: number }> {
  return call('submodule_sync', { request: input })
}

export function submoduleRemove(input: {
  repoId: string
  path: string
  confirmation: { acknowledged: boolean }
}): Promise<{ data: SubmoduleReport; generation: number }> {
  return call('submodule_remove', { request: input })
}

export function patchCreate(input: {
  repoId: string
  source: PatchSource
}): Promise<PatchReport> {
  return call<PatchReport>('patch_create', { request: input })
}

export function patchApply(input: {
  repoId: string
  text: string
  threeWay?: boolean
  stage?: boolean
}): Promise<{ data: PatchApplyReport; generation: number }> {
  return call('patch_apply', { request: input })
}

export function patchSave(path: string, text: string): Promise<string> {
  return call<string>('patch_save', { request: { path, text } })
}

export function profilesList(): Promise<ProfilesView> {
  return call<ProfilesView>('profiles_list')
}

export function profileCreate(input: {
  name: string
  userName: string
  userEmail: string
  defaultPull?: string
  gitlabInstanceId?: string
  githubLogin?: string
}): Promise<ProfilesView> {
  return call<ProfilesView>('profile_create', { input })
}

export function profileUpdate(
  id: string,
  input: {
    name: string
    userName: string
    userEmail: string
    defaultPull?: string
    gitlabInstanceId?: string
    githubLogin?: string
  },
): Promise<ProfilesView> {
  return call<ProfilesView>('profile_update', { request: { id, input } })
}

export function profileDelete(id: string): Promise<ProfilesView> {
  return call<ProfilesView>('profile_delete', { request: { id } })
}

export function profileSetActive(id: string): Promise<ProfilesView> {
  return call<ProfilesView>('profile_set_active', { request: { id } })
}

export function profileApplyIdentity(
  id: string,
  repoId?: string,
): Promise<{ profileId: string; name: string; email: string }> {
  return call('profile_apply_identity', { request: { id, repoId } })
}

export function profileGitlabActivate(id: string): Promise<ProfileGitlabState> {
  return call<ProfileGitlabState>('profile_gitlab_activate', { request: { id } })
}

export function rebaseCandidates(
  repoId: string,
  upstream: string,
): Promise<RebaseCandidates> {
  return call<RebaseCandidates>('rebase_candidates', { request: { repoId, upstream } })
}

export function rebaseInteractive(input: {
  repoId: string
  upstream: string
  steps: RebaseStep[]
  selected?: string[]
}): Promise<MutationResult<HistoryOutcome>> {
  return call<MutationResult<HistoryOutcome>>('history_rebase_interactive', {
    request: input,
  })
}

/** Validate a squash selection and return the combined message. */
export function historySquashPreview(
  repoId: string,
  shas: string[],
): Promise<SquashPreview> {
  return call<SquashPreview>('history_squash_preview', { request: { repoId, shas } })
}

export function historySquash(input: {
  repoId: string
  shas: string[]
  message?: string
}): Promise<MutationResult<HistoryOutcome>> {
  return call<MutationResult<HistoryOutcome>>('history_squash', { request: input })
}

export function historyCherryPick(
  repoId: string,
  shas: string[],
): Promise<{ data: unknown; generation: number }> {
  return call('history_cherry_pick', { request: { repoId, shas } })
}

export function historyRevert(
  repoId: string,
  shas: string[],
): Promise<{ data: unknown; generation: number }> {
  return call('history_revert', { request: { repoId, shas } })
}

export function conflictGet(repoId: string, path: string): Promise<ConflictView> {
  return call<ConflictView>('conflict_get', { request: { repoId, path } })
}

export function conflictSave(input: {
  repoId: string
  path: string
  content: string
  allowMarkers?: boolean
  markResolved?: boolean
}): Promise<{ data: ConflictView; generation: number }> {
  return call('conflict_save', { request: input })
}

export function searchPaths(
  repoId: string,
  text: string,
  limit = 200,
  offset = 0,
): Promise<PathSearch> {
  return call<PathSearch>('search_paths', {
    request: { repoId, text, limit, offset },
  })
}

export function searchContent(input: {
  repoId: string
  text: string
  path?: string
  limit?: number
  offset?: number
  operationId: string
}): Promise<ContentSearch> {
  return call<ContentSearch>('search_content', { request: input })
}

export function gitlabMrDiscussions(input: {
  projectId: number
  iid: number
  page?: number
  perPage?: number
}): Promise<{ items: GitlabDiscussion[]; nextPage?: number }> {
  return call('gitlab_mr_discussions', { input })
}

export function gitlabDiscussionCreate(input: {
  projectId: number
  iid: number
  body: string
  position?: GitlabPosition
  discussionId?: string
}): Promise<GitlabDiscussion> {
  return call<GitlabDiscussion>('gitlab_discussion_create', { input })
}

export function gitlabDiscussionReply(input: {
  projectId: number
  iid: number
  body: string
  discussionId: string
}): Promise<GitlabNote> {
  return call<GitlabNote>('gitlab_discussion_reply', { input })
}

export function gitlabDiscussionResolve(input: {
  projectId: number
  iid: number
  discussionId: string
  resolved: boolean
}): Promise<GitlabDiscussion> {
  return call<GitlabDiscussion>('gitlab_discussion_resolve', { input })
}

export function gitlabApprovals(input: {
  projectId: number
  iid: number
}): Promise<ApprovalsDto> {
  return call<ApprovalsDto>('gitlab_approvals', { input })
}

export function gitlabApprove(input: {
  projectId: number
  iid: number
  note?: string
}): Promise<ApprovalsDto> {
  return call<ApprovalsDto>('gitlab_approve', { input })
}

export function gitlabUnapprove(input: {
  projectId: number
  iid: number
}): Promise<ApprovalsDto> {
  return call<ApprovalsDto>('gitlab_unapprove', { input })
}

export function gitlabRequestChanges(input: {
  projectId: number
  iid: number
  body: string
}): Promise<ApprovalsDto> {
  return call<ApprovalsDto>('gitlab_request_changes', { input })
}

export function gitlabMrUpdate(input: {
  projectId: number
  iid: number
  title?: string
  description?: string
}): Promise<GitlabMergeRequest> {
  return call<GitlabMergeRequest>('gitlab_mr_update', { input })
}

export function gitlabMrSetState(input: {
  projectId: number
  iid: number
  open: boolean
}): Promise<GitlabMergeRequest> {
  return call<GitlabMergeRequest>('gitlab_mr_set_state', { input })
}

export function gitlabMrSetDraft(input: {
  projectId: number
  iid: number
  draft: boolean
}): Promise<GitlabMergeRequest> {
  return call<GitlabMergeRequest>('gitlab_mr_set_draft', { input })
}

export function gitlabMergeMr(input: {
  projectId: number
  iid: number
  sha?: string
  mergeMethod?: string
  squash?: boolean
  removeSourceBranch?: boolean
  autoMerge?: boolean
  confirmation: { acknowledged: boolean }
}): Promise<unknown> {
  return call('gitlab_merge_mr', { input })
}

export function gitlabMrJobs(input: {
  projectId: number
  iid: number
  page?: number
  perPage?: number
}): Promise<JobsDto> {
  return call<JobsDto>('gitlab_mr_jobs', { input })
}

export function gitlabPipelineJobs(
  input: { projectId: number; iid: number; page?: number; perPage?: number },
  pipelineId: number,
): Promise<JobsDto> {
  return call<JobsDto>('gitlab_pipeline_jobs', { input, pipelineId })
}

type PipelineRead = {
  repoId: string
  pending?: Promise<PipelineOverview | null>
  recent?: { value: PipelineOverview; expiresAt: number }
}
const pipelineReads = new Map<string, PipelineRead>()
const PIPELINE_REUSE_MS = 5_000

function clearPipelineOverviews(repoId: string): void {
  for (const [key, entry] of pipelineReads) {
    if (entry.repoId === repoId) pipelineReads.delete(key)
  }
}

/** CI state of the commit checked out in the repository, if a forge is linked. */
export function pipelineOverview(repoId: string, generation: number, force = false): Promise<PipelineOverview | null> {
  const now = performance.now()
  for (const [key, entry] of pipelineReads) {
    if (!entry.pending && (!entry.recent || entry.recent.expiresAt <= now)) {
      pipelineReads.delete(key)
    }
  }

  const key = JSON.stringify([repoId, generation])
  const entry: PipelineRead = pipelineReads.get(key) ?? { repoId }
  if (entry.pending) return entry.pending
  if (!force && entry.recent && entry.recent.expiresAt > now) {
    return Promise.resolve(entry.recent.value)
  }
  entry.pending = call<PipelineOverview | null>('pipeline_overview', { repoId })
    .then((value) => {
      entry.recent = value ? { value, expiresAt: performance.now() + PIPELINE_REUSE_MS } : undefined
      return value
    })
    .finally(() => { entry.pending = undefined })
  pipelineReads.set(key, entry)
  return entry.pending
}

/** Jobs of one pipeline (GitLab pipeline id or GitHub Actions run id). */
export function pipelineJobs(repoId: string, pipelineId: number): Promise<PipelineJob[]> {
  return call<PipelineJob[]>('pipeline_jobs', { repoId, pipelineId })
}

/** Recent pipelines of the linked project, across every branch and tag. */
export function pipelineRecent(repoId: string): Promise<GitlabPipeline[]> {
  return call<GitlabPipeline[]>('pipeline_recent', { repoId })
}

/** One page of the project's pipelines across every ref, newest first. */
export function pipelineHistory(repoId: string, page?: number): Promise<PipelineHistory> {
  return call<PipelineHistory>('pipeline_history', { repoId, page })
}

export function gitlabJobCancel(input: {
  projectId: number
  jobId: number
}): Promise<GitlabJob> {
  return call<GitlabJob>('gitlab_job_cancel', { input })
}

export function gitlabJobRetry(input: {
  projectId: number
  jobId: number
}): Promise<GitlabJob> {
  return call<GitlabJob>('gitlab_job_retry', { input })
}

export function gitlabJobLog(input: {
  projectId: number
  jobId: number
  maxBytes?: number
  offset?: number
}): Promise<JobLog> {
  return call<JobLog>('gitlab_job_log', { input })
}

export function gitlabMrDiffRefs(input: {
  projectId: number
  iid: number
}): Promise<GitlabDiffRefs> {
  return call<GitlabDiffRefs>('gitlab_mr_diff_refs', { input })
}

/** File patches of a merge request, rebuilt into the local diff report. */
export function gitlabMrDiff(input: {
  projectId: number
  iid: number
}): Promise<DiffReport> {
  return call<DiffReport>('gitlab_mr_diff', { input })
}

// --- GitHub ---------------------------------------------------------------

export function githubConfigure(input: GitlabConfigureInput): Promise<GithubSession> {
  return call<GithubSession>('github_configure', { input })
}

export function githubConnectFromGit(
  input: ForgeConnectFromGitInput,
): Promise<GithubSession> {
  return call<GithubSession>('github_connect_from_git', { input })
}

export type GithubDeviceFlowStart = {
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

export type GithubDeviceFlowPoll = {
  status: 'pending' | 'connected'
  interval?: number
  session?: GithubSession
}

export function githubDeviceFlowStart(input: {
  baseUrl?: string
}): Promise<GithubDeviceFlowStart> {
  return call<GithubDeviceFlowStart>('github_device_flow_start', { input })
}

export function githubDeviceFlowPoll(): Promise<GithubDeviceFlowPoll> {
  return call<GithubDeviceFlowPoll>('github_device_flow_poll')
}

export function githubDeviceFlowCancel(): Promise<boolean> {
  return call<boolean>('github_device_flow_cancel')
}

export function githubStatus(): Promise<GithubSession> {
  return call<GithubSession>('github_status')
}

export function githubProjectsPage(input: {
  search?: string
  page?: number
  perPage?: number
}): Promise<Paged<GithubProject>> {
  return call<Paged<GithubProject>>('github_projects_page', { input })
}

export function githubDisconnect(): Promise<boolean> {
  return call<boolean>('github_disconnect')
}

export function githubRepoLink(repoId: string): Promise<RepoLink> {
  return call<RepoLink>('github_repo_link', { repoId })
}

export function githubRepoLinkGet(repoId: string): Promise<RepoLink | null> {
  return call<RepoLink | null>('github_repo_link_get', { repoId })
}

export function githubRepoLinkManual(
  repoId: string,
  projectId: number,
): Promise<RepoLink> {
  return call<RepoLink>('github_repo_link_manual', { repoId, projectId })
}

export function githubPrPage(input: {
  projectId?: number
  scope: 'createdByMe' | 'assignedToMe' | 'reviewsForMe' | 'all'
  page?: number
  perPage?: number
  repoId?: string
}): Promise<Paged<GithubMergeRequest>> {
  return call<Paged<GithubMergeRequest>>('github_pr_page', { input })
}

export function githubPrGet(
  projectId: number,
  iid: number,
  repositoryName?: string,
): Promise<GithubMergeRequest> {
  return call<GithubMergeRequest>('github_pr_get', { projectId, iid, repositoryName })
}

export function githubPrChecks(
  projectId: number,
  iid: number,
): Promise<GitlabPipeline[]> {
  return call<GitlabPipeline[]>('github_pr_checks', { projectId, iid })
}

export function githubPrCreate(input: {
  repoId: string
  projectId?: number
  sourceBranch: string
  targetBranch: string
  title: string
  description?: string
  draft?: boolean
  removeSourceBranch?: boolean
  squash?: boolean
  allowCollaboration?: boolean
  reviewers?: string[]
  assignees?: string[]
  labels?: string[]
}): Promise<GithubMergeRequest> {
  return call<GithubMergeRequest>('github_pr_create', { input })
}

export function githubPrDiscussions(input: {
  projectId: number
  iid: number
  page?: number
  perPage?: number
}): Promise<{ items: GithubDiscussion[]; nextPage?: number }> {
  return call('github_pr_discussions', { input })
}

export function githubDiscussionCreate(input: {
  projectId: number
  iid: number
  body: string
  position?: GithubPosition
  discussionId?: string
}): Promise<GithubDiscussion> {
  return call<GithubDiscussion>('github_discussion_create', { input })
}

export function githubDiscussionReply(input: {
  projectId: number
  iid: number
  body: string
  discussionId: string
}): Promise<GithubNote> {
  return call<GithubNote>('github_discussion_reply', { input })
}

export function githubDiscussionResolve(input: {
  projectId: number
  iid: number
  discussionId: string
  resolved: boolean
}): Promise<GithubDiscussion> {
  return call<GithubDiscussion>('github_discussion_resolve', { input })
}

export function githubApprovals(input: {
  projectId: number
  iid: number
}): Promise<ApprovalsDto> {
  return call<ApprovalsDto>('github_approvals', { input })
}

export function githubApprove(input: {
  projectId: number
  iid: number
  note?: string
}): Promise<ApprovalsDto> {
  return call<ApprovalsDto>('github_approve', { input })
}

export function githubUnapprove(input: {
  projectId: number
  iid: number
}): Promise<ApprovalsDto> {
  return call<ApprovalsDto>('github_unapprove', { input })
}

export function githubRequestChanges(input: {
  projectId: number
  iid: number
  body: string
}): Promise<ApprovalsDto> {
  return call<ApprovalsDto>('github_request_changes', { input })
}

export function githubPrUpdate(input: {
  projectId: number
  iid: number
  title?: string
  body?: string
}): Promise<GitlabMergeRequest> {
  return call<GitlabMergeRequest>('github_pr_update', { input })
}

export function githubPrSetState(input: {
  projectId: number
  iid: number
  open: boolean
}): Promise<GitlabMergeRequest> {
  return call<GitlabMergeRequest>('github_pr_set_state', { input })
}

export function githubPrSetDraft(input: {
  projectId: number
  iid: number
  draft: boolean
}): Promise<GitlabMergeRequest> {
  return call<GitlabMergeRequest>('github_pr_set_draft', { input })
}

export function githubMergePr(input: {
  projectId: number
  iid: number
  sha?: string
  mergeMethod?: string
  squash?: boolean
  removeSourceBranch?: boolean
  autoMerge?: boolean
  confirmation: { acknowledged: boolean }
}): Promise<unknown> {
  return call('github_merge_pr', { input })
}

export function githubPrJobs(input: {
  projectId: number
  iid: number
  page?: number
  perPage?: number
}): Promise<JobsDto> {
  return call<JobsDto>('github_pr_jobs', { input })
}

export function githubJobLog(input: {
  projectId: number
  jobId: number
  maxBytes?: number
  offset?: number
}): Promise<JobLog> {
  return call<JobLog>('github_job_log', { input })
}

export function githubPrChecksRollup(input: {
  projectId: number
  numbers: number[]
}): Promise<Array<{ iid: number; status?: string }>> {
  return call('github_pr_checks_rollup', { input })
}

export function githubRunJobs(input: {
  projectId: number
  runId: number
  page?: number
  perPage?: number
}): Promise<JobsDto> {
  return call<JobsDto>('github_run_jobs', { input })
}

export function githubRerunFailed(input: {
  projectId: number
  runId: number
}): Promise<boolean> {
  return call<boolean>('github_rerun_failed', { input })
}

export function githubCancelRun(input: {
  projectId: number
  runId: number
}): Promise<boolean> {
  return call<boolean>('github_cancel_run', { input })
}

export function githubPrDiffRefs(input: {
  projectId: number
  iid: number
}): Promise<GithubDiffRefs> {
  return call<GithubDiffRefs>('github_pr_diff_refs', { input })
}

/** File patches of a pull request, rebuilt into the local diff report. */
export function githubPrDiff(input: {
  projectId: number
  iid: number
}): Promise<DiffReport> {
  return call<DiffReport>('github_pr_diff', { input })
}

export function azureConfigure(input: {
  baseUrl: string
  token: string
  displayName?: string
  caPem?: string
}): Promise<GitlabSession> {
  return call<GitlabSession>('azure_configure', { input })
}

export function azureConnectFromGit(input: {
  baseUrl: string
  displayName?: string
}): Promise<GitlabSession> {
  return call<GitlabSession>('azure_connect_from_git', { input })
}

export function azureStatus(): Promise<GitlabSession> {
  return call<GitlabSession>('azure_status')
}

export function azureProjectsPage(input: {
  search?: string
  page?: number
  perPage?: number
}): Promise<Paged<GitlabProject>> {
  return call<Paged<GitlabProject>>('azure_projects_page', { input })
}

export function azureDisconnect(): Promise<boolean> {
  return call<boolean>('azure_disconnect')
}

export function azureRepoLink(repoId: string): Promise<RepoLink> {
  return call<RepoLink>('azure_repo_link', { repoId })
}

export function azureRepoLinkGet(repoId: string): Promise<RepoLink | null> {
  return call<RepoLink | null>('azure_repo_link_get', { repoId })
}

export function azureRepoLinkManual(repoId: string, projectId: number): Promise<RepoLink> {
  return call<RepoLink>('azure_repo_link_manual', { repoId, projectId })
}

export function azurePrPage(input: {
  projectId?: number
  scope: 'createdByMe' | 'assignedToMe' | 'reviewsForMe' | 'all'
  page?: number
  perPage?: number
  repoId?: string
}): Promise<Paged<GitlabMergeRequest>> {
  return call<Paged<GitlabMergeRequest>>('azure_pr_page', { input })
}

export function azurePrGet(projectId: number, iid: number): Promise<GitlabMergeRequest> {
  return call<GitlabMergeRequest>('azure_pr_get', { projectId, iid })
}

export function azurePrCreate(input: {
  repoId: string
  projectId?: number
  sourceBranch: string
  targetBranch: string
  title: string
  description?: string
  draft?: boolean
}): Promise<GitlabMergeRequest> {
  return call<GitlabMergeRequest>('azure_pr_create', { input })
}

export function azurePrPipelines(projectId: number, iid: number): Promise<GitlabPipeline[]> {
  return call<GitlabPipeline[]>('azure_pr_pipelines', { projectId, iid })
}

export function azurePrDiscussions(input: {
  projectId: number
  iid: number
  page?: number
  perPage?: number
}): Promise<{ items: GitlabDiscussion[]; nextPage?: number }> {
  return call('azure_pr_discussions', { input })
}

export function azureDiscussionCreate(input: {
  projectId: number
  iid: number
  body: string
}): Promise<GitlabDiscussion> {
  return call<GitlabDiscussion>('azure_discussion_create', { input })
}

export function azureDiscussionReply(input: {
  projectId: number
  iid: number
  body: string
  discussionId: string
}): Promise<GitlabNote> {
  return call<GitlabNote>('azure_discussion_reply', { input })
}

export function azureApprovals(input: { projectId: number; iid: number }): Promise<ApprovalsDto> {
  return call<ApprovalsDto>('azure_approvals', { input })
}

export function azureApprove(input: { projectId: number; iid: number; note?: string }): Promise<ApprovalsDto> {
  return call<ApprovalsDto>('azure_approve', { input })
}

export function azureUnapprove(input: { projectId: number; iid: number }): Promise<ApprovalsDto> {
  return call<ApprovalsDto>('azure_unapprove', { input })
}

export function azureRequestChanges(input: {
  projectId: number
  iid: number
  body: string
}): Promise<ApprovalsDto> {
  return call<ApprovalsDto>('azure_request_changes', { input })
}

export function azureMergePr(input: {
  projectId: number
  iid: number
  sha?: string
  mergeMethod?: string
  squash?: boolean
  removeSourceBranch?: boolean
  autoMerge?: boolean
  confirmation: { acknowledged: boolean }
}): Promise<unknown> {
  return call('azure_merge_pr', { input })
}

export function azurePrJobs(input: {
  projectId: number
  iid: number
  pipelineId?: number
  page?: number
  perPage?: number
}): Promise<{ pipelineId?: number; items: GitlabJob[]; nextPage?: number }> {
  return call('azure_pr_jobs', { input })
}

export function azureJobLog(input: {
  projectId: number
  jobId: number
  maxBytes?: number
  offset?: number
}): Promise<JobLog> {
  return call<JobLog>('azure_job_log', { input })
}

export function azurePrDiffRefs(input: {
  projectId: number
  iid: number
}): Promise<{ baseSha: string; startSha: string; headSha: string }> {
  return call('azure_pr_diff_refs', { input })
}

export function azurePrDiff(input: { projectId: number; iid: number }): Promise<DiffReport> {
  return call<DiffReport>('azure_pr_diff', { input })
}
