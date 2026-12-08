import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { APP_PAGES, EXPLORER_CENTER_VIEWS, navigationItems, type ViewId } from '../data/navigation'
import { checkoutStashMessage } from '../lib/checkoutStash'
import {
  branchCheckout,
  branchCheckoutAt,
  branchCreate,
  branchDelete,
  branchDeleteRemote,
  branchIntegrationPreview,
  branchIntegrationStart,
  branchRename,
  branchUpstream,
  commitConfig,
  commitGet,
  diffGet,
  fileContentGet,
  historyRebaseRange,
  historySquashMerge,
  historyCherryPick,
  historyHardReset,
  historyReset,
  historyRevert,
  openExternalUrl,
  patchCreate,
  patchSave,
  preferenceGet,
  preferenceSet,
  refsGet,
  remotePrune,
  remoteRemove,
  tagDelete,
  tagPush,
  stashList,
  stashFilePreview,
  stashRename,
  stashRestoreFile,
  stashApply,
  stashCreate,
  stashDrop,
  stashPop,
  syncPush,
  type CloneInput,
  type DiffRequest,
} from '../ipc/commands'
import { save as saveNativeDialog } from '@tauri-apps/plugin-dialog'
import { errorCode, errorMessage, presentError } from '../ipc/client'
import { recoveryFor } from '../lib/errorRecovery'
import { formatNumber, useI18n } from '../i18n'
import { isCheckoutableRef, resolveGraphRef, shortRevision } from '../lib/graphRefs'
import {
  isCurrentUpstream,
  localTracking,
  pushDestinations,
  repositoryRemotes,
  remoteTrackingBranchName,
  splitTrackingUpstream,
  suggestLocalName,
  upstreamChoices,
  type PushDestination,
} from '../lib/upstreamChoices'
import type { MediaSettings } from '../lib/mediaSettings'
import { projectWebUrl, refWebUrl } from '../lib/refLinks'
import { isPushRejection, type PushRejection } from '../lib/pushRejection'
import {
  SIDEBAR_MIN,
  SIDEBAR_MAX,
  INSPECTOR_MAX,
  INSPECTOR_MIN,
  defaultInspectorWidth,
  type LayoutPreferences,
} from '../lib/layout'
import { pipelineState } from '../lib/pipeline'
import { useGraph } from '../hooks/useGraph'
import { useCommitDraft } from '../lib/commitDraft'
import type {
  BranchIntegrationPreview,
  CommitDetail,
  CommitSummary,
  DiffReport,
  MergeFastForward,
  RefEntry,
  RefsSnapshot,
  RepoView,
  StashEntry,
  Workspace,
} from '../types/git'
import { matchGraphCommits, stepGraphFind } from '../lib/graphFind'
import type { ShortcutMap } from '../lib/shortcuts'
import {
  EMPTY_VISIBILITY,
  REF_VISIBILITY_KEY,
  applyVisibility,
  parseVisibility,
  mergeVisibility,
  type RefVisibility,
} from '../lib/refVisibility'
import { ActionMenu } from './ActionMenu'
import { ActivityPanel } from './ActivityPanel'
import { AmendDialog } from './AmendDialog'
import { ContextMenu, ContextSubmenu } from './ContextMenu'
import { FileStatusIcon } from './FileStatusIcon'
import { ToolbarIcon } from './ToolbarIcon'
import { ViewIcon } from './ViewIcon'
import { CommitDetailPanel } from './CommitDetailPanel'
import { ComparisonPanel } from './ComparisonPanel'
import { ConfirmBar } from './ConfirmBar'
import { useCheckoutConfirm, useOperationConfirm, usePushConfirm, useStashPopConfirm } from './OperationConfirm'
import { useToastChannel, type ToastNotice } from './ui/Toasts'
import { ConflictsPanel } from './ConflictsPanel'
import { FileHistoryPanel } from './FileHistoryPanel'
import { PatchesPanel } from './PatchesPanel'
import { PipelinesPanel } from './PipelinesPanel'
import { ProfilesPanel, type SettingsTab } from './ProfilesPanel'
import { PublishBranchBar, type PublishChoice, type PublishTarget } from './PublishBranchBar'
import { HardResetBar } from './HardResetBar'
import {
  MergeRemoteBar,
  RemoteCheckoutBar,
  type MergeRemoteRequest,
  type RemoteCheckoutRequest,
} from './RemoteBranchBars'
import { RebasePanel } from './RebasePanel'
import { RemoteDialog } from './RemoteDialog'
import { SubmoduleDialog } from './SubmoduleDialog'
import { Resizer } from './Resizer'
import { SubmodulesPanel } from './SubmodulesPanel'
import { WorktreesPanel } from './WorktreesPanel'
import { WorkspacesPanel } from './WorkspacesPanel'
import { ReviewRequestsPanel } from './ReviewRequestsPanel'
import { CommitPanel } from './CommitPanel'
import { TerminalPanel } from './TerminalPanel'
import { DiffViewer, type DocumentReader, type ImageReader } from './DiffViewer'
import type { ForgeHubTab } from './ForgeHubHeader'
import type { ForgeProvider } from '../lib/forgeProjects'
import { IntegrationsPanel } from './IntegrationsPanel'
import { azureForge, githubForge, gitlabForge, newReviewUrl } from '../lib/forge'

function hostOf(url: string): string | null {
  try {
    if (url.includes('://')) return new URL(url).host.toLowerCase()
  } catch {
    return null
  }
  const match = url.match(/^[^@]+@([^:]+):/)
  return match?.[1].toLowerCase() ?? null
}

function hostsRelated(left: string | null, right: string | null): boolean {
  if (!left || !right) return false
  if (left === right) return true
  const azure = (host: string) =>
    host === 'dev.azure.com' || host === 'ssh.dev.azure.com' || host.endsWith('.visualstudio.com')
  return azure(left) && azure(right)
}

function preferredRemoteHost(refs: RefsSnapshot | null): string | null {
  const head = refs?.entries.find((entry) => entry.isHead)
  const upstream = head?.upstream
  if (!upstream) return null
  const name = upstream.replace(/^refs\/remotes\//, '').split('/')[0]
  const remote = refs?.remoteUrls?.find((item) => item.name === name && item.direction === 'fetch')
  return remote ? hostOf(remote.url) : null
}
import { RepositoryNavigator } from './RepositoryNavigator'
import { GraphCanvas } from './GraphCanvas'
import { RecoveryPanel } from './RecoveryPanel'
import { RepoStatus } from './RepoStatus'
import { SearchPanel } from './SearchPanel'
import { preparePull } from '../lib/reviewedPull'
import { ConflictTargetStatus } from './ConflictTargetStatus'
import { SquashDialog } from './SquashDialog'
import { SyncPanel } from './SyncPanel'
import { AutoFetchPrompt } from './AutoFetchPrompt'
import { TagDialog } from './TagDialog'
import { ToolsPanel } from './ToolsPanel'
import { WorktreeDialog } from './WorktreeDialog'
import shared from './p1.module.css'
import styles from './Workbench.module.css'

/** Graph option: dim commits whose author is not the configured Git user. */
const HIGHLIGHT_MINE_PREFERENCE = 'ui.graph.highlightMine'

type Props = {
  repo: RepoView | null
  generation: number
  view: ViewId
  worktreeRequest: number
  branchRequest: number
  /** Bumped by Mod+F / palette to open the in-graph find bar. */
  findRequest: number
  /** Bumped by the "go to HEAD" shortcut / palette entry. */
  headRequest?: number
  historyRequest: { kind: 'stash' | 'rebase' | 'conflicts'; serial: number } | null
  /** Bumped when the shell asks for the history instead of a docked tool. */
  graphFocus: number
  diffRequest: DiffRequest | null
  onOpenDiff: (request: DiffRequest) => void
  onOpenRepo: (path: string) => void
  onMutated: () => void
  /** Undo the latest operation, or only `expectedId` when it is still the latest. */
  onUndo: (expectedId?: string) => Promise<unknown>
  onNavigate: (view: ViewId) => boolean
  onRegisterNavigationGuard: (guard: (() => boolean) | null) => void
  gitlabConnected: boolean
  githubConnected: boolean
  theme: 'dark' | 'light' | 'system'
  onThemeChange: (theme: 'dark' | 'light' | 'system') => void
  density: 'compact' | 'comfortable'
  onDensityChange: (density: 'compact' | 'comfortable') => void
  background: MediaSettings | null
  backgroundError: string | null
  onBackgroundChange: (next: MediaSettings | null) => void
  splash: MediaSettings | null
  splashError: string | null
  onSplashChange: (next: MediaSettings | null) => void
  shortcuts: ShortcutMap
  /** Actions whose stored binding conflicted and fell back to the default. */
  shortcutConflict?: string[]
  onShortcutsChange: (next: ShortcutMap) => void
  layout: LayoutPreferences
  onLayoutChange: (patch: Partial<LayoutPreferences>) => void
  activeWorkspaceId: string | null
  onActivateWorkspace: (workspaceId: string) => void | Promise<void>
  onWorkspacesChanged: (workspaces: Workspace[]) => void
  onCloneIntoWorkspace: (input: CloneInput, attach: { attachWorkspaceId: string | null; showTab: boolean }) => Promise<string>
  onPickDirectory?: (defaultPath?: string) => Promise<string | null>
  /** A push Git refused, handed to the recovery dialog. */
  onPushRejected: (rejection: PushRejection) => void
  /** Fetch, pull and the other history actions. Only the history screen shows it. */
  historyToolbar?: ReactNode
  /** Integrated terminal along the bottom of the repository screen. */
  terminalDock: boolean
  onTerminalDockClose: () => void
  /** Which settings tab the gear or the account mark asked for. */
  settingsRequest?: { tab: SettingsTab; serial: number } | null
  settingsRepositories: RepoView[]
  integrationSection: ForgeHubTab
  onIntegrationSection: (tab: ForgeHubTab) => void
  onSelectIntegrationRepository: (repoId: string, forge: ForgeProvider) => void
  onOpenForgeConnection: (forge: ForgeProvider) => void
  onSelectSettingsRepository: (repoId: string, tab: SettingsTab) => void
  /** Opens the profiles tab from an identity error. */
  onOpenProfiles?: () => void
}

/** The two revisions of an A→B comparison, as git revspecs. */
type Comparison = {
  base: string
  target: string
  /** Commits covered by the comparison, newest first, as the graph lists them. */
  commits: string[]
}

type ContextMenuState = {
  commit: CommitSummary
  /** Stash selector when the row is a stash entry (`stash@{0}`). */
  stash?: string
  x: number
  y: number
}

/** Form fields keep Escape for themselves; read-only editors do not. */
function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return target.matches('input, textarea, select') || target.isContentEditable
}

function remoteBranchName(entry: RefEntry | null) {
  if (!entry) return undefined
  const prefix = `${entry.remote ?? entry.name.split('/')[0]}/`
  return entry.name.startsWith(prefix) ? entry.name.slice(prefix.length) : entry.name
}

