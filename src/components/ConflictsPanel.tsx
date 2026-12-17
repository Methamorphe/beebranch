import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  formatNumber,
  useI18n,
  type MessageKey,
  type TranslationParams,
} from '../i18n'
import {
  conflictGet,
  conflictSave,
  operationAbort,
  operationContinue,
  operationSkip,
} from '../ipc/commands'
import { errorMessage } from '../ipc/client'
import type { ConflictRegion, ConflictView, InProgressOperation, RepoState } from '../types/git'
import { ConfirmBar } from './ConfirmBar'
import { LineEditor } from './LineEditor'
import {
  assembleRegions,
  choiceKind,
  countMarkers,
  firstMarkerLine,
  pairConflictLines,
  presetChoice,
  regionSpans,
  sideNames,
  sortieWindow,
  type Choices,
  type ChoiceKind,
  type DiffToken,
  type RegionChoice,
} from './conflictResolution'
import { ConflictComparison } from './ConflictComparison'
import p2 from './p2.module.css'

type Props = {
  repoId: string
  generation: number
  state: RepoState
  onMutated: () => void
  onDirtyChange?: (dirty: boolean) => void
  inspector: HTMLDivElement | null
}

type Translate = (key: MessageKey, params?: TranslationParams) => string

function DiffText({ tokens }: { tokens: DiffToken[] }) {
  return (
    <code>
      {tokens.map((token, index) => token.changed
        ? <mark key={index}>{token.text}</mark>
        : <span key={index}>{token.text}</span>)}
    </code>
  )
}

function operationLabel(
  operation: InProgressOperation | undefined,
  t: Translate,
): string {
  if (!operation) {
    return t('ops.conflicts.noOperation')
  }
  if (operation.kind === 'rebase') {
    return t('ops.conflicts.rebaseOperation', { variant: operation.variant })
  }
  if (operation.kind === 'sequencer') {
    return operation.sequencer
  }
  return operation.kind
}

/** A draft is valid only for the same index stages and working file. */
function sameConflict(next: ConflictView, previous: ConflictView | null): boolean {
  return previous !== null && next.path === previous.path
    && next.binary === previous.binary && next.tooLarge === previous.tooLarge
    && next.eol === previous.eol
    && next.ours?.content === previous.ours?.content
    && next.theirs?.content === previous.theirs?.content
    && next.base?.content === previous.base?.content
    && next.working?.content === previous.working?.content
}

type Draft = {
  view: ConflictView
  content: string
  choices: Choices
  manual: boolean
  editing: boolean
  active: number
  allowMarkers: boolean
}

export function ConflictsPanel(props: Props) {
  return <ConflictWorkspace key={props.repoId} {...props} />
}

