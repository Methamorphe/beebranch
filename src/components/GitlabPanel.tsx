import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { listen } from '@tauri-apps/api/event'
import {
  gitlabConfigure,
  gitlabConnectFromGit,
  gitlabDeviceFlowCancel,
  gitlabDeviceFlowPoll,
  gitlabDeviceFlowStart,
  gitlabDisconnect,
  gitlabStatus,
  openExternalUrl,
} from '../ipc/commands'
import { presentError, type PresentedError } from '../ipc/client'
import { ErrorNotice } from './ui/ErrorNotice'
import {
  useI18n,
} from '../i18n'
import type { GitlabSession } from '../types/git'
import { gitlabForge, tokenCreateUrl, type ForgeNotice } from '../lib/forge'
import { useForgeProjects } from '../hooks/useForgeProjects'
import { ConfirmBar } from './ConfirmBar'
import { ForgeDisconnected, ForgeProjects, type ForgePanelProps } from './ForgeProjects'
import { ChevronRight } from 'lucide-react'
import { AppIcon } from './IconSvg'
import { ReviewRequestsPanel } from './ReviewRequestsPanel'
import { ForgeHubHeader } from './ForgeHubHeader'
import styles from './GitlabPanel.module.css'


/**
 * Render a translated sentence whose `{placeholder}` parts carry markup
 * (monospaced scope names) instead of plain text.
 */
export function RichMessage({
  template,
  parts,
}: {
  template: string
  parts: Record<string, ReactNode>
}) {
  return (
    <>
      {template.split(/(\{\w+\})/g).map((chunk, index) => {
        const name = /^\{(\w+)\}$/.exec(chunk)?.[1]
        return (
          <Fragment key={index}>{name ? (parts[name] ?? chunk) : chunk}</Fragment>
        )
      })}
    </>
  )
}

