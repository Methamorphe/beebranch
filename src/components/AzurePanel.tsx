import { listen } from '@tauri-apps/api/event'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  azureConfigure,
  azureConnectFromGit,
  azureDisconnect,
  azureStatus,
  openExternalUrl,
} from '../ipc/commands'
import { presentError, type PresentedError } from '../ipc/client'
import { ErrorNotice } from './ui/ErrorNotice'
import { useI18n } from '../i18n'
import { azureForge, tokenCreateUrl, type ForgeNotice } from '../lib/forge'
import { useForgeProjects } from '../hooks/useForgeProjects'
import { ChevronRight } from 'lucide-react'
import { AppIcon } from './IconSvg'
import { ConfirmBar } from './ConfirmBar'
import { ForgeDisconnected, ForgeProjects, type ForgePanelProps } from './ForgeProjects'
import type { GitlabSession } from '../types/git'
import { ReviewRequestsPanel } from './ReviewRequestsPanel'
import { ForgeHubHeader } from './ForgeHubHeader'
import styles from './GitlabPanel.module.css'


export function AzurePanel({
  repoId, generation, scope, onLinked, hubTab: activeTab, onHubTab: setHubTab,
  onSessionChange, grouped, onGrouped, collapsedGroups, onToggleGroup,
}: ForgePanelProps) {
  const { t } = useI18n()
  const [session, setSession] = useState<GitlabSession | null>(null)
  const catalogue = useForgeProjects('azure', repoId, session)
  const [baseUrl, setBaseUrl] = useState('')
  const [token, setToken] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [caPem, setCaPem] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<PresentedError | null>(null)
  const errorRef = useRef<HTMLDivElement>(null)
  const [notice, setNotice] = useState<ForgeNotice>(null)
  const [editing, setEditing] = useState(false)
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  useEffect(() => {
    if (session) onSessionChange(session.connected)
  }, [session, onSessionChange])

  useEffect(() => {
    let disposed = false
    let unlisten: (() => void) | undefined
    void listen('azure://auth-expired', () => {
      void azureStatus()
        .then((value) => {
          if (disposed) return
          setSession(value)
          setEditing(!value.connected)
        })
        .catch(() => undefined)
    }).then((off) => {
      if (disposed) off()
      else unlisten = off
    })
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void azureStatus()
      .then((value) => {
        if (cancelled) return
        setSession(value)
        if (value.instance) {
          setBaseUrl(value.instance.baseUrl)
          setDisplayName(value.instance.displayName ?? '')
        }
        if (value.connected) {
          setEditing(false)
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(presentError(cause))
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (error) {
      errorRef.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [error])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const connected = await azureConfigure({
        baseUrl,
        token,
        displayName: displayName || undefined,
        caPem: caPem.trim() || undefined,
      })
      setSession(connected)
      setHubTab('projects')
      onLinked?.()
      setToken('')
      setEditing(false)
      setNotice({ key: 'forge.connect.notice.validated' })
    } catch (cause) {
      setError(presentError(cause))
    } finally {
      setBusy(false)
    }
  }

  const connectFromGit = async () => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const connected = await azureConnectFromGit({
        baseUrl,
        displayName: displayName || undefined,
      })
      setSession(connected)
      setHubTab('projects')
      onLinked?.()
      setEditing(false)
      setNotice({
        key: 'forge.connect.notice.fromGit',
        params: { source: connected.credentialSource ?? '' },
      })
    } catch (cause) {
      setError(presentError(cause))
    } finally {
      setBusy(false)
    }
  }

  const disconnect = async () => {
    setBusy(true)
    setError(null)
    try {
      await azureDisconnect()
      setSession({ connected: false })
      setToken('')
      setEditing(true)
      setNotice({ key: 'forge.connect.notice.disconnected' })
      onLinked?.()
    } catch (cause) {
      setError(presentError(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.root} data-forge="azure">
      <ForgeHubHeader
        provider="azure"
        session={session}
        active={activeTab}
        count={catalogue.projects.length} scope={scope} repoId={repoId} link={catalogue.link} linkingReady={catalogue.linkingReady}
        onSelect={setHubTab}
      />
      <div className={styles.top} hidden={activeTab === 'reviews'}>
        <section
          className={styles.connection}
          role="tabpanel"
          id="azure-panel-connection"
          aria-labelledby="azure-tab-connection"
          hidden={activeTab !== 'connection'}
        >
          <header className={styles.header}>
            <details className={styles.connectionGuide}>
              <summary><AppIcon icon={ChevronRight} size={15} />{t('forge.hub.connectionGuide')}</summary>
              <p>{t('forge.connect.azure.description')}</p>
            </details>
          </header>
          {error ? (
            <div className={styles.forgeError} ref={errorRef}>
              <ErrorNotice error={error} />
            </div>
          ) : null}
          {session?.connected && !editing ? (
            <div className={styles.identity}>
              <span className={styles.badge}>{t('forge.connect.badge.connected')}</span>
              {session.credentialSource && session.credentialSource !== 'keychain' ? (
                <span className={styles.badge}>{t('forge.connect.badge.viaGit')}</span>
              ) : null}
              <strong>{session.user?.name ?? t('forge.connect.azure.connectedName')}</strong>
              {session.user ? <code>@{session.user.username}</code> : null}
              <span>{session.instance?.baseUrl ?? t('forge.connect.instanceActive')}</span>
              <span className={styles.identityActions}>
                <button type="button" onClick={() => setEditing(true)} disabled={busy}>
                  {t('forge.connect.changeInstance')}
                </button>
                <button type="button" onClick={() => setConfirmDisconnect(true)} disabled={busy}>
                  {t('forge.connect.disconnect')}
                </button>
              </span>
            </div>
          ) : (
            <form className={styles.form} onSubmit={submit}>
              {session?.connected ? (
                <p className={styles.notice}>{t('forge.connect.alreadyConnected')}</p>
              ) : null}
              <label>
                {t('forge.connect.urlLabel')}
                <input
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  placeholder={t('forge.connect.urlPlaceholderAzure')}
                  required
                />
              </label>
              <label>
                {t('forge.connect.tokenLabel')}
                <input
                  type="password"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  required={!session?.connected}
                />
              </label>
              <p className={styles.tokenHelp}>
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => void openExternalUrl(tokenCreateUrl('azure', baseUrl))}
                >
                  {t('forge.connect.createToken')}
                </button>
              </p>
              <label>
                {t('forge.connect.displayNameLabel')}
                <input
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder={t('forge.connect.displayNamePlaceholderAzure')}
                />
              </label>
              <label className={styles.ca}>
                {t('forge.connect.caLabel')}
                <textarea
                  value={caPem}
                  onChange={(event) => setCaPem(event.target.value)}
                  rows={3}
                  placeholder="-----BEGIN CERTIFICATE-----"
                  spellCheck={false}
                />
              </label>
              <span className={styles.formActions}>
                <button type="submit" className={styles.primary} disabled={busy}>
                  {busy ? t('forge.connect.validating') : t('forge.connect.submit')}
                </button>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => void connectFromGit()}
                  disabled={busy || baseUrl.trim() === ''}
                >
                  {t('forge.connect.useGitCredentials')}
                </button>
                {session?.connected ? (
                  <button type="button" onClick={() => setEditing(false)} disabled={busy}>
                    {t('common.cancel')}
                  </button>
                ) : null}
              </span>
            </form>
          )}
          {session?.connected && !editing && session.credentialSource && session.credentialSource !== 'keychain' ? (
            <p className={styles.notice}>
              {t('forge.connect.tokenFromGit', { source: session.credentialSource })}
            </p>
          ) : null}
          {notice ? <p className={styles.notice}>{t(notice.key, notice.params)}</p> : null}
        </section>

        {session?.connected ? (
          <ForgeProjects provider="azure" catalogue={catalogue} repoId={repoId} scope={scope}
            active={activeTab === 'projects'} grouped={grouped} onGrouped={onGrouped}
            collapsedGroups={collapsedGroups} onToggleGroup={onToggleGroup} onLinked={onLinked} />
        ) : activeTab === 'projects' && (
          <ForgeDisconnected provider="azure" section="projects" loading={session === null} error={error}
            onConnect={() => setHubTab('connection')} />
        )}
      </div>
      {session?.connected ? (
        <div className={styles.reviews} role="tabpanel" id="azure-panel-reviews" aria-labelledby="azure-tab-reviews" hidden={activeTab !== 'reviews'}>
          <ReviewRequestsPanel
            key={catalogue.link?.projectId ?? 'no-link'}
            repositoryLink={catalogue.link}
            onAssociated={catalogue.rememberLink}
            api={azureForge}
            repoId={repoId}
            generation={generation}
            connected={session.connected}
            onRepositoryChanged={onLinked}
          />
        </div>
      ) : activeTab === 'reviews' && (
        <ForgeDisconnected provider="azure" section="reviews" loading={session === null} error={error}
          onConnect={() => setHubTab('connection')} />
      )}
      <ConfirmBar open={confirmDisconnect && activeTab === 'connection'} title={t('forge.hub.disconnectTitle')}
        consequence={t('forge.hub.disconnectEffect')} confirmLabel={t('forge.connect.disconnect')} busy={busy}
        onCancel={() => setConfirmDisconnect(false)} onConfirm={() => {
          void disconnect().finally(() => setConfirmDisconnect(false))
        }} />
    </div>
  )
}
