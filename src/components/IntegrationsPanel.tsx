import { useCallback, useEffect, useRef, useState } from 'react'
import { azureStatus, githubStatus, gitlabStatus, preferenceGet, preferenceSet } from '../ipc/commands'
import { useI18n } from '../i18n'
import { FORGE_NAMES, type ForgeProvider } from '../lib/forgeProjects'
import { ForgeBrand } from './ForgeBrand'
import type { ForgeHubScope, ForgeHubTab } from './ForgeHubHeader'
import { AzurePanel } from './AzurePanel'
import { GithubPanel } from './GithubPanel'
import { GitlabPanel } from './GitlabPanel'
import styles from './IntegrationsPanel.module.css'

type Props = {
  provider: ForgeProvider
  repoId: string | null
  generation: number
  scope: ForgeHubScope
  section: ForgeHubTab
  onSection: (tab: ForgeHubTab) => void
  onLinked?: () => void
  onProvider: (provider: ForgeProvider) => void
}

const PANELS = { gitlab: GitlabPanel, github: GithubPanel, azure: AzurePanel }
const STATUS = { gitlab: gitlabStatus, github: githubStatus, azure: azureStatus }
const PROVIDERS: ForgeProvider[] = ['gitlab', 'github', 'azure']
const GROUP_KEY = 'ui.integrations.groupProjects'

type Connection = 'loading' | 'connected' | 'disconnected' | 'unavailable'
const CONNECTION_LABEL = {
  loading: 'common.loading',
  connected: 'forge.connect.badge.connected',
  disconnected: 'forge.hub.disconnected',
  unavailable: 'forge.hub.connectionUnavailable',
} as const

export function IntegrationsPanel({ provider, repoId, generation, scope, section, onSection, onLinked, onProvider }: Props) {
  const { t } = useI18n()
  const [connections, setConnections] = useState<Record<ForgeProvider, Connection>>({
    gitlab: 'loading', github: 'loading', azure: 'loading',
  })
  const [grouped, setGrouped] = useState(false)
  const groupEdited = useRef(false)
  const [collapsed, setCollapsed] = useState<Record<ForgeProvider, ReadonlySet<string>>>({
    gitlab: new Set(), github: new Set(), azure: new Set(),
  })

  useEffect(() => {
    let disposed = false
    void preferenceGet(GROUP_KEY).then((value) => {
      if (!disposed && !groupEdited.current) setGrouped(value === 'true')
    }).catch(() => undefined)
    return () => { disposed = true }
  }, [])

  useEffect(() => {
    let disposed = false
    for (const id of PROVIDERS) {
      void STATUS[id]().then((session) => {
        if (!disposed) setConnections((current) => current[id] === 'loading'
          ? { ...current, [id]: session.connected ? 'connected' : 'disconnected' }
          : current)
      }).catch(() => {
        if (!disposed) setConnections((current) => current[id] === 'loading'
          ? { ...current, [id]: 'unavailable' } : current)
      })
    }
    return () => { disposed = true }
  }, [])

  const onSessionChange = useCallback((connected: boolean | null) => {
    setConnections((current) => ({
      ...current,
      [provider]: connected === null ? 'unavailable' : connected ? 'connected' : 'disconnected',
    }))
  }, [provider])

  const Panel = PANELS[provider]
  return (
    <div className={styles.shell}>
      <div className={styles.layout}>
      <nav className={styles.providers} aria-label={t('forge.hub.providers')}>
        <span className={styles.railTitle} aria-hidden="true">{t('forge.hub.providers')}</span>
        {PROVIDERS.map((id) => (
          <button key={id} type="button" data-forge-link={id}
            aria-current={id === provider ? 'true' : undefined}
            onClick={() => onProvider(id)}>
            <ForgeBrand provider={id} />
            <span className={styles.providerCopy}>
              <strong>{FORGE_NAMES[id]}</strong>
              <small data-state={connections[id]}>{t(CONNECTION_LABEL[connections[id]])}</small>
            </span>
          </button>
        ))}
      </nav>
      <div className={styles.body}>
        <Panel repoId={repoId} generation={generation} scope={scope} onLinked={onLinked}
          hubTab={section} onHubTab={onSection} onSessionChange={onSessionChange}
          grouped={grouped} onGrouped={(next) => {
            groupEdited.current = true
            setGrouped(next)
            void preferenceSet(GROUP_KEY, String(next)).catch(() => undefined)
          }}
          collapsedGroups={collapsed[provider]} onToggleGroup={(key) => {
            setCollapsed((current) => {
              const next = new Set(current[provider])
              if (next.has(key)) next.delete(key)
              else next.add(key)
              return { ...current, [provider]: next }
            })
          }} />
      </div>
      </div>
    </div>
  )
}
