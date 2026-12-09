import { useCallback, useEffect, useRef, useState } from 'react'
import {
  azureProjectsPage, azureRepoLink, azureRepoLinkGet, azureRepoLinkManual,
  githubProjectsPage, githubRepoLink, githubRepoLinkGet, githubRepoLinkManual,
  gitlabProjectsPage, gitlabRepoLink, gitlabRepoLinkGet, gitlabRepoLinkManual,
} from '../ipc/commands'
import { presentError, type PresentedError } from '../ipc/client'
import type { GitlabProject, GitlabSession, RepoLink } from '../types/git'
import type { ForgeProvider } from '../lib/forgeProjects'

const feeds = {
  azure: { page: azureProjectsPage, link: azureRepoLink, get: azureRepoLinkGet, save: azureRepoLinkManual },
  github: { page: githubProjectsPage, link: githubRepoLink, get: githubRepoLinkGet, save: githubRepoLinkManual },
  gitlab: { page: gitlabProjectsPage, link: gitlabRepoLink, get: gitlabRepoLinkGet, save: gitlabRepoLinkManual },
}

export function useForgeProjects(provider: ForgeProvider, repoId: string | null, session: GitlabSession | null) {
  const feed = feeds[provider]
  const [page, setPage] = useState<{
    instance: string | null
    projects: GitlabProject[]
    nextPage?: number
    search: string
    cached: boolean
  } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<PresentedError | null>(null)
  const [linked, setLinked] = useState<{ scope: string; link: RepoLink | null } | null>(null)
  const request = useRef(0)
  const instance = session?.connected ? (session.instance?.id ?? '') : null
  const scope = repoId && instance !== null ? JSON.stringify([instance, repoId]) : null

  const load = useCallback(async (number = 1, query = '') => {
    const current = ++request.current
    setLoading(true)
    setError(null)
    try {
      const result = await feed.page({ page: number, search: query || undefined, perPage: 50 })
      if (current !== request.current) return
      setPage((previous) => ({
        instance,
        projects: number === 1 ? result.items
          : [...new Map([...(previous?.projects ?? []), ...result.items].map((project) => [project.id, project])).values()],
        search: query,
        nextPage: result.nextPage,
        cached: result.fromCache,
      }))
    } catch (cause) {
      if (current === request.current) setError(presentError(cause))
    } finally {
      if (current === request.current) setLoading(false)
    }
  }, [feed, instance])

  useEffect(() => {
    if (instance !== null) void load()
    else {
      setPage(null)
      setLoading(false)
    }
    return () => { request.current += 1 }
  }, [instance, load])

  useEffect(() => {
    if (!scope || !repoId) return
    let disposed = false
    void (async () => {
      try {
        const previous = await feed.get(repoId)
        if (disposed) return
        const link = previous ?? await feed.link(repoId)
        if (!disposed) setLinked({ scope, link })
      } catch {
        // A repository can legitimately have no forge remote to discover.
        if (!disposed) setLinked({ scope, link: null })
      }
    })()
    return () => { disposed = true }
  }, [feed, repoId, scope])

  const visible = page?.instance === instance ? page : null
  return {
    projects: visible?.projects ?? [], nextPage: visible?.nextPage, search: visible?.search ?? '',
    cached: visible?.cached ?? false, loading, error, load,
    link: scope && linked?.scope === scope ? linked.link : null,
    linkingReady: Boolean(scope && linked?.scope === scope),
    rememberLink(link: RepoLink) {
      if (scope) setLinked({ scope, link })
    },
    async associate(projectId: number) {
      if (!repoId || !scope) return
      const link = await feed.save(repoId, projectId)
      setLinked({ scope, link })
      return link
    },
  }
}
