import { useEffect, useState } from 'react'
import { useI18n } from '../i18n'
import { errorMessage } from '../ipc/client'
import { gitflowPreview, gitflowRun, gitflowView, refsGet, type GitflowAction, type GitflowCategory, type GitflowPlan, type GitflowSettings } from '../ipc/commands'
import { ConfirmBar } from './ConfirmBar'
import p2 from './p2.module.css'

type Decision = { kind: 'finish'; plan: GitflowPlan } | { kind: 'closePlan' | 'deleteSource' }

export function GitflowPanel({ repoId, onMutated, onOpenConflicts }: {
  repoId: string
  onMutated: () => void
  onOpenConflicts: () => void
}) {
  const { t } = useI18n()
  const [view, setView] = useState<Awaited<ReturnType<typeof gitflowView>> | null>(null)
  const [draft, setDraft] = useState<GitflowSettings | null>(null)
  const [branches, setBranches] = useState<string[]>([])
  const [category, setCategory] = useState<GitflowCategory>('feature')
  const [name, setName] = useState('')
  const [source, setSource] = useState('')
  const [tag, setTag] = useState('')
  const [busy, setBusy] = useState(false)
  const [decision, setDecision] = useState<Decision | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    void Promise.all([gitflowView(repoId), refsGet(repoId)]).then(([next, refs]) => {
      if (!current) return
      setView(next)
      const local = refs.data.entries.filter(({ kind }) => kind === 'branch').map(({ name }) => name)
      setBranches(local)
      const currentBranch = refs.data.entries.find(({ isHead }) => isHead)?.name ?? ''
      if (/^(feature|release|hotfix)\//.test(currentBranch)) setSource(currentBranch)
    }).catch(() => undefined)
    return () => { current = false }
  }, [repoId])

  const run = async (action: GitflowAction) => {
    setBusy(true)
    setError(null)
    try {
      const result = await gitflowRun(repoId, action)
      setView(result.data)
      setDraft(null)
      setDecision(null)
      if (action.kind === 'start') {
        const created = `${action.category}/${action.name.trim()}`
        setBranches((previous) => previous.includes(created) ? previous : [...previous, created])
        setSource(created)
        setName('')
      }
      onMutated()
    } catch (cause) {
      setError(errorMessage(cause))
      setDecision(null)
      void gitflowView(repoId).then(setView).catch(() => undefined)
    } finally {
      setBusy(false)
    }
  }

  const prepare = async () => {
    setBusy(true)
    setError(null)
    try {
      setDecision({ kind: 'finish', plan: await gitflowPreview(repoId, source, tag) })
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  if (!view) return null
  const settings = draft ?? view.settings
  const job = view.job
  const active = Boolean(job && !job.done)
  const foreign = Boolean(job && !job.done && job.owner !== repoId)
  const flowBranches = branches.filter((branch) => /^(feature|release|hotfix)\//.test(branch))
  const confirmTitle = decision?.kind === 'deleteSource' ? t('ops.gitflow.deleteSource')
    : decision?.kind === 'closePlan' ? t('ops.gitflow.close')
      : t('ops.gitflow.finish')

  return (
    <section className={p2.card} aria-label={t('ops.gitflow.title')}>
      <h2 className={p2.cardTitle}>{t('ops.gitflow.title')}</h2>
      <div className={p2.setting}>
        <label>
          <input type="checkbox" checked={settings.enabled} disabled={busy || active}
            onChange={(event) => setDraft({ ...settings, enabled: event.target.checked })} />
          {t('ops.gitflow.enable')}
        </label>
        <div className={p2.settingControls}>
          <label>
            {t('ops.gitflow.production')}
            <input value={settings.production} disabled={busy || active}
              onChange={(event) => setDraft({ ...settings, production: event.target.value })} />
          </label>
          <label>
            {t('ops.gitflow.integration')}
            <input value={settings.integration} disabled={busy || active}
              onChange={(event) => setDraft({ ...settings, integration: event.target.value })} />
          </label>
          <button type="button" className={p2.secondary} disabled={busy || active || !draft}
            onClick={() => void run({ kind: 'configure', ...settings })}>
            {t('common.save')}
          </button>
        </div>
      </div>
      {view.settings.enabled && !active ? (
        <div className={p2.setting}>
          <div className={p2.settingControls}>
            <label>
              {t('ops.gitflow.kind')}
              <select value={category} disabled={busy} onChange={(event) => setCategory(event.target.value as GitflowCategory)}>
                <option value="feature">Feature</option>
                <option value="release">Release</option>
                <option value="hotfix">Hotfix</option>
              </select>
            </label>
            <label>
              {t('ops.gitflow.name')}
              <input value={name} disabled={busy} onChange={(event) => setName(event.target.value)} />
            </label>
            <button type="button" className={p2.secondary} disabled={busy || !name.trim()}
              onClick={() => void run({ kind: 'start', category, name })}>{t('ops.gitflow.start')}</button>
          </div>
          <div className={p2.settingControls}>
            <label>
              {t('ops.gitflow.source')}
              <select value={source} disabled={busy} onChange={(event) => setSource(event.target.value)}>
                <option value="">—</option>
                {flowBranches.map((branch) => <option value={branch} key={branch}>{branch}</option>)}
              </select>
            </label>
            {source && !source.startsWith('feature/') ? (
              <label>
                {t('ops.gitflow.tag')}
                <input value={tag} disabled={busy} onChange={(event) => setTag(event.target.value)} />
              </label>
            ) : null}
            <button type="button" className={p2.secondary}
              disabled={busy || !source || (!source.startsWith('feature/') && !tag.trim())}
              onClick={() => void prepare()}>{t('ops.gitflow.finish')}</button>
          </div>
        </div>
      ) : null}
      {job ? (
        <div className={p2.banner} role="status">
          <strong>{t(job.done ? 'ops.gitflow.done' : 'ops.gitflow.pending', { source: job.plan.source })}</strong>
          <ul>
            {job.plan.steps.map((step) => <li key={step.branch}>
              {step.branch} · {step.after ? t('ops.gitflow.integrated', { sha: step.after.slice(0, 10) }) : t('ops.gitflow.waiting')}
            </li>)}
          </ul>
          {foreign ? <p>{t('ops.gitflow.otherWorktree')}</p> : null}
          {active ? <>
            {job.inFlight !== null && job.inFlight !== undefined ? (
              <button type="button" className={p2.secondary} disabled={busy || foreign}
                onClick={onOpenConflicts}>{t('ops.gitflow.conflicts')}</button>
            ) : null}
            <button type="button" className={p2.secondary} disabled={busy || foreign}
              onClick={() => void run({ kind: 'resume' })}>{t('ops.gitflow.resume')}</button>
            <button type="button" className={p2.ghost} disabled={busy || foreign}
              onClick={() => setDecision({ kind: 'closePlan' })}>{t('ops.gitflow.close')}</button>
          </> : !job.sourceDeleted ? (
            <button type="button" className={p2.secondary} disabled={busy}
              onClick={() => setDecision({ kind: 'deleteSource' })}>{t('ops.gitflow.deleteSource')}</button>
          ) : null}
        </div>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <ConfirmBar open={decision !== null} title={confirmTitle} confirmLabel={confirmTitle}
        consequence={decision?.kind === 'finish' ? t('ops.gitflow.plan', {
          source: decision.plan.source, sha: decision.plan.sourceSha.slice(0, 10),
        }) : decision?.kind === 'closePlan' ? t('ops.gitflow.closeHint') : job?.plan.source ?? ''}
        busy={busy} onCancel={() => setDecision(null)}
        onConfirm={() => { if (decision) void run(decision) }}>
        {decision?.kind === 'finish' ? (
          <ul>
            {decision.plan.steps.map((step) => <li key={step.branch}>{step.branch} · {step.before.slice(0, 10)}</li>)}
            {decision.plan.tag ? <li>{t('ops.gitflow.tag')} · {decision.plan.tag}</li> : null}
          </ul>
        ) : null}
      </ConfirmBar>
    </section>
  )
}
