import { ChevronDown, FolderGit2, GitPullRequest, KeyRound, Link2 } from 'lucide-react'
import { useI18n } from '../i18n'
import type { GitlabSession, RepoLink, RepoView } from '../types/git'
import { AppIcon } from './IconSvg'
import { FORGE_NAMES, repoLabel, type ForgeProvider } from '../lib/forgeProjects'
import styles from './GitlabPanel.module.css'

export type ForgeHubTab = 'reviews' | 'projects' | 'connection'

export type ForgeHubScope = {
  repositories: RepoView[]
  onSelectRepository: (repoId: string) => void
}

type Props = {
  provider: ForgeProvider
  session: GitlabSession | null
  active: ForgeHubTab
  count: number
  scope: ForgeHubScope
  repoId: string | null
  link: RepoLink | null
  linkingReady: boolean
  onSelect: (tab: ForgeHubTab) => void
}

const TABS = [
  { id: 'projects', icon: FolderGit2 },
  { id: 'reviews', icon: GitPullRequest },
  { id: 'connection', icon: KeyRound },
] as const

export function ForgeHubHeader({ provider, session, active, count, scope, repoId, link, linkingReady, onSelect }: Props) {
  const { t } = useI18n()
  const label = FORGE_NAMES[provider]
  const repo = scope.repositories.find(({ repo }) => repo.repoId === repoId)
  return <>
    <header className={styles.hubHeader}>
      <div className={styles.hubHeading}>
        <h2>{label}</h2>
        {session?.instance && <p title={session.instance.baseUrl}>
          {session.instance.displayName && session.instance.displayName !== label ? session.instance.displayName : session.instance.baseUrl}
        </p>}
      </div>
      <div className={styles.account}>
        {session?.connected && session.user &&
          <strong title={session.user.name || session.user.username}>{session.user.name || session.user.username}</strong>}
        {session && <span className={styles.connectionState} data-connected={session.connected}>
          <i aria-hidden="true" />{t(session.connected ? 'forge.connect.badge.connected' : 'forge.hub.disconnected')}
        </span>}
      </div>
    </header>
    <div className={styles.hubTabs} role="tablist" aria-label={label}>
      {TABS.map(({ id: tab, icon }) => <button key={tab} type="button"
        role="tab" id={`${provider}-tab-${tab}`} aria-controls={`${provider}-panel-${tab}`}
        aria-selected={active === tab} tabIndex={active === tab ? 0 : -1}
        onClick={() => onSelect(tab)}
        onKeyDown={(event) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
          event.preventDefault()
          const tabs = Array.from(event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('button'))
          const index = tabs.indexOf(event.currentTarget)
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
            : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
          tabs[next]?.click()
          tabs[next]?.focus()
        }}>
        <AppIcon icon={icon} size={16} />
        {tab === 'reviews' ? t(provider === 'gitlab' ? 'forge.gitlab.title' : 'forge.github.title')
          : t(tab === 'projects' ? 'forge.hub.projects' : 'forge.hub.connection')}
        {tab === 'projects' && session?.connected && count > 0 && <span>{count}</span>}
      </button>)}
    </div>
    {session?.connected && active !== 'connection' && <section className={styles.repoContext} aria-label={t('forge.hub.association')}>
      <div className={styles.repoContextField}>
        <span>{t('forge.hub.localRepository')}</span>
        {repo && scope.repositories.length > 1 ? <span className={styles.repoPicker}>
          <select aria-label={t('forge.hub.localRepository')} value={repoId ?? ''}
            onChange={(event) => scope.onSelectRepository(event.target.value)}>
            {scope.repositories.map((entry) => <option key={entry.repo.repoId} value={entry.repo.repoId}>
              {repoLabel(entry, scope.repositories)}
            </option>)}
          </select>
          <AppIcon icon={ChevronDown} size={15} />
        </span> : <strong title={repo?.repo.worktree}>{repo?.repo.name ?? t('forge.hub.noLocalRepository')}</strong>}
      </div>
      <AppIcon icon={Link2} size={17} />
      <div className={styles.repoContextField}>
        <span>{t('forge.hub.remoteRepository')}</span>
        <strong>{link?.pathWithNamespace || t(repo && !linkingReady ? 'common.loading' : 'forge.hub.notAssociated')}</strong>
      </div>
    </section>}
  </>
}
