import { useEffect, useState } from 'react'
import { Eye, FolderTree } from 'lucide-react'
import { AppIcon } from './IconSvg'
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
    void gitExecutable().then((value) => { if (active) setInfo(value) })
      .catch((cause) => { if (active) setError(errorMessage(cause)) })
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

  if (!info) return error
    ? <p className={p2.errorText} role="alert">{error}</p>
    : <p className={p2.notice} role="status">{t('common.loading')}</p>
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
  const [saved, setSaved] = useState(false)
  const [pending, setPending] = useState<{ update: SparseUpdate; preview?: Awaited<ReturnType<typeof sparsePreview>> } | null>(null)

  useEffect(() => {
    let active = true
    void sparseView(repoId).then((value) => {
      if (!active) return
      setView(value)
      setPaths(value.paths?.join('\n') ?? '')
    }).catch((cause) => { if (active) setError(errorMessage(cause)) })
    return () => { active = false }
  }, [repoId])

  const prepare = async () => {
    const chosen = paths.split(/\r?\n/).map((path) => path.trim()).filter(Boolean)
    setBusy(true)
    setError(null)
    setSaved(false)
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
    setSaved(false)
    try {
      const { data } = await sparseUpdate(repoId, pending.update)
      setView(data)
      setPaths(data.paths?.join('\n') ?? '')
      setPending(null)
      setSaved(true)
      onMutated()
    } catch (cause) {
      setPending(null)
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  if (!view) return error
    ? <p className={p2.errorText} role="alert">{error}</p>
    : <p className={p2.notice} role="status">{t('common.loading')}</p>

  const currentPaths = view.paths?.join('\n') ?? ''
  return (
    <>
      <p className={styles.intro}>{t('settings.sparse.intro')}</p>
      <section className={styles.sparse} aria-label={t('ops.sparse.title')}>
        <div className={styles.sparseSummary}>
          <div className={styles.emblem}><AppIcon icon={FolderTree} size={19} /></div>
          <div>
            <strong>{t('settings.sparse.checkoutFiles')}</strong>
            <p>{t(view.enabled ? 'ops.sparse.enabled' : 'ops.sparse.disabled')}</p>
          </div>
          <span className={styles.state} data-enabled={view.enabled}>
            {t(view.enabled ? 'settings.sparse.active' : 'settings.sparse.inactive')}
          </span>
        </div>
        <form onSubmit={(event) => { event.preventDefault(); void prepare() }}>
          <div className={styles.sparseEditor}>
            {view.enabled && view.paths == null && view.rules.length > 0 && (
              <details>
                <summary>{t('settings.sparse.currentRules')}</summary>
                <pre className={styles.rules}>{view.rules.join('\n')}</pre>
              </details>
            )}
            <label className={p2.field}>
              {t('ops.sparse.paths')}
              <textarea rows={4} value={paths} disabled={busy || pending !== null}
                onChange={(event) => { setPaths(event.target.value); setSaved(false) }} />
            </label>
            {error && <p className={p2.errorText} role="alert">{error}</p>}
            {saved && <p className={p2.notice} role="status">{t('settings.sparse.saved')}</p>}
          </div>
          <div className={styles.sparseActions}>
            {view.enabled && <>
              <button type="button" className={p2.secondary} disabled={busy || pending !== null}
                onClick={() => setPending({ update: { kind: 'reapply' } })}>{t('ops.sparse.reapply')}</button>
              <button type="button" className={p2.secondary} disabled={busy || pending !== null}
                onClick={() => setPending({ update: { kind: 'disable' } })}>{t('ops.sparse.disable')}</button>
            </>}
            {paths !== currentPaths && (
              <button type="button" className={p2.ghost} disabled={busy || pending !== null}
                onClick={() => { setPaths(currentPaths); setError(null) }}>{t('common.cancel')}</button>
            )}
            <button type="submit" className={p2.primary} disabled={busy || pending !== null}>
              <AppIcon icon={Eye} size={16} />{t('ops.sparse.preview')}
            </button>
          </div>
        </form>
      </section>
      <ConfirmBar open={pending !== null} title={t('ops.sparse.title')}
        consequence={pending?.preview
          ? t('ops.sparse.hide', { count: pending.preview.hiddenCount })
          : t(pending?.update.kind === 'disable' ? 'ops.sparse.disable' : 'ops.sparse.reapply')}
        confirmLabel={t('settings.sparse.apply')} busy={busy}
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
    </>
  )
}
