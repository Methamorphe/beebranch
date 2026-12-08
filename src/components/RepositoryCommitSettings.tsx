import { useEffect, useState } from 'react'
import { useI18n } from '../i18n'
import { errorMessage } from '../ipc/client'
import {
  commitIdentity,
  repositoryCommitSettings,
  saveRepositoryCommitSettings,
  type RepositoryCommitSettings as Settings,
  type RepositoryCommitSettingsView,
} from '../ipc/commands'
import type { GitIdentity } from '../types/git'
import p2 from './p2.module.css'
import styles from './ProfilesPanel.module.css'

type HooksMode = 'application' | 'git' | 'custom'

export function RepositoryCommitSettings({ repoId, onOpenProfiles }: {
  repoId: string
  onOpenProfiles: () => void
}) {
  const { t } = useI18n()
  const [identity, setIdentity] = useState<GitIdentity | null>(null)
  const [view, setView] = useState<RepositoryCommitSettingsView | null>(null)
  const [hooksMode, setHooksMode] = useState<HooksMode>('application')
  const [hooksPath, setHooksPath] = useState('')
  const [signing, setSigning] = useState<Settings['signing']>('application')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let active = true
    void commitIdentity(repoId).then((next) => {
      if (active) setIdentity(next)
    }).catch((cause) => { if (active) setError(errorMessage(cause)) })
    void repositoryCommitSettings(repoId).then((next) => {
      if (!active) return
      setView(next)
      const path = next.settings.hooksPath
      setHooksMode(path === null ? 'application' : path ? 'custom' : 'git')
      setHooksPath(path ?? '')
      setSigning(next.settings.signing)
    }).catch((cause) => { if (active) setError(errorMessage(cause)) })
    return () => { active = false }
  }, [repoId])

  const draft: Settings = {
    hooksPath: hooksMode === 'application' ? null : hooksMode === 'git' ? '' : hooksPath.trim(),
    signing,
  }
  const dirty = view && (draft.hooksPath !== view.settings.hooksPath || draft.signing !== view.settings.signing)
  const hooksText = view && (
    view.settings.hooksPath ||
    (view.settings.hooksPath === null ? view.applicationHooksPath : null) ||
    view.gitHooksPath
  )
  const signingEnabled = view && (
    view.settings.signing === 'always' ||
    (view.settings.signing === 'git' && view.gitSigning) ||
    (view.settings.signing === 'application' && (view.applicationSigning ?? view.gitSigning))
  )

  const save = async () => {
    if (!view || !dirty || (hooksMode === 'custom' && !hooksPath.trim())) return
    setBusy(true)
    setSaved(false)
    setError(null)
    try {
      await saveRepositoryCommitSettings(repoId, draft)
      setView({ ...view, settings: draft })
      setSaved(true)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <p className={p2.notice}>{t('settings.repository.shared')}</p>
      <div className={styles.settingCard}>
        <div className={p2.setting}>
          <div>
            <strong>{t('settings.identity.title')}</strong>
            <p>{t('settings.identity.description')}</p>
            {identity && <p className={p2.mono}>
              {identity.name ?? t('settings.identity.unset')}{identity.email && ` <${identity.email}>`}
            </p>}
          </div>
          <button type="button" className={p2.secondary} onClick={onOpenProfiles}>{t('settings.repository.profileLink')}</button>
        </div>
        {view && (
          <form onSubmit={(event) => { event.preventDefault(); void save() }}>
            <div className={p2.setting}>
              <div>
                <strong>{t('settings.files.hooksPath')}</strong>
                <p>{t('settings.repository.hooksHint')}</p>
                <p className={p2.mono}>{hooksText}</p>
              </div>
              <div className={p2.settingControls}>
                <select aria-label={t('settings.files.hooksPathAria')} value={hooksMode} disabled={busy}
                  onChange={(event) => { setHooksMode(event.target.value as HooksMode); setSaved(false) }}>
                  <option value="application">{t('settings.repository.applicationDefault')}</option>
                  <option value="git">{t('settings.repository.gitDefault')}</option>
                  <option value="custom">{t('settings.repository.customHooks')}</option>
                </select>
                {hooksMode === 'custom' && (
                  <input aria-label={t('settings.repository.customHooks')} value={hooksPath} disabled={busy}
                    required onChange={(event) => { setHooksPath(event.target.value); setSaved(false) }} />
                )}
              </div>
            </div>
            <div className={p2.setting}>
              <div>
                <strong>{t('settings.signing.title')}</strong>
                <p>{t('settings.repository.signingHint')}</p>
                <p>{t(signingEnabled ? 'settings.repository.signingOn' : 'settings.repository.signingOff')}</p>
              </div>
              <select aria-label={t('settings.signing.modeAria')} value={signing} disabled={busy}
                onChange={(event) => { setSigning(event.target.value as Settings['signing']); setSaved(false) }}>
                <option value="application">{t('settings.repository.applicationDefault')}</option>
                <option value="git">{t('settings.repository.gitDefault')}</option>
                <option value="always">{t('settings.signing.mode.always')}</option>
                <option value="never">{t('settings.signing.mode.never')}</option>
              </select>
            </div>
            <div className={styles.settingActions}>
              <button type="submit" className={p2.primary}
                disabled={busy || !dirty || (hooksMode === 'custom' && !hooksPath.trim())}>{t('common.save')}</button>
            </div>
          </form>
        )}
      </div>
      {!view && !error && <p role="status" className={p2.notice}>{t('common.loading')}</p>}
      {error && <p role="alert" className={p2.errorText}>{error}</p>}
      {saved && <p role="status" className={p2.notice}>{t('settings.repository.saved')}</p>}
    </>
  )
}