/** `refs/remotes/origin/feature/x` → `{ remote: 'origin', branch: 'feature/x' }`. */
function upstreamTarget(entry: RefEntry) {
  const upstream = entry.upstream?.replace(/^refs\/remotes\//, '')
  if (!upstream) return null
  const separator = upstream.indexOf('/')
  if (separator <= 0 || separator === upstream.length - 1) return null
  return {
    remote: upstream.slice(0, separator),
    branch: upstream.slice(separator + 1),
  }
}

type DropMenuState = {
  source: RefEntry
  target: RefEntry
  x: number
  y: number
  fastForward: boolean
}

type PendingRebase = {
  source: RefEntry
  target: RefEntry
  preview: BranchIntegrationPreview
}

type RefMenuState = {
  entry: RefEntry
  x: number
  y: number
  renaming: boolean
  name: string
  fastForward: boolean
}

function pushTarget(entry: RefEntry) {
  const { remote, branch } = splitTrackingUpstream(entry.upstream) ?? { remote: 'origin', branch: entry.name }
  return { remote, branch, target: `${remote}/${branch}` }
}

/**
 * Local branches keep the short name the rest of the app already sends.
 * A remote-tracking ref is passed in full so `origin/main` cannot be read
 * as a local branch of that name.
 */
function integrationRevision(entry: RefEntry): string {
  return entry.kind === 'remoteBranch' ? entry.fullName : entry.name
}

export function Workbench({
  repo,
  generation,
  view,
  worktreeRequest,
  branchRequest,
  findRequest,
  headRequest = 0,
  diffRequest,
  historyRequest,
  graphFocus,
  onOpenDiff,
  onOpenRepo,
  onMutated,
  onUndo,
  onNavigate,
  onRegisterNavigationGuard,
  gitlabConnected,
  githubConnected,
  theme,
  onThemeChange,
  density,
  onDensityChange,
  background,
  backgroundError,
  onBackgroundChange,
  splash,
  splashError,
  onSplashChange,
  shortcuts,
  shortcutConflict,
  onShortcutsChange,
  layout,
  onLayoutChange,
  activeWorkspaceId,
  onActivateWorkspace,
  onWorkspacesChanged,
  onCloneIntoWorkspace,
  onPickDirectory,
  onPushRejected,
  onOpenProfiles,
  settingsRequest = null,
  settingsRepositories,
  integrationSection,
  onIntegrationSection,
  onSelectIntegrationRepository,
  onOpenForgeConnection,
  onSelectSettingsRepository,
  historyToolbar = null,
  terminalDock,
  onTerminalDockClose,
}: Props) {
  const { t, plural } = useI18n()
  const confirmOperation = useOperationConfirm()
  const confirmPush = usePushConfirm()
  const confirmCheckout = useCheckoutConfirm()
  const confirmStashPop = useStashPopConfirm()

  /**
   * Rebase summary: a merge applies immediately, so this bar only ever
   * describes the source branch the rebase rewrites.
   */
  const rebaseConsequence = (pending: PendingRebase | null) => {
    if (!pending) return ''
    const { source, target, preview } = pending
    const parts = [
      plural(
        'workbench.integration.commitsToIntegrate.one',
        'workbench.integration.commitsToIntegrate.other',
        preview.ahead,
        { count: formatNumber(preview.ahead), source: source.name },
      ),
      plural(
        'workbench.integration.commitsBehind.one',
        'workbench.integration.commitsBehind.other',
        preview.behind,
        { count: formatNumber(preview.behind) },
      ),
      t('workbench.integration.rebaseBaseUnchanged', { target: target.name }),
    ]
    if (preview.requiresCheckout) {
      parts.push(t('workbench.integration.checkoutRequired', { target: source.name }))
    }
    if (preview.worktreeDirty) {
      parts.push(t('workbench.integration.untrackedLeft'))
    }
    if (preview.currentBranch && preview.currentBranch !== source.name) {
      parts.push(t('workbench.integration.currentBranch', { branch: preview.currentBranch }))
    }
    return t('workbench.integration.noMutation', {
      parts: parts.join(' · '),
      operation: t('workbench.integration.operation.rebase'),
    })
  }

  const repoId = repo?.repo.repoId ?? null
  const [commitDraft, setCommitDraft] = useCommitDraft(repoId ?? '')
  /** The WIP message is a label until a double-click turns it into a field. */
  const [editingWipMessage, setEditingWipMessage] = useState(false)
  const [localDiff, setLocalDiff] = useState<DiffRequest | null>(null)
  const [revision, setRevision] = useState('')
  const [allRefs, setAllRefs] = useState(true)
  const [refs, setRefs] = useState<RefsSnapshot | null>(null)
  const [badges, setBadges] = useState<
    Record<
      string,
      { iid: number; status: string; state: string; updatedAt?: string }
    >
  >({})
  const [linkWebUrl, setLinkWebUrl] = useState<string | null>(null)
  const [linkProvider, setLinkProvider] = useState<'gitlab' | 'github' | 'azure' | null>(null)
  const graph = useGraph(repoId, generation, { revision: revision || undefined, allRefs })
  const changes = repo?.state.worktree
  const hasChanges = Boolean(changes && (changes.staged > 0 || changes.unstaged > 0 || changes.untracked > 0 || changes.conflicted > 0))
  const [worktreeSelected, setWorktreeSelected] = useState(false)
  const showWorktree = worktreeSelected
  const [stashBusy, setStashBusy] = useState(false)
  const stashPending = useRef(false)
  const [stashEntries, setStashEntries] = useState<StashEntry[]>([])
  const [rangeRequest, setRangeRequest] = useState<{ selected: string[]; head: string; branch: string; base: string; target: string } | null>(null)
  const [cherrySelection, setCherrySelection] = useState<CommitSummary[] | undefined>()
  const [conflictDock, setConflictDock] = useState<HTMLDivElement | null>(null)
  const [conflictDockOpen, setConflictDockOpen] = useState(() => !window.matchMedia('(max-width: 1120px)').matches)
  const conflictFilesButton = useRef<HTMLButtonElement>(null)
  const [historyTool, setHistoryTool] = useState<'stash' | 'rebase' | 'conflicts' | null>(null)
  const [terminalHeight, setTerminalHeight] = useState(220)
  /** Unsaved conflict draft or rebase plan owned by the lower dock. */
  const [toolDirty, setToolDirty] = useState(false)
  useEffect(() => {
    onRegisterNavigationGuard(() => {
      if (!toolDirty) return true
      if (!window.confirm(t('workbench.history.discardDraft'))) return false
      setToolDirty(false)
      return true
    })
    return () => onRegisterNavigationGuard(null)
  }, [toolDirty, onRegisterNavigationGuard, t])
  useEffect(() => {
    let cancelled = false
    if (repoId) void stashList(repoId).then((entries) => { if (!cancelled) setStashEntries(entries) }).catch(() => undefined)
    return () => { cancelled = true }
  }, [repoId, generation])
  const [rebaseBase, setRebaseBase] = useState('')
  const [reveal, setReveal] = useState<{ sha: string; serial: number }>()
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const findInputRef = useRef<HTMLInputElement>(null)
  const [selected, setSelected] = useState<string | undefined>()
  const [detail, setDetail] = useState<CommitDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [report, setReport] = useState<DiffReport | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const [diffError, setDiffError] = useState<string | null>(null)
  /** Previous fetch identity: a generation bump refreshes the same file in place. */
  const lastDiffFetchKey = useRef<string | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  /** HEAD commit opened in the amend dialog, from the menu or the diff header. */
  const [amendTarget, setAmendTarget] = useState<{ sha: string; subject: string } | null>(null)
  /** Commits selected for a squash, confirmed in a dialog. */
  const [squashShas, setSquashShas] = useState<string[] | null>(null)
  /** Hidden and soloed references, restored per repository. */
  const [visibility, setVisibility] = useState<RefVisibility>(EMPTY_VISIBILITY)

  useEffect(() => {
    if (!repoId) {
      return
    }
    let cancelled = false
    void preferenceGet(REF_VISIBILITY_KEY)
      .then((raw) => {
        if (cancelled) {
          return
        }
        const restored = parseVisibility(raw, repoId)
        setVisibility(restored)
        if (restored.filter) {
          setAllRefs(restored.filter.allRefs)
          setRevision(restored.filter.revision)
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [repoId])

  const persistVisibility = useCallback(
    (next: RefVisibility) => {
      setVisibility(next)
      if (!repoId) {
        return
      }
      void preferenceGet(REF_VISIBILITY_KEY)
        .then((raw) => preferenceSet(REF_VISIBILITY_KEY, mergeVisibility(raw, repoId, next)))
        .catch(() => undefined)
    },
    [repoId],
  )

  const pushActionError = useToastChannel('workbench-error', 'error')
  const openConflictsRef = useRef<() => void>(() => {})
  const setActionError = useCallback((message: string | ToastNotice | null) => {
    if (message && typeof message !== 'string' && !message.action) {
      const action = recoveryFor(message, {
        onProfiles: onOpenProfiles,
        onConflicts: () => openConflictsRef.current(),
        onGitlab: () => onNavigate('gitlab'),
        onGithub: () => onNavigate('github'),
      })
      pushActionError(action ? { ...message, action } : message)
      return
    }
    pushActionError(message)
  }, [onNavigate, onOpenProfiles, pushActionError])
  const setActionNotice = useToastChannel('workbench-notice', 'success')
  const [filePath, setFilePath] = useState('')
  const checkoutPending = useRef(false)
  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [multiSelect, setMultiSelect] = useState(false)
  const [highlightMine, setHighlightMine] = useState(() => {
    try { return window.localStorage.getItem(HIGHLIGHT_MINE_PREFERENCE) === '1' } catch { return false }
  })
  const [graphIdentity, setGraphIdentity] = useState<{ repoId: string; email: string | null; failed?: boolean } | null>(null)
  const graphUser = graphIdentity?.repoId === repoId ? graphIdentity : null
  const userEmail = graphUser?.email ?? null
  const graphHasMyCommits = useMemo(() => {
    const email = userEmail?.toLowerCase()
    return Boolean(email && graph.commits.some((commit) => commit.author.email.toLowerCase() === email))
  }, [graph.commits, userEmail])
  useEffect(() => {
    if (view !== 'graph' || !repoId) return
    let cancelled = false
    void commitConfig(repoId)
      .then((config) => { if (!cancelled) setGraphIdentity({ repoId, email: config.email?.trim() || null }) })
      .catch(() => { if (!cancelled) setGraphIdentity({ repoId, email: null, failed: true }) })
    return () => { cancelled = true }
  }, [view, repoId])
  const toggleHighlightMine = (next: boolean) => {
    setHighlightMine(next)
    try { window.localStorage.setItem(HIGHLIGHT_MINE_PREFERENCE, next ? '1' : '0') } catch { /* per-session only */ }
  }
  const [picked, setPicked] = useState<string[]>([])
  /** Graph row that started a shift-click range, until a plain click moves it. */
  const rangeAnchor = useRef<string | undefined>(undefined)
  // A→B comparison shown in the history inspector, without leaving the graph.
  const [comparison, setComparison] = useState<Comparison | null>(null)
  /** File picked in the comparison list; its patch replaces the graph. */
  const [comparePath, setComparePath] = useState<string | null>(null)
  const [compareReport, setCompareReport] = useState<DiffReport | null>(null)
  const [compareLoading, setCompareLoading] = useState(false)
  const [compareError, setCompareError] = useState<string | null>(null)
  // Graph rows keep the comparison readable: subject, date, author, sha.
  const comparisonCommits = useMemo(() => {
    if (!comparison) return []
    const bySha = new Map(graph.commits.map((commit) => [commit.sha, commit]))
    return comparison.commits
      .map((sha) => bySha.get(sha))
      .filter((commit): commit is CommitSummary => commit !== undefined)
  }, [comparison, graph.commits])
  /**
   * The patch displayed below the history: a local file, or the compared
   * file picked in the inspector. Memoised so the diff effect only refetches
   * when the request itself changes.
   */
  const previewDiff = useMemo<DiffRequest | null>(() => {
    if (localDiff) return localDiff
    if (comparison && comparePath) {
      return {
        target: 'range',
        base: comparison.base,
        targetRef: comparison.target,
        path: comparePath,
      }
    }
    return null
  }, [localDiff, comparison, comparePath])
  /**
   * Files are read at the revision the diff was computed for, so the rendered
   * view never shows the working copy while the diff targets a commit.
   */
  const documentReader = useCallback(
    (request: DiffRequest | null): DocumentReader | undefined => {
      if (!repoId || !request) return undefined
      const revision =
        request.target === 'worktree'
          ? 'worktree'
          : request.target === 'index'
            ? 'index'
            : request.target === 'commit'
              ? request.base
              : request.targetRef ?? 'HEAD'
      if (!revision) return undefined
      return (path: string) => fileContentGet({ repoId, path, revision })
    },
    [repoId],
  )
  /**
   * Both revisions of an image. The before side mirrors the diff target:
   * index for the worktree, HEAD for the index, the parent for a commit and
   * the range base otherwise.
   */
  const imageReader = useCallback(
    (request: DiffRequest | null): ImageReader | undefined => {
      if (!repoId || !request) return undefined
      const after =
        request.target === 'worktree'
          ? 'worktree'
          : request.target === 'index'
            ? 'index'
            : request.target === 'commit'
              ? request.base
              : request.targetRef ?? 'HEAD'
      if (!after) return undefined
      const before =
        request.target === 'worktree'
          ? 'index'
          : request.target === 'index'
            ? 'head'
            : request.target === 'commit'
              ? request.base
                ? `${request.base}^`
                : null
              : request.base ?? null
      return async (path: string) => {
        const [beforeFile, afterFile] = await Promise.all([
          before
            ? fileContentGet({ repoId, path, revision: before, dataUrl: true }).catch(() => null)
            : Promise.resolve(null),
          fileContentGet({ repoId, path, revision: after, dataUrl: true }).catch(() => null),
        ])
        return { before: beforeFile, after: afterFile }
      }
    },
    [repoId],
  )
  const readPreviewDocument = useMemo(
    () => documentReader(previewDiff),
    [documentReader, previewDiff],
  )
  const readDiffDocument = useMemo(
    () => documentReader(diffRequest),
    [documentReader, diffRequest],
  )
  const readPreviewImage = useMemo(
    () => imageReader(previewDiff),
    [imageReader, previewDiff],
  )
  const readDiffImage = useMemo(
    () => imageReader(diffRequest),
    [imageReader, diffRequest],
  )
  const activeDiff =
    view === 'diff' ? diffRequest : previewDiff
  const [branchTarget, setBranchTarget] = useState<string | null>(null)
  const [branchName, setBranchName] = useState('')
  /** Branch awaiting its first push, which also records the upstream. */
  const [publishTarget, setPublishTarget] = useState<PublishTarget | null>(null)
  const [hardResetTarget, setHardResetTarget] = useState<{ repoId: string; branch: string; revision: string } | null>(null)
  const [remoteCheckout, setRemoteCheckout] = useState<RemoteCheckoutRequest | null>(null)
  const [mergeRemoteRequest, setMergeRemoteRequest] = useState<MergeRemoteRequest | null>(null)
  const [refMenu, setRefMenu] = useState<RefMenuState | null>(null)
  const [pendingTagDelete, setPendingTagDelete] = useState<RefEntry | null>(null)
  const [pendingDelete, setPendingDelete] = useState<RefEntry | null>(null)
  /** Stash entry awaiting an irreversible drop confirmation. */
  const [stashName, setStashName] = useState<{ sha: string; value: string } | null>(null)
  const [stashFile, setStashFile] = useState<{
    sha: string; path: string; collision: boolean; fingerprint: string | null
  } | null>(null)
  const [pendingStashDrop, setPendingStashDrop] = useState<{ selector: string; sha: string } | null>(null)
  const [dropMenu, setDropMenu] = useState<DropMenuState | null>(null)
  const [pendingRebase, setPendingRebase] = useState<PendingRebase | null>(null)
  const [integrationBusy, setIntegrationBusy] = useState(false)
  const [pendingRemoteDelete, setPendingRemoteDelete] = useState<RefEntry | null>(null)
  const [pendingDeleteBoth, setPendingDeleteBoth] = useState<RefEntry | null>(null)
  /** Commit a tag dialog points at, and whether the tag is annotated. */
  const [tagTarget, setTagTarget] = useState<{ sha: string; annotated: boolean } | null>(null)
  /** Ref a worktree dialog starts from. */
  const [worktreeTarget, setWorktreeTarget] = useState<string | null>(null)
  const [remoteDialog, setRemoteDialog] = useState<
    { mode: 'add' } | { mode: 'edit'; name: string; url: string } | null
  >(null)
  const [remoteMenu, setRemoteMenu] = useState<{ name: string; x: number; y: number } | null>(null)
  const [pendingRemoteForget, setPendingRemoteForget] = useState<{ repoId: string; name: string } | null>(null)
  const [submoduleOpen, setSubmoduleOpen] = useState(false)
  /** Branches pinned to the left, per repository, persisted with the UI prefs. */
  const [pins, setPins] = useState<Record<string, string>>({})
  const previousHistoryRequest = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!historyRequest || previousHistoryRequest.current === historyRequest.serial) return
    previousHistoryRequest.current = historyRequest.serial
    // A shell shortcut must not silently replace an unsaved draft either.
    if (toolDirty && !window.confirm(t('workbench.history.discardDraft'))) return
    if (historyRequest.kind === 'stash') {
      onNavigate('stash')
      return
    }
    setHistoryTool(historyRequest.kind)
    setToolDirty(false)
    setLocalDiff(null)
    if (historyRequest.kind === 'rebase') setRebaseBase('')
    setComparePath(null)
  }, [historyRequest, toolDirty, t, onNavigate])
  const previousGraphFocus = useRef(graphFocus)
  useEffect(() => {
    if (previousGraphFocus.current === graphFocus) return
    previousGraphFocus.current = graphFocus
    setHistoryTool(null)
    setToolDirty(false)
    setLocalDiff(null)
    setComparePath(null)
  }, [graphFocus])
  const operationKey = repo?.state.operation?.kind ?? (repo?.state.conflicts.files.length ? 'conflicts' : null)
  const previousOperation = useRef(operationKey)
  useEffect(() => {
    const previous = previousOperation.current
    if (!operationKey && previous && historyTool === 'conflicts' && !toolDirty) {
      // The merge or rebase ended here: the operation panel has nothing left
      // to manage and gives the history its full height back.
      setHistoryTool(null)
    }
    previousOperation.current = operationKey
  }, [operationKey, historyTool, toolDirty])

  const previousWorktreeRequest = useRef(worktreeRequest)
  useEffect(() => {
    if (previousWorktreeRequest.current === worktreeRequest) return
    previousWorktreeRequest.current = worktreeRequest
    setSelected(undefined)
    setComparison(null)
    setComparePath(null)
    setLocalDiff(null)
    setWorktreeSelected(true)
  }, [worktreeRequest])

  useEffect(() => {
    if (!hasChanges) {
      setWorktreeSelected(false)
      setLocalDiff(null)
    }
  }, [hasChanges])

  useEffect(() => {
    if (!repoId) {
      setRefs(null)
      return
    }
    void refsGet(repoId)
      .then((result) => setRefs(result.data))
      .catch(() => undefined)
  }, [repoId, generation])

  useEffect(() => {
    let cancelled = false
    void preferenceGet('ui.graph.pins')
      .then((raw) => {
        if (cancelled || !raw) return
        const parsed: unknown = JSON.parse(raw)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setPins(parsed as Record<string, string>)
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!repoId) {
      setBadges({})
      setLinkWebUrl(null)
      setLinkProvider(null)
      return
    }
    let cancelled = false
    let timer: number | undefined
    const load = async () => {
      if (cancelled || document.hidden) {
        return
      }
      try {
        const providers = [gitlabForge, githubForge, azureForge]
        const linked = []
        for (const api of providers) {
          let session
          try {
            session = await api.status()
          } catch {
            continue
          }
          if (!session.connected) continue
          const link = await api.linkGet(repoId)
          if (link) linked.push({ api, link })
        }
        const preferred = preferredRemoteHost(refs)
        const chosen =
          linked.find((item) => hostsRelated(hostOf(item.link.webUrl), preferred)) ?? linked[0]
        if (chosen && !cancelled) {
          const { api, link } = chosen
          setLinkWebUrl(link.webUrl)
          setLinkProvider(api.id)
          const page = await api.mrPage({
            projectId: link.projectId,
            scope: 'project',
            page: 1,
            perPage: 100,
            repoId,
          })
          if (!cancelled) {
            const next: Record<
              string,
              { iid: number; status: string; state: string; updatedAt?: string }
            > = {}
            for (const mr of page.items) {
              const existing = next[mr.sourceBranch]
              if (existing?.updatedAt && existing.updatedAt > (mr.updatedAt ?? '')) {
                continue
              }
              next[mr.sourceBranch] = {
                iid: mr.iid,
                status: mr.headPipeline?.status ?? 'unknown',
                state: pipelineState(mr.headPipeline?.status),
                updatedAt: mr.updatedAt,
              }
            }
            setBadges(next)
          }
        }
      } catch {
        // Forges are optional; graph rendering must never depend on them.
      }
    }
    void load()
    timer = window.setInterval(() => void load(), 60_000)
    return () => {
      cancelled = true
      if (timer !== undefined) {
        window.clearInterval(timer)
      }
    }
  }, [repoId, generation, refs])

  useEffect(() => {
    if (!repoId || !selected) {
      setDetail(null)
      return
    }
    let cancelled = false
    setDetailLoading(true)
    setDetailError(null)
    void commitGet(repoId, selected)
      .then((result) => {
        if (!cancelled) {
          setDetail(result.data)
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setDetailError(errorMessage(cause))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setDetailLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [repoId, selected, generation])

  // focusPath / edit are UI-only: changing the selected file must not reload the report.
  const diffFetchKey = activeDiff
    ? [
        activeDiff.target,
        activeDiff.base ?? '',
        activeDiff.targetRef ?? '',
        activeDiff.path ?? '',
        activeDiff.contextLines ?? '',
        activeDiff.untracked ? '1' : '0',
      ].join('\0')
    : null

  useEffect(() => {
    if (!repoId || !activeDiff) {
      setReport(null)
      setDiffLoading(false)
      setDiffError(null)
      lastDiffFetchKey.current = null
      return
    }
    let cancelled = false
    if (lastDiffFetchKey.current !== diffFetchKey) {
      setReport(null)
    }
    lastDiffFetchKey.current = diffFetchKey
    setDiffLoading(true)
    setDiffError(null)
    void diffGet(repoId, activeDiff)
      .then((result) => {
        if (!cancelled) {
          setReport(result.data)
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setDiffError(errorMessage(cause))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setDiffLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- UI-only fields omitted on purpose
  }, [repoId, diffFetchKey, generation])

  useEffect(() => {
    if (!repoId || !comparison) {
      setCompareReport(null)
      setCompareLoading(false)
      setCompareError(null)
      return
    }
    let cancelled = false
    setCompareReport(null)
    setCompareLoading(true)
    setCompareError(null)
    void diffGet(repoId, {
      target: 'range',
      base: comparison.base,
      targetRef: comparison.target,
    })
      .then((result) => {
        if (!cancelled) {
          setCompareReport(result.data)
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setCompareError(errorMessage(cause))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setCompareLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [repoId, comparison, generation])

  /** Branch or tag name pointing at a revision, else its short form. */
  const revisionLabel = useCallback(
    (revision: string) => {
      if (revision === 'HEAD') return 'HEAD'
      const entries = refs?.entries ?? []
      const exact = entries.filter(
        (entry) => entry.name === revision || entry.fullName === revision,
      )
      const atRevision = entries.filter((entry) => entry.targetOid === revision)
      const pick =
        exact.find((entry) => entry.kind === 'branch') ??
        exact.find((entry) => entry.kind === 'remoteBranch') ??
        atRevision.find((entry) => entry.kind === 'branch' && entry.isHead) ??
        atRevision.find((entry) => entry.kind === 'branch') ??
        atRevision.find((entry) => entry.kind === 'tag') ??
        exact[0] ??
        atRevision[0]
      return pick?.name ?? shortRevision(revision)
    },
    [refs],
  )

  /**
   * Comparing never leaves the history: the pair opens in the inspector next to
   * the tree, where the changed files and their patch stay readable.
   */
  const startComparison = useCallback(
    (base: string, target: string, commits: string[] = []) => {
      if (!base || !target || base === target) return
      setComparison({ base, target, commits })
      setComparePath(null)
      setLocalDiff(null)
      setContextMenu(null)
      setRefMenu(null)
      setDropMenu(null)
    },
    [],
  )

  /** Every commit between two graph rows, newest row first. */
  const graphRange = useCallback(
    (anchor: string, sha: string) => {
      const first = graph.commits.findIndex((commit) => commit.sha === anchor)
      const second = graph.commits.findIndex((commit) => commit.sha === sha)
      if (first < 0 || second < 0) return null
      return graph.commits
        .slice(Math.min(first, second), Math.max(first, second) + 1)
        .map((commit) => commit.sha)
    },
    [graph.commits],
  )

  /** Sort a selection the way the graph displays it: newest row first. */
  const graphOrder = useCallback(
    (shas: string[]) => {
      const position = new Map(
        graph.commits.map((commit, index) => [commit.sha, index]),
      )
      return [...shas].sort(
        (left, right) =>
          (position.get(left) ?? Number.MAX_SAFE_INTEGER) -
          (position.get(right) ?? Number.MAX_SAFE_INTEGER),
      )
    },
    [graph.commits],
  )

  const runActionRef = useRef<
    ((label: string, action: () => Promise<unknown>, pushTarget?: PushRejection) => Promise<void>) | null
  >(null)
  const runAction = useCallback(
    async (label: string, action: () => Promise<unknown>, pushTarget?: PushRejection) => {
      setActionError(null)
      setActionNotice(null)
      try {
        await action()
        setActionNotice(label)
        onMutated()
      } catch (cause) {
        // A refused push carries a decision the user still has to make.
        if (pushTarget && isPushRejection(cause)) onPushRejected(pushTarget)
        else {
          const body = presentError(cause)
          setActionError(body.retryable
            ? { ...body, action: { label: t('common.retry'), run: () => { void runActionRef.current?.(label, action, pushTarget) } } }
            : body)
        }
      }
    },
    [onMutated, onPushRejected, setActionError, setActionNotice, t],
  )
  runActionRef.current = runAction

  const createQuickStash = async () => {
    if (!repoId || stashPending.current || !hasChanges || repo?.state.head?.kind === 'unborn' || repo?.state.operation || repo?.state.conflicts.files.length) return
    stashPending.current = true
    setStashBusy(true)
    try {
      await runAction(t('commit.stash.createdNotice'), () => stashCreate({ repoId, includeUntracked: true }))
    } finally {
      stashPending.current = false
      setStashBusy(false)
    }
  }

  /**
   * Git rewrites HEAD only, so the action is offered exactly for that commit
   * and never while another operation owns the index.
   */
  const headSha = refs?.head?.oid
  /** Select and scroll to the checked-out commit, like a click on its branch. */
  const goToHead = () => {
    if (!headSha || !onNavigate('graph')) return
    setHistoryTool(null); setSelected(headSha); setReveal((previous) => ({ sha: headSha, serial: (previous?.serial ?? 0) + 1 })); setWorktreeSelected(false)
    setComparison(null); setComparePath(null); setLocalDiff(null)
    if (!graph.commits.some((commit) => commit.sha === headSha)) setRevision(headSha)
  }
  const amendBlocked =
    Boolean(repo?.state.operation) || Boolean(repo?.state.conflicts.files.length)
  const canAmend = (sha: string) =>
    Boolean(repoId && headSha && sha === headSha && !amendBlocked)

  const handleAmended = (sha: string) => {
    setAmendTarget(null)
    setSelected(sha)
    setWorktreeSelected(false)
    setLocalDiff(null)
    setComparison(null)
    setComparePath(null)
    if (view === 'diff') {
      onOpenDiff({ target: 'commit', base: sha, path: diffRequest?.path })
    }
    onMutated()
  }

  const startBranchCreate = useCallback(
    (sha?: string | null) => {
      const start = sha ?? selected ?? graph.commits[0]?.sha
      if (!start) return
      setContextMenu(null)
      setRefMenu(null)
      setBranchName('')
      setBranchTarget(start)
    },
    [graph.commits, selected],
  )

  const cancelBranchCreate = () => {
    setBranchTarget(null)
    setBranchName('')
  }

  /** Remote that should receive a first push: the remote already carrying a
   * branch of that name, otherwise `origin`, otherwise the first remote. */
  const remoteForBranch = useCallback(
    (name: string) => {
      const remotes = refs?.remotes ?? []
      if (remotes.length === 0) return null
      const tracked = (refs?.entries ?? []).find(
        (entry) => entry.kind === 'remoteBranch' && entry.name.endsWith(`/${name}`),
      )
      return tracked?.remote ?? (remotes.includes('origin') ? 'origin' : remotes[0]!)
    },
    [refs?.entries, refs?.remotes],
  )

  const remoteBranchExists = useCallback(
    (name: string, remote: string) =>
      (refs?.entries ?? []).some(
        (entry) => entry.kind === 'remoteBranch' && entry.name === `${remote}/${name}`,
      ),
    [refs?.entries],
  )

  const submitBranchCreate = () => {
    const name = branchName.trim()
    if (!repoId || !branchTarget || name.length === 0) return
    const start = branchTarget
    const remote = remoteForBranch(name)
    const alreadyRemote = remote ? remoteBranchExists(name, remote) : true
    cancelBranchCreate()
    void (async () => {
      try {
        await branchCreate({ repoId, name, start, checkout: true })
        setActionNotice(t('workbench.notice.branchCreated', { name }))
        onMutated()
        // Pushing a branch the remote has never seen needs `--set-upstream`:
        // offer it right here instead of sending the user to the sync panel.
        if (remote && !alreadyRemote) {
          const available = repositoryRemotes(refs ?? { remotes: [remote] })
          setPublishTarget({
            branch: name,
            remote,
            remotes: available.length > 0 ? available : [remote],
            setUpstream: true,
          })
        }
      } catch (cause) {
        setActionError(presentError(cause))
      }
    })()
  }

  const publishCommitted = async (sha: string) => {
    const head = repo?.state.head
    const localBranch = head?.kind === 'branch' ? head.name : head?.kind === 'unborn' ? head.branch : undefined
    if (!repoId || !localBranch) return
    const [remote, ...upstreamParts] = head?.kind === 'branch' ? head.upstream?.split('/') ?? [] : []
    const branch = upstreamParts.join('/')
    if (!remote || !branch) {
      const remotes = refs?.remotes ?? []
      const target = remotes.includes('origin') ? 'origin' : remotes[0]
      if (target) setPublishTarget({ branch: localBranch, remote: target, remotes, setUpstream: true })
      return
    }

    const push = async (): Promise<void> => {
      setActionError(null)
      try {
        await syncPush({ repoId, remote, branch, source: sha })
        setActionNotice(t('workbench.notice.branchPushed', { branch, remote }))
        onMutated()
      } catch (cause) {
        if (isPushRejection(cause)) {
          onPushRejected({ repoId, remote, branch, sourceBranch: localBranch })
        } else {
          const error = presentError(cause)
          setActionError({
            ...error,
            message: t('commit.panel.pushAfterFailed', { sha: sha.slice(0, 12), message: error.message }),
            action: { label: t('commit.panel.retryPush'), run: () => { void push() } },
          })
        }
      }
    }
    await push()
  }

  const confirmPublish = async (choice: PublishChoice) => {
    const target = publishTarget
    if (!repoId || !target) return
    const branch = target.destinationBranch ?? target.branch
    const source = branch === target.branch ? undefined : target.branch
    await runAction(
      t('workbench.notice.branchPushed', {
        branch,
        remote: choice.remote,
      }),
      () =>
        syncPush({
          repoId,
          remote: choice.remote,
          branch,
          source,
          setUpstream: choice.setUpstream,
        }),
      { repoId, remote: choice.remote, branch, sourceBranch: source },
    )
    setPublishTarget((current) => current === target ? null : current)
  }

  const previousBranchRequest = useRef(branchRequest)
  useEffect(() => {
    if (previousBranchRequest.current === branchRequest) return
    previousBranchRequest.current = branchRequest
    if (view === 'graph') {
      setLocalDiff(null); setComparePath(null); setHistoryTool(null)
      startBranchCreate()
    }
  }, [branchRequest, startBranchCreate, view])

  const previousHeadRequest = useRef(headRequest)
  useEffect(() => {
    if (previousHeadRequest.current === headRequest) return
    previousHeadRequest.current = headRequest
    if (headRequest === 0) return
    goToHead()
  })

  const previousFindRequest = useRef(findRequest)
  useEffect(() => {
    if (previousFindRequest.current === findRequest) return
    previousFindRequest.current = findRequest
    if (!repoId || findRequest === 0) return
    setLocalDiff(null)
    setComparePath(null)
    setHistoryTool(null)
    setFindOpen(true)
    window.requestAnimationFrame(() => {
      findInputRef.current?.focus()
      findInputRef.current?.select()
    })
  }, [findRequest, repoId])

  useEffect(() => {
    if (!findOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (document.querySelector('[aria-modal="true"], [role="menu"]')) return
      event.preventDefault()
      setFindOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [findOpen])

  const findMatches = useMemo(
    () => (findOpen ? matchGraphCommits(graph.commits, findQuery) : []),
    [findOpen, findQuery, graph.commits],
  )
  const findHitSet = useMemo(
    () => new Set(findMatches.map((index) => graph.commits[index]?.sha).filter(Boolean) as string[]),
    [findMatches, graph.commits],
  )
  const findActiveOrdinal = useMemo(() => {
    if (!selected || findMatches.length === 0) return 0
    const position = findMatches.findIndex(
      (index) => graph.commits[index]?.sha === selected,
    )
    return position >= 0 ? position + 1 : 0
  }, [findMatches, graph.commits, selected])

  const jumpFind = useCallback(
    (direction: 1 | -1) => {
      const index = stepGraphFind(findMatches, graph.commits, selected, direction)
      if (index == null) return
      const commit = graph.commits[index]
      if (!commit) return
      setSelected(commit.sha)
      setWorktreeSelected(false)
      setReveal((previous) => ({ sha: commit.sha, serial: (previous?.serial ?? 0) + 1 }))
    },
    [findMatches, graph.commits, selected],
  )

  // Auto-jump only when the find query text changes, never on graph refresh
  // or manual selection moves.
  const lastAutoJumpQuery = useRef('')
  useEffect(() => {
    if (!findOpen) {
      lastAutoJumpQuery.current = ''
      return
    }
    const query = findQuery.trim()
    if (!query || findMatches.length === 0) {
      lastAutoJumpQuery.current = query
      return
    }
    if (lastAutoJumpQuery.current === query) return
    lastAutoJumpQuery.current = query
    const commit = graph.commits[findMatches[0]!]
    if (!commit) return
    setSelected(commit.sha)
    setWorktreeSelected(false)
    setReveal((previous) => ({ sha: commit.sha, serial: (previous?.serial ?? 0) + 1 }))
  }, [findOpen, findQuery, findMatches, graph.commits])

  const closeInspector = useCallback(() => {
    if (comparison) {
      setComparison(null)
      setComparePath(null)
      return
    }
    if (selected) {
      setSelected(undefined)
      return
    }
    setWorktreeSelected(false)
    setLocalDiff(null)
  }, [comparison, selected])

  // Escape closes one panel per press: the central editor (diff, tool)
  // first, through its own close button, then the inspector.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        findOpen ||
        isEditableTarget(event.target) ||
        document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [popover]:popover-open')
      ) {
        return
      }
      const closeCenter = document.querySelector<HTMLButtonElement>('[data-central-close]')
      if (closeCenter) {
        event.preventDefault()
        closeCenter.click()
        return
      }
      if (!comparison && !selected && !showWorktree) return
      event.preventDefault()
      closeInspector()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeInspector, comparison, findOpen, selected, showWorktree])

  const openRefMenu = (entry: RefEntry, x: number, y: number) => {
    setRemoteMenu(null)
    const menu: RefMenuState = { entry, x, y, renaming: false, name: entry.name, fastForward: false }
    setRefMenu(menu)
    const active = refs?.entries.find((ref) => ref.kind === 'branch' && ref.isHead)
    if (!repoId || !active || entry.isHead || entry.symref
      || (entry.kind !== 'branch' && entry.kind !== 'remoteBranch')) return
    void branchIntegrationPreview({
      repoId,
      source: integrationRevision(entry),
      target: integrationRevision(active),
      mode: 'merge',
    }).then((preview) => {
      if (preview.applicable && preview.fastForward) {
        setRefMenu((current) => current === menu ? { ...menu, fastForward: true } : current)
      }
    }).catch(() => undefined)
  }

  const pushBranchTo = (entry: RefEntry, remote: string, exists: boolean, branch = entry.name) => {
    if (!repoId) return
    setRefMenu(null)
    setDropMenu(null)
    // A remote that does not have the branch yet needs an explicit publish.
    // Tracking changes only when the checkbox says so, so a second remote
    // does not replace the upstream the branch already follows.
    if (!exists) {
      const available = repositoryRemotes(refs ?? { remotes: [remote] })
      setPublishTarget({
        branch: entry.name,
        remote,
        remotes: available.length > 0 ? available : [remote],
        setUpstream: !entry.upstream,
      })
      return
    }
    const source = branch === entry.name ? undefined : entry.name
    void confirmPush({ repoId, remote, branch, source }).then((confirmed) => {
      if (!confirmed) return
      void runAction(
        t('workbench.notice.branchPushed', { branch, remote }),
        () => syncPush({ repoId, remote, branch, source, setUpstream: false }),
        { repoId, remote, branch, sourceBranch: source },
      )
    })
  }

  const applyUpstream = (branch: RefEntry, upstream?: string) => {
    if (!repoId) return
    setRefMenu(null)
    const notice = upstream
      ? t('workbench.notice.upstreamSet', { branch: branch.name, upstream: upstream.replace(/^refs\/remotes\//, '') })
      : t('workbench.notice.upstreamUnset', { branch: branch.name })
    void runAction(notice, () =>
      branchUpstream({ repoId, branch: branch.name, upstream }),
    )
  }

  const handleRefDrop = (source: RefEntry, target: RefEntry, x: number, y: number) => {
    if (!repoId) return
    setRefMenu(null)
    setContextMenu(null)
    setActionError(null)
    setActionNotice(null)
    setDropMenu({ source, target, x, y, fastForward: false })
    void branchIntegrationPreview({
      repoId,
      source: integrationRevision(source),
      target: integrationRevision(target),
      mode: 'merge',
    })
      .then((preview) => {
        setDropMenu((current) =>
          current &&
          current.source.fullName === source.fullName &&
          current.target.fullName === target.fullName
            ? { ...current, fastForward: preview.applicable && preview.fastForward }
            : current,
        )
      })
      .catch(() => undefined)
  }

  /** Read the integration summary; `null` means the refusal is already shown. */
  const previewIntegration = async (
    source: RefEntry,
    target: RefEntry,
    mode: 'merge' | 'rebase',
  ) => {
    if (!repoId) return null
    try {
      const preview = await branchIntegrationPreview({
        repoId,
        source: integrationRevision(source),
        target: integrationRevision(target),
        mode,
      })
      if (!preview.applicable) {
        setActionError(preview.blockedReason ?? t('workbench.error.integrationImpossible'))
        return null
      }
      return preview
    } catch (cause) {
      setActionError(presentError(cause))
      return null
    }
  }

  /** Report whether integration completed or paused on a conflict. */
  const applyIntegration = async (
    source: RefEntry,
    target: RefEntry,
    mode: 'merge' | 'rebase',
    fastForward: MergeFastForward,
    preview: BranchIntegrationPreview,
  ) => {
    if (!repoId) return false
    setIntegrationBusy(true)
    setActionError(null)
    try {
      const result = await branchIntegrationStart({
        repoId,
        source: integrationRevision(source),
        target: integrationRevision(target),
        mode,
        fastForward,
        expected: { sourceSha: preview.sourceSha, targetSha: preview.targetSha },
        confirmation: { acknowledged: true },
      })
      const stash = result.data.autoStash
      const conflicted = result.data.outcome.conflicted || Boolean(stash?.conflicts.length)
      if (conflicted) openHistoryTool('conflicts')
      const stashNote = stash
        ? stash.popped
          ? t('workbench.notice.localChangesRestored')
          : stash.conflicts.length > 0
            ? t('workbench.notice.stashConflict', { selector: stash.selector })
            : t('workbench.notice.stashPreserved', {
                selector: stash.selector,
                sha: stash.sha.slice(0, 8),
              })
        : ''
      // "Fusionner" asks for a merge commit (`never`). "Avance rapide" asks
      // for `--ff-only`. `auto` still follows Git: fast-forward when it can.
      const mergeNote =
        mode === 'merge'
          ? fastForward === 'never'
            ? t('workbench.notice.mergeCommitNote')
            : fastForward === 'only' || preview.fastForward
              ? t('workbench.notice.fastForwardNote')
              : t('workbench.notice.mergeCommitNote')
          : ''
      setActionNotice(
        (conflicted
          ? t('workbench.notice.conflictDuringIntegration', {
              operation:
                mode === 'merge'
                  ? t('workbench.integration.during.merge')
                  : t('workbench.integration.during.rebase'),
            })
          : t('workbench.notice.integrationApplied', {
              operation:
                mode === 'merge'
                  ? t('workbench.integration.operation.merge')
                  : t('workbench.integration.operation.rebase'),
              source: source.name,
              note: mergeNote,
            })) + stashNote,
      )
      onMutated()
      return conflicted ? 'paused' : 'complete'
    } catch (cause) {
      if (mode === 'rebase' && errorCode(cause) === 'history.preview_outdated') setPendingRebase(null)
      setActionError(presentError(cause))
      return false
    } finally {
      setIntegrationBusy(false)
    }
  }

  /**
   * A merge applies immediately. `never` is the "Fusionner" action: a merge
   * commit, even when a fast-forward is possible. Fast-forward is the other
   * menu item.
   */
  const requestMerge = async (
    source: RefEntry,
    target: RefEntry,
    fastForward: MergeFastForward = 'auto',
  ) => {
    setDropMenu(null)
    setRefMenu(null)
    setActionError(null)
    setActionNotice(null)
    const preview = await previewIntegration(source, target, 'merge')
    if (!preview) return false
    if (fastForward === 'only' && !preview.fastForward) {
      setActionError(t('workbench.error.fastForwardUnavailable'))
      return false
    }
    return applyIntegration(source, target, 'merge', fastForward, preview)
  }

  /** A rebase rewrites the source branch, so it keeps one confirmation. */
  const requestRebase = async (source: RefEntry, target: RefEntry) => {
    setDropMenu(null)
    setActionError(null)
    setActionNotice(null)
    const preview = await previewIntegration(source, target, 'rebase')
    if (!preview) return
    setPendingRebase({ source, target, preview })
  }

  const confirmRebase = async () => {
    const pending = pendingRebase
    if (!pending) return
    if (await applyIntegration(pending.source, pending.target, 'rebase', 'auto', pending.preview)) {
      setPendingRebase(null)
    }
  }

  const offerPush = (branch: string, target: RefEntry) => {
    const remote = target.remote ?? target.name.split('/')[0]
    const destinationBranch = remoteTrackingBranchName(target)
    if (!remote || !destinationBranch) return
    setPublishTarget({ branch, destinationBranch, remote, remotes: [remote], setUpstream: false })
  }

  /**
   * Merge `source` into a remote-tracking branch. The branch that is checked
   * out is the local one that already tracks it, or a new local branch the
   * user names. A successful merge offers to push that local branch only.
   */
  const mergeIntoRemote = async (source: RefEntry, remote: RefEntry) => {
    setDropMenu(null)
    setActionError(null)
    setActionNotice(null)
    if (source.fullName === remote.fullName) return
    const locals = refs?.entries.filter((entry) => entry.kind === 'branch') ?? []
    const tracking = localTracking(locals, remote)
    if (tracking) {
      if (tracking.fullName === source.fullName) {
        setActionError(t('workbench.error.integrationImpossible'))
        return
      }
      const ok = await requestMerge(source, tracking, 'never')
      if (ok === 'complete') offerPush(tracking.name, remote)
      return
    }
    const remoteName = remote.remote ?? remote.name.split('/')[0] ?? ''
    const short = remote.name.startsWith(`${remoteName}/`)
      ? remote.name.slice(remoteName.length + 1)
      : remote.name
    const taken = new Set(locals.map((entry) => entry.name))
    setMergeRemoteRequest({
      source,
      remote,
      localName: suggestLocalName(short, taken),
    })
  }

  const confirmMergeRemote = async (localName: string) => {
    const pending = mergeRemoteRequest
    if (!repoId || !pending) return
    const locals = refs?.entries.filter((entry) => entry.kind === 'branch') ?? []
    const existing = locals.find((entry) => entry.name === localName)
    if (existing && !isCurrentUpstream(existing.upstream, pending.remote)) {
      setActionError(t('workbench.error.localNameTaken', { name: localName }))
      return
    }
    setIntegrationBusy(true)
    setActionError(null)
    try {
      const target: RefEntry = existing ?? {
        fullName: `refs/heads/${localName}`,
        name: localName,
        kind: 'branch',
        targetOid: pending.remote.targetOid,
        objectType: 'commit',
        isHead: false,
        upstream: pending.remote.fullName,
      }
      if (!existing) {
        await branchCheckoutAt({ repoId, name: localName, start: pending.remote.fullName })
        await branchUpstream({ repoId, branch: localName, upstream: pending.remote.name })
      }
      setMergeRemoteRequest(null)
      const ok = await requestMerge(pending.source, target, 'never')
      if (ok === 'complete') offerPush(localName, pending.remote)
    } catch (cause) {
      setActionError(errorMessage(cause))
      setMergeRemoteRequest(null)
    } finally {
      setIntegrationBusy(false)
      onMutated()
    }
  }

  // Secondary tools share the workspace; the graph never unmounts.
  const renderTool = (toolView = view) => {
    if (toolView === 'terminal') {
      return repoId ? (
        <div className={styles.content}>
          <TerminalPanel repoId={repoId} />
        </div>
      ) : null
    }
    if (toolView === 'profiles') {
      return (
        <div className={styles.content}>
          <ProfilesPanel
            repoId={repoId}
            repositories={settingsRepositories}
            onSelectRepository={onSelectSettingsRepository}
            connected={gitlabConnected}
            theme={theme}
            onThemeChange={onThemeChange}
            density={density}
            onDensityChange={onDensityChange}
            background={background}
            backgroundError={backgroundError}
            onBackgroundChange={onBackgroundChange}
            splash={splash}
            splashError={splashError}
            onSplashChange={onSplashChange}
            onMutated={onMutated}
            onOpenGitlab={() => onOpenForgeConnection('gitlab')}
            onOpenGithub={() => onOpenForgeConnection('github')}
            onOpenConflicts={() => onNavigate('conflicts')}
            shortcuts={shortcuts}
            shortcutConflict={shortcutConflict}
            onShortcutsChange={onShortcutsChange}
            settingsRequest={settingsRequest}
          />
        </div>
      )
    }

    if (toolView === 'recovery') {
      return (
        <div className={styles.content}>
          <RecoveryPanel repoId={repoId ?? undefined} onOpenRepo={onOpenRepo} />
        </div>
      )
    }

    if (toolView === 'gitlab' || toolView === 'github' || toolView === 'azure' || toolView === 'integrations') {
      const provider = toolView === 'integrations' ? 'gitlab' : toolView
      return (
        <div className={styles.content}>
          <IntegrationsPanel
            provider={provider}
            section={integrationSection}
            onSection={onIntegrationSection}
            scope={{ repositories: settingsRepositories, onSelectRepository: (id) => onSelectIntegrationRepository(id, provider) }}
            repoId={repoId}
            generation={generation}
            onLinked={onMutated}
            onProvider={(next) => onNavigate(next)}
          />
        </div>
      )
    }

    if (toolView === 'workspaces') {
      return (
        <div className={styles.content}>
          <WorkspacesPanel
            onOpenRepo={onOpenRepo}
            activeWorkspaceId={activeWorkspaceId}
            onActivateWorkspace={onActivateWorkspace}
            onWorkspacesChanged={onWorkspacesChanged}
            onClone={onCloneIntoWorkspace}
            onPickDirectory={onPickDirectory}
            onOpenProvider={(provider) => { onNavigate(provider) }}
          />
        </div>
      )
    }

    if (!repo || !repoId) {
      return (
        <div className={styles.content}>
          <div className={styles.placeholder}>
            <h2>{t('workbench.empty.noRepo.title')}</h2>
            <p>{t('workbench.empty.noRepo.body')}</p>
          </div>
        </div>
      )
    }

    if (toolView === 'sync') {
      return (
        <SyncPanel
          repoId={repoId}
          generation={generation}
          onMutated={onMutated}
          onPushRejected={onPushRejected}
        />
      )
    }

    if (toolView === 'stash') return null

    if (toolView === 'search') {
      return (
        <SearchPanel
          repoId={repoId}
          onOpenDiff={onOpenDiff}
          onShowInGraph={(sha) => {
            setSelected(sha)
            setWorktreeSelected(false)
            onNavigate('graph')
          }}
          onOpenFile={(path) => {
            setFilePath(path)
            onNavigate('fileHistory')
          }}
        />
      )
    }

    if (toolView === 'tools') {
      return <ToolsPanel repoId={repoId} />
    }

    if (toolView === 'conflicts') {
      return (
        <ConflictsPanel
          repoId={repoId}
          generation={generation}
          state={repo.state}
          onMutated={onMutated}
          onDirtyChange={setToolDirty}
          inspector={conflictDock}
        />
      )
    }

    if (toolView === 'rebase') {
      return (
        <RebasePanel
          key={rebaseBase}
          initialUpstream={rebaseBase}
          repoId={repoId}
          generation={generation}
          state={repo.state}
          onMutated={onMutated}
          onDirtyChange={setToolDirty}
          onNavigateConflicts={() => onNavigate('conflicts')}
          onAmendHead={(sha) => setAmendTarget({ sha, subject: '' })}
        />
      )
    }

    if (toolView === 'worktrees') {
      return (
        <WorktreesPanel
          repoId={repoId}
          generation={generation}
          onMutated={onMutated}
          onOpenRepo={onOpenRepo}
          onCreate={() => setWorktreeTarget(headSha ?? 'HEAD')}
        />
      )
    }

    if (toolView === 'tags' || toolView === 'remotes') return null

    if (toolView === 'submodules') {
      return (
        <SubmodulesPanel
          repoId={repoId}
          generation={generation}
          onMutated={onMutated}
          onOpen={(path) => onOpenRepo(`${repo.repo.worktree}/${path}`)}
          onCreate={() => setSubmoduleOpen(true)}
        />
      )
    }

    if (toolView === 'patches') {
      return <PatchesPanel repoId={repoId} onMutated={onMutated} />
    }

    if (toolView === 'activity') {
      return <ActivityPanel repoId={repoId} />
    }

    if (toolView === 'fileHistory') {
      return (
        <FileHistoryPanel
          repoId={repoId}
          generation={generation}
          initialPath={filePath || undefined}
          onShowCommit={(sha) => {
            setSelected(sha)
            setWorktreeSelected(false)
            onNavigate('graph')
          }}
          onShowDiff={(path, revision) =>
            onOpenDiff({ target: 'commit', base: revision, path })
          }
        />
      )
    }

    if (toolView === 'pipelines') {
      return <PipelinesPanel repoId={repoId} generation={generation} />
    }

    if (toolView === 'mrs' || toolView === 'prs') {
      const api = toolView === 'prs' ? githubForge : gitlabForge
      return (
        <div className={shared.root}>
          <ReviewRequestsPanel
            api={api}
            repoId={repoId}
            generation={generation}
            connected={toolView === 'prs' ? githubConnected : gitlabConnected}
            onRepositoryChanged={onMutated}
          />
        </div>
      )
    }

    if (toolView === 'diff') {
      const diffCommit =
        diffRequest?.target === 'commit' && diffRequest.base
          ? graph.commits.find((entry) => entry.sha === diffRequest.base)
          : undefined
      const diffSha = diffRequest?.target === 'commit' ? diffRequest.base : undefined
      const source = !diffRequest
        ? t('workbench.diff.source.none')
        : diffRequest.target === 'commit'
          ? t('workbench.diff.source.commit', { sha: diffRequest.base?.slice(0, 8) ?? '' })
          : diffRequest.target === 'range'
            ? `${shortRevision(diffRequest.base ?? 'HEAD')}…${shortRevision(diffRequest.targetRef ?? 'HEAD')}`
            : diffRequest.target === 'index'
              ? t('workbench.diff.source.index')
              : t('workbench.diff.source.worktree')
      const staging =
        diffRequest?.allowActions &&
        repoId &&
        !diffRequest.untracked &&
        (diffRequest.target === 'worktree' || diffRequest.target === 'index')
          ? {
              repoId,
              target: diffRequest.target,
              onMutated,
            }
          : undefined
      return (
        <div className={styles.content}>
          {diffError ? (
            <div className={styles.error} role="alert">
              {diffError}
            </div>
          ) : null}
          {diffLoading && !report ? (
            <div className={styles.placeholder}>{t('workbench.diff.calculating')}</div>
          ) : report ? (
            <DiffViewer
              report={report}
              source={source}
              readImage={readDiffImage}
              initialPath={diffRequest?.focusPath ?? diffRequest?.path}
              hideFiles={Boolean(
                selected &&
                  diffRequest?.target === 'commit' &&
                  diffRequest.base === selected,
              )}
              onActivePathChange={(path) => {
                if (!diffRequest || diffRequest.focusPath === path) return
                onOpenDiff({ ...diffRequest, focusPath: path })
              }}
              commit={
                diffCommit
                  ? {
                      sha: diffCommit.sha,
                      subject: diffCommit.subject,
                      author: diffCommit.author.name,
                      timestamp: diffCommit.author.timestamp,
                    }
                  : undefined
              }
              staging={staging}
              onAmend={
                diffSha && canAmend(diffSha)
                  ? () =>
                      setAmendTarget({
                        sha: diffSha,
                        subject: diffCommit?.subject ?? shortRevision(diffSha),
                      })
                  : undefined
              }
              readDocument={readDiffDocument}
              onShowHistory={(path) => {
                setFilePath(path)
                onNavigate('fileHistory')
              }}
            />
          ) : (
            <div className={styles.placeholder}>
              <h2>{t('workbench.diff.empty.title')}</h2>
              <p>{t('workbench.diff.empty.body')}</p>
            </div>
          )}
        </div>
      )
    }

    return null
  }
  if (!repo || !repoId) return renderTool()

  // Amend is reachable from the graph menu and the diff view, so the dialog
  // must be mounted by both branches of the render below.
  const amendDialog = amendTarget ? (
    <AmendDialog
      repoId={repoId}
      sha={amendTarget.sha}
      subject={amendTarget.subject}
      staged={repo.state.worktree.staged}
      branch={repo.state.head?.kind === 'branch' ? repo.state.head.name : null}
      onClose={() => setAmendTarget(null)}
      onAmended={handleAmended}
      onUndo={onUndo}
    />
  ) : null

  const tool = renderTool()
  const forgeView = ['gitlab', 'github', 'azure', 'integrations'].includes(view)
  const toolLabel = forgeView ? 'nav.integrations' : navigationItems.find((item) => item.id === view)?.labelKey
  // Application pages are not about this repository: its references and
  // actions stay out of the way while they are open.
  const appPage = APP_PAGES.includes(view)
  const centerTool = ['diff', 'conflicts', 'rebase', 'fileHistory', 'profiles', 'workspaces', 'gitlab', 'github', 'azure', 'integrations', 'recovery', 'terminal', ...EXPLORER_CENTER_VIEWS].includes(view) ? tool : null
  const centerActive = Boolean(previewDiff || centerTool || historyTool)
  const conflictActive = view === 'conflicts' || (!centerTool && historyTool === 'conflicts')
  const navigatorTools = Object.fromEntries((['patches', 'sync', 'activity', 'tools'] as ViewId[]).map((id) => [id, renderTool(id)]))

  /** References the graph may draw: hidden ones removed, solo respected. */
  const visibleRefs = applyVisibility(
    refs?.entries ?? [],
    visibility,
    refs?.head?.fullName,
  )
  const branches = visibleRefs.filter((entry) => entry.kind === 'branch')
  const branchesAtCommit = (sha: string) =>
    branches.filter((entry) => entry.targetOid === sha)

  const checkoutGraphRef = async (raw: string) => {
    if (checkoutPending.current) return
    const entry = resolveGraphRef(raw, refs?.entries ?? [])
    if (!isCheckoutableRef(entry)) return
    if (entry.isHead) return
    if (repo.state.operation || repo.state.conflicts.files.length > 0) {
      setActionError(t('workbench.error.checkoutBlocked'))
      return
    }
    const localBranches = refs?.entries.filter((ref) => ref.kind === 'branch') ?? []
    const tracking =
      entry.kind === 'branch'
        ? undefined
        : localBranches.find(
            (ref) => ref.upstream?.replace(/^refs\/remotes\//, '') === entry.name,
          )
    const operation =
      entry.kind === 'branch'
        ? ({ kind: 'checkout' as const, name: entry.name })
        : ({ kind: 'checkout' as const, detachedAt: entry.targetOid })
    const title =
      entry.kind === 'branch'
        ? t('workbench.operationPreview.title.checkout', { target: entry.name })
        : t('workbench.operationPreview.title.checkoutDetached', { target: entry.name })
    // A checkout Git would not refuse switches directly, including a remote
    // whose local tracking branch can fast-forward. Local changes are stashed
    // by the switch itself; only a blocked checkout (operation in progress,
    // unresolved conflicts) keeps the summary.
    const confirmed = await confirmCheckout(repoId, {
      title,
      confirmLabel: t('workbench.operationPreview.action.checkout'),
      operation,
    })
    if (!confirmed) return
    if (entry.kind !== 'branch' && !tracking) {
      const remoteName = entry.remote ?? entry.name.split('/')[0]!
      const name = entry.name.slice(remoteName.length + 1)
      if (!name) {
        setActionError(t('workbench.error.remoteBranchNameUndetermined'))
        return
      }
      const existing = localBranches.find((ref) => ref.name === name)
      if (existing) {
        const taken = new Set(localBranches.map((ref) => ref.name))
        setRemoteCheckout({
          remote: entry,
          existing,
          altName: suggestLocalName(`${name}-${remoteName}`, taken),
        })
        return
      }
    }
    checkoutPending.current = true
    setCheckoutBusy(true)
    setActionError(null)
    setActionNotice(null)
    try {
      let activeBranch = entry.name
      let checkout: Awaited<ReturnType<typeof branchCheckout>> | null = null
      if (entry.kind === 'branch') {
        checkout = await branchCheckout({ repoId, name: entry.name })
      } else if (tracking) {
        if (tracking.isHead && tracking.targetOid === entry.targetOid) return
        activeBranch = tracking.name
        if (tracking.targetOid === entry.targetOid) {
          checkout = await branchCheckout({ repoId, name: tracking.name })
        } else {
          checkout = await branchCheckoutAt({ repoId, name: tracking.name, start: entry.fullName })
        }
      } else {
        const remoteName = entry.remote ?? entry.name.split('/')[0]!
        const name = entry.name.slice(remoteName.length + 1)
        activeBranch = name
        checkout = await branchCheckoutAt({ repoId, name, start: entry.fullName })
        await branchUpstream({ repoId, branch: name, upstream: entry.name })
      }
      const stashNote = checkout ? checkoutStashMessage(checkout.data) : null
      setActionNotice(
        [t('workbench.notice.activeBranch', { branch: activeBranch }), stashNote ? t(stashNote) : null]
          .filter((part) => part)
          .join(' '),
      )
    } catch (cause) {
      setActionError(presentError(cause))
    } finally {
      checkoutPending.current = false
      setCheckoutBusy(false)
      onMutated()
    }
  }

  const finishRemoteCheckout = async (mode: 'switch' | 'move' | 'create', altName = '') => {
    const pending = remoteCheckout
    if (!repoId || !pending) return
    const branch = mode === 'create' ? altName.trim() : pending.existing.name
    if (!branch) return
    if (
      mode === 'create' &&
      (refs?.entries ?? []).some((entry) => entry.kind === 'branch' && entry.name === branch)
    ) {
      setActionError(t('workbench.error.localNameTaken', { name: branch }))
      return
    }
    setCheckoutBusy(true)
    setActionError(null)
    try {
      let checkout: Awaited<ReturnType<typeof branchCheckout>>
      if (mode === 'switch') {
        checkout = await branchCheckout({ repoId, name: branch })
      } else {
        checkout = await branchCheckoutAt({ repoId, name: branch, start: pending.remote.fullName })
        await branchUpstream({ repoId, branch, upstream: pending.remote.name })
      }
      setRemoteCheckout(null)
      const stashNote = checkoutStashMessage(checkout.data)
      setActionNotice(
        [t('workbench.notice.activeBranch', { branch }), stashNote ? t(stashNote) : null]
          .filter((part) => part)
          .join(' '),
      )
    } catch (cause) {
      setActionError(errorMessage(cause))
    } finally {
      setCheckoutBusy(false)
      onMutated()
    }
  }

  /** A dirty conflict draft or rebase plan only disappears with consent. */
  const discardDockDraft = () => !toolDirty || window.confirm(t('workbench.history.discardDraft'))
  const openHistoryTool = (kind: 'stash' | 'rebase' | 'conflicts', base = '') => {
    if (kind === 'stash') { onNavigate('stash'); return true }
    if (view !== 'graph') {
      if (!onNavigate(kind)) return false
      if (kind === 'rebase') setRebaseBase(base)
      return true
    }
    if (historyTool !== kind && !discardDockDraft()) return false
    setContextMenu(null)
    setRefMenu(null)
    setDropMenu(null)
    setLocalDiff(null)
    setComparePath(null)
    if (kind === 'rebase') setRebaseBase(base)
    setCherrySelection(undefined)
    setHistoryTool(kind)
    if (historyTool !== kind) setToolDirty(false)
    return true
  }
  openConflictsRef.current = () => { openHistoryTool('conflicts') }
  const closeHistoryTool = () => {
    if (!discardDockDraft()) return
    setHistoryTool(null)
    setToolDirty(false)
  }
  const openWorktree = () => {
    if ((tool || historyTool) && !onNavigate('graph')) return
    setHistoryTool(null)
    setSelected(undefined)
    setComparison(null)
    setComparePath(null)
    setLocalDiff(null)
    setWorktreeSelected(true)
  }
  const operationBlocked = Boolean(repo.state.operation || repo.state.conflicts.files.length)
  const rebaseBlocked = operationBlocked || hasChanges || repo.state.head?.kind !== 'branch'
  const graphControls = <div className={styles.graphControls}>
    <ConflictTargetStatus repoId={repoId} head={refs?.head?.oid} refs={refs?.entries ?? []} />
    <ActionMenu
      label={t('workbench.history.actions')}
      triggerContent={<>{t('workbench.history.gitMenu')}</>}
      triggerClassName={styles.historyMenu}
    >
      <button type="button" role="menuitem" disabled={operationBlocked || !hasChanges || stashBusy || repo.state.head?.kind === 'unborn'}
        title={operationBlocked ? t('workbench.history.stashBlocked') : undefined}
        onClick={() => void createQuickStash()}>
        {t('workbench.history.stash')}
      </button>
      <button type="button" role="menuitem" disabled={rebaseBlocked}
        title={rebaseBlocked ? t('workbench.history.rebaseBlocked') : undefined}
        onClick={() => openHistoryTool('rebase')}>
        {t('workbench.history.rebase')}
      </button>
      <button type="button" role="menuitem" disabled={!operationBlocked}
        onClick={() => openHistoryTool('conflicts')}>
        {t('workbench.history.operation')}
        {repo.state.conflicts.files.length ? ` · ${formatNumber(repo.state.conflicts.files.length)}` : ''}
      </button>
    </ActionMenu>
        <button type="button" className={styles.headButton} disabled={!headSha}
          title={t('workbench.graph.goToHeadTitle')} onClick={goToHead}>
          HEAD
        </button>
        <select
          value={allRefs ? '__all__' : revision}
          onChange={(event) => {
            setAllRefs(event.target.value === '__all__')
            if (event.target.value !== '__all__') setRevision(event.target.value)
          }}
          aria-label={t('workbench.graph.filterAriaLabel')}
        >
          <option value="__all__">{t('workbench.graph.filterAll')}</option>
          <option value="">{t('workbench.graph.filterCurrent')}</option>
          {revision && !branches.some((entry) => entry.name === revision) ? (
            <option value={revision}>{revision}</option>
          ) : null}
          {branches.map((entry) => (
            <option key={entry.fullName} value={entry.name}>
              {entry.name}
            </option>
          ))}
        </select>
    <ActionMenu label={t('workbench.graph.optionsLabel')} menuClassName={styles.graphViewMenu}>
        <label className={styles.viewOption}>
          <input
            type="checkbox"
            checked={layout.graphAuthorVisible}
            onChange={(event) => onLayoutChange({ graphAuthorVisible: event.target.checked })}
          />
          <span>{t('workbench.graph.showAuthor')}</span>
        </label>
        <label className={styles.viewOption}>
          <input
            type="checkbox"
            checked={multiSelect}
            onChange={(event) => {
              setMultiSelect(event.target.checked)
              if (!event.target.checked) {
                setPicked([])
              }
            }}
          />
          <span>
            {t('workbench.graph.multiSelect')}
            <small>{t('workbench.graph.multiSelectHint')}</small>
          </span>
        </label>
        <label className={styles.viewOption}>
          <input
            type="checkbox"
            checked={highlightMine && Boolean(userEmail)}
            disabled={!userEmail}
            onChange={(event) => toggleHighlightMine(event.target.checked)}
          />
          <span>
            {t('workbench.graph.highlightMine')}
            <small>{userEmail
              ? t(graphHasMyCommits ? 'workbench.graph.highlightMineTitle' : 'workbench.graph.highlightNoMatch', { email: userEmail })
              : t(!graphUser ? 'common.loading' : graphUser.failed ? 'workbench.graph.identityUnavailable' : 'workbench.graph.identityMissing')}</small>
          </span>
        </label>
        <button type="button" className={styles.resetGraphColumns}
          disabled={!layout.graph && layout.graphAuthorVisible}
          onClick={() => onLayoutChange({ graph: null, graphAuthorVisible: true })}>
          {t('workbench.graph.resetColumns')}
        </button>
    </ActionMenu>
  </div>
  const toolTitle = historyTool === 'rebase'
    ? t(cherrySelection ? 'ops.rebase.cherryPickStart' : 'workbench.history.rebase')
    : historyTool === 'stash'
      ? t('workbench.history.stash')
      : t('workbench.history.operation')

  const worktreeStats = [
    { kind: 'staged', count: repo.state.worktree.staged, label: plural('workbench.graph.staged.one', 'workbench.graph.staged.other', repo.state.worktree.staged, { count: formatNumber(repo.state.worktree.staged) }) },
    { kind: 'modified', count: repo.state.worktree.unstaged, label: plural('workbench.graph.unstaged.one', 'workbench.graph.unstaged.other', repo.state.worktree.unstaged, { count: formatNumber(repo.state.worktree.unstaged) }) },
    { kind: 'new', count: repo.state.worktree.untracked, label: plural('workbench.graph.untracked.one', 'workbench.graph.untracked.other', repo.state.worktree.untracked, { count: formatNumber(repo.state.worktree.untracked) }) },
    ...(repo.state.worktree.conflicted > 0 ? [{ kind: 'conflicted', count: repo.state.worktree.conflicted, label: plural('shell.statusBar.conflicts.one', 'shell.statusBar.conflicts.other', repo.state.worktree.conflicted, { count: formatNumber(repo.state.worktree.conflicted) }) }] : []),
  ]
  const worktreeSummary = `${t('workbench.graph.worktreeTitle')} · ${worktreeStats.map((stat) => stat.label).join(' · ')}`
  const toggleWorktree = () => {
    if ((tool || historyTool) && !onNavigate('graph')) return
    setHistoryTool(null)
    setSelected(undefined); setComparison(null); setComparePath(null); setLocalDiff(null)
    setWorktreeSelected((current) => !current || Boolean(tool || historyTool))
  }
  const worktreeRow = hasChanges ? (
    <div className={styles.worktreeRow} data-role="worktree" data-active={showWorktree}
      data-editing={editingWipMessage || undefined}
      aria-label={worktreeSummary} onClick={toggleWorktree}>
      <button type="button" className={styles.wipOpen} aria-pressed={showWorktree}
        title={worktreeSummary}>
        <span className={styles.wipRef} aria-hidden="true"><span>// WIP</span></span>
        <span className={styles.wipMarker} data-role="wip-node" aria-hidden="true">
          <ToolbarIcon name="circleDashed" size={16} />
        </span>
      </button>
      <span className={styles.wipMessage}>
        {editingWipMessage ? (
          <input
            className={styles.wipInput}
            value={commitDraft}
            autoFocus
            placeholder={t('workbench.graph.worktreeTitle')}
            aria-label={t('commit.panel.messageAria')}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => setCommitDraft(event.target.value)}
            onBlur={() => setEditingWipMessage(false)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === 'Escape') {
                event.currentTarget.blur()
              }
            }}
          />
        ) : (
          <span
            className={commitDraft.trim() ? styles.wipDraft : styles.wipDraftEmpty}
            data-wip-draft
            tabIndex={0}
            title={t('workbench.wip.editMessage')}
            onDoubleClick={(event) => {
              event.stopPropagation()
              setEditingWipMessage(true)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === 'F2') {
                event.preventDefault()
                setEditingWipMessage(true)
              }
            }}
          >
            {commitDraft.trim()
              ? commitDraft.split('\n')[0]
              : t('workbench.graph.worktreeTitle')}
          </span>
        )}
        <span className={styles.wipStats}>
          {worktreeStats.map((stat) => (
            <span key={stat.kind} className={styles.wipStat} data-kind={stat.kind} data-empty={stat.count === 0} title={stat.label}>
              {stat.kind === 'staged' ? (
                <ToolbarIcon name="check" size={14} />
              ) : (
                <FileStatusIcon letter={stat.kind === 'new' ? 'A' : stat.kind === 'conflicted' ? 'U' : 'M'} />
              )}
              <span className={styles.wipStatLabel}>{stat.label}</span>
              <span className={styles.wipStatCount}>{formatNumber(stat.count)}</span>
            </span>
          ))}
        </span>
      </span>
    </div>
  ) : null

  const openContextMenu = (
    commit: CommitSummary,
    stash: string | undefined,
    x: number,
    y: number,
  ) => {
    setContextMenu({ commit, stash, x, y })
  }

  const closeMenu = () => setContextMenu(null)

  const currentBranch = repo.state.head?.kind === 'branch' ? repo.state.head.name : null
  const currentBranchEntry = branches.find((entry) => entry.isHead) ?? null
  const historyTargets = (refs?.entries ?? []).filter((entry) =>
    (entry.kind === 'branch' || entry.kind === 'remoteBranch') && !entry.isHead && !entry.symref)
  const rangeTarget = historyTargets.find((entry) => entry.fullName === rangeRequest?.target)
  const prepareRange = () => {
    const head = refs?.head?.oid
    if (!head || !currentBranch || picked.length === 0) return
    const chosen = new Set(picked)
    const commits = new Map(graph.commits.map((commit) => [commit.sha, commit]))
    let base = head
    for (const _ of picked) {
      const commit = commits.get(base)
      if (!commit || commit.parents.length !== 1 || !chosen.delete(base)) {
        setActionError(t('workbench.range.invalid'))
        return
      }
      base = commit.parents[0]
    }
    setRangeRequest({ selected: [...picked], head, branch: currentBranch, base, target: historyTargets[0]?.fullName ?? '' })
  }
  const squashIntoCurrent = async (entry: RefEntry) => {
    const head = refs?.head?.oid
    if (!head || !currentBranch || rebaseBlocked) return
    const confirmed = await confirmOperation({
      title: t('workbench.squashMerge.title', { source: entry.name, target: currentBranch }),
      operation: { kind: 'merge', source: entry.fullName, target: currentBranch },
      confirmLabel: t('workbench.squashMerge.action'),
    })
    if (!confirmed) return
    setActionError(null)
    try {
      const { data } = await historySquashMerge({
        repoId, head, branch: currentBranch, otherRef: entry.fullName, otherSha: entry.targetOid,
      })
      onMutated()
      if (data.conflicted) {
        openHistoryTool('conflicts')
      } else {
        openWorktree()
        setActionNotice(t('workbench.squashMerge.prepared'))
      }
    } catch (cause) {
      setActionError(presentError(cause))
    }
  }

  /** Local and remote branches pointing at a commit, for the checkout panel. */
  const refsAtCommit = (sha: string) =>
    (refs?.entries ?? []).filter(
      (entry) =>
        entry.targetOid === sha &&
        (entry.kind === 'branch' || entry.kind === 'remoteBranch') &&
        !entry.name.endsWith('/HEAD'),
    )

  const copyText = async (text: string, notice: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setActionNotice(notice)
    } catch {
      setActionError(t('workbench.error.clipboardUnavailable'))
    }
  }

  const copyLink = (
    target: 'branch' | 'commit',
    reference: string,
    remoteName?: string | null,
  ) => {
    const root = projectWebUrl(refs?.remoteUrls, linkWebUrl, remoteName ?? null)
    const url = root ? refWebUrl(root, target, reference) : null
    if (!url) {
      setActionError(t('workbench.error.unknownRemote'))
      return
    }
    void copyText(url, t('workbench.notice.linkCopied', { url }))
  }

  /**
   * The vendor's Cloud Patch has no server here: the patch is generated locally
   * and either saved to a file or copied, never uploaded.
   */
  const exportPatch = async (sha: string, saveFile: boolean) => {
    if (!repoId) return
    setActionError(null)
    try {
      const patch = await patchCreate({
        repoId,
        source: { kind: 'commit', sha, paths: [] },
      })
      if (!saveFile) {
        await copyText(patch.text, t('workbench.notice.patchCopied'))
        return
      }
      const path = await saveNativeDialog({
        defaultPath: `${repo.repo.name}-${sha.slice(0, 10)}.patch`,
      })
      if (!path) return
      await patchSave(path, patch.text)
      setActionNotice(t('workbench.notice.patchSaved', { path }))
    } catch (cause) {
      setActionError(presentError(cause))
    }
  }

  /** Soft and mixed only: `--hard` would not be reversible. */
  const resetCurrentTo = (sha: string, mode: 'soft' | 'mixed') => {
    if (!repoId || !currentBranch) return
    closeMenu()
    setRefMenu(null)
    void confirmOperation({
      title: t('workbench.operationPreview.title.reset', { revision: sha.slice(0, 10) }),
      confirmLabel: t('workbench.operationPreview.action.reset'),
      operation: { kind: 'reset', revision: sha },
    }).then((confirmed) => {
      if (!confirmed) return
      void runAction(
      t('workbench.notice.branchReset', {
        branch: currentBranch,
        mode:
          mode === 'soft'
            ? t('workbench.reset.mode.soft')
            : t('workbench.reset.mode.mixed'),
        sha: sha.slice(0, 10),
      }),
      () => historyReset({ repoId, revision: sha, mode }),
      )
    })
  }

  const reviewHardReset = (revision: string) => {
    if (!repoId || !currentBranch) return
    closeMenu()
    setRefMenu(null)
    setHardResetTarget({ repoId, branch: currentBranch, revision })
  }

  const togglePin = (entry: RefEntry) => {
    if (!repoId) return
    const next = { ...pins }
    const pinned = next[repoId] === entry.fullName
    if (pinned) delete next[repoId]
    else next[repoId] = entry.fullName
    setPins(next)
    setActionNotice(
      pinned
        ? t('workbench.notice.unpinned', { branch: entry.name })
        : t('workbench.notice.pinned', { branch: entry.name }),
    )
    void preferenceSet('ui.graph.pins', JSON.stringify(next)).catch((cause: unknown) =>
      setActionError(presentError(cause)),
    )
    setRefMenu(null)
  }

  /** Solo keeps the graph walk to one branch, without touching the repository. */
  const soloOn = (entry: RefEntry) => {
    setAllRefs(false)
    setRevision(entry.name)
    setRefMenu(null)
    persistVisibility({
      ...visibility,
      filter: { allRefs: false, revision: entry.name },
    })
    setActionNotice(t('workbench.notice.graphIsolated', { branch: entry.name }))
  }

  const action = (
    key: string,
    icon: Parameters<typeof ViewIcon>[0]['view'],
    label: string,
    onClick: () => void,
    options?: { disabled?: boolean; title?: string },
  ) => (
    <button
      key={key}
      type="button"
      className={styles.contextAction}
      role="menuitem"
      disabled={options?.disabled}
      title={options?.title}
      onClick={onClick}
    >
      <ViewIcon view={icon} />
      <span>{label}</span>
    </button>
  )

  const submenu = (
    key: string,
    icon: Parameters<typeof ViewIcon>[0]['view'],
    label: string,
    children: ReactNode,
  ) => (
    <ContextSubmenu
      key={key}
      label={label}
      leading={<ViewIcon view={icon} />}
      className={styles.contextAction}
    >
      <div className={styles.contextActions}>{children}</div>
    </ContextSubmenu>
  )

  const separator = (key: string) => (
    <div key={key} className={styles.contextSeparator} role="separator" />
  )

  // The first and last picked commits are the A/B pair: a shift range is picked
  // oldest first, so the diff reads as chronology instead of click order.
  const canCompare = picked.length >= 2
  const compareBase = picked[0]
  const compareTarget = picked[picked.length - 1]
  const inspectorMax = Math.min(
    INSPECTOR_MAX,
    Math.max(INSPECTOR_MIN, Math.round(window.innerWidth * 0.6)),
  )
  const pinnedFullName = repoId ? pins[repoId] ?? null : null
  const pinnedEntry = pinnedFullName
    ? (refs?.entries ?? []).find((entry) => entry.fullName === pinnedFullName) ?? null
    : null
  const pinnedIndex = pinnedEntry
    ? graph.commits.findIndex((commit) => commit.sha === pinnedEntry.targetOid)
    : -1
  const pinnedLane = pinnedIndex >= 0 ? graph.rows[pinnedIndex]?.nodeLane ?? 0 : 0
  const graphPin =
    pinnedIndex >= 0 && pinnedLane > 0 ? { row: pinnedIndex, lane: pinnedLane } : null
  /** A local branch deletes the remote its upstream names, not `origin` blind. */
  const remoteDeleteTarget = pendingRemoteDelete
    ? pendingRemoteDelete.kind === 'remoteBranch'
      ? {
          remote:
            pendingRemoteDelete.remote ??
            pendingRemoteDelete.name.split('/')[0] ??
            'origin',
          branch: remoteBranchName(pendingRemoteDelete) ?? pendingRemoteDelete.name,
        }
      : upstreamTarget(pendingRemoteDelete)
    : null
  const remoteDeleteLabel = remoteDeleteTarget
    ? `${remoteDeleteTarget.remote}/${remoteDeleteTarget.branch}`
    : ''

  return (
    <div className={styles.content}>
      {view === 'graph' ? historyToolbar : null}
      {picked.length > 0 ? <div className={styles.graphToolbar}>
        {picked.length > 0 ? (
          <>
            <span className={shared.notice}>{plural('workbench.selection.count.one', 'workbench.selection.count.other', picked.length, { count: formatNumber(picked.length) })}</span>
            {picked.length === 1 ? (
              <span className={shared.small}>
                {t('workbench.selection.hint')}
              </span>
            ) : null}
            {canCompare ? (
              <button
                type="button"
                className={shared.secondary}
                aria-pressed={comparison !== null}
                title={t('workbench.selection.compareTitle', {
                  base: shortRevision(compareBase!),
                  target: shortRevision(compareTarget!),
                  count: plural(
                    'workbench.selection.compareCount.one',
                    'workbench.selection.compareCount.other',
                    picked.length,
                    { count: formatNumber(picked.length) },
                  ),
                })}
                onClick={() => startComparison(compareBase!, compareTarget!, graphOrder(picked))}
              >
                {t('workbench.selection.compare', {
                  base: shortRevision(compareBase!),
                  target: shortRevision(compareTarget!),
                })}
              </button>
            ) : null}
            <button
              type="button"
              className={shared.secondary}
              disabled={picked.length < 2}
              title={t('workbench.selection.squash', { count: formatNumber(picked.length) })}
              onClick={() => {
                const shas = [...picked]
                setSquashShas(shas)
              }}
            >
              {t('workbench.selection.squash', { count: formatNumber(picked.length) })}
            </button>
            <button
              type="button"
              className={shared.primary}
              disabled={picked.length === 0 || rebaseBlocked}
              onClick={() => {
                const sha = refs?.head?.oid
                if (!sha || !discardDockDraft()) return
                const commits = graph.commits.filter((commit) => picked.includes(commit.sha)).reverse()
                if (commits.length !== picked.length || !openHistoryTool('rebase', sha)) return
                setCherrySelection(commits)
                setPicked([])
              }}
            >
              {t('workbench.action.cherryPick')}
            </button>
            <button type="button" className={shared.secondary}
              disabled={rebaseBlocked || historyTargets.length === 0}
              onClick={prepareRange}>
              {t('workbench.range.action')}
            </button>
            <button
              type="button"
              className={shared.secondary}
              disabled={picked.length === 0}
              onClick={() => {
                const shas = [...picked]
                setPicked([])
                void runAction(t('workbench.notice.revertDone'), () => historyRevert(repoId, shas))
              }}
            >
              {t('workbench.action.revert')}
            </button>
            <button type="button" className={shared.small} onClick={() => setPicked([])}>
              {t('workbench.action.clear')}
            </button>
          </>
        ) : null}
      </div> : null}
      {repoId ? <AutoFetchPrompt /> : null}

      {graph.error ? (
        <div className={styles.error} role="alert">
          {graph.error}
        </div>
      ) : null}
      <div className={styles.graphLayout} style={{ '--inspector-width': `${layout.inspector}px` } as CSSProperties}>
        {appPage ? null : <>
        <RepositoryNavigator name={repo.repo.name} entries={refs?.entries ?? []} stashes={stashEntries}
          current={currentBranch} selected={selected} active={view} tools={navigatorTools}
          busy={checkoutBusy} onNavigate={onNavigate} gitlabConnected={gitlabConnected} githubConnected={githubConnected} linkProvider={linkProvider}
          onSelect={(sha) => {
            if (!onNavigate('graph')) return
            setHistoryTool(null); setSelected(sha); setReveal((previous) => ({ sha, serial: (previous?.serial ?? 0) + 1 })); setWorktreeSelected(false)
            setComparison(null); setComparePath(null); setLocalDiff(null)
            if (!graph.commits.some((commit) => commit.sha === sha)) setRevision(sha)
          }}
          onCheckout={(entry) => void checkoutGraphRef(entry.fullName)} onRefMenu={openRefMenu}
          onStashMenu={(entry, x, y) => {
            const commit = graph.commits.find((item) => item.sha === entry.sha)
            if (commit) openContextMenu(commit, entry.selector, x, y)
            else void commitGet(repoId, entry.sha).then((result) => openContextMenu(result.data.summary, entry.selector, x, y)).catch((cause) => setActionError(presentError(cause)))
          }}
          onCreateBranch={() => {
            if (!onNavigate('graph')) return
            setLocalDiff(null); setComparePath(null); setHistoryTool(null)
            startBranchCreate()
          }}
          onCreateTag={() => setTagTarget({ sha: selected ?? headSha ?? 'HEAD', annotated: false })}
          onCreateRemote={() => setRemoteDialog({ mode: 'add' })}
          onCreateWorktree={() => setWorktreeTarget(headSha ?? 'HEAD')}
          onCreateSubmodule={() => setSubmoduleOpen(true)}
          onRemoteMenu={(name, x, y) => {
            setRefMenu(null)
            setRemoteMenu({ name, x, y })
          }}
          remoteNames={refs?.remotes ?? []}
          onCreateStash={() => void createQuickStash()} canStash={!operationBlocked && hasChanges && !stashBusy}
        />
        <Resizer className={styles.navigatorResizer} label={t('shell.resizer.navigation')} side="right"
          value={layout.sidebar} min={SIDEBAR_MIN} max={SIDEBAR_MAX}
          onChange={(sidebar) => onLayoutChange({ sidebar })} onReset={() => onLayoutChange({ sidebar: 210 })} />
        </>}
        <div className={styles.historyMain}>

          <div className={styles.graphRegion} hidden={centerActive}>
        {findOpen ? (
          <div className={styles.findBar} role="search">
            <input
              ref={findInputRef}
              value={findQuery}
              onChange={(event) => setFindQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  event.stopPropagation()
                  setFindOpen(false)
                  return
                }
                if (
                  (event.metaKey || event.ctrlKey) &&
                  !event.shiftKey &&
                  !event.altKey &&
                  event.key.toLowerCase() === 'f'
                ) {
                  event.preventDefault()
                  event.currentTarget.select()
                  return
                }
                if (event.key === 'Enter') {
                  event.preventDefault()
                  jumpFind(event.shiftKey ? -1 : 1)
                }
              }}
              placeholder={t('graph.find.placeholder')}
              aria-label={t('graph.find.aria')}
              spellCheck={false}
            />
            <span className={styles.findCount} role="status">
              {findQuery.trim()
                ? findMatches.length === 0
                  ? t('graph.find.none')
                  : findActiveOrdinal > 0
                    ? t('graph.find.count', {
                        current: findActiveOrdinal,
                        total: findMatches.length,
                      })
                    : t('graph.find.count', {
                        current: '—',
                        total: findMatches.length,
                      })
                : t('graph.find.hint')}
            </span>
            <button
              type="button"
              className={styles.findNav}
              disabled={findMatches.length === 0}
              aria-label={t('graph.find.previous')}
              title={t('graph.find.previous')}
              onClick={() => jumpFind(-1)}
            >
              ↑
            </button>
            <button
              type="button"
              className={styles.findNav}
              disabled={findMatches.length === 0}
              aria-label={t('graph.find.next')}
              title={t('graph.find.next')}
              onClick={() => jumpFind(1)}
            >
              ↓
            </button>
            <button
              type="button"
              className={styles.findClose}
              aria-label={t('graph.find.close')}
              title={t('graph.find.close')}
              onClick={() => setFindOpen(false)}
            >
              <ToolbarIcon name="x" size={14} />
            </button>
          </div>
        ) : null}
        {graph.commits.length === 0 && !graph.loading ? (
          <div className={styles.emptyHistory}>
            {worktreeRow}
            <div className={styles.placeholder}><h2>{t('workbench.graph.emptyTitle')}</h2>
            <p>{t('workbench.graph.emptyBody')}</p></div>
          </div>
        ) : (
          <GraphCanvas
            worktreeRow={worktreeRow}
            headerTools={graphControls}
            columnWidths={layout.graph}
            authorVisible={layout.graphAuthorVisible}
            onColumnWidthsChange={(graph) => onLayoutChange({ graph })}
            commits={graph.commits}
            rows={graph.rows}
            selected={selected}
            reveal={reveal}
            highlightAuthor={highlightMine && graphHasMyCommits ? userEmail : null}
            findHits={findOpen && findQuery.trim() ? findHitSet : undefined}
            mrBadges={badges}
            refEntries={visibleRefs}
            remoteUrls={refs?.remoteUrls}
            pin={graphPin}
            checkoutDisabled={checkoutBusy}
            onCheckoutRef={(raw) => void checkoutGraphRef(raw)}
            picked={picked}
            onSelect={(sha, modifiers) => {
              if ((tool || historyTool) && !onNavigate('graph')) return
              setHistoryTool(null)
              setSelected(sha)
              setWorktreeSelected(false)
              setLocalDiff(null)
              setComparePath(null)
              if (modifiers.meta) {
                // Endpoint comparison: the anchor and the clicked row only,
                // whatever sits between them. The A→B diff keeps the click
                // direction, and the picked pair drives Cherry-pick and Revert
                // without dragging the commits in between along.
                const anchor = rangeAnchor.current ?? selected
                if (anchor && anchor !== sha) {
                  const pair = graphOrder([anchor, sha])
                  setPicked(pair)
                  startComparison(anchor, sha, pair)
                  return
                }
                rangeAnchor.current = sha
                setPicked([])
                setComparison(null)
                return
              }
              if (modifiers.shift) {
                // Shift extends the selection from the anchor to the clicked
                // row: every commit in between is picked, oldest first so the
                // action list applies in history order, while the A→B diff
                // keeps the click direction.
                const anchor = rangeAnchor.current ?? selected
                const range =
                  anchor && anchor !== sha ? graphRange(anchor, sha) : null
                if (anchor && range && range.length > 0) {
                  setPicked([...range].reverse())
                  startComparison(anchor, sha, range)
                  return
                }
                setPicked([sha])
                setComparison(null)
                return
              }
              rangeAnchor.current = sha
              setComparison(null)
              if (multiSelect) {
                setPicked((current) =>
                  current.includes(sha)
                    ? current.filter((value) => value !== sha)
                    : [...current, sha],
                )
                return
              }
              setPicked([])
            }}
            onContextMenu={openContextMenu}
            onRefContextMenu={openRefMenu}
            onRefDrop={handleRefDrop}
            branchTarget={branchTarget}
            branchName={branchName}
            onBranchName={setBranchName}
            onBranchSubmit={submitBranchCreate}
            onBranchCancel={cancelBranchCreate}
            onBranchRequest={(sha) => startBranchCreate(sha)}
            onLoadMore={graph.loadMore}
            loading={graph.loading}
            generation={generation}
            theme={theme}
          />
        )}
          </div>
          {centerActive ? <div className={styles.centralEditor} data-central-editor={view}>
            <div className={styles.previewHeading}>
              <span>{centerTool && toolLabel ? <><ViewIcon view={forgeView ? 'integrations' : view} size={14} /> {t(toolLabel)}</> : historyTool ? toolTitle : t('workbench.preview.ariaLabel')}</span>
              <code>{previewDiff?.path}</code>
              {conflictActive ? (
                <button ref={conflictFilesButton} type="button" className={styles.historyMenu}
                  aria-expanded={conflictDockOpen} aria-controls="conflict-files"
                  onClick={() => setConflictDockOpen((open) => !open)}>
                  {t('common.files')}
                </button>
              ) : null}
              <button type="button" aria-label={t(previewDiff ? 'workbench.preview.closeAriaLabel' : 'workbench.workspace.closeTool')}
                data-central-close data-frame="icon" data-kind="close" onClick={() => {
                  if (centerTool) onNavigate('graph')
                  else if (historyTool) closeHistoryTool()
                  else { setLocalDiff(null); setComparePath(null) }
                }}><ToolbarIcon name="x" size={14} /></button>
            </div>
            <div className={styles.toolBody}>
              {centerTool ?? (historyTool === 'rebase' ? <RebasePanel key={rebaseBase} repoId={repoId} generation={generation}
                state={repo.state} initialUpstream={rebaseBase} currentHeadSha={refs?.head?.oid} selectedCommits={cherrySelection} onMutated={onMutated} onDirtyChange={setToolDirty}
                onAmendHead={(sha) => setAmendTarget({ sha, subject: '' })}
                onNavigateConflicts={() => openHistoryTool('conflicts')} /> :
              historyTool === 'conflicts' ? <ConflictsPanel repoId={repoId} generation={generation} state={repo.state}
                onMutated={onMutated} onDirtyChange={setToolDirty} inspector={conflictDock} /> : previewDiff ? <div className={styles.diffPreview}
                  aria-label={t('workbench.preview.ariaLabel')} aria-busy={diffLoading}>
                {diffError ? <div className={styles.error} role="alert">{diffError}</div> : null}
                {diffLoading && !report ? <div className={styles.placeholder}>{t('workbench.preview.loading')}</div> : report ?
                  <DiffViewer embedded report={report} source="" readDocument={readPreviewDocument} readImage={readPreviewImage}
                    key={localDiff?.edit ? `edit:${localDiff.path}` : undefined}
                    initialEditPath={localDiff?.edit ? localDiff.path : undefined}
                    onShowHistory={(path) => { setFilePath(path); onNavigate('fileHistory') }}
                    staging={localDiff?.allowActions && !localDiff.untracked && (localDiff.target === 'worktree' || localDiff.target === 'index')
                      ? { repoId, target: localDiff.target, onMutated } : undefined}
                    editor={localDiff?.target === 'worktree' || localDiff?.target === 'index' ? { repoId, onMutated } : undefined} /> : null}
              </div> : null)}
            </div>
          </div> : null}
        </div>
        {conflictActive ? (
          <div className={styles.inspectorDock} hidden={!conflictDockOpen}>
            <Resizer
              className={styles.inspectorResizer}
              label={t('workbench.inspector.resizeLabel')}
              side="left"
              value={layout.inspector}
              min={INSPECTOR_MIN}
              max={inspectorMax}
              onChange={(inspector) => onLayoutChange({ inspector })}
              onReset={() => onLayoutChange({ inspector: defaultInspectorWidth() })}
            />
            <aside id="conflict-files" className={`${styles.worktreePanel} ${styles.conflictInspector}`}
              aria-label={t('ops.conflicts.filesHeader')}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return
                event.preventDefault()
                setConflictDockOpen(false)
                conflictFilesButton.current?.focus()
              }}>
              <div className={styles.worktreeHeading}>
                <strong>{t('common.files')}</strong>
                <span>{repo.state.head?.kind === 'branch' ? repo.state.head.name : 'HEAD'}</span>
                <button type="button" data-frame="icon" data-kind="close"
                  aria-label={t('workbench.inspector.closeWorktreeAriaLabel')}
                  onClick={() => {
                    setConflictDockOpen(false)
                    conflictFilesButton.current?.focus()
                  }}>
                  <ToolbarIcon name="x" size={14} />
                </button>
              </div>
              <div ref={setConflictDock} className={styles.conflictInspectorBody} />
            </aside>
          </div>
        ) : !appPage && (comparison || selected || showWorktree) ? (
          <div className={styles.inspectorDock}>
            <Resizer
              className={styles.inspectorResizer}
              label={t('workbench.inspector.resizeLabel')}
              side="left"
              value={layout.inspector}
              min={INSPECTOR_MIN}
              max={inspectorMax}
              onChange={(inspector) => onLayoutChange({ inspector })}
              onReset={() => onLayoutChange({ inspector: defaultInspectorWidth() })}
            />
            {comparison ? <ComparisonPanel
              base={comparison.base}
              target={comparison.target}
              baseLabel={revisionLabel(comparison.base)}
              targetLabel={revisionLabel(comparison.target)}
              commits={comparisonCommits}
              report={compareReport}
              loading={compareLoading}
              error={compareError}
              activePath={comparePath}
              onSelectPath={(path) =>
                setComparePath((current) => (current === path ? null : path))
              }
              onClose={() => { setComparison(null); setComparePath(null) }}
              onSwap={() => setComparison((current) => current ? { ...current, base: current.target, target: current.base } : current)}
              onFullScreen={() => onOpenDiff({ target: 'range', base: comparison.base, targetRef: comparison.target })}
            /> : selected ? <CommitDetailPanel
              onClose={() => setSelected(undefined)}
              detail={detail && detail.summary.sha === selected ? detail : null}
              loading={detailLoading && !(detail && detail.summary.sha === selected)}
              error={detailError}
              activePath={
                view === 'diff' &&
                diffRequest?.target === 'commit' &&
                diffRequest.base === selected
                  ? (diffRequest.focusPath ?? diffRequest.path)
                  : undefined
              }
              onRestoreStashFile={(sha, path) => {
                void stashFilePreview(repoId, sha, path)
                  .then((preview) => setStashFile({ ...preview, sha }))
                  .catch((cause) => setActionError(presentError(cause)))
              }}
              onShowDiff={(sha, path) =>
                onOpenDiff(
                  path
                    ? { target: 'commit', base: sha, focusPath: path }
                    : { target: 'commit', base: sha },
                )
              }
            /> : showWorktree ? <aside className={styles.worktreePanel} aria-label={t('workbench.inspector.worktreeAriaLabel')}>
              <div className={styles.worktreeHeading}><strong>{t('common.files')}</strong><span>{repo.state.head?.kind === 'branch' ? repo.state.head.name : 'HEAD'}</span><button type="button" data-frame="icon" data-kind="close" aria-label={t('workbench.inspector.closeWorktreeAriaLabel')} onClick={() => { setWorktreeSelected(false); setLocalDiff(null) }}><ToolbarIcon name="x" size={14} /></button></div>
              <RepoStatus repoId={repoId} generation={generation} locks={repo.locks}
                selectedPath={localDiff?.path} selectedStaged={localDiff?.target === 'index'} onSelectDiff={setLocalDiff} onMutated={onMutated}
                onNavigate={(target) => {
                  if (target === 'conflicts' || target === 'stash') openHistoryTool(target)
                  else if (target === 'commit') openWorktree()
                  else onNavigate(target)
                }}
                onEditFile={(path) => setLocalDiff({ target: 'worktree', path, edit: true })}
                onShowHistory={(path) => { setFilePath(path); onNavigate('fileHistory') }}
                commitSection={{ title: t('commit.panel.title'), content: <CommitPanel compact embedded repoId={repoId} generation={generation} onMutated={onMutated} onUndo={onUndo}
                pushDestination={repo.state.head?.kind === 'branch' ? repo.state.head.upstream : undefined}
                onPublish={(repo.state.head?.kind === 'branch' && (repo.state.head.upstream || refs?.remotes.length)
                  || repo.state.head?.kind === 'unborn' && repo.state.head.branch && refs?.remotes.length)
                  ? publishCommitted : undefined}
                onCommitted={() => { setLocalDiff(null); setComparePath(null) }} /> }} />
            </aside> : null}
          </div>
        ) : null}
      </div>
      {contextMenu ? (
        <ContextMenu x={contextMenu.x} y={contextMenu.y} title={contextMenu.stash ?? contextMenu.commit.sha.slice(0, 10)} subtitle={contextMenu.commit.subject} onClose={closeMenu}>
          <div className={styles.contextActions}>
            {contextMenu.stash ? (
              <>
                {action('stash-apply', 'stash', t('workbench.menu.stashApply'), () => {
                  const selector = contextMenu.stash!
                  closeMenu()
                  if (!repoId) return
                  void runAction(t('workbench.notice.stashApplied', { selector }), () => stashApply(repoId, selector))
                })}
                {action('stash-pop', 'stash', t('workbench.menu.stashApplyRemove'), () => {
                  const selector = contextMenu.stash!
                  closeMenu()
                  if (!repoId) return
                  void confirmStashPop(repoId, selector).then((confirmed) => {
                    if (!confirmed) return
                    void runAction(t('workbench.notice.stashAppliedRemoved', { selector }), () =>
                      stashPop(repoId, selector),
                    )
                  })
                })}
                {action('stash-rename', 'stash', t('workbench.stashName.title'), () => {
                  setStashName({ sha: contextMenu.commit.sha, value: contextMenu.commit.subject })
                  closeMenu()
                })}
                {separator('stash-copy')}
                {action('copy-sha', 'patches', t('workbench.menu.copySha'), () => {
                  const { sha } = contextMenu.commit
                  closeMenu()
                  void copyText(sha, t('workbench.notice.shaCopied', { sha }))
                })}
                {separator('stash-drop')}
                {action('stash-drop-action', 'diff', t('workbench.menu.stashDelete'), () => {
                  const { sha } = contextMenu.commit
                  const selector = contextMenu.stash!
                  closeMenu()
                  setPendingStashDrop({ selector, sha })
                })}
              </>
            ) : (
              <>
            {submenu(
              'checkout',
              'branch',
              t('workbench.menu.checkout'),
              <>
                {refsAtCommit(contextMenu.commit.sha).map((entry) =>
                  action(
                    `checkout-${entry.fullName}`,
                    entry.kind === 'branch' ? 'branch' : 'remotes',
                    t('workbench.menu.switchTo', { name: entry.name }),
                    () => {
                      closeMenu()
                      void checkoutGraphRef(entry.fullName)
                    },
                    {
                      disabled: entry.isHead || checkoutBusy,
                      title:
                        entry.kind === 'remoteBranch'
                          ? t('workbench.menu.remoteCheckoutTitle')
                          : undefined,
                    },
                  ),
                )}
                {action('checkout-detached', 'graph', t('workbench.menu.detachedHead'), () => {
                  const sha = contextMenu.commit.sha
                  closeMenu()
                  void confirmCheckout(repoId, {
                    title: t('workbench.operationPreview.title.checkoutDetached', {
                      target: sha.slice(0, 10),
                    }),
                    confirmLabel: t('workbench.operationPreview.action.checkout'),
                    operation: { kind: 'checkout', detachedAt: sha },
                  }).then((confirmed) => {
                    if (!confirmed) return
                    void runAction(t('workbench.notice.detachedCheckout'), () =>
                      branchCheckout({ repoId, detachedAt: sha }),
                    )
                  })
                })}
              </>,
            )}
            {action('worktree', 'worktrees', t('workbench.menu.createWorktreeHere'), () => {
              const sha = contextMenu.commit.sha
              closeMenu()
              setWorktreeTarget(sha)
            })}
            {action('branch-here', 'branch', t('workbench.menu.createBranchHere'), () =>
              startBranchCreate(contextMenu.commit.sha),
            )}
            {separator('history')}
            {action('interactive-rebase', 'rebase', t('workbench.history.rebaseHere'),
              () => openHistoryTool('rebase', contextMenu.commit.sha),
              { disabled: rebaseBlocked, title: rebaseBlocked ? t('workbench.history.rebaseBlocked') : undefined })}
            {action('cherry-pick', 'commit', t('workbench.menu.cherryPickCommit'), () => {
              const sha = contextMenu.commit.sha
              closeMenu()
              void confirmOperation({
                title: t('workbench.operationPreview.title.cherryPick.one', { count: 1 }),
                confirmLabel: t('workbench.operationPreview.action.cherryPick'),
                operation: { kind: 'cherryPick', shas: [sha] },
              }).then((confirmed) => {
                if (!confirmed) return
                void runAction(t('workbench.notice.cherryPickDone'), () =>
                  historyCherryPick(repoId, [sha]),
                )
              })
            })}
            {currentBranch
              ? submenu(
                  'reset',
                  'recovery',
                  t('workbench.menu.resetCurrent', { branch: currentBranch }),
                  <>
                    {action(
                      'reset-soft',
                      'recovery',
                      t('workbench.menu.resetSoft'),
                      () => resetCurrentTo(contextMenu.commit.sha, 'soft'),
                    )}
                    {action(
                      'reset-mixed',
                      'recovery',
                      t('workbench.menu.resetMixed'),
                      () => resetCurrentTo(contextMenu.commit.sha, 'mixed'),
                    )}
                    {action('reset-hard', 'recovery', t('workbench.hardReset.menu'),
                      () => reviewHardReset(contextMenu.commit.sha))}
                    <p className={styles.contextHint}>
                      {t('workbench.menu.resetHint', { branch: currentBranch })}
                    </p>
                  </>,
                )
              : null}
            {action('revert', 'patches', t('workbench.menu.revertCommit'), () => {
              const sha = contextMenu.commit.sha
              closeMenu()
              void runAction(t('workbench.notice.revertDone'), () => historyRevert(repoId, [sha]))
            })}
            {canAmend(contextMenu.commit.sha)
              ? action(
                  'amend',
                  'commit',
                  t('workbench.menu.amendCommit'),
                  () => {
                    const { sha, subject } = contextMenu.commit
                    closeMenu()
                    setAmendTarget({ sha, subject })
                  },
                  { title: t('workbench.menu.amendTitle') },
                )
              : null}
            {action('compare', 'diff', t('workbench.menu.compareCurrentBranch'), () => {
              const sha = contextMenu.commit.sha
              closeMenu()
              startComparison(sha, 'HEAD')
            })}
            {separator('copy')}
            {action('copy-sha', 'patches', t('workbench.menu.copySha'), () => {
              const sha = contextMenu.commit.sha
              closeMenu()
              void copyText(sha, t('workbench.notice.shaCopied', { sha }))
            })}
            {action(
              'copy-link',
              'remotes',
              t('workbench.menu.copyCommitLink'),
              () => {
                const sha = contextMenu.commit.sha
                closeMenu()
                copyLink('commit', sha)
              },
              {
                disabled: !linkWebUrl && !refs?.remoteUrls?.length,
                title: t('workbench.menu.recognizedRemoteTitle'),
              },
            )}
            {separator('patch')}
            {action('patch-save', 'patches', t('workbench.menu.createPatch'), () => {
              const sha = contextMenu.commit.sha
              closeMenu()
              void exportPatch(sha, true)
            })}
            {action('patch-copy', 'patches', t('workbench.menu.copyPatch'), () => {
              const sha = contextMenu.commit.sha
              closeMenu()
              void exportPatch(sha, false)
            })}
            {separator('tags')}
            {action('tag', 'tags', t('workbench.menu.createTagHere'), () => {
              const sha = contextMenu.commit.sha
              closeMenu()
              setTagTarget({ sha, annotated: false })
            })}
            {action('tag-annotated', 'tags', t('workbench.menu.createAnnotatedTagHere'), () => {
              const sha = contextMenu.commit.sha
              closeMenu()
              setTagTarget({ sha, annotated: true })
            })}
            {separator('mr')}
            {action('mr', 'mrs', t('workbench.menu.openMergeRequest'), () => {
              const atCommit = branchesAtCommit(contextMenu.commit.sha)[0]?.name
              const branch = atCommit ?? currentBranch
              closeMenu()
              if (!linkWebUrl || !branch) {
                setActionError(t('workbench.error.mergeRequestUnavailable'))
                return
              }
              void openExternalUrl(newReviewUrl(linkProvider ?? 'gitlab', linkWebUrl, branch))
            })}
              </>
            )}
          </div>
        </ContextMenu>
      ) : null}

      {dropMenu ? (
        <ContextMenu
          x={dropMenu.x}
          y={dropMenu.y}
          title={`${dropMenu.source.name} → ${dropMenu.target.name}`}
          subtitle={t('workbench.menu.dragDrop')}
          onClose={() => setDropMenu(null)}
        >
          <div className={styles.contextActions}>
            {dropMenu.source.kind === 'branch' && dropMenu.target.kind === 'remoteBranch' && !dropMenu.target.symref && (
              <button type="button" className={styles.contextAction} role="menuitem"
                onClick={() => {
                  const { source, target } = dropMenu
                  const remote = target.remote ?? target.name.split('/')[0]
                  const branch = remoteTrackingBranchName(target)
                  if (remote && branch) pushBranchTo(source, remote, true, branch)
                }}>
                <ViewIcon view="sync" /><span>{t('workbench.refMenu.pushTo', { target: dropMenu.target.name })}</span>
              </button>
            )}
            {dropMenu.fastForward && dropMenu.target.kind === 'branch' ? (
              <button
                type="button"
                className={styles.contextAction}
                role="menuitem"
                title={t('workbench.drop.advanceTitle', { target: dropMenu.target.name, source: dropMenu.source.name })}
                onClick={() => void requestMerge(dropMenu.source, dropMenu.target, 'only')}
              >
                <ViewIcon view="sync" /><span>{t('workbench.drop.advance', { target: dropMenu.target.name, source: dropMenu.source.name })}</span>
              </button>
            ) : null}
            <button
              type="button"
              className={styles.contextAction}
              role="menuitem"
                title={t('workbench.drop.mergeTitle', { source: dropMenu.source.name, target: dropMenu.target.name })}
                onClick={() => {
                  const { source, target } = dropMenu
                  setDropMenu(null)
                  if (target.kind === 'remoteBranch') void mergeIntoRemote(source, target)
                  else void requestMerge(source, target, 'never')
                }}
            >
              <ViewIcon view="mrs" /><span>{t('workbench.drop.merge', { source: dropMenu.source.name, target: dropMenu.target.name })}</span>
            </button>
            {dropMenu.source.kind === 'branch' ? (
            <button
              type="button"
              className={styles.contextAction}
              role="menuitem"
              title={t('workbench.drop.rebaseTitle', { source: dropMenu.source.name, target: dropMenu.target.name })}
              onClick={() => void requestRebase(dropMenu.source, dropMenu.target)}
            >
              <ViewIcon view="rebase" /><span>{t('workbench.drop.rebase', { source: dropMenu.source.name, target: dropMenu.target.name })}</span>
            </button>
            ) : null}
            {currentBranchEntry?.fullName === dropMenu.source.fullName ? action(
              'interactive-rebase', 'rebase', t('workbench.history.rebaseHere'),
              () => openHistoryTool('rebase', dropMenu.target.fullName),
              { disabled: rebaseBlocked },
            ) : null}
            <button
              type="button"
              className={styles.contextAction}
              role="menuitem"
              onClick={() => {
                const { source, target } = dropMenu
                startComparison(source.name, target.name)
              }}
            >
              <ViewIcon view="diff" /><span>{t('workbench.drop.compare', { source: dropMenu.source.name, target: dropMenu.target.name })}</span>
            </button>
          </div>
        </ContextMenu>
      ) : null}

      <ConfirmBar
        open={pendingRebase !== null}
        title={
          pendingRebase
            ? t('workbench.integration.dialogRebase', {
                source: pendingRebase.source.name,
                target: pendingRebase.target.name,
              })
            : ''
        }
        consequence={rebaseConsequence(pendingRebase)}
        confirmLabel={t('workbench.integration.rebaseAction')}
        busy={integrationBusy}
        onCancel={() => setPendingRebase(null)}
        onConfirm={() => void confirmRebase()}
      />

      {amendDialog}

      {squashShas ? (
        <SquashDialog
          repoId={repoId}
          shas={squashShas}
          onClose={() => setSquashShas(null)}
          onSquashed={() => {
            setSquashShas(null)
            setPicked([])
            setActionNotice(t('workbench.notice.squashed'))
            onMutated()
          }}
        />
      ) : null}

      {tagTarget ? (
        <TagDialog
          repoId={repoId}
          target={tagTarget.sha}
          annotated={tagTarget.annotated}
          onClose={() => setTagTarget(null)}
          onCreated={(name) => {
            setTagTarget(null)
            setActionNotice(t('workbench.notice.tagCreated', { name }))
            onMutated()
          }}
        />
      ) : null}
      {worktreeTarget ? (
        <WorktreeDialog
          repoId={repoId}
          reference={worktreeTarget}
          onClose={() => setWorktreeTarget(null)}
          onCreated={(path) => {
            setWorktreeTarget(null)
            setActionNotice(t('workbench.notice.worktreeCreated', { path }))
            onMutated()
          }}
        />
      ) : null}
      {submoduleOpen ? (
        <SubmoduleDialog
          repoId={repoId}
          onClose={() => setSubmoduleOpen(false)}
          onDone={(notice) => {
            setSubmoduleOpen(false)
            setActionNotice(notice)
            onMutated()
          }}
        />
      ) : null}
      {remoteDialog ? (
        <RemoteDialog
          repoId={repoId}
          {...(remoteDialog.mode === 'add'
            ? { mode: 'add' as const, existingNames: refs?.remotes ?? [] }
            : remoteDialog)}
          onClose={() => setRemoteDialog(null)}
          onDone={(notice) => {
            setRemoteDialog(null)
            setActionNotice(notice)
            onMutated()
          }}
        />
      ) : null}
      {remoteMenu ? (
        <ContextMenu
          x={remoteMenu.x}
          y={remoteMenu.y}
          title={remoteMenu.name}
          subtitle={t('workbench.remoteMenu.remote')}
          onClose={() => setRemoteMenu(null)}
        >
          <div className={styles.contextActions}>
            {action('remote-edit', 'remotes', t('ops.refs.editUrl'), () => {
              const name = remoteMenu.name
              const url =
                refs?.remoteUrls?.find((item) => item.name === name && item.direction === 'fetch')?.url
                ?? refs?.remoteUrls?.find((item) => item.name === name)?.url
                ?? ''
              setRemoteMenu(null)
              setRemoteDialog({ mode: 'edit', name, url })
            })}
            {action('remote-prune', 'sync', t('ops.refs.prune'), () => {
              const name = remoteMenu.name
              setRemoteMenu(null)
              void runAction(t('ops.refs.notice.pruneDone'), () => remotePrune({ repoId, name }))
            })}
            {separator('remote-delete')}
            {action('remote-delete', 'diff', t('workbench.repository.deleteRemote'), () => {
              setPendingRemoteForget({ repoId, name: remoteMenu.name })
              setRemoteMenu(null)
            })}
          </div>
        </ContextMenu>
      ) : null}

      {refMenu ? (
        <ContextMenu
          x={refMenu.x}
          y={refMenu.y}
          title={refMenu.entry.name}
          subtitle={
            refMenu.entry.kind === 'remoteBranch'
              ? t('workbench.refMenu.remoteBranch')
              : refMenu.entry.kind === 'tag'
                ? t('workbench.refMenu.tag')
                : t('workbench.refMenu.localBranch')
          }
          onClose={() => setRefMenu(null)}
        >
          <div className={styles.contextActions}>
            {refMenu.entry.kind !== 'tag'
              ? action(
                  'checkout',
                  'branch',
                  t('workbench.menu.switchTo', { name: refMenu.entry.name }),
                  () => {
                    const raw = refMenu.entry.fullName
                    setRefMenu(null)
                    void checkoutGraphRef(raw)
                  },
                  {
                    disabled: refMenu.entry.isHead || checkoutBusy,
                    title: refMenu.entry.isHead ? t('workbench.refMenu.branchAlreadyCheckedOut') : undefined,
                  },
                )
              : null}
            {action(
              'hide-ref',
              'branch',
              visibility.hidden.includes(refMenu.entry.fullName)
                ? t('workbench.refMenu.show')
                : t('workbench.refMenu.hide'),
              () => {
                const fullName = refMenu.entry.fullName
                setRefMenu(null)
                persistVisibility({
                  ...visibility,
                  hidden: visibility.hidden.includes(fullName)
                    ? visibility.hidden.filter((value) => value !== fullName)
                    : [...visibility.hidden, fullName],
                })
              },
            )}
            {refMenu.entry.kind === 'branch' ? (
              <>
                {refMenu.entry.isHead
                  ? action('pull', 'sync', t('workbench.refMenu.pullFastForwardOnly'), () => {
                      const entry = refMenu.entry
                      setRefMenu(null)
                      const tracked = upstreamTarget(entry)
                      const remote = tracked?.remote ?? pushTarget(entry).remote
                      void preparePull({ repoId, remote, branch: tracked?.branch ?? entry.name, strategy: 'ffOnly' }, confirmOperation)
                        .then((execute) => {
                          if (execute) void runAction(t('workbench.notice.pulledFastForward', { branch: entry.name }), execute)
                        })
                        .catch((cause) => setActionError(presentError(cause)))
                    })
                  : null}
                {(() => {
                  const entry = refMenu.entry
                  const destinations = pushDestinations(
                    refs?.entries ?? [],
                    repositoryRemotes(refs ?? { remotes: [] }),
                    entry.name,
                    entry.upstream,
                  )
                  const fallback = pushTarget(entry)
                  const items: PushDestination[] = destinations.length > 0
                    ? destinations
                    : [{
                        remote: fallback.remote,
                        branch: fallback.branch,
                        target: fallback.target,
                        tracking: false,
                      }]
                  const labelFor = (destination: PushDestination) => {
                    const known = Boolean(destination.existing) || destination.tracking
                    const verb = known
                      ? t('workbench.refMenu.pushTo', { target: destination.target })
                      : t('workbench.refMenu.publishTo', { target: destination.target })
                    return destination.tracking
                      ? `${verb}${t('workbench.refMenu.trackingSuffix')}`
                      : verb
                  }
                  const run = (destination: PushDestination) =>
                    pushBranchTo(
                      entry,
                      destination.remote,
                      Boolean(destination.existing) || destination.tracking,
                      destination.branch,
                    )
                  if (items.length === 1) {
                    return action('push', 'sync', labelFor(items[0]!), () => run(items[0]!))
                  }
                  return submenu(
                    'push',
                    'sync',
                    t('workbench.refMenu.push'),
                    items.map((destination) =>
                      action(
                        `push-${destination.remote}`,
                        'sync',
                        labelFor(destination),
                        () => run(destination),
                      ),
                    ),
                  )
                })()}
                {submenu(
                  'upstream',
                  'remotes',
                  refMenu.entry.upstream
                    ? t('workbench.refMenu.upstream', { upstream: refMenu.entry.upstream })
                    : t('workbench.refMenu.setUpstream'),
                  (() => {
                    const remotes = upstreamChoices(refs?.entries ?? [], refMenu.entry.name, refMenu.entry.upstream)
                    return <>
                      {remotes.length === 0 && action(
                        'upstream-empty', 'remotes', t('workbench.refMenu.noRemoteBranches'),
                        () => undefined, { disabled: true },
                      )}
                      {remotes.map((remoteBranch) =>
                        action(
                          `upstream-${remoteBranch.fullName}`,
                          'remotes',
                          `${remoteBranch.name}${isCurrentUpstream(refMenu.entry.upstream, remoteBranch) ? t('workbench.refMenu.currentSuffix') : ''}`,
                          () => applyUpstream(refMenu.entry, remoteBranch.fullName),
                          { disabled: isCurrentUpstream(refMenu.entry.upstream, remoteBranch) },
                        ),
                      )}
                      {refMenu.entry.upstream && action(
                        'upstream-unset', 'remotes', t('workbench.refMenu.unsetUpstream'),
                        () => applyUpstream(refMenu.entry),
                      )}
                    </>
                  })(),
                )}
              </>
            ) : null}
            {refMenu.entry.kind === 'branch' &&
            !refMenu.entry.isHead &&
            currentBranchEntry ? (
              <>
                {separator('integrate')}
                {action('squash-into-current', 'mrs', t('workbench.squashMerge.title', {
                  source: refMenu.entry.name, target: currentBranchEntry.name,
                }), () => {
                  const entry = refMenu.entry
                  setRefMenu(null)
                  void squashIntoCurrent(entry)
                }, { disabled: rebaseBlocked })}
                {refMenu.fastForward && action(
                  'fast-forward',
                  'sync',
                  t('workbench.drop.advance', { target: currentBranchEntry.name, source: refMenu.entry.name }),
                  () => void requestMerge(refMenu.entry, currentBranchEntry, 'only'),
                )}
                {action(
                  'merge',
                  'mrs',
                  t('workbench.drop.merge', { source: refMenu.entry.name, target: currentBranchEntry.name }),
                  () => void requestMerge(refMenu.entry, currentBranchEntry, 'never'),
                )}
                {action(
                  'rebase',
                  'rebase',
                  t('workbench.drop.rebase', { source: currentBranchEntry.name, target: refMenu.entry.name }),
                  () => {
                    const entry = refMenu.entry
                    setRefMenu(null)
                    void requestRebase(currentBranchEntry, entry)
                  },
                )}
              </>
            ) : null}
            {refMenu.entry.kind === 'remoteBranch' && !refMenu.entry.symref && currentBranchEntry ? (
              <>
                {separator('integrate-remote')}
                {action('squash-from-remote', 'mrs', t('workbench.squashMerge.title', {
                  source: refMenu.entry.name, target: currentBranchEntry.name,
                }), () => {
                  const entry = refMenu.entry
                  setRefMenu(null)
                  void squashIntoCurrent(entry)
                }, { disabled: rebaseBlocked })}
                {refMenu.fastForward && action(
                  'fast-forward-from-remote',
                  'sync',
                  t('workbench.drop.advance', { target: currentBranchEntry.name, source: refMenu.entry.name }),
                  () => void requestMerge(refMenu.entry, currentBranchEntry, 'only'),
                )}
                {action(
                  'merge-from-remote',
                  'mrs',
                  t('workbench.drop.merge', {
                    source: refMenu.entry.name,
                    target: currentBranchEntry.name,
                  }),
                  () => {
                    const remote = refMenu.entry
                    const current = currentBranchEntry
                    setRefMenu(null)
                    void requestMerge(remote, current, 'never')
                  },
                )}
                {action(
                  'rebase-onto-remote',
                  'rebase',
                  t('workbench.drop.rebase', {
                    source: currentBranchEntry.name,
                    target: refMenu.entry.name,
                  }),
                  () => {
                    const remote = refMenu.entry
                    const current = currentBranchEntry
                    setRefMenu(null)
                    void requestRebase(current, remote)
                  },
                )}
                {isCurrentUpstream(currentBranchEntry.upstream, refMenu.entry)
                  ? null
                  : action(
                      'merge-into-remote',
                      'mrs',
                      t('workbench.drop.merge', {
                        source: currentBranchEntry.name,
                        target: refMenu.entry.name,
                      }),
                      () => {
                        const remote = refMenu.entry
                        const current = currentBranchEntry
                        setRefMenu(null)
                        void mergeIntoRemote(current, remote)
                      },
                    )}
              </>
            ) : null}
            {(refMenu.entry.kind === 'branch' || refMenu.entry.kind === 'remoteBranch') && !refMenu.entry.isHead ? action(
              'interactive-rebase', 'rebase', t('workbench.history.rebaseHere'),
              () => openHistoryTool('rebase', refMenu.entry.fullName),
              { disabled: rebaseBlocked, title: rebaseBlocked ? t('workbench.history.rebaseBlocked') : undefined },
            ) : null}
            {separator('navigate')}
            {action('worktree', 'worktrees', t('workbench.refMenu.createWorktreeHere'), () => {
              const reference = refMenu.entry.name
              setRefMenu(null)
              setWorktreeTarget(reference)
            })}
            {action('branch-here', 'branch', t('workbench.menu.createBranchHere'), () =>
              startBranchCreate(refMenu.entry.targetOid),
            )}
            {action('cherry-pick', 'commit', t('workbench.menu.cherryPickCommit'), () => {
              const sha = refMenu.entry.targetOid
              setRefMenu(null)
              void confirmOperation({
                title: t('workbench.operationPreview.title.cherryPick.one', { count: 1 }),
                confirmLabel: t('workbench.operationPreview.action.cherryPick'),
                operation: { kind: 'cherryPick', shas: [sha] },
              }).then((confirmed) => {
                if (!confirmed) return
                void runAction(t('workbench.notice.cherryPickDone'), () =>
                  historyCherryPick(repoId, [sha]),
                )
              })
            })}
            {currentBranch
              ? submenu(
                  'ref-reset',
                  'recovery',
                  t('workbench.menu.resetCurrent', { branch: currentBranch }),
                  <>
                    {action(
                      'ref-reset-soft',
                      'recovery',
                      t('workbench.menu.resetSoft'),
                      () => resetCurrentTo(refMenu.entry.targetOid, 'soft'),
                    )}
                    {action(
                      'ref-reset-mixed',
                      'recovery',
                      t('workbench.menu.resetMixed'),
                      () => resetCurrentTo(refMenu.entry.targetOid, 'mixed'),
                    )}
                    {action('ref-reset-hard', 'recovery', t('workbench.hardReset.menu'),
                      () => reviewHardReset(refMenu.entry.targetOid))}
                  </>,
                )
              : null}
            {action('revert', 'patches', t('workbench.menu.revertCommit'), () => {
              const sha = refMenu.entry.targetOid
              setRefMenu(null)
              void runAction(t('workbench.notice.revertDone'), () => historyRevert(repoId, [sha]))
            })}
            {separator('branch')}
            {refMenu.entry.kind === 'branch'
              ? refMenu.renaming
                ? (
                    <div className={shared.row} key="rename-branch">
                      <input
                        autoFocus
                        value={refMenu.name}
                        onChange={(event) =>
                          setRefMenu((current) =>
                            current ? { ...current, name: event.target.value } : current,
                          )
                        }
                        aria-label={t('workbench.refMenu.renameBranchAria')}
                        spellCheck={false}
                      />
                      <button
                        type="button"
                        className={shared.primary}
                        disabled={
                          !refMenu.name.trim() ||
                          refMenu.name.trim() === refMenu.entry.name
                        }
                        onClick={() => {
                          const next = refMenu.name.trim()
                          const old = refMenu.entry.name
                          setRefMenu(null)
                          void runAction(t('workbench.notice.branchRenamed', { old, new: next }), () =>
                            branchRename({ repoId, old, new: next }),
                          )
                        }}
                      >
                        {t('workbench.refMenu.renameConfirm')}
                      </button>
                    </div>
                  )
                : action('rename', 'patches', t('workbench.refMenu.rename'), () =>
                    setRefMenu((current) =>
                      current ? { ...current, renaming: true } : current,
                    ),
                  )
              : null}
            {refMenu.entry.kind === 'branch' && !refMenu.entry.isHead
              ? action('delete', 'status', t('workbench.refMenu.deleteLocal'), () => {
                  const entry = refMenu.entry
                  setRefMenu(null)
                  setPendingDelete(entry)
                })
              : null}
            {refMenu.entry.kind === 'remoteBranch'
              ? action('delete-remote', 'status', t('workbench.refMenu.deleteRemote'), () => {
                  const entry = refMenu.entry
                  setRefMenu(null)
                  setPendingRemoteDelete(entry)
                })
              : null}
            {refMenu.entry.kind === 'branch' &&
            !refMenu.entry.isHead &&
            upstreamTarget(refMenu.entry)
              ? action(
                  'delete-upstream',
                  'status',
                  t('workbench.refMenu.deleteUpstream'),
                  () => {
                    const entry = refMenu.entry
                    setRefMenu(null)
                    setPendingRemoteDelete(entry)
                  },
                )
              : null}
            {refMenu.entry.kind === 'branch' &&
            !refMenu.entry.isHead &&
            upstreamTarget(refMenu.entry)
              ? action(
                  'delete-both',
                  'status',
                  t('workbench.refMenu.deleteBoth'),
                  () => {
                    const entry = refMenu.entry
                    setRefMenu(null)
                    setPendingDeleteBoth(entry)
                  },
                )
              : null}
            {separator('copy')}
            {action('copy-branch-name', 'branch', t('workbench.refMenu.copyBranchName'), () => {
              const entry = refMenu.entry
              const name =
                entry.kind === 'remoteBranch'
                  ? remoteBranchName(entry) ?? entry.name
                  : entry.name
              setRefMenu(null)
              void copyText(name, t('workbench.notice.branchNameCopied', { name }))
            })}
            {action('copy-sha', 'patches', t('workbench.menu.copySha'), () => {
              const sha = refMenu.entry.targetOid
              setRefMenu(null)
              void copyText(sha, t('workbench.notice.shaCopied', { sha }))
            })}
            {action(
              'copy-branch-link',
              'remotes',
              t('workbench.refMenu.copyBranchLink'),
              () => {
                const entry = refMenu.entry
                const name =
                  entry.kind === 'remoteBranch'
                    ? remoteBranchName(entry) ?? entry.name
                    : entry.name
                const remote =
                  entry.kind === 'remoteBranch' ? entry.remote : pushTarget(entry).remote
                setRefMenu(null)
                copyLink('branch', name, remote)
              },
              {
                disabled: !linkWebUrl && !refs?.remoteUrls?.length,
                title: t('workbench.menu.recognizedRemoteTitle'),
              },
            )}
            {action(
              'copy-commit-link',
              'remotes',
              t('workbench.menu.copyCommitLink'),
              () => {
                const entry = refMenu.entry
                setRefMenu(null)
                copyLink('commit', entry.targetOid, entry.remote ?? null)
              },
              {
                disabled: !linkWebUrl && !refs?.remoteUrls?.length,
                title: t('workbench.menu.recognizedRemoteTitle'),
              },
            )}
            {separator('patch')}
            {action('patch-save', 'patches', t('workbench.menu.createPatch'), () => {
              const sha = refMenu.entry.targetOid
              setRefMenu(null)
              void exportPatch(sha, true)
            })}
            {action('patch-copy', 'patches', t('workbench.menu.copyPatch'), () => {
              const sha = refMenu.entry.targetOid
              setRefMenu(null)
              void exportPatch(sha, false)
            })}
            {separator('view')}
            {refMenu.entry.kind !== 'tag'
              ? action(
                  'pin',
                  'graph',
                  pins[repoId ?? ''] === refMenu.entry.fullName
                    ? t('workbench.refMenu.unpin')
                    : t('workbench.refMenu.pin'),
                  () => togglePin(refMenu.entry),
                )
              : null}
            {refMenu.entry.kind !== 'tag'
              ? submenu(
                  'solo',
                  'search',
                  t('workbench.refMenu.solo'),
                  <>
                    {action('solo-branch', 'search', t('workbench.refMenu.soloBranch', { branch: refMenu.entry.name }), () =>
                      soloOn(refMenu.entry),
                    )}
                    {action('solo-all', 'search', t('workbench.refMenu.showAll'), () => {
                      setAllRefs(true)
                      setRevision('')
                      setRefMenu(null)
                      persistVisibility({ hidden: [], filter: { allRefs: true, revision: '' } })
                      setActionNotice(t('workbench.notice.filterRemoved'))
                    })}
                  </>,
                )
              : null}
            {refMenu.entry.kind === 'tag' ? <>
              {action('tag-push', 'sync', t('workbench.repository.pushTag'), () => {
                const name = refMenu.entry.name
                setRefMenu(null)
                void runAction(t('workbench.repository.pushTag'), () => tagPush({ repoId, remote: refs?.remotes[0] ?? 'origin', name, confirmation: { acknowledged: true } }))
              })}
              {action('tag-delete', 'diff', t('workbench.repository.deleteTag'), () => {
                setPendingTagDelete(refMenu.entry); setRefMenu(null)
              })}
            </> : null}
            {separator('tags')}
            {action('tag', 'tags', t('workbench.menu.createTagHere'), () => {
              const sha = refMenu.entry.targetOid
              setRefMenu(null)
              setTagTarget({ sha, annotated: false })
            })}
            {action('tag-annotated', 'tags', t('workbench.menu.createAnnotatedTagHere'), () => {
              const sha = refMenu.entry.targetOid
              setRefMenu(null)
              setTagTarget({ sha, annotated: true })
            })}
            {refMenu.entry.kind === 'branch'
              ? action('mr', 'mrs', t('workbench.menu.openMergeRequest'), () => {
                  const name = refMenu.entry.name
                  setRefMenu(null)
                  if (!linkWebUrl) {
                    setActionError(t('workbench.error.mergeRequestUnavailable'))
                    return
                  }
                  void openExternalUrl(newReviewUrl(linkProvider ?? 'gitlab', linkWebUrl, name))
                })
              : null}
            {action('compare', 'diff', t('workbench.refMenu.compareHead'), () => {
              const name = refMenu.entry.name
              setRefMenu(null)
              startComparison(name, 'HEAD')
            })}
          </div>
        </ContextMenu>
      ) : null}

      <PublishBranchBar
        target={publishTarget}
        onCancel={() => setPublishTarget(null)}
        onConfirm={confirmPublish}
      />
      {hardResetTarget && hardResetTarget.repoId === repoId && hardResetTarget.branch === currentBranch && (
        <HardResetBar
          key={`${hardResetTarget.repoId}:${hardResetTarget.revision}`}
          {...hardResetTarget}
          onCancel={() => setHardResetTarget(null)}
          onConfirm={(preview) => {
            setHardResetTarget(null)
            void runAction(
              t('workbench.notice.branchReset', {
                branch: preview.branch,
                mode: t('workbench.hardReset.mode'),
                sha: preview.target.slice(0, 10),
              }),
              () => historyHardReset(hardResetTarget.repoId, hardResetTarget.revision, preview.token),
            )
          }}
        />
      )}
      <RemoteCheckoutBar
        request={remoteCheckout}
        busy={checkoutBusy}
        onCancel={() => setRemoteCheckout(null)}
        onSwitch={() => void finishRemoteCheckout('switch')}
        onMove={() => void finishRemoteCheckout('move')}
        onCreate={(name) => void finishRemoteCheckout('create', name)}
      />
      <MergeRemoteBar
        request={mergeRemoteRequest}
        busy={integrationBusy}
        onCancel={() => setMergeRemoteRequest(null)}
        onConfirm={(name) => void confirmMergeRemote(name)}
      />
      <ConfirmBar
        open={rangeRequest !== null}
        title={t('workbench.range.action')}
        consequence={t('workbench.range.summary', {
          count: rangeRequest?.selected.length ?? 0,
          head: rangeRequest?.head.slice(0, 10) ?? '',
          base: rangeRequest?.base.slice(0, 10) ?? '',
        })}
        confirmLabel={t('workbench.range.action')}
        confirmDisabled={!rangeTarget || rebaseBlocked}
        onCancel={() => setRangeRequest(null)}
        onConfirm={() => {
          if (!rangeRequest || !rangeTarget) return
          const { selected, base, head, branch } = rangeRequest
          setRangeRequest(null)
          setActionError(null)
          void historyRebaseRange({
            repoId, selected, base, head, branch,
            otherRef: rangeTarget.fullName, otherSha: rangeTarget.targetOid,
          }).then(({ data }) => {
            setPicked([])
            onMutated()
            if (data.conflicted) openHistoryTool('conflicts')
            else setActionNotice(t('ops.rebase.notice.done'))
          }).catch((cause) => setActionError(presentError(cause)))
        }}
      >
        <label>
          {t('workbench.range.target')}
          <select value={rangeRequest?.target ?? ''} onChange={(event) => {
            const target = event.target.value
            setRangeRequest((current) => current ? { ...current, target } : current)
          }}>
            {historyTargets.map((entry) => <option key={entry.fullName} value={entry.fullName}>
              {entry.name} · {entry.targetOid.slice(0, 10)}
            </option>)}
          </select>
        </label>
      </ConfirmBar>
      <ConfirmBar
        open={stashName !== null}
        title={t('workbench.stashName.title')}
        consequence={t('workbench.stashName.hint')}
        confirmLabel={t('common.save')}
        onCancel={() => setStashName(null)}
        onConfirm={() => {
          if (!stashName) return
          void runAction(t('workbench.stashName.saved'), () =>
            stashRename(repoId, stashName.sha, stashName.value))
          setStashName(null)
        }}
      >
        <label>
          {t('workbench.stashName.label')}
          <input data-autofocus value={stashName?.value ?? ''} maxLength={160}
            onChange={(event) => {
              const value = event.target.value
              setStashName((current) => current ? { ...current, value } : current)
            }} />
        </label>
      </ConfirmBar>
      <ConfirmBar
        open={stashFile !== null}
        title={t('workbench.stashFile.restore', { path: stashFile?.path ?? '' })}
        consequence={t(stashFile?.collision ? 'workbench.stashFile.collision' : 'workbench.stashFile.hint')}
        confirmLabel={t('workbench.stashFile.action')}
        confirmDisabled={Boolean(stashFile?.collision)}
        onCancel={() => setStashFile(null)}
        onConfirm={() => {
          if (!stashFile || stashFile.collision) return
          void runAction(t('workbench.stashFile.restored', { path: stashFile.path }), () =>
            stashRestoreFile(repoId, stashFile.sha, stashFile.path, stashFile.fingerprint))
          setStashFile(null)
        }}
      />
      <ConfirmBar
        open={pendingStashDrop !== null}
        title={t('workbench.stashDrop.title', { selector: pendingStashDrop?.selector ?? '' })}
        consequence={t('workbench.stashDrop.consequence', {
          selector: pendingStashDrop?.selector ?? '',
          sha: pendingStashDrop?.sha.slice(0, 12) ?? '',
        })}
        irreversible
        confirmLabel={t('common.delete')}
        onCancel={() => setPendingStashDrop(null)}
        onConfirm={() => {
          const target = pendingStashDrop
          setPendingStashDrop(null)
          if (!repoId || !target) return
          void runAction(
            t('workbench.notice.stashDropped', {
              selector: target.selector,
              sha: target.sha.slice(0, 12),
            }),
            () => stashDrop(repoId, target.selector, { acknowledged: true }),
          )
        }}
      />
      <ConfirmBar open={pendingTagDelete !== null}
        title={t('workbench.repository.deleteTag')}
        consequence={pendingTagDelete?.name ?? ''} irreversible
        confirmLabel={t('common.delete')} onCancel={() => setPendingTagDelete(null)}
        onConfirm={() => {
          const entry = pendingTagDelete; setPendingTagDelete(null)
          if (entry) void runAction(t('workbench.repository.deleteTag'), () => tagDelete({ repoId, name: entry.name, confirmation: { acknowledged: true } }))
        }} />
      <ConfirmBar
        open={pendingRemoteForget !== null}
        title={t('ops.refs.deleteRemoteTitle')}
        consequence={t('ops.refs.deleteRemoteConsequence', { name: pendingRemoteForget?.name ?? '' })}
        irreversible
        confirmLabel={t('common.delete')}
        onCancel={() => setPendingRemoteForget(null)}
        onConfirm={() => {
          const target = pendingRemoteForget
          setPendingRemoteForget(null)
          if (target) {
            void runAction(t('ops.refs.notice.remoteDeleted'), () =>
              remoteRemove({ repoId: target.repoId, name: target.name, confirmation: { acknowledged: true } }),
            )
          }
        }}
      />
      <ConfirmBar
        open={pendingDelete !== null}
        title={t('workbench.deleteLocal.title', { name: pendingDelete?.name ?? '' })}
        consequence={t('workbench.deleteLocal.consequence')}
        confirmTwice
        confirmLabel={t('common.delete')}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const entry = pendingDelete
          setPendingDelete(null)
          if (repoId && entry) {
            void runAction(t('workbench.notice.branchDeleted', { name: entry.name }), () =>
              branchDelete({
                repoId,
                name: entry.name,
                confirmation: { acknowledged: true },
              }),
            )
          }
        }}
      />
      <ConfirmBar
        open={pendingRemoteDelete !== null}
        title={t('workbench.deleteRemote.title', { label: remoteDeleteLabel })}
        consequence={t('workbench.deleteRemote.consequence')}
        irreversible
        confirmLabel={t('workbench.deleteRemote.confirm')}
        onCancel={() => setPendingRemoteDelete(null)}
        onConfirm={() => {
          const target = remoteDeleteTarget
          setPendingRemoteDelete(null)
          if (repoId && target) {
            const { remote, branch } = target
            void runAction(t('workbench.notice.remoteBranchDeleted', { remote, branch }), () =>
              branchDeleteRemote({
                repoId,
                remote,
                branch,
                confirmation: { acknowledged: true },
              }),
            )
          }
        }}
      />
      <ConfirmBar
        open={pendingDeleteBoth !== null}
        title={t('workbench.deleteBoth.title', { name: pendingDeleteBoth?.name ?? '' })}
        consequence={t('workbench.deleteBoth.consequence')}
        irreversible
        confirmLabel={t('workbench.deleteBoth.confirm')}
        onCancel={() => setPendingDeleteBoth(null)}
        onConfirm={() => {
          const entry = pendingDeleteBoth
          setPendingDeleteBoth(null)
          const target = entry ? upstreamTarget(entry) : null
          if (!repoId || !entry || !target) return
          void runAction(
            t('workbench.notice.bothDeleted', {
              name: entry.name,
              remote: target.remote,
              branch: target.branch,
            }),
            async () => {
              await branchDelete({
                repoId,
                name: entry.name,
                confirmation: { acknowledged: true },
              })
              await branchDeleteRemote({
                repoId,
                remote: target.remote,
                branch: target.branch,
                confirmation: { acknowledged: true },
              })
            },
          )
        }}
      />
      {terminalDock && view !== 'terminal' && repoId ? (
        <div className={styles.terminalDock} style={{ height: terminalHeight }}>
          <div
            className={styles.terminalDockGrip}
            role="separator"
            aria-orientation="horizontal"
            aria-label={t('terminal.resize')}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              event.preventDefault()
              const startY = event.clientY
              const startHeight = terminalHeight
              const move = (moveEvent: PointerEvent) => {
                const next = Math.min(window.innerHeight * 0.7, Math.max(140, startHeight + startY - moveEvent.clientY))
                setTerminalHeight(next)
              }
              const stop = () => {
                window.removeEventListener('pointermove', move)
                window.removeEventListener('pointerup', stop)
              }
              window.addEventListener('pointermove', move)
              window.addEventListener('pointerup', stop)
            }}
          />
          <TerminalPanel repoId={repoId} onClose={onTerminalDockClose} />
        </div>
      ) : null}
    </div>
  )
}
