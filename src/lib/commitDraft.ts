/**
 * Commit message drafts, shared by the commit panel and the WIP row of the
 * history graph.
 *
 * The draft outlives both components (switching views, closing the inspector)
 * and both editors observe the same value, so typing in the graph is visible
 * in the panel and vice versa.
 *
 * Each draft is mirrored in `localStorage` under the repository id (derived
 * from its worktree path), so a message being written survives a restart of
 * the application. An empty draft removes the entry.
 */

import { useCallback, useSyncExternalStore } from 'react'

type Listener = () => void

const STORAGE_PREFIX = 'ui.commitDraft.'

const drafts = new Map<string, string>()
const listeners = new Map<string, Set<Listener>>()

function loadStoredDraft(repoId: string): string {
  try {
    return window.localStorage.getItem(STORAGE_PREFIX + repoId) ?? ''
  } catch {
    return ''
  }
}

function storeDraft(repoId: string, message: string): void {
  try {
    if (message === '') window.localStorage.removeItem(STORAGE_PREFIX + repoId)
    else window.localStorage.setItem(STORAGE_PREFIX + repoId, message)
  } catch {
    // Storage unavailable or full: the in-memory draft still works.
  }
}

export function readCommitDraft(repoId: string): string {
  if (!repoId) return ''
  let draft = drafts.get(repoId)
  if (draft === undefined) {
    draft = loadStoredDraft(repoId)
    drafts.set(repoId, draft)
  }
  return draft
}

export function writeCommitDraft(repoId: string, message: string): void {
  if (!repoId || readCommitDraft(repoId) === message) return
  drafts.set(repoId, message)
  storeDraft(repoId, message)
  listeners.get(repoId)?.forEach((listener) => listener())
}

export function seedCommitDraft(repoId: string, message: string): void {
  if (!drafts.has(repoId) && message) writeCommitDraft(repoId, message)
}

const RECENT_PREFIX = 'ui.commitRecent.'
const RECENT_LIMIT = 10

/** Messages committed from the panel, newest first, for reuse. */
export function readRecentCommitMessages(repoId: string): string[] {
  if (!repoId) return []
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(RECENT_PREFIX + repoId) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

export function rememberCommitMessage(repoId: string, message: string): void {
  const trimmed = message.trim()
  if (!repoId || !trimmed) return
  const next = [trimmed, ...readRecentCommitMessages(repoId).filter((item) => item !== trimmed)].slice(0, RECENT_LIMIT)
  try {
    window.localStorage.setItem(RECENT_PREFIX + repoId, JSON.stringify(next))
  } catch {
    // Storage unavailable: the list simply stays as it was.
  }
}

export function subscribeCommitDraft(
  repoId: string,
  listener: Listener,
): () => void {
  const set = listeners.get(repoId) ?? new Set<Listener>()
  set.add(listener)
  listeners.set(repoId, set)
  return () => {
    set.delete(listener)
    if (set.size === 0) listeners.delete(repoId)
  }
}

/** Read and write the draft of `repoId`, re-rendering on external changes. */
export function useCommitDraft(repoId: string): [string, (next: string) => void] {
  const subscribe = useCallback(
    (listener: Listener) => subscribeCommitDraft(repoId, listener),
    [repoId],
  )
  const message = useSyncExternalStore(
    subscribe,
    () => readCommitDraft(repoId),
    () => '',
  )
  const setMessage = useCallback(
    (next: string) => writeCommitDraft(repoId, next),
    [repoId],
  )
  return [message, setMessage]
}
