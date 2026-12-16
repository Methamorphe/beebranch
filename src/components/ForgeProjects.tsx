import { useState } from 'react'
import { Check, ChevronDown, ChevronRight, GitBranch, Link2, Search } from 'lucide-react'
import beeMark from '../assets/bee-mark-animated.svg'
import { formatDate, useI18n, type MessageKey } from '../i18n'
import { presentError, type PresentedError } from '../ipc/client'
import { groupProjects, repoLabel, type ForgeProvider } from '../lib/forgeProjects'
import type { useForgeProjects } from '../hooks/useForgeProjects'
import type { GitlabProject } from '../types/git'
import { AppIcon } from './IconSvg'
import { ConfirmBar } from './ConfirmBar'
import { ErrorNotice } from './ui/ErrorNotice'
import type { ForgeHubScope } from './ForgeHubHeader'
import styles from './GitlabPanel.module.css'

const COPY = {
  azure: ['groupByAzure', 'ungroupedAzure', 'searchAriaAzure', 'searchPlaceholderAzure', 'emptyAzure'],
  github: ['groupByGithub', 'ungroupedGithub', 'searchAriaGithub', 'searchPlaceholderGithub', 'emptyGithub'],
  gitlab: ['groupByGitlab', 'ungroupedGitlab', 'searchAriaGitlab', 'searchPlaceholderGitlab', 'emptyGitlab'],
} as const

export type ForgePanelProps = {
  repoId: string | null
  generation: number
  scope: ForgeHubScope
  hubTab: 'reviews' | 'projects' | 'connection'
  onHubTab: (tab: ForgePanelProps['hubTab']) => void
  onLinked?: () => void
  onSessionChange: (connected: boolean | null) => void
  grouped: boolean
  onGrouped: (grouped: boolean) => void
  collapsedGroups: ReadonlySet<string>
  onToggleGroup: (key: string) => void
}

