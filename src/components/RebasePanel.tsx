import { useEffect, useId, useRef, useState } from 'react'
import { formatNumber, useI18n, type MessageKey } from '../i18n'
import { rebaseCandidates, rebaseInteractive, refsGet } from '../ipc/commands'
import { errorMessage } from '../ipc/client'
import type {
  CommitSummary,
  RebaseAction,
  RebaseStep,
  RefEntry,
  RepoState,
} from '../types/git'
import { ConfirmBar } from './ConfirmBar'
import p2 from './p2.module.css'

type Props = {
  repoId: string
  generation: number
  state: RepoState
  onMutated: () => void
  initialUpstream?: string
  selectedCommits?: CommitSummary[]
  currentHeadSha?: string
  onCompleted?: () => void
  onDirtyChange?: (dirty: boolean) => void
  onNavigateConflicts: () => void
  /** Opens the amend dialog on the commit stopped by `edit`. */
  onAmendHead?: (sha: string) => void
}

const ACTIONS: { value: RebaseAction; labelKey: MessageKey }[] = [
  { value: 'pick', labelKey: 'ops.rebase.action.pick' },
  { value: 'reword', labelKey: 'ops.rebase.action.reword' },
  { value: 'squash', labelKey: 'ops.rebase.action.squash' },
  { value: 'fixup', labelKey: 'ops.rebase.action.fixup' },
  { value: 'edit', labelKey: 'ops.rebase.action.edit' },
  { value: 'drop', labelKey: 'ops.rebase.action.drop' },
]

function defaultUpstream(branches: RefEntry[], state: RepoState): string {
  const head = state.head
  if (head?.kind === 'branch' && head.upstream) {
    return head.upstream
  }
  const candidate = branches.find(
    (branch) => branch.kind === 'branch' && !branch.isHead && branch.name !== 'main',
  )
  return candidate?.name ?? branches.find((branch) => !branch.isHead)?.name ?? ''
}

export function RebasePanel(props: Props) {
  return <RebaseWorkspace key={`${props.repoId}:${props.initialUpstream ?? ''}:${props.selectedCommits?.map(({ sha }) => sha).join(',') ?? ''}`} {...props} />
}

