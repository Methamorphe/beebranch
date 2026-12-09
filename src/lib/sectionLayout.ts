import { useCallback, useEffect, useRef, useState } from 'react'
import { preferenceGet, preferenceSet } from '../ipc/commands'

/**
 * Stacked, collapsible sections of the « Fichiers » panel. Open sections
 * share the height by weight (flex-grow), so the split follows the window.
 */
export type SectionLayout = {
  collapsed: Record<string, boolean>
  weights: Record<string, number>
}

export const SECTION_LAYOUT_KEY = 'ui.status.sections'
const MIN_WEIGHT = 0.05
const MAX_WEIGHT = 20

const EMPTY: SectionLayout = { collapsed: {}, weights: {} }

export function parseSectionLayout(raw: string | null): SectionLayout {
  if (!raw) return EMPTY
  try {
    const value = JSON.parse(raw) as Partial<SectionLayout>
    const collapsed: Record<string, boolean> = {}
    const weights: Record<string, number> = {}
    if (value.collapsed && typeof value.collapsed === 'object') {
      for (const [id, flag] of Object.entries(value.collapsed)) {
        if (flag === true) collapsed[id] = true
      }
    }
    if (value.weights && typeof value.weights === 'object') {
      for (const [id, weight] of Object.entries(value.weights)) {
        if (typeof weight === 'number' && Number.isFinite(weight)) {
          weights[id] = Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, weight))
        }
      }
    }
    return { collapsed, weights }
  } catch {
    return EMPTY
  }
}

/**
 * New weights for two adjacent open sections after the boundary between them
 * moved so that the first one is `nextFirst` px tall. Their combined weight
 * and height are kept, so the other sections do not move.
 */
export function resizePair(
  weights: [number, number],
  heights: [number, number],
  nextFirst: number,
): [number, number] {
  const totalHeight = heights[0] + heights[1]
  const totalWeight = weights[0] + weights[1]
  if (totalHeight <= 0 || totalWeight <= 0) return weights
  const ratio = Math.min(1, Math.max(0, nextFirst / totalHeight))
  const first = totalWeight * ratio
  return [first, totalWeight - first]
}

export function useSectionLayout(defaults: Record<string, number>) {
  const [layout, setLayout] = useState<SectionLayout>(EMPTY)
  const touched = useRef(false)

  useEffect(() => {
    let cancelled = false
    void preferenceGet(SECTION_LAYOUT_KEY)
      .then((raw) => {
        // A change made before the stored value arrived wins.
        if (!cancelled && !touched.current) setLayout(parseSectionLayout(raw))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  // A drag fires on every pointer move: write the preference once it settles.
  const saveTimer = useRef<number | null>(null)
  const pending = useRef<SectionLayout | null>(null)
  const flush = useCallback(() => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
    saveTimer.current = null
    const next = pending.current
    pending.current = null
    if (next) void preferenceSet(SECTION_LAYOUT_KEY, JSON.stringify(next)).catch(() => undefined)
  }, [])
  useEffect(() => flush, [flush])

  const update = useCallback((change: (current: SectionLayout) => SectionLayout) => {
    touched.current = true
    setLayout((current) => {
      const next = change(current)
      pending.current = next
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(flush, 300)
      return next
    })
  }, [flush])

  const weightOf = useCallback(
    (id: string) => layout.weights[id] ?? defaults[id] ?? 1,
    [layout.weights, defaults],
  )

  const toggle = useCallback((id: string) => {
    update((current) => {
      const collapsed = { ...current.collapsed }
      if (collapsed[id]) delete collapsed[id]
      else collapsed[id] = true
      return { ...current, collapsed }
    })
  }, [update])

  const setWeights = useCallback((next: Record<string, number>) => {
    update((current) => ({ ...current, weights: { ...current.weights, ...next } }))
  }, [update])

  const resetWeights = useCallback((ids: string[]) => {
    update((current) => {
      const weights = { ...current.weights }
      for (const id of ids) delete weights[id]
      return { ...current, weights }
    })
  }, [update])

  return {
    isCollapsed: (id: string) => layout.collapsed[id] === true,
    weightOf,
    toggle,
    setWeights,
    resetWeights,
  }
}