function ConflictWorkspace({ repoId, generation, state, onMutated, onDirtyChange, inspector }: Props) {
  const { t } = useI18n()
  const files = state.conflicts.files
  const [selected, setSelected] = useState<string | null>(files[0] ?? null)
  const [view, setView] = useState<ConflictView | null>(null)
  const [content, setContent] = useState('')
  const [dirty, setDirty] = useState(false)
  const dirtyRef = useRef(false)
  const [allowMarkers, setAllowMarkers] = useState(false)
  const [regionChoices, setRegionChoices] = useState<Choices>({})
  /** The result was typed by hand: a per-conflict choice would rewrite it. */
  const [manualEdit, setManualEdit] = useState(false)
  const [active, setActive] = useState(0)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const request = useRef(0)
  const pending = useRef(false)
  const mounted = useRef(true)
  const editorPath = useRef<string | null>(null)
  const drafts = useRef(new Map<string, Draft>())
  const [draftPaths, setDraftPaths] = useState<ReadonlySet<string>>(new Set())
  const [resolved, setResolved] = useState<ReadonlyMap<string, string>>(new Map())
  const [reviewPath, setReviewPath] = useState<string | null>(null)
  const [editorRevision, setEditorRevision] = useState(0)
  const [wrap, setWrap] = useState(false)
  const [showResult, setShowResult] = useState(false)
  const [showBase, setShowBase] = useState(false)
  const [undoChoice, setUndoChoice] = useState<Pick<Draft, 'content' | 'choices' | 'manual' | 'editing' | 'allowMarkers'> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [abortOpen, setAbortOpen] = useState(false)
  /** The draft was written against sides that a newer conflict has replaced. */
  const [stale, setStale] = useState(false)
  const viewRef = useRef<ConflictView | null>(null)
  const controllable = Boolean(state.operation && state.operation.kind !== 'bisect')
  const skippable = controllable && state.operation?.kind !== 'merge'
  const editable = Boolean(selected && files.includes(selected) && view?.path === selected
    && !busy && !loading && !stale && !view?.binary && !view?.tooLarge)
  const hasDrafts = dirty || stale || files.some((path) => draftPaths.has(path))

  useEffect(() => {
    viewRef.current = view
  }, [view])

  useEffect(() => {
    onDirtyChange?.(hasDrafts)
  }, [hasDrafts, onDirtyChange])

  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      request.current += 1
    }
  }, [])

  useEffect(() => {
    if (files.length === 0) {
      setSelected(null)
      return
    }
    if (!selected || !files.includes(selected)) {
      setSelected(files[0] ?? null)
    }
  }, [files, selected])

  useEffect(() => {
    const path = selected && files.includes(selected) ? selected : null
    if (!path) {
      editorPath.current = null
      dirtyRef.current = false
      setDirty(false)
      setStale(false)
      setLoading(false)
      return
    }

    const switching = editorPath.current !== path
    const draft = switching ? drafts.current.get(path) : undefined
    if (switching) {
      setEditorRevision((revision) => revision + 1)
      editorPath.current = path
      dirtyRef.current = Boolean(draft)
      setDirty(Boolean(draft))
      setStale(false)
      setContent(draft?.content ?? '')
      setView(draft?.view ?? null)
      setRegionChoices(draft?.choices ?? {})
      setManualEdit(draft?.manual ?? false)
      setActive(draft?.active ?? 0)
      setEditing(draft?.editing ?? false)
      setShowResult(false)
      setAllowMarkers(draft?.allowMarkers ?? false)
      setUndoChoice(null)
    }
    const token = ++request.current
    setLoading(true)
    setError(null)
    void conflictGet(repoId, path)
      .then((next) => {
        if (token !== request.current || !mounted.current) return
        if (!dirtyRef.current) {
          setView(next)
          setContent(next.working?.content ?? '')
          return
        }
        // Never save decisions against a changed index stage or working file.
        const matches = sameConflict(next, draft?.view ?? viewRef.current)
        setStale(!matches)
        if (matches) setView(next)
      })
      .catch((cause) => {
        if (token !== request.current || !mounted.current) return
        setError(errorMessage(cause))
        if (dirtyRef.current) setStale(true)
        else setView(null)
      })
      .finally(() => {
        if (token === request.current && mounted.current) setLoading(false)
      })
    return () => { request.current += 1 }
  }, [selected, files, generation, repoId])

  const index = selected ? files.indexOf(selected) : -1
  const selectFile = (path: string) => {
    if (pending.current) return
    setReviewPath(null)
    if (path === selected) return
    request.current += 1
    if (view?.path === selected && dirty) {
      drafts.current.set(view.path, {
        view, content, choices: regionChoices, manual: manualEdit, editing, active, allowMarkers,
      })
      setDraftPaths(new Set(drafts.current.keys()))
    }
    setSelected(path)
    setNotice(null)
  }

  const move = (delta: number) => {
    const next = files[(index + delta + files.length) % files.length]
    if (next) selectFile(next)
  }

  const markDirty = () => {
    dirtyRef.current = true
    setDirty(true)
  }

  const regions = view?.regions ?? []
  const working = view?.working?.content ?? ''
  const names = sideNames(view, state.head, state.operation)
  const oursName = names.ours
    ?? t(names.source === 'rebase' ? 'ops.conflicts.name.onto' : 'ops.conflicts.name.current')
  const theirsName = names.source === 'stash'
    ? t('ops.conflicts.name.stash')
    : names.theirs ?? t('ops.conflicts.name.incoming')
  const decided = regions.filter((region) => regionChoices[region.index]).length
  const markersLeft = countMarkers(content)
  const pendingRegions = manualEdit ? 0 : regions.length - decided

  const choose = (region: ConflictRegion, next: RegionChoice) => {
    if (!editable) return
    if (manualEdit && !window.confirm(t('ops.conflicts.manualOverwrite'))) return
    setUndoChoice({ content, choices: regionChoices, manual: manualEdit, editing, allowMarkers })
    const choices = { ...regionChoices, [region.index]: next }
    setRegionChoices(choices)
    setContent(assembleRegions(working, regions, choices))
    setManualEdit(false)
    setEditing(false)
    setAllowMarkers(false)
    setActive(region.index)
    markDirty()
  }

  const takeWholeFile = (side: 'ours' | 'theirs') => {
    if (!view || !editable || (dirty && !window.confirm(t('ops.conflicts.discardConfirm')))) return
    const version = side === 'ours' ? view.ours : view.theirs
    if (!version) return
    setUndoChoice({ content, choices: regionChoices, manual: manualEdit, editing, allowMarkers })
    setContent(version.content ?? '')
    setManualEdit(true)
    setEditing(true)
    setAllowMarkers(false)
    markDirty()
  }

  const startOver = () => {
    if (!editable) return
    if (dirty && !window.confirm(t('ops.conflicts.discardConfirm'))) return
    setRegionChoices({})
    setUndoChoice(null)
    setManualEdit(false)
    setAllowMarkers(false)
    setContent(working)
    setEditing(false)
    if (selected && drafts.current.delete(selected)) {
      setDraftPaths(new Set(drafts.current.keys()))
    }
    dirtyRef.current = false
    setDirty(false)
  }

  const moveToNextPending = () => {
    const target = regions.find((region) => region.index > active && !regionChoices[region.index])
      ?? regions.find((region) => !regionChoices[region.index])
    if (target) setActive(target.index)
  }

  const reload = async () => {
    if (!selected || pending.current) return
    pending.current = true
    request.current += 1
    setLoading(false)
    setBusy(true)
    setError(null)
    try {
      const next = await conflictGet(repoId, selected)
      if (!mounted.current) return
      setView(next)
      setContent(next.working?.content ?? '')
      setEditorRevision((revision) => revision + 1)
      if (drafts.current.delete(selected)) setDraftPaths(new Set(drafts.current.keys()))
      setRegionChoices({})
      setUndoChoice(null)
      setManualEdit(false)
      setActive(0)
      setEditing(false)
      setAllowMarkers(false)
      dirtyRef.current = false
      setDirty(false)
      setStale(false)
      setNotice(t('ops.conflicts.notice.reloaded', { path: selected }))
    } catch (cause) {
      if (mounted.current) setError(errorMessage(cause))
    } finally {
      pending.current = false
      if (mounted.current) setBusy(false)
    }
  }

  const canSave = editable && (markersLeft === 0 || allowMarkers)

  const save = async () => {
    if (!selected || !canSave || pending.current) {
      return
    }
    pending.current = true
    request.current += 1
    setLoading(false)
    const path = selected
    setBusy(true)
    setError(null)
    try {
      const { data: saved } = await conflictSave({
        repoId,
        path,
        content,
        allowMarkers,
        markResolved: true,
      })
      if (!mounted.current) return
      if (drafts.current.delete(path)) setDraftPaths(new Set(drafts.current.keys()))
      setResolved((current) => new Map(current).set(path, saved.working?.content ?? content))
      editorPath.current = null
      setView(null)
      dirtyRef.current = false
      setDirty(false)
      setNotice(t('ops.conflicts.notice.resolved', { path }))
      onMutated()
    } catch (cause) {
      if (!mounted.current) return
      setError(errorMessage(cause))
    } finally {
      pending.current = false
      if (mounted.current) setBusy(false)
    }
  }

  const operation = async (action: 'continue' | 'skip') => {
    if (pending.current || !controllable || (action === 'skip' ? !skippable : files.length > 0)) return
    if (hasDrafts && !window.confirm(t('ops.conflicts.discardConfirm'))) return
    pending.current = true
    request.current += 1
    setLoading(false)
    setBusy(true)
    setError(null)
    try {
      await (action === 'continue' ? operationContinue(repoId) : operationSkip(repoId))
      if (!mounted.current) return
      drafts.current.clear()
      setDraftPaths(new Set())
      editorPath.current = null
      setResolved(new Map())
      setReviewPath(null)
      dirtyRef.current = false
      setDirty(false)
      setStale(false)
      setNotice(
        action === 'continue'
          ? t('ops.conflicts.notice.continued')
          : t('ops.conflicts.notice.skipped'),
      )
      onMutated()
    } catch (cause) {
      if (!mounted.current) return
      setError(errorMessage(cause))
    } finally {
      pending.current = false
      if (mounted.current) setBusy(false)
    }
  }

  const activeRegion = regions.find((region) => region.index === active) ?? regions[0]
  const sortieLines = activeRegion
    ? sortieWindow(working, regions, regionChoices, activeRegion.index)
    : []
  // The editor opens on the conflict being worked on, not on line 1. Once the
  // text was typed by hand the block offsets no longer apply: use the first
  // marker still present instead.
  const editorFocus = (() => {
    const base = `${selected}|${editorRevision}|${activeRegion?.index ?? -1}|${editing ? 1 : 0}`
    if (activeRegion && !manualEdit) {
      const span = regionSpans(regions, regionChoices)[activeRegion.index]
      if (span) return { start: span.start, end: Math.max(span.start, span.end), key: base }
    }
    const marker = firstMarkerLine(content)
    return marker ? { start: marker, end: marker, key: base } : null
  })()
  const keepLabel = (kind: ChoiceKind | null, side: 'ours' | 'theirs') => {
    if (kind === 'both') return t('ops.conflicts.choice.included')
    if (kind === side) return t('ops.conflicts.choice.keptSide')
    return t('ops.conflicts.choice.keepSide')
  }
  const activeChoice = activeRegion ? regionChoices[activeRegion.index] : undefined
  const activeKind = activeChoice ? choiceKind(activeChoice) : null
  const outputLabel = manualEdit
    ? t('ops.conflicts.manualEdited')
    : activeKind === 'ours'
      ? oursName
      : activeKind === 'theirs'
        ? theirsName
        : activeKind === 'both'
          ? t('ops.conflicts.choice.bothShort')
          : activeKind === 'base'
            ? t('ops.conflicts.choice.origin')
            : activeKind === 'custom'
              ? t('ops.conflicts.region.custom')
              : t('ops.conflicts.output.undecided')

  const blockedReason = !editable
    ? null
    : pendingRegions > 0
      ? t('ops.conflicts.pendingLeft', { count: formatNumber(pendingRegions) })
      : markersLeft > 0 && !allowMarkers
        ? t('ops.conflicts.markersRemaining', { count: formatNumber(markersLeft) })
        : null

  const toggleLine = (region: ConflictRegion, side: 'ours' | 'theirs', index: number, checked: boolean) => {
    const current = regionChoices[region.index]
    const choice = current && !current.base ? current : {
      ours: region.ours.map(() => false),
      theirs: region.theirs.map(() => false),
      base: false,
    }
    const flags = choice[side].map((value, position) => position === index ? checked : value)
    choose(region, { ...choice, [side]: flags })
  }

  const renderRegion = (region: ConflictRegion) => {
    const choice = regionChoices[region.index]
    const kind = choice ? choiceKind(choice) : null
    const rows = pairConflictLines(region.ours, region.theirs)
    const base = region.base.length ? region.base.join('\n') : view?.base?.content
    const sideCell = (side: 'ours' | 'theirs', rowIndex: number) => {
      const cell = rows[rowIndex]?.[side]
      if (!cell || cell.kind === 'pad') {
        return <div key={`${side}-${rowIndex}`} className={`${p2.diffLine} ${p2.diffPad}`} />
      }
      const firstLine = side === 'ours' ? region.start + 1 : region.end - region.theirs.length
      const line = firstLine + rowIndex
      return (
        <label key={`${side}-${rowIndex}`}
          className={`${p2.diffLine} ${cell.kind === 'same' ? p2.diffSame : side === 'ours' ? p2.diffOurs : p2.diffTheirs}`}>
          <input type="checkbox" disabled={!editable}
            aria-label={t('ops.conflicts.pickLine', { name: side === 'ours' ? oursName : theirsName, line: formatNumber(line) })}
            checked={Boolean(!choice?.base && choice?.[side][rowIndex])}
            onChange={(event) => toggleLine(region, side, rowIndex, event.target.checked)} />
          <span className={p2.diffNum} aria-hidden="true">{formatNumber(line)}</span>
          <DiffText tokens={cell.tokens} />
        </label>
      )
    }
    return (
      <section
        data-region={region.index}
        className={p2.hunk}
      >
        <div className={p2.regionHeader}>
          {regions.length > 1 ? (
            <>
              <button type="button" className={p2.ghost} disabled={region.index <= 0}
                aria-label={t('ops.conflicts.output.previous')} onClick={() => setActive(region.index - 1)}>↑</button>
              <button type="button" className={p2.ghost} disabled={region.index >= regions.length - 1}
                aria-label={t('ops.conflicts.output.next')} onClick={() => setActive(region.index + 1)}>↓</button>
            </>
          ) : null}
          <span className={p2.muted}>
            {t(regions.length > 1 ? 'ops.conflicts.region.title' : 'ops.conflicts.output.lines', {
              index: formatNumber(region.index + 1),
              total: formatNumber(regions.length),
              start: formatNumber(region.start),
              end: formatNumber(region.end),
            })}
          </span>
          <span className={`${p2.chip} ${kind ? p2.chipGood : p2.chipWarn}`}>
            {t(kind === 'custom'
              ? 'ops.conflicts.region.custom'
              : kind ? 'ops.conflicts.region.decided' : 'ops.conflicts.region.pending')}
          </span>
          <span className={p2.spacer} />
          <div className={`${p2.regionActions} ${p2.conflictChoices}`}>
            <button
              type="button"
              className={kind === 'both' ? p2.choiceOn : p2.secondary}
              aria-pressed={kind === 'both'}
              disabled={!editable}
              title={t('ops.conflicts.choice.both', {
                first: choice?.theirsFirst ? theirsName : oursName,
                second: choice?.theirsFirst ? oursName : theirsName,
              })}
              onClick={() => choose(region, { ...presetChoice(region, 'both'), theirsFirst: choice?.theirsFirst })}
            >
              {t('ops.conflicts.choice.bothShort')}
            </button>
            {choice?.ours.some(Boolean) && choice.theirs.some(Boolean) ? (
              <button type="button" className={p2.secondary} disabled={!editable}
                onClick={() => choose(region, { ...choice, theirsFirst: !choice.theirsFirst })}>
                {t('ops.conflicts.reverseOrder')}
              </button>
            ) : null}
            {region.base.length ? (
              <button
                type="button"
                className={kind === 'base' ? p2.choiceOn : p2.secondary}
                aria-pressed={kind === 'base'}
                disabled={!editable}
                title={t('ops.conflicts.choice.base')}
                onClick={() => choose(region, presetChoice(region, 'base'))}
              >
                {t('ops.conflicts.choice.origin')}
              </button>
            ) : null}
            {base !== undefined ? (
              <button type="button" className={showBase ? p2.choiceOn : p2.secondary}
                aria-pressed={showBase} onClick={() => setShowBase((shown) => !shown)}>
                {t('ops.conflicts.showBase')}
              </button>
            ) : null}
          </div>
        </div>
        <ConflictComparison
          key={JSON.stringify([selected, region.index])}
          wrap={wrap}
          sides={[
            {
              name: oursName,
              lines: rows.map((_, index) => sideCell('ours', index)),
              header: (
                <button
                  type="button"
                  className={`${p2.diffHead} ${kind === 'ours' || kind === 'both' ? p2.diffHeadOn : ''}`}
                  aria-label={t('ops.conflicts.choice.keep', { name: oursName })}
                  disabled={!editable}
                  onClick={() => choose(region, presetChoice(region, 'ours'))}
                >
                  <span className={p2.conflictSideName}>
                    <small>{t(names.source === 'rebase' ? 'ops.conflicts.role.base' : 'ops.conflicts.role.current')}</small>
                    <span className={p2.good}>{oursName}</span>
                  </span>
                  <span className={p2.diffVerb}>{keepLabel(kind, 'ours')}</span>
                </button>
              ),
            },
            {
              name: theirsName,
              lines: rows.map((_, index) => sideCell('theirs', index)),
              header: (
                <button
                  type="button"
                  className={`${p2.diffHead} ${kind === 'theirs' || kind === 'both' ? p2.diffHeadOn : ''}`}
                  aria-label={t('ops.conflicts.choice.keep', { name: theirsName })}
                  disabled={!editable}
                  onClick={() => choose(region, presetChoice(region, 'theirs'))}
                >
                  <span className={p2.conflictSideName}>
                    <small>{t(names.source === 'rebase' ? 'ops.conflicts.role.replayed' : 'ops.conflicts.role.incoming')}</small>
                    <span className={p2.diffNameTheirs}>{theirsName}</span>
                  </span>
                  <span className={p2.diffVerb}>{keepLabel(kind, 'theirs')}</span>
                </button>
              ),
            },
          ]}
        />
        {showBase && base !== undefined ? (
          <section className={p2.conflictBase} aria-label={t('ops.conflicts.side.base')}>
            <span>{t('ops.conflicts.side.base')}</span>
            <pre>{base}</pre>
          </section>
        ) : null}
      </section>
    )
  }

  const resolvedFiles = [...resolved.keys()].filter((path) => !files.includes(path))
  const reviewedContent = reviewPath && resolvedFiles.includes(reviewPath) ? resolved.get(reviewPath) : undefined
  const operationControls = controllable ? (
    <div className={p2.footerBar} data-conflict-operation>
      <span className={p2.muted}>{operationLabel(state.operation, t)}</span>
      <span className={p2.spacer} />
      {skippable ? (
        <button type="button" className={p2.secondary} disabled={busy} onClick={() => void operation('skip')}>
          {t('ops.conflicts.skip')}
        </button>
      ) : null}
      <button type="button" className={files.length ? p2.secondary : p2.primary}
        disabled={busy || files.length > 0} onClick={() => void operation('continue')}>
        {t('ops.conflicts.continue')}
      </button>
      <button type="button" className={p2.danger} disabled={busy} onClick={() => setAbortOpen(true)}>
        {t('ops.conflicts.abort')}
      </button>
    </div>
  ) : null
  const fileLabel = (path: string) => {
    const split = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1
    return <span className={p2.conflictPath}><span className={p2.muted}>{path.slice(0, split)}</span><strong>{path.slice(split)}</strong></span>
  }

  return (
    <div className={`${p2.screen} ${p2.conflictsScreen}`}
      onKeyDown={(event) => {
        if (!event.altKey || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement
          || !activeRegion || reviewedContent !== undefined) return
        const delta = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
        if (!delta) return
        event.preventDefault()
        setActive(Math.min(regions.length - 1, Math.max(0, activeRegion.index + delta)))
      }}>
      {error ? <p className={p2.alert} role="alert">{error}</p> : null}
      {notice ? <div className={p2.listHeader} role="status">{notice}</div> : null}
      {stale ? (
        <div className={`${p2.banner} ${p2.bannerInfo}`} role="alert">
          <span>{t('ops.conflicts.staleBody')}</span>
          <button type="button" className={p2.ghost} disabled={busy} onClick={() => void reload()}>
            {t('ops.conflicts.reload')}
          </button>
        </div>
      ) : null}
      {reviewedContent !== undefined ? (
        <div className={p2.conflictMain}>
          <div className={p2.toolbarRow}>
            <code className={p2.conflictCurrentPath}>{reviewPath}</code>
            <span className={p2.spacer} />
            <button type="button" className={p2.ghost} onClick={() => setReviewPath(null)}>
              {t('ops.conflicts.closeResolved')}
            </button>
          </div>
          <div className={p2.resolve}>
            <LineEditor key={reviewPath} value={reviewedContent} readOnly ariaLabel={t('ops.conflicts.result')} />
          </div>
        </div>
      ) : files.length === 0 ? (
        <div className={p2.empty}>
          <h2>{t('ops.conflicts.emptyTitle')}</h2>
          <p>{t(controllable ? 'ops.conflicts.readyBody' : 'ops.conflicts.emptyBody')}</p>
        </div>
      ) : (
        <div className={p2.conflictMain}>
          <div className={p2.toolbarRow}>
            <code className={p2.conflictCurrentPath} title={selected ?? undefined}>{selected}</code>
            <span className={p2.spacer} />
            {regions.length && view ? (
              <select aria-label={t('ops.conflicts.wholeFile')} value="" disabled={!editable}
                onChange={(event) => {
                  const value = event.target.value
                  if (value === 'ours' || value === 'theirs') takeWholeFile(value)
                }}>
                <option value="">{t('ops.conflicts.wholeFile')}</option>
                <option value="ours" disabled={!view.ours}>{t('ops.conflicts.useFile', { name: oursName })}</option>
                <option value="theirs" disabled={!view.theirs}>{t('ops.conflicts.useFile', { name: theirsName })}</option>
              </select>
            ) : null}
            {regions.length > 1 && !manualEdit ? (
              <span className={`${p2.chip} ${decided === regions.length ? p2.chipGood : p2.chipWarn}`}>
                {t('ops.conflicts.progress', {
                  done: formatNumber(decided),
                  total: formatNumber(regions.length),
                })}
              </span>
            ) : null}
            {pendingRegions > 0 && regions.length > 1 ? (
              <button type="button" className={p2.ghost} onClick={moveToNextPending}>
                {t('ops.conflicts.nextPending')}
              </button>
            ) : null}
            {files.length > 1 ? (
              <>
                <button type="button" className={p2.ghost} disabled={busy} onClick={() => move(-1)}>
                  {t('ops.conflicts.previousFile')}
                </button>
                <span className={p2.muted}>
                  {formatNumber(index + 1)} / {formatNumber(files.length)}
                </span>
                <button type="button" className={p2.ghost} disabled={busy} onClick={() => move(1)}>
                  {t('ops.conflicts.nextFile')}
                </button>
              </>
            ) : null}
          </div>

          {view?.binary ? (
            <div className={p2.empty}>
              <h2>{t('ops.conflicts.binaryTitle')}</h2>
              <p>{t('ops.conflicts.binaryBody')}</p>
            </div>
          ) : view?.tooLarge ? (
            <div className={p2.empty}>
              <h2>{t('ops.conflicts.tooLargeTitle')}</h2>
              <p>{t('ops.conflicts.tooLargeBody')}</p>
            </div>
          ) : (
            <div className={p2.conflictGrid} data-result={showResult}>
              {activeRegion && (
                <div className={p2.comparisonTools}>
                  <button type="button" className={p2.secondary} aria-pressed={!showResult}
                    onClick={() => setShowResult(false)}>{t('ops.conflicts.compare')}</button>
                  <button type="button" className={p2.secondary} aria-pressed={showResult}
                    onClick={() => setShowResult(true)}>{t('ops.conflicts.output')}</button>
                  <label className={p2.checkbox}>
                    <input type="checkbox" checked={wrap} onChange={event => setWrap(event.target.checked)} />
                    {t('ops.conflicts.wrap')}
                  </label>
                </div>
              )}
              {activeRegion ? (
                <div className={p2.regions} aria-label={t('ops.conflicts.regionsAria')}>
                  {renderRegion(activeRegion)}
                </div>
              ) : view ? (
                <div className={p2.regionActions} style={{ padding: '8px 12px' }}>
                  <span className={`${p2.muted} ${p2.small}`}>{t('ops.conflicts.noRegions')}</span>
                  <span className={p2.spacer} />
                  <button type="button" className={p2.secondary} disabled={!editable || !view.ours}
                    onClick={() => takeWholeFile('ours')}>
                    {t('ops.conflicts.useFile', { name: oursName })}
                  </button>
                  <button type="button" className={p2.secondary} disabled={!editable || !view.theirs}
                    onClick={() => takeWholeFile('theirs')}>
                    {t('ops.conflicts.useFile', { name: theirsName })}
                  </button>
                </div>
              ) : null}
              <div className={regions.length ? p2.sortie : p2.resolve}>
                <div className={regions.length ? p2.sortieHead : p2.resolveHeader}>
                  <strong style={{ color: 'var(--text)' }}>
                    {regions.length ? t('ops.conflicts.output') : t('ops.conflicts.result')}
                  </strong>
                  {activeRegion ? (
                    <span className={p2.muted}>
                      {t('ops.conflicts.output.lines', {
                        start: formatNumber(activeRegion.start),
                        end: formatNumber(activeRegion.end),
                      })}
                    </span>
                  ) : null}
                  {activeRegion ? (
                    <span className={manualEdit ? p2.muted : activeKind === 'ours' ? p2.good : activeKind === 'theirs' ? p2.diffNameTheirs : activeKind ? p2.good : p2.warn}>
                      {outputLabel}
                    </span>
                  ) : manualEdit ? (
                    <span className={p2.muted}>{t('ops.conflicts.manualEdited')}</span>
                  ) : null}
                  <span className={p2.spacer} />
                  {regions.length && !manualEdit ? (
                    <button type="button" className={p2.secondary} disabled={!editable} onClick={() => setEditing((open) => !open)}>
                      {t(editing ? 'ops.conflicts.output.closeEdit' : 'ops.conflicts.fullResult')}
                    </button>
                  ) : null}
                  {undoChoice ? (
                    <button type="button" className={p2.ghost} disabled={!editable}
                      onClick={() => {
                        setContent(undoChoice.content)
                        setRegionChoices(undoChoice.choices)
                        setManualEdit(undoChoice.manual)
                        setEditing(undoChoice.editing)
                        setAllowMarkers(undoChoice.allowMarkers)
                        setUndoChoice(null)
                        markDirty()
                      }}>{t('ops.conflicts.undoChoice')}</button>
                  ) : null}
                  <button type="button" className={p2.ghost} disabled={!editable || !dirty} onClick={startOver}>
                    {t('ops.conflicts.startOver')}
                  </button>
                </div>
                {regions.length && !editing && !manualEdit ? (
                  <div className={p2.sortieBody}>
                    {sortieLines.map((line, index) => (
                      <div
                        key={`${line.role}-${line.number}-${index}`}
                        className={`${p2.outLine} ${line.role === 'focus' ? p2.outFocus : line.role === 'pending' ? p2.outPending : p2.outContext}`}
                        data-kind={line.role}
                      >
                        <span className={p2.outNum}>
                          {line.role === 'pending' && line.end != null
                            ? `${formatNumber(line.number)}–${formatNumber(line.end)}`
                            : formatNumber(line.number)}
                        </span>
                        {line.role === 'pending'
                          ? <span>{t('ops.conflicts.output.waiting')}</span>
                          : <code>{line.text || ' '}</code>}
                      </div>
                    ))}
                  </div>
                ) : (
                <LineEditor
                  value={content}
                  disabled={!editable}
                  onChange={(next) => {
                    setContent(next)
                    setUndoChoice(null)
                    setManualEdit(true)
                    markDirty()
                  }}
                  ariaLabel={t('ops.conflicts.resolveAria')}
                  focus={editorFocus}
                />
                )}
                <div className={p2.footer}>
                  {blockedReason ? <span className={p2.warn}>{blockedReason}</span> : null}
                  {markersLeft > 0 && editable && pendingRegions === 0 ? (
                    <label className={p2.checkbox}>
                      <input
                        type="checkbox"
                        checked={allowMarkers}
                        onChange={(event) => setAllowMarkers(event.target.checked)}
                      />
                      {t('ops.conflicts.allowMarkers')}
                    </label>
                  ) : null}
                  <span className={p2.spacer} />
                  <button
                    type="button"
                    className={p2.primary}
                    disabled={!canSave}
                    onClick={() => void save()}
                  >
                    {t('ops.conflicts.markResolved')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      {inspector ? createPortal(
        <>
          <div className={p2.conflictFiles}>
            {files.length ? (
              <section>
                <h3>{t('ops.conflicts.filesHeader')} <span>{formatNumber(files.length)}</span></h3>
                {files.map((path) => (
                  <button type="button" key={path} className={p2.conflictFile} title={path}
                    data-conflict-path={path} aria-current={path === selected && reviewedContent === undefined} disabled={busy}
                    onClick={() => selectFile(path)}>
                    <span className={p2.warn} aria-hidden="true">!</span>
                    {fileLabel(path)}
                    {(path === selected ? dirty : draftPaths.has(path)) ? <small>{t('ops.conflicts.draft')}</small> : null}
                  </button>
                ))}
              </section>
            ) : null}
            {resolvedFiles.length ? (
              <section>
                <h3>{t('ops.conflicts.resolvedFiles')} <span>{formatNumber(resolvedFiles.length)}</span></h3>
                {resolvedFiles.map((path) => (
                  <button type="button" key={path} className={p2.conflictFile} title={path}
                    aria-current={path === reviewPath} disabled={busy} onClick={() => setReviewPath(path)}>
                    <span className={p2.good} aria-hidden="true">✓</span>
                    {fileLabel(path)}
                  </button>
                ))}
              </section>
            ) : null}
          </div>
          {operationControls}
        </>, inspector,
      ) : null}

      <ConfirmBar
        open={abortOpen && controllable}
        title={t('ops.conflicts.abortTitle')}
        consequence={t('ops.conflicts.abortConsequence')}
        irreversible
        confirmLabel={t('ops.conflicts.abort')}
        busy={busy}
        onCancel={() => setAbortOpen(false)}
        onConfirm={() => {
          if (pending.current || !controllable) return
          pending.current = true
          request.current += 1
          setLoading(false)
          setAbortOpen(false)
          setBusy(true)
          void operationAbort(repoId, { acknowledged: true })
            .then(() => {
              if (!mounted.current) return
              drafts.current.clear()
              setDraftPaths(new Set())
              setResolved(new Map())
              setReviewPath(null)
              editorPath.current = null
              dirtyRef.current = false
              setDirty(false)
              setStale(false)
              setNotice(t('ops.conflicts.notice.aborted'))
              onMutated()
            })
            .catch((cause) => {
              if (mounted.current) setError(errorMessage(cause))
            })
            .finally(() => {
              pending.current = false
              if (mounted.current) setBusy(false)
            })
        }}
      />
    </div>
  )
}
