import { useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import type { RepoView, StashEntry, UndoEntry } from '../types/git'
import { errorMessage, presentError } from '../ipc/client'
import { branchCheckout, refsGet, stashCreate, stashList, stashPop, syncFetchAll, syncPull, syncPush } from '../ipc/commands'
import { repositoryRemotes, splitTrackingUpstream } from '../lib/upstreamChoices'
import { checkoutStashMessage } from '../lib/checkoutStash'
import { PULL_STRATEGIES, savePullStrategy, usePullStrategy } from '../lib/pullStrategy'
import { pullNotice } from '../lib/syncNotice'
import { undoButtonLabel } from '../lib/undoLabel'
import { isPushRejection, type PushRejection } from '../lib/pushRejection'
import { useI18n, type I18n } from '../i18n'
import type { ViewId } from '../data/navigation'
import { ActionMenu } from './ActionMenu'
import { PipelineStatus } from './PipelineStatus'
import { useCheckoutConfirm, usePushConfirm, useStashPopConfirm } from './OperationConfirm'
import { PublishBranchBar, type PublishChoice, type PublishTarget } from './PublishBranchBar'
import { ToolbarIcon } from './ToolbarIcon'
import { useToastChannel, type ToastNotice } from './ui/Toasts'
import styles from './RepoBar.module.css'

type Props = {
  repo: RepoView | null
  repos: RepoView[]
  busy: boolean
  onActivate: (repoId: string) => void
  onOpenDialog: () => void
  onRefresh: () => void
  onNavigate: (view: ViewId) => void
  onNewBranch: () => void
  onError: (message: string | ToastNotice | null) => void
  /** A push Git refused: the dialog decides between pull and force. */
  onPushRejected: (rejection: PushRejection) => void
  undo: UndoEntry | null
  redo: UndoEntry | null
  onUndo: () => Promise<unknown>
  onRedo: () => Promise<unknown>
  /** Opens the integrated terminal along the bottom of the current screen. */
  onDockTerminal: () => void
  terminalDocked: boolean
}

function branchLabel(repo: RepoView | null, t: I18n['t']) {
  const head = repo?.state.head
  if (head?.kind === 'branch') return head.name
  if (head?.kind === 'detached') return `HEAD · ${head.sha.slice(0, 8)}`
  return head?.kind === 'unborn' ? head.branch ?? t('shell.repoBar.newBranch') : t('shell.repoBar.noBranch')
}

export function RepoBar({ repo, repos, busy, onActivate, onOpenDialog, onRefresh, onNavigate, onNewBranch, onError, onPushRejected, undo, redo, onUndo, onRedo, onDockTerminal, terminalDocked }: Props) {
  const { t } = useI18n()
  const pullStrategy = usePullStrategy()
  const pullStrategyLabel = t(PULL_STRATEGIES.find(({ value }) => value === pullStrategy)!.labelKey)
  const confirmPush = usePushConfirm()
  const confirmCheckout = useCheckoutConfirm()
  const confirmStashPop = useStashPopConfirm()
  const [pending, setPending] = useState<string | null>(null)
  const setNotice = useToastChannel('repobar-notice', 'success')
  const [headRef, setHeadRef] = useState<{ repoId: string; generation: number; oid?: string }>()
  const [branches, setBranches] = useState<string[]>([])
  const [publish, setPublish] = useState<{ repoId: string; target: PublishTarget } | null>(null)
  const [latestStash, setLatestStash] = useState<StashEntry | null>(null)
  const repoId = repo?.repo.repoId ?? null
  const generation = repo?.generation ?? 0
  useEffect(() => {
    setLatestStash(null)
    setBranches([])
    setPublish(null)
  }, [repoId])
  useEffect(() => {
    let cancelled = false
    if (!repoId) return
    // Pop must not wait on refs: after a checkout the auto-stash is already
    // `stash@{0}`, and wiping the button until both queries finish made it
    // look dead.
    void stashList(repoId, generation)
      .then((entries) => {
        if (!cancelled) setLatestStash(entries[0] ?? null)
      })
      .catch(() => undefined)
    void refsGet(repoId, generation)
      .then((refs) => {
        if (cancelled) return
        setHeadRef({ repoId, generation, oid: refs.data.head?.oid })
        setBranches(refs.data.entries.filter((entry) => entry.kind === 'branch').map((entry) => entry.name))
      })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [repoId, generation])
  const head = repo?.state.head
  const upstream = head?.kind === 'branch' ? head.upstream : undefined
  const { remote, branch: remoteBranch } = splitTrackingUpstream(upstream) ?? { remote: 'origin', branch: '' }
  const changes = repo?.state.worktree
  const stashBlocked = !changes || !(changes.staged || changes.unstaged || changes.untracked) || head?.kind === 'unborn' || Boolean(repo?.state.operation) || Boolean(repo?.state.conflicts.files.length)
  const disabled = !repoId || busy || pending !== null
  // A blocked undo/redo stays visible but disabled, with the reason as tooltip.
  const undoBlocked = undo?.blocked ? errorMessage(undo.blocked) : null
  const redoBlocked = redo?.blocked ? errorMessage(redo.blocked) : null
  const run = async <T,>(label: string, action: () => Promise<T>, describe?: (result: T) => string | null, pushTarget?: PushRejection) => {
    if (!repoId) return
    setPending(label); setNotice(null)
    try {
      const result = await action()
      // `null` means the caller reports the outcome itself (undo, redo).
      const text = describe ? describe(result) : t('shell.repoBar.actionDone', { action: label })
      if (text) setNotice(text)
      onRefresh()
    }
    catch (cause) {
      // A refused push is a decision, not an error: the recovery bar owns
      // the fetch, the pull and the confirmed force push.
      if (pushTarget && isPushRejection(cause)) onPushRejected(pushTarget)
      else onError(presentError(cause))
    }
    finally { setPending(null) }
  }
  const popLatest = () => {
    if (!repoId || !latestStash || disabled) return
    const { selector, sha } = latestStash
    // Lock the toolbar before the preview: two clicks would both target
    // `stash@{0}`, and the second would pop the next entry.
    setPending('Pop')
    void confirmStashPop(repoId, selector)
      .then(async (confirmed) => {
        if (!confirmed) {
          setPending(null)
          return
        }
        const entries = await stashList(repoId).catch(() => [])
        const current = entries.find((entry) => entry.sha === sha)
        if (!current) {
          setPending(null)
          onError(t('shell.repoBar.noStash'))
          return
        }
        await run('Pop', () => stashPop(repoId, current.selector))
      })
      .catch((cause) => {
        setPending(null)
        onError(presentError(cause))
      })
  }
  const publishBranch = async (choice: PublishChoice) => {
    if (!repoId || !publish || publish.repoId !== repoId) return
    const { target } = publish
    await run(
      'Push',
      () => syncPush({
        repoId,
        remote: choice.remote,
        branch: target.branch,
        setUpstream: choice.setUpstream,
      }),
      () => t('workbench.notice.branchPushed', { branch: target.branch, remote: choice.remote }),
      { repoId, remote: choice.remote, branch: target.branch },
    )
    setPublish((current) => current === publish ? null : current)
  }
  const sync = async (kind: 'pull' | 'push') => {
    if (!repoId || disabled) return
    if (kind === 'pull') {
      if (head?.kind !== 'branch' || !remoteBranch) {
        setNotice(null)
        onError(t(head?.kind === 'branch' ? 'shell.repoBar.pullNoUpstream' : 'shell.palette.unavailable.upstream'))
        return
      }
      onError(null)
      await run('Pull', () => syncPull({
        repoId, remote, branch: remoteBranch, strategy: pullStrategy, expectedLocalBranch: head.name,
      }), ({ data }) => pullNotice(data))
      return
    }
    onError(null)
    setPending('Push')
    try {
      if (head?.kind !== 'branch') {
        onError(t(head?.kind === 'unborn' ? 'shell.repoBar.pushUnborn' : 'shell.repoBar.pushDetached'))
      } else if (!remoteBranch) {
        setNotice(null)
        // A newly configured remote can have no remote-tracking refs yet.
        // Read the configuration at click time, including remotes just added.
        const remotes = repositoryRemotes((await refsGet(repoId)).data)
        const remote = remotes.includes('origin') ? 'origin' : remotes[0]
        if (remote) {
          setPublish({ repoId, target: { branch: head.name, remote, remotes, setUpstream: true } })
        } else {
          onError(t('shell.repoBar.pushNoRemote'))
        }
      } else {
        const source = head.name !== remoteBranch ? head.name : undefined
        if (await confirmPush({ repoId, remote, branch: remoteBranch, source })) {
          await run('Push', () => syncPush({ repoId, remote, branch: remoteBranch, source }),
            () => t('workbench.notice.branchPushed', { branch: remoteBranch, remote }),
            { repoId, remote, branch: remoteBranch, sourceBranch: source })
        }
      }
    } catch (cause) {
      onError(presentError(cause))
    } finally {
      setPending(null)
    }
  }
  return <div className={styles.root} role="region" aria-label={t('shell.repoBar.aria')} onFocusCapture={(event) => { if (event.target instanceof HTMLElement && !event.target.closest('[popover]')) event.target.scrollIntoView({ block:'nearest', inline:'nearest' }) }}>
    <div className={styles.identity}>
      <ActionMenu label={t('shell.repoBar.chooseRepo')} triggerClassName={styles.selector} triggerContent={<><span className={styles.caption}>{t('shell.repoBar.repoCaption')}</span><span className={styles.value}><span className={styles.contextName}>{repo?.repo.name ?? t('shell.topbar.openRepo')}</span><ToolbarIcon name="chevron" /></span></>}>
        {repos.map((entry) => <button key={entry.repo.repoId} type="button" onClick={() => onActivate(entry.repo.repoId)} aria-current={entry.repo.repoId === repoId ? 'true' : undefined}>{entry.repo.repoId === repoId ? '✓ ' : ''}{entry.repo.name}</button>)}
        <button type="button" onClick={onOpenDialog}>{t('shell.repoBar.openAnotherRepo')}</button>
      </ActionMenu>
      <span className={styles.contextSeparator} aria-hidden="true"><ToolbarIcon name="chevronRight" size={12} /></span>
      <ActionMenu label={t('shell.repoBar.chooseBranch')} triggerClassName={styles.selector} disabled={!repoId || busy || pending !== null} triggerContent={<><span className={styles.caption}>{t('shell.repoBar.branchCaption')}</span><span className={styles.value}><span className={styles.contextName}>{branchLabel(repo, t)}</span><ToolbarIcon name="chevron" /></span></>}>
        {branches.map((name) => <button key={name} type="button" disabled={name === branchLabel(repo, t) || Boolean(repo?.state.operation) || Boolean(repo?.state.conflicts.files.length)} aria-current={name === branchLabel(repo, t) ? 'true' : undefined} onClick={() => repoId && void confirmCheckout(repoId, {
          title: t('workbench.operationPreview.title.checkout', { target: name }),
          confirmLabel: t('workbench.operationPreview.action.checkout'),
          operation: { kind: 'checkout', name },
        }).then((confirmed) => { if (confirmed) void run('Checkout', () => branchCheckout({ repoId, name }), (result) => {
          const note = checkoutStashMessage(result.data)
          return note ? t(note) : t('shell.repoBar.actionDone', { action: 'Checkout' })
        }) })}>{name === branchLabel(repo, t) ? '✓ ' : ''}{name}</button>)}
        <button type="button" onClick={onNewBranch}>{t('shell.action.createBranchInGraph')}</button>
      </ActionMenu>
    </div>
    <div className={styles.gitActions} role="group" aria-label={t('shell.repoBar.gitActions')}>
      <button type="button" className={`${styles.action} ${styles.gitPrimary}`} disabled={disabled} title={t('shell.repoBar.fetchTitle')} onClick={() => repoId && void run('Fetch', () => syncFetchAll(repoId), (result) => {
        const failures = result.data.filter((entry) => entry.error).length
        if (failures === 0) return t('ops.sync.fetchAllDone', { count: result.data.length })
        return t('ops.sync.fetchAllPartial', { ok: result.data.length - failures, failed: failures })
      })}><ToolbarIcon name="fetch" /><span>Fetch</span></button>
      <div className={styles.pullSplit}>
        <button type="button" className={`${styles.action} ${styles.gitPrimary}`} disabled={disabled} title={t('shell.repoBar.pullTitle')} onClick={() => void sync('pull')}><ToolbarIcon name="pull" /><span>Pull</span></button>
        <ActionMenu
          label={t('ops.sync.toolbarPullStrategy', { strategy: pullStrategyLabel })}
          disabled={disabled}
          triggerClassName={`${styles.action} ${styles.pullOptions}`}
          menuClassName={styles.pullMenu}
          triggerContent={<ToolbarIcon name="chevron" />}
        >
          {PULL_STRATEGIES.map(({ value, labelKey }) => (
            <button key={value} type="button" aria-current={value === pullStrategy ? 'true' : undefined}
              onClick={() => void savePullStrategy(value).catch((cause) => onError(presentError(cause)))}>
              <span className={styles.pullChoice}>
                <span>{t(labelKey)}</span>
                <span className={styles.pullDetail}>{t(`ops.sync.strategyDetail.${value}`)}</span>
              </span>
              {value === pullStrategy ? <ToolbarIcon name="check" size={14} /> : null}
            </button>
          ))}
        </ActionMenu>
      </div>
      <button type="button" className={`${styles.action} ${styles.gitPrimary}`} disabled={disabled || publish?.repoId === repoId} aria-busy={pending === 'Push'} title={upstream ? t('shell.repoBar.pushTitle') : t('shell.repoBar.publishTitle')} onClick={() => void sync('push')}>
        {pending === 'Push' ? <LoaderCircle aria-hidden="true" className={styles.pushSpinner} /> : <ToolbarIcon name="push" />}<span>Push</span>
      </button>
      <button type="button" className={styles.action} disabled={!repoId || busy} onClick={onNewBranch} title={t('shell.repoBar.branchTitle')}><ToolbarIcon name="branch" /><span>{t('common.branch')}</span></button>
      <button type="button" className={styles.action} disabled={disabled || stashBlocked} onClick={() => repoId && void run('Stash', () => stashCreate({ repoId, includeUntracked: true }), () => t('commit.stash.createdNotice'))} title={t('shell.repoBar.stashTitle')}><ToolbarIcon name="stash" /><span>Stash</span></button>
      <button type="button" className={styles.action} disabled={disabled || !latestStash || Boolean(repo?.state.operation) || Boolean(repo?.state.conflicts.files.length)} title={latestStash ? t('shell.repoBar.popTitle', { message: latestStash.message }) : t('shell.repoBar.noStash')} onClick={popLatest}><ToolbarIcon name="pop" /><span>Pop</span></button>
      <span className={styles.divider} aria-hidden="true" />
      <button
        type="button"
        className={`${styles.action} ${styles.wideOnly}`}
        disabled={!repoId || busy || pending !== null || !undo || Boolean(undoBlocked)}
        title={undo ? [undoButtonLabel(undo, 'undo'), undoBlocked].filter(Boolean).join(' — ') : t('shell.undo.nothingToUndo')}
        aria-keyshortcuts="Meta+Z Control+Z"
        onClick={() => void run(t('shell.undo.pending'), onUndo, () => null)}
      >
        <ToolbarIcon name="undo" /><span>Undo</span>
      </button>
      <button
        type="button"
        className={`${styles.action} ${styles.wideOnly}`}
        disabled={!repoId || busy || pending !== null || !redo || Boolean(redoBlocked)}
        title={redo ? [undoButtonLabel(redo, 'redo'), redoBlocked].filter(Boolean).join(' — ') : t('shell.undo.nothingToRedo')}
        aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z"
        onClick={() => void run(t('shell.redo.pending'), onRedo, () => null)}
      >
        <ToolbarIcon name="redo" /><span>Redo</span>
      </button>
      <button type="button" className={`${styles.action} ${styles.wideOnly}`} disabled={!repoId} aria-pressed={terminalDocked} title={t('shell.repoBar.terminalTitle')} onClick={onDockTerminal}><ToolbarIcon name="terminal" /><span>Terminal</span></button>
    </div>
    <div className={styles.utilities}>
      <PipelineStatus
        key={repoId}
        repoId={repoId}
        generation={generation}
        head={head}
        headRef={headRef?.repoId === repoId && headRef.generation === generation ? headRef : undefined}
      />
      <span className={styles.notice} role="status">{pending ? `${pending}…` : null}</span>
      <ActionMenu label={t('shell.repoBar.otherActions')} triggerClassName={styles.action} triggerContent={<><ToolbarIcon name="actions" /><span>{t('common.actions')}</span></>}>
        <button type="button" disabled={!repoId || busy || pending !== null || !undo || Boolean(undoBlocked)} title={undoBlocked ?? undefined} onClick={() => void run(t('shell.undo.pending'), onUndo, () => null)}>
          {undo ? undoButtonLabel(undo, 'undo') : t('shell.undo.action', { action: t('shell.undo.none') })}
        </button>
        <button type="button" disabled={!repoId || busy || pending !== null || !redo || Boolean(redoBlocked)} title={redoBlocked ?? undefined} onClick={() => void run(t('shell.redo.pending'), onRedo, () => null)}>
          {redo ? undoButtonLabel(redo, 'redo') : t('shell.undo.redoAction', { action: t('shell.undo.none') })}
        </button>
        <button type="button" disabled={!repoId} aria-pressed={terminalDocked} onClick={onDockTerminal}>
          {t('shell.action.openTerminal')}
        </button>
        <button type="button" onClick={onRefresh} disabled={!repoId || busy} aria-label={t('shell.repoBar.refreshState')}>{t('shell.repoBar.refreshState')}</button>
        <button type="button" onClick={() => onNavigate('sync')} disabled={!repoId}>{t('shell.repoBar.syncOptions')}</button>
        <button type="button" onClick={() => onNavigate('tools')} disabled={!repoId}>{t('shell.action.externalTools')}</button>
        <button type="button" onClick={() => onNavigate('recovery')}>{t('shell.action.journalAndRecovery')}</button>
      </ActionMenu>
    </div>
    <PublishBranchBar
      target={publish && publish.repoId === repoId ? publish.target : null}
      onCancel={() => setPublish(null)}
      onConfirm={publishBranch}
    />
  </div>
}