export function ForgeProjects({ provider, catalogue, repoId, scope, active, grouped, onGrouped, collapsedGroups, onToggleGroup, onLinked }: {
  provider: ForgeProvider
  catalogue: ReturnType<typeof useForgeProjects>
  repoId: string | null
  scope: ForgeHubScope
  active: boolean
  grouped: boolean
  onGrouped: (grouped: boolean) => void
  collapsedGroups: ReadonlySet<string>
  onToggleGroup: (key: string) => void
  onLinked?: () => void
}) {
  const { t } = useI18n()
  const [search, setSearch] = useState('')
  const [pending, setPending] = useState<GitlabProject | null>(null)
  const [linkBusy, setLinkBusy] = useState(false)
  const [linkError, setLinkError] = useState<PresentedError | null>(null)
  const [linkedNotice, setLinkedNotice] = useState<string | null>(null)
  const copy = (index: number) => t(`forge.projects.${COPY[provider][index]}` as MessageKey)
  const target = scope.repositories.find(({ repo }) => repo.repoId === repoId)
  const local = target ? repoLabel(target, scope.repositories) : t('forge.hub.localRepository')
  const error = linkError ?? catalogue.error
  const initialLoad = catalogue.projects.length === 0
  const loading = catalogue.loading && (
    <div className={styles.catalogueLoading} role="status" data-initial={initialLoad}>
      <img src={beeMark} width={initialLoad ? 64 : 28} height={initialLoad ? 64 : 28} alt="" />
      <span>{t('forge.projects.loading')}</span>
    </div>
  )

  const associate = async () => {
    if (!pending || linkBusy) return
    setLinkBusy(true)
    setLinkError(null)
    try {
      const link = await catalogue.associate(pending.id)
      if (link) {
        setLinkedNotice(link.pathWithNamespace)
        onLinked?.()
      }
      setPending(null)
    } catch (cause) {
      setLinkError(presentError(cause))
      setPending(null)
    } finally {
      setLinkBusy(false)
    }
  }

  return <section className={styles.projects} role="tabpanel" id={`${provider}-panel-projects`}
    aria-labelledby={`${provider}-tab-projects`} hidden={!active} aria-busy={catalogue.loading}>
    <header className={styles.projectsHeader}>
      <form className={styles.search} onSubmit={(event) => {
        event.preventDefault()
        void catalogue.load(1, search.trim())
      }}>
        <label className={styles.searchField}>
          <AppIcon icon={Search} size={16} />
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={copy(3)} aria-label={copy(2)} />
        </label>
        <button type="submit">{t('forge.projects.searchSubmit')}</button>
      </form>
      <label className={styles.groupToggle}>
        <input type="checkbox" checked={grouped} onChange={(event) => onGrouped(event.target.checked)} />
        {copy(0)}
      </label>
      {!initialLoad && loading}
    </header>
    {error && <ErrorNotice error={error} />}
    {catalogue.cached && <p className={styles.notice} role="status">{t('forge.connect.notice.cached')}</p>}
    {linkedNotice && <p className={styles.notice} role="status">{t('forge.projects.linked', { path: linkedNotice, id: catalogue.link?.projectId ?? '' })}</p>}
    <div className={styles.list}>
      {!catalogue.loading && !error && catalogue.projects.length === 0 && <p className={styles.empty}>{copy(4)}</p>}
      {(grouped ? groupProjects(catalogue.projects) : [{ key: '', items: catalogue.projects }]).map(({ key, items }) => {
        const collapsed = grouped && collapsedGroups.has(key)
        const label = key || copy(1)
        return <div key={key || 'all'}>
          {grouped && <button type="button" className={styles.groupHeading} aria-expanded={!collapsed}
            aria-label={t('forge.projects.groupAria', { name: label, count: items.length })}
            onClick={() => onToggleGroup(key)}>
            <AppIcon icon={collapsed ? ChevronRight : ChevronDown} size={15} />
            <span>{label}</span><span className={styles.groupCount}>{items.length}</span>
          </button>}
          {!collapsed && items.map((project) => {
            const linked = catalogue.link?.projectId === project.id
            return <article key={project.id} className={styles.project}>
              <div><strong>{project.name}</strong><code>{project.pathWithNamespace}</code></div>
              <div className={styles.projectMeta}>
                <span className={styles.branch}><AppIcon icon={GitBranch} size={13} />{project.defaultBranch ?? t('forge.projects.defaultBranchUnknown')}</span>
                {project.lastActivityAt && <span>{formatDate(new Date(project.lastActivityAt))}</span>}
                <span className={styles.url} title={project.webUrl}>{project.webUrl}</span>
              </div>
              {linked ? <span className={styles.linkedProject}><AppIcon icon={Check} size={15} />{t('forge.hub.associated')}</span> : repoId && (
                <button type="button" className={styles.more} disabled={!catalogue.linkingReady || linkBusy}
                  aria-label={t('forge.hub.associateNamed', { remote: project.pathWithNamespace })}
                  onClick={() => { setLinkedNotice(null); setLinkError(null); setPending(project) }}>
                  <AppIcon icon={Link2} size={15} />{t('forge.hub.associate')}
                </button>
              )}
            </article>
          })}
        </div>
      })}
      {initialLoad && loading}
    </div>
    {catalogue.nextPage && <button type="button" className={styles.more} disabled={catalogue.loading}
      onClick={() => { if (catalogue.nextPage) void catalogue.load(catalogue.nextPage, catalogue.search) }}>
      {t('forge.projects.nextPage', { page: catalogue.nextPage })}
    </button>}
    <ConfirmBar open={Boolean(pending) && active} title={t('forge.hub.associateTitle', { local, remote: pending?.pathWithNamespace ?? '' })}
      consequence={catalogue.link
        ? t('forge.hub.associateReplace', { remote: catalogue.link.pathWithNamespace })
        : t('forge.hub.associateEffect')}
      confirmLabel={t('forge.hub.associateConfirm')} busy={linkBusy}
      onCancel={() => setPending(null)} onConfirm={() => void associate()} />
  </section>
}

export function ForgeDisconnected({ provider, section, loading, error, onConnect }: {
  provider: ForgeProvider
  section: 'projects' | 'reviews'
  loading: boolean
  error: PresentedError | null
  onConnect: () => void
}) {
  const { t } = useI18n()
  return <section className={styles.disconnected} role="tabpanel" id={`${provider}-panel-${section}`}
    aria-labelledby={`${provider}-tab-${section}`}>
    {error && <ErrorNotice error={error} />}
    {loading && !error ? <p role="status">{t('common.loading')}</p> : <>
      {!error && <p>{t('forge.hub.connectHint')}</p>}
      <button type="button" className={styles.primary} onClick={onConnect}>{t('forge.hub.configureConnection')}</button>
    </>}
  </section>
}
