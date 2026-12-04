import { useEffect, useState } from 'react'
import { open as openNativeDialog } from '@tauri-apps/plugin-dialog'
import { useI18n } from '../i18n'
import { errorMessage } from '../ipc/client'
import { gitExecutable, saveGitExecutable, sparsePreview, sparseUpdate, sparseView, type SparseUpdate } from '../ipc/commands'
import { ConfirmBar } from './ConfirmBar'
import p2 from './p2.module.css'
import styles from './GitEnvironmentSettings.module.css'

export function GitExecutableSettings() {
  const { t } = useI18n()
  const [info, setInfo] = useState<Awaited<ReturnType<typeof gitExecutable>> | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let active = true
    void gitExecutable().then((value) => { if (active) setInfo(value) }).catch(() => undefined)
    return () => { active = false }
  }, [])

  const persist = async (value: string | null) => {
    setBusy(true)
    setError(null)
    try {
      await saveGitExecutable(value ? value : null)
      setInfo(await gitExecutable())
      setDraft(null)
      setSaved(true)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  if (!info) return null
  const configured = info.configured ?? ''
  return (
    <div className={`${p2.setting} ${styles.executable}`}>
      <div>
        <strong>{t('ops.gitExecutable.title')}</strong>
        <p>{t('ops.gitExecutable.active', { path: info.active ?? '—', version: info.version ?? '—' })}</p>
        {info.fallback ? <p role="status">{t('ops.gitExecutable.fallback')}</p> : null}
        {saved ? <p role="status">{t('ops.gitExecutable.restart')}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
      </div>
      {draft === null ? (
        <button type="button" className={p2.secondary} onClick={() => setDraft(configured)}>
          {t('common.edit')}
        </button>
      ) : (
        <div className={styles.editor}>
          <label className={p2.field}>
            {t('ops.gitExecutable.path')}
            <input value={draft} placeholder={t('ops.gitExecutable.system')} disabled={busy}
              onChange={(event) => setDraft(event.target.value)} />
          </label>
          <div className={p2.row}>
            <button type="button" className={p2.secondary} disabled={busy} onClick={() => {
              void openNativeDialog({ multiple: false, directory: false }).then((path) => {
                if (typeof path === 'string') setDraft(path)
              }).catch((cause) => setError(errorMessage(cause)))
            }}>{t('shell.action.browse')}</button>
            <button type="button" className={p2.primary} disabled={busy || draft === configured}
              onClick={() => void persist(draft)}>{t('common.save')}</button>
            <button type="button" className={p2.ghost} disabled={busy} onClick={() => {
              setDraft(null)
              setError(null)
            }}>{t('common.cancel')}</button>
            {info.configured ? (
              <button type="button" className={p2.ghost} disabled={busy}
                onClick={() => void persist(null)}>{t('ops.gitExecutable.system')}</button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  )
}

export function SparseCheckoutSettings({ repoId, onMutated }: { repoId: string; onMutated: () => void }) {
  const { t } = useI18n()
  const [view, setView] = useState<Awaited<ReturnType<typeof sparseView>> | null>(null)
  const [paths, setPaths] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<{ update: SparseUpdate; preview?: Awaited<ReturnType<typeof sparsePreview>> } | null>(null)

  useEffect(() => {
    let active = true
    void sparseView(repoId).then((value) => { if (active) setView(value) }).catch(() => undefined)
    return () => { active = false }
  }, [repoId])

  const prepare = async () => {
    const chosen = paths.split(/\r?\n/).map((path) => path.trim()).filter(Boolean)
    setBusy(true)
    setError(null)
    try {
      const preview = await sparsePreview(repoId, chosen)
      setPending({ update: { kind: 'set', paths: chosen }, preview })
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const apply = async () => {
    if (!pending) return
    setBusy(true)
    setError(null)
    try {
      const { data } = await sparseUpdate(repoId, pending.update)
      setView(data)
      setPending(null)
      onMutated()
    } catch (cause) {
      setPending(null)
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  if (!view) return null
  return (
    <div className={`${p2.setting} ${styles.sparse}`}>
      <div>
        <strong>{t('ops.sparse.title')}</strong>
        <p>{t(view.enabled ? 'ops.sparse.enabled' : 'ops.sparse.disabled')}</p>
        {error ? <p role="alert">{error}</p> : null}
      </div>
      <details className={styles.sparseOptions}>
        <summary>{t('ops.sparse.edit')}</summary>
        <div className={styles.editor}>
          {view.rules.length ? <pre className={styles.rules}>{view.rules.join('\n')}</pre> : null}
          <label className={p2.field}>
            {t('ops.sparse.paths')}
            <textarea value={paths} disabled={busy} onChange={(event) => setPaths(event.target.value)} />
          </label>
          <div className={p2.row}>
            <button type="button" className={p2.secondary} disabled={busy}
              onClick={() => void prepare()}>{t('ops.sparse.preview')}</button>
            {view.enabled ? <>
              <button type="button" className={p2.secondary} disabled={busy}
                onClick={() => setPending({ update: { kind: 'reapply' } })}>{t('ops.sparse.reapply')}</button>
              <button type="button" className={p2.secondary} disabled={busy}
                onClick={() => setPending({ update: { kind: 'disable' } })}>{t('ops.sparse.disable')}</button>
            </> : null}
          </div>
        </div>
      </details>
      <ConfirmBar open={pending !== null} title={t('ops.sparse.title')}
        consequence={pending?.preview
          ? t('ops.sparse.hide', { count: pending.preview.hiddenCount })
          : t(pending?.update.kind === 'disable' ? 'ops.sparse.disable' : 'ops.sparse.reapply')}
        confirmLabel={t('common.save')} busy={busy}
        confirmDisabled={Boolean(pending?.preview?.collisions.length)}
        onCancel={() => setPending(null)} onConfirm={() => void apply()}>
        {pending?.preview?.examples.length ? <ul>
          {pending.preview.examples.map((path) => <li key={path}>{path}</li>)}
        </ul> : null}
        {pending?.preview?.collisions.length ? <p role="alert">
          {t('ops.sparse.collisions', { paths: pending.preview.collisions.slice(0, 6).join(', ') })}
        </p> : null}
        {view.enabled && pending?.update.kind === 'set' ? <p>{t('ops.sparse.replace')}</p> : null}
      </ConfirmBar>
    </div>
  )
}
