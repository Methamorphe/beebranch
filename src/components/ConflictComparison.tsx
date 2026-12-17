import { useLayoutEffect, useRef, type ReactNode } from 'react'
import styles from './p2.module.css'

type Side = { name: string; header: ReactNode; lines: ReactNode }

export function ConflictComparison({ sides, wrap }: { sides: [Side, Side]; wrap: boolean }) {
  const root = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const container = root.current!
    const panes = Array.from(container.querySelectorAll<HTMLElement>('[data-conflict-pane]'))
    // Give the shorter side the same scroll range without stretching short comparisons.
    const measure = () => {
      const travel = panes.map(pane => pane.firstElementChild!.getBoundingClientRect().width - pane.clientWidth)
      const limit = Math.min(...panes.map(pane => pane.clientWidth * 0.75))
      const extra = wrap ? 0 : Math.max(0, Math.min(limit, Math.max(...travel)))
      container.style.setProperty('--comparison-travel', `${Math.round(extra)}px`)
    }
    const observer = new ResizeObserver(measure)
    for (const pane of panes) {
      observer.observe(pane)
      observer.observe(pane.firstElementChild!)
    }
    measure()
    return () => observer.disconnect()
  }, [wrap])

  return (
    <div ref={root} className={styles.diff} data-wrap={wrap}>
      {sides.map(({ name, header, lines }, index) => (
        <div key={index} className={styles.comparisonSide}>
          {header}
          <div data-conflict-pane role="region" aria-label={name} tabIndex={0}
            className={styles.comparisonPane}
            onScroll={({ currentTarget }) => {
              const other = root.current?.querySelectorAll<HTMLElement>('[data-conflict-pane]')[1 - index]
              if (other && Math.abs(other.scrollLeft - currentTarget.scrollLeft) >= 1) {
                other.scrollLeft = currentTarget.scrollLeft
              }
            }}>
            <div className={styles.comparisonLines}>{lines}</div>
          </div>
        </div>
      ))}
    </div>
  )
}