function RebaseWorkspace({
  repoId,
  generation,
  state,
  onMutated,
  onNavigateConflicts,
  initialUpstream,
  selectedCommits,
  currentHeadSha,
  onCompleted,
  onDirtyChange,
  onAmendHead,
}: Props) {
  const { t } = useI18n()
  const [branches, setBranches] = useState<RefEntry[]>([])
  const [upstream, setUpstream] = useState(initialUpstream ?? '')
  const [plan, setPlan] = useState<RebaseStep[]>(() => selectedCommits?.map(({ sha }) => ({ sha, action: 'pick' })) ?? [])
  const [commits, setCommits] = useState<CommitSummary[]>(() => selectedCommits ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [loadedPlan, setLoadedPlan] = useState<{ generation: number; upstream: string } | null>(null)
  const request = useRef(0)
  const pending = useRef(false)
  const mutating = useRef(false)
  const mounted = useRef(true)
  const basesId = useId()
  const blocked = Boolean(state.operation) || state.conflicts.files.length > 0
  const dirtyWorktree = state.worktree.staged > 0 || state.worktree.unstaged > 0
  const validPlan = selectedCommits
    ? Boolean(currentHeadSha && currentHeadSha === initialUpstream)
    : loadedPlan?.generation === generation && loadedPlan.upstream === upstream.trim()
  const emptySelection = selectedCommits && plan.every(({ action }) => action === 'drop')

  useEffect(() => {
    onDirtyChange?.(plan.length > 0)
  }, [plan.length, onDirtyChange])

  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      request.current += 1
    }
  }, [])

  useEffect(() => {
    if (selectedCommits) return
    request.current += 1
    if (!mutating.current) {
      pending.current = false
      setBusy(false)
    }
    setPlan([])
    setCommits([])
    setLoadedPlan(null)
    setConfirmOpen(false)
    return () => {
      request.current += 1
    }
  }, [generation, upstream, blocked, selectedCommits])

  useEffect(() => {
    if (selectedCommits) return
    let cancelled = false
    void refsGet(repoId)
      .then((result) => {
        if (cancelled) {
          return
        }
        const items = result.data.entries.filter((entry) => entry.kind === 'branch')
        setBranches(items)
        setUpstream((current) => current || defaultUpstream(items, state))
      })
      .catch((cause) => {
        if (!cancelled) setError(errorMessage(cause))
      })
    return () => {
      cancelled = true
    }
  }, [repoId, generation, state, selectedCommits])

  const loadPlan = async () => {
    if (pending.current) return
    if (blocked) {
      setError(t('ops.rebase.error.operationActive'))
      return
    }
    if (!upstream.trim()) {
      setError(t('ops.rebase.error.noBase'))
      return
    }
    const token = ++request.current
    pending.current = true
    setPlan([])
    setCommits([])
    setLoadedPlan(null)
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await rebaseCandidates(repoId, upstream.trim())
      if (token !== request.current) return
      setLoadedPlan({ generation, upstream: upstream.trim() })
      setCommits(result.candidates)
      setPlan(
        result.candidates.map((commit) => ({
          sha: commit.sha,
          action: 'pick',
        })),
      )
      if (result.candidates.length === 0) {
        setNotice(t('ops.rebase.notice.noCommits'))
      }
    } catch (cause) {
      if (token !== request.current) return
      setError(errorMessage(cause))
      setPlan([])
    } finally {
      if (token === request.current) {
        pending.current = false
        setBusy(false)
      }
    }
  }

  const update = (index: number, patch: Partial<RebaseStep>) => {
    if (busy || blocked || !validPlan) return
    setPlan((current) =>
      current.map((step, position) =>
        position === index ? { ...step, ...patch } : step,
      ),
    )
  }

  const move = (index: number, delta: number) => {
    if (busy || blocked || !validPlan) return
    setPlan((current) => {
      const target = index + delta
      if (target < 0 || target >= current.length) {
        return current
      }
      const next = [...current]
      const [item] = next.splice(index, 1)
      if (item) {
        next.splice(target, 0, item)
      }
      return next
    })
  }

  const reorder = (from: number, to: number) => {
    if (busy || blocked || !validPlan) return
    if (from === to) return
    setPlan((current) => {
      const next = [...current]
      const [item] = next.splice(from, 1)
      if (item) next.splice(to, 0, item)
      return next
    })
  }

  const start = async () => {
    if (pending.current) return
    if (blocked || dirtyWorktree || !validPlan || plan.length === 0) {
      setError(t(blocked
        ? 'ops.rebase.error.operationActive'
        : dirtyWorktree
          ? 'ops.rebase.error.dirtyWorktree'
          : 'ops.rebase.error.stalePlan'))
      return
    }
    mutating.current = true
    pending.current = true
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await rebaseInteractive({
        repoId,
        upstream: upstream.trim(),
        steps: plan,
        selected: selectedCommits?.map(({ sha }) => sha),
      })
      if (!mounted.current) return
      setPlan([])
      setCommits([])
      setLoadedPlan(null)
      onMutated()
      if (result.data.state.operation) {
        setNotice(t(result.data.conflicted
          ? 'ops.rebase.notice.paused'
          : 'ops.rebase.notice.editPaused'))
        onNavigateConflicts()
      } else {
        setNotice(t(selectedCommits ? 'workbench.notice.cherryPickDone' : 'ops.rebase.notice.done'))
        onCompleted?.()
      }
    } catch (cause) {
      if (!mounted.current) return
      setError(errorMessage(cause))
    } finally {
      mutating.current = false
      pending.current = false
      if (mounted.current) setBusy(false)
    }
  }

  const active = state.operation?.kind === 'rebase'
  /** Commit stopped by `edit`: amendable, unless a conflict is unresolved. */
  const amendableSha =
    active && state.conflicts.files.length === 0 && state.head?.kind === 'detached'
      ? state.head.sha
      : null
  const head =
    state.head?.kind === 'branch' ? state.head.name : t('ops.rebase.detachedHead')
  const summary = ACTIONS.filter(({ value }) => !selectedCommits || value !== 'edit').map((action) => ({
    label: t(action.labelKey).toLowerCase(),
    count: plan.filter((step) => step.action === action.value).length,
  })).filter((entry) => entry.count > 0)

  return (
    <div className={p2.screen}>
      <div className={p2.toolbar}>
        {selectedCommits ? <span>{t('ops.rebase.cherryPickTarget', { head })}</span> : <>
        <label className={`${p2.fieldInline} ${p2.grow}`}>
          <span className={p2.toolbarLabel}>{t('ops.rebase.baseLabel')}</span>
          <input
            value={upstream}
            disabled={busy || blocked}
            onChange={(event) => setUpstream(event.target.value)}
            placeholder={t('ops.rebase.basePlaceholder')}
            aria-label={t('ops.rebase.baseLabel')}
            list={basesId}
            spellCheck={false}
          />
        </label>
        <datalist id={basesId}>
          {branches.map((branch) => (
            <option key={branch.fullName} value={branch.name} />
          ))}
        </datalist>
        <button
          type="button"
          className={p2.secondary}
          disabled={busy || blocked || !upstream.trim()}
          onClick={() => void loadPlan()}
        >
          {t('ops.rebase.loadPlan')}
        </button>
        <span className={p2.spacer} />
        <span className={p2.chip}>
          {head} → {upstream || t('ops.rebase.baseFallback')}
        </span>
        </>}
      </div>

      {!selectedCommits ? <div className={p2.banner}>{t('ops.rebase.historyWarning')}</div> : null}
      {active ? (
        <div className={`${p2.banner} ${p2.bannerInfo}`}>
          <span>{t('ops.rebase.inProgress')}</span>
          {onAmendHead && amendableSha ? (
            <button
              type="button"
              className={p2.ghost}
              onClick={() => onAmendHead(amendableSha)}
            >
              {t('ops.rebase.amendHead')}
            </button>
          ) : null}
          <button type="button" className={p2.ghost} onClick={onNavigateConflicts}>
            {t('ops.rebase.openConflicts')}
          </button>
        </div>
      ) : null}
      {blocked && !active ? (
        <div className={p2.banner}>{t('ops.rebase.error.operationActive')}</div>
      ) : dirtyWorktree && !blocked ? (
        <div className={p2.banner}>{t('ops.rebase.error.dirtyWorktree')}</div>
      ) : null}
      {error ? (
        <p className={p2.alert} role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <div className={p2.listHeader} role="status">
          <span className={p2.meta}>{notice}</span>
        </div>
      ) : null}

      <div className={p2.screenBody}>
        <div className={p2.screenMain} data-fill={plan.length > 0 ? 'true' : undefined}>
          {plan.length > 0 ? (
            <>
              <div className={p2.listHeader}>
                <span className={p2.label}>{t('ops.rebase.reorderTitle')}</span>
                <span className={`${p2.count} ${p2.tabnum}`}>
                  {formatNumber(plan.length)}
                </span>
                <span className={p2.spacer} />
                <span className={p2.count}>{t('ops.rebase.dragHint')}</span>
              </div>
              <div className={p2.scroller}>
                <ol className={p2.planList}>
                  {plan.map((step, index) => {
                    const commit = commits.find((entry) => entry.sha === step.sha)
                    const rowState = dragIndex === index
                      ? p2.dragging
                      : overIndex === index && dragIndex !== index
                        ? p2.dropTarget
                        : ''
                    return (
                      <li
                        key={step.sha}
                        className={[p2.planRow, rowState].filter(Boolean).join(' ')}
                        draggable={!busy && !blocked && validPlan}
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = 'move'
                          event.dataTransfer.setData('text/plain', String(index))
                          setDragIndex(index)
                        }}
                        onDragEnd={() => {
                          setDragIndex(null)
                          setOverIndex(null)
                        }}
                        onDragOver={(event) => {
                          event.preventDefault()
                          event.dataTransfer.dropEffect = 'move'
                          if (dragIndex !== null) setOverIndex(index)
                        }}
                        onDrop={(event) => {
                          event.preventDefault()
                          if (dragIndex !== null) reorder(dragIndex, index)
                          setDragIndex(null)
                          setOverIndex(null)
                        }}
                      >
                        <span className={p2.mono} aria-hidden="true" title={t('ops.rebase.dragHandle')}>
                          ⠿
                        </span>
                        <select
                          value={step.action}
                          disabled={busy || blocked || !validPlan}
                          aria-label={t('ops.rebase.commitActionAria', {
                            sha: step.sha.slice(0, 8),
                          })}
                          onChange={(event) =>
                            update(index, { action: event.target.value as RebaseAction })
                          }
                        >
                          {ACTIONS.filter(({ value }) => !selectedCommits || value !== 'edit').map((action) => (
                            <option key={action.value} value={action.value}>
                              {t(action.labelKey)}
                            </option>
                          ))}
                        </select>
                        <span className={`${p2.mono} ${p2.count}`}>
                          {step.sha.slice(0, 8)}
                        </span>
                        {step.action === 'reword' ? (
                          <input
                            value={step.message ?? ''}
                            disabled={busy || blocked || !validPlan}
                            placeholder={t('ops.rebase.newMessagePlaceholder')}
                            aria-label={t('ops.rebase.rewordAria', {
                              sha: step.sha.slice(0, 8),
                            })}
                            onChange={(event) =>
                              update(index, { message: event.target.value })
                            }
                          />
                        ) : step.action === 'squash' ? (
                          <input
                            value={step.message ?? ''}
                            disabled={busy || blocked || !validPlan}
                            placeholder={t('ops.rebase.squashPlaceholder')}
                            aria-label={t('ops.rebase.squashAria', {
                              sha: step.sha.slice(0, 8),
                            })}
                            onChange={(event) =>
                              update(index, { message: event.target.value })
                            }
                          />
                        ) : (
                          <span className={p2.planMessage} title={commit?.subject}>
                            {commit?.subject ?? ''}
                          </span>
                        )}
                        <span className={p2.entryActions}>
                          <button
                            type="button"
                            className={p2.ghost}
                            aria-label={t('ops.rebase.moveUp')}
                            disabled={index === 0 || busy}
                            onClick={() => move(index, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className={p2.ghost}
                            aria-label={t('ops.rebase.moveDown')}
                            disabled={index === plan.length - 1 || busy}
                            onClick={() => move(index, 1)}
                          >
                            ↓
                          </button>
                        </span>
                      </li>
                    )
                  })}
                </ol>
              </div>
              <div className={p2.footerBar}>
                <span className={p2.count}>
                  {summary
                    .map(
                      (entry) => `${formatNumber(entry.count)} ${entry.label}`,
                    )
                    .join(' · ')}
                </span>
                <span className={p2.spacer} />
                <button
                  type="button"
                  className={p2.ghost}
                  disabled={busy}
                  onClick={() => setPlan(selectedCommits?.map(({ sha }) => ({ sha, action: 'pick' })) ?? [])}
                >
                  {t('ops.rebase.resetPlan')}
                </button>
                <button
                  type="button"
                  className={p2.primary}
                  disabled={busy || plan.length === 0 || blocked || dirtyWorktree || !validPlan || emptySelection}
                  onClick={() => setConfirmOpen(true)}
                >
                  {t(selectedCommits ? 'ops.rebase.cherryPickStart' : 'ops.rebase.start')}
                </button>
              </div>
            </>
          ) : (
            <div className={p2.empty}>
              <h2>{t('ops.rebase.reorderTitle')}</h2>
              <p>{t('ops.rebase.emptyBody')}</p>
            </div>
          )}
        </div>
      </div>

      <ConfirmBar
        open={confirmOpen && validPlan && !blocked && !dirtyWorktree}
        title={t(selectedCommits ? 'ops.rebase.cherryPickStart' : 'ops.rebase.confirmTitle')}
        consequence={t(selectedCommits ? 'ops.rebase.cherryPickConsequence' : 'ops.rebase.consequence', {
          count: formatNumber(plan.length),
          head,
          upstream,
        })}
        irreversible={!selectedCommits}
        confirmLabel={t(selectedCommits ? 'ops.rebase.cherryPickStart' : 'ops.rebase.start')}
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false)
          void start()
        }}
      />
    </div>
  )
}