export function GitlabPanel({
  repoId, generation, scope, onLinked, hubTab: activeTab, onHubTab: setHubTab,
  onSessionChange, grouped, onGrouped, collapsedGroups, onToggleGroup,
}: ForgePanelProps) {
  const { t } = useI18n()
  const [session, setSession] = useState<GitlabSession | null>(null)
  const catalogue = useForgeProjects('gitlab', repoId, session)
  const [baseUrl, setBaseUrl] = useState('')
  const [token, setToken] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [caPem, setCaPem] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<PresentedError | null>(null)
  const [notice, setNotice] = useState<ForgeNotice>(null)
  const [editing, setEditing] = useState(false)
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  useEffect(() => {
    if (session) onSessionChange(session.connected)
  }, [session, onSessionChange])

  const [device, setDevice] = useState<{
    userCode: string
    verificationUri: string
  } | null>(null)
  const pollTimer = useRef<number | null>(null)

  const clearPoll = () => {
    if (pollTimer.current !== null) {
      window.clearTimeout(pollTimer.current)
      pollTimer.current = null
    }
  }

  useEffect(() => {
    return () => {
      if (pollTimer.current !== null) {
        window.clearTimeout(pollTimer.current)
      }
      void gitlabDeviceFlowCancel().catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    let disposed = false
    let unlisten: (() => void) | undefined
    void listen('gitlab://auth-expired', () => {
      void gitlabStatus()
        .then((value) => {
          if (disposed) return
          setSession(value)
          setEditing(false)
        })
        .catch(() => undefined)
    }).then((off) => {
      if (disposed) {
        off()
      } else {
        unlisten = off
      }
    })
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void gitlabStatus()
      .then((value) => {
        if (cancelled) {
          return
        }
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
        if (!cancelled) {
          setError(presentError(cause))
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const connected = await gitlabConfigure({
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
      const connected = await gitlabConnectFromGit({
        baseUrl,
        displayName: displayName || undefined,
      })
      setSession(connected)
      setHubTab('projects')
      onLinked?.()
      setEditing(false)
      setNotice(
        connected.credentialSource
          ? {
              key: 'forge.connect.notice.fromGit',
              params: { source: connected.credentialSource },
            }
          : { key: 'forge.connect.notice.fromGitFallback' },
      )
    } catch (cause) {
      setError(presentError(cause))
    } finally {
      setBusy(false)
    }
  }

  async function pollDeviceFlow(interval: number) {
    try {
      const result = await gitlabDeviceFlowPoll()
      if (result.status === 'connected' && result.session) {
        clearPoll()
        setDevice(null)
        setSession(result.session)
        setHubTab('projects')
        onLinked?.()
        setEditing(false)
        setNotice({ key: 'forge.connect.notice.oauthGitlab' })
        return
      }
      scheduleDevicePoll(result.interval ?? interval)
    } catch (cause) {
      clearPoll()
      setDevice(null)
      setError(presentError(cause))
    }
  }

  function scheduleDevicePoll(seconds: number) {
    clearPoll()
    pollTimer.current = window.setTimeout(
      () => void pollDeviceFlow(seconds),
      Math.max(1, seconds) * 1000,
    )
  }

  const startDeviceFlow = async () => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const started = await gitlabDeviceFlowStart({
        baseUrl: baseUrl.trim() || undefined,
        displayName: displayName || undefined,
      })
      setDevice({
        userCode: started.userCode,
        verificationUri: started.verificationUri,
      })
      void openExternalUrl(started.verificationUri)
      scheduleDevicePoll(started.interval)
    } catch (cause) {
      setError(presentError(cause))
    } finally {
      setBusy(false)
    }
  }

  const cancelDeviceFlow = async () => {
    clearPoll()
    setDevice(null)
    await gitlabDeviceFlowCancel().catch((cause: unknown) =>
      setError(presentError(cause)),
    )
  }

  const disconnect = async () => {
    setBusy(true)
    setError(null)
    try {
      await gitlabDisconnect()
      setSession({ connected: false })
      onLinked?.()
      setEditing(false)
      setNotice({ key: 'forge.connect.notice.disconnected' })
    } catch (cause) {
      setError(presentError(cause))
    } finally {
      setBusy(false)
    }
  }

  const supportsDeviceFlow = !baseUrl.trim() || /^https:\/\/gitlab\.com(\/|$)/i.test(baseUrl.trim())

  return (
    <div className={styles.root} data-forge="gitlab">
      <ForgeHubHeader provider="gitlab" session={session} active={activeTab} count={catalogue.projects.length} scope={scope} repoId={repoId} link={catalogue.link} linkingReady={catalogue.linkingReady} onSelect={setHubTab} />
      <div className={styles.top} hidden={activeTab === 'reviews'}>
      <section className={styles.connection} role="tabpanel" id="gitlab-panel-connection" aria-labelledby="gitlab-tab-connection" hidden={activeTab !== 'connection'}>
        <header className={styles.header}>
          <h2>{t('forge.hub.connection')}</h2>
          <details className={styles.connectionGuide}><summary><AppIcon icon={ChevronRight} size={15} />{t('forge.hub.connectionGuide')}</summary>
          <p>
            <RichMessage
              template={t('forge.connect.gitlab.description')}
              parts={{
                api: <code>api</code>,
                readUser: <code>read_user</code>,
                readRepository: <code>read_repository</code>,
                gitCredentialFill: <code>git credential fill</code>,
                gitCredentials: <code>~/.git-credentials</code>,
              }}
            />
          </p>
        </details>
        </header>

        {session?.connected === false && !device && supportsDeviceFlow ? <div className={styles.connectPrompt}>
          <h3>{t('forge.hub.connectTitle', { provider: 'GitLab' })}</h3>
          <p>{t('forge.hub.connectHint')}</p>
          <button type="button" className={styles.primary} disabled={busy} onClick={() => void startDeviceFlow()}>
            {t('forge.connect.gitlab.deviceButton')}
          </button>
        </div> : null}
        {session && !session.connected && session.instance ? (
          <p className={styles.missingToken}>
            {t('forge.connect.missingToken', { url: session.instance.baseUrl })}
          </p>
        ) : null}

        {session === null && !error ? <p className={styles.empty} role="status">{t('common.loading')}</p> : session?.connected && !editing ? (
          <div className={styles.identity}>
            <span className={styles.badge}>{t('forge.connect.badge.connected')}</span>
            {session.credentialSource && session.credentialSource !== 'keychain' ? (
              <span className={styles.badge}>{t('forge.connect.badge.viaGit')}</span>
            ) : null}
            <strong>
              {session.user?.name ?? t('forge.connect.gitlab.connectedName')}
            </strong>
            {session.user ? <code>@{session.user.username}</code> : null}
            <span>{session.instance?.baseUrl ?? t('forge.connect.instanceActive')}</span>
            <span className={styles.identityActions}>
              <button type="button" onClick={() => setEditing(true)} disabled={busy}>
                {t('forge.connect.changeInstance')}
              </button>
              {session.credentialSource && session.credentialSource !== 'keychain' ? null : (
                <button type="button" onClick={() => setConfirmDisconnect(true)} disabled={busy}>
                  {t('forge.connect.disconnect')}
                </button>
              )}
            </span>
          </div>
        ) : device ? (
          <div className={styles.deviceFlow}>
            <p>
              <RichMessage
                template={t('forge.connect.gitlab.devicePrompt')}
                parts={{
                  url: (
                    <button
                      type="button"
                      className={styles.linkButton}
                      onClick={() => void openExternalUrl(device.verificationUri)}
                    >
                      {device.verificationUri.replace(/^https?:\/\//, '')}
                    </button>
                  ),
                }}
              />
            </p>
            <code className={styles.userCode}>{device.userCode}</code>
            <p className={styles.deviceWait}>
              {t('forge.connect.gitlab.deviceWaiting')}
            </p>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => void cancelDeviceFlow()}
            >
              {t('common.cancel')}
            </button>
          </div>
        ) : (
          <details className={styles.advanced} open={editing || !supportsDeviceFlow}>
              <summary><AppIcon icon={ChevronRight} size={15} />{t('forge.hub.manualConnection')}</summary>
            <form className={styles.form} onSubmit={submit}>
            {session?.connected ? (
              <p className={styles.notice}>
                {t('forge.connect.alreadyConnected')}
              </p>
            ) : null}
            <label>
              {t('forge.connect.urlLabel')}
              <input
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                placeholder="https://gitlab.example.com"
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
                required
              />
            </label>
            <p className={styles.tokenHelp}>
              <button
                type="button"
                className={styles.linkButton}
                onClick={() =>
                  void openExternalUrl(tokenCreateUrl('gitlab', baseUrl))
                }
              >
                {t('forge.connect.createToken')}
              </button>
            </p>
            <label>
              {t('forge.connect.displayNameLabel')}
              <input
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder={t('forge.connect.displayNamePlaceholderGitlab')}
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
            </details>
        )}

        {session?.connected &&
        !editing &&
        session.credentialSource &&
        session.credentialSource !== 'keychain' ? (
          <p className={styles.notice}>
            {t('forge.connect.tokenFromGit', { source: session.credentialSource })}
          </p>
        ) : null}

        {error ? <ErrorNotice error={error} /> : null}
        {notice ? (
          <p className={styles.notice}>{t(notice.key, notice.params)}</p>
        ) : null}
      </section>

        {session?.connected ? (
          <ForgeProjects provider="gitlab" catalogue={catalogue} repoId={repoId} scope={scope}
            active={activeTab === 'projects'} grouped={grouped} onGrouped={onGrouped}
            collapsedGroups={collapsedGroups} onToggleGroup={onToggleGroup} onLinked={onLinked} />
        ) : activeTab === 'projects' && (
          <ForgeDisconnected provider="gitlab" section="projects" loading={session === null} error={error}
            onConnect={() => setHubTab('connection')} />
        )}
      </div>
      {session?.connected ? (
        <div className={styles.reviews} role="tabpanel" id="gitlab-panel-reviews" aria-labelledby="gitlab-tab-reviews" hidden={activeTab !== 'reviews'}>
        <ReviewRequestsPanel
            key={catalogue.link?.projectId ?? 'no-link'}
            repositoryLink={catalogue.link}
            onAssociated={catalogue.rememberLink}
          api={gitlabForge}
          repoId={repoId}
          generation={generation}
          connected={session.connected}
          onRepositoryChanged={onLinked}
        />
        </div>
      ) : activeTab === 'reviews' && (
        <ForgeDisconnected provider="gitlab" section="reviews" loading={session === null} error={error}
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
