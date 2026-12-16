import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { clamp } from '../lib/layout'
import { t } from '../i18n'
import styles from './Resizer.module.css'

type Props = {
  label: string
  value: number
  min: number
  max: number
  /**
   * Side of the handle the resizable panel sits on: `right`/`bottom` grow
   * the value when dragging right/down, `left`/`top` shrink it.
   */
  side: 'left' | 'right' | 'top' | 'bottom'
  /** `vertical` (default) splits columns; `horizontal` splits stacked rows. */
  orientation?: 'vertical' | 'horizontal'
  onChange: (value: number) => void
  onReset?: () => void
  className?: string
  style?: CSSProperties
}

/** Splitter: drag, arrow keys (Shift for a wider step), or reset. */
export function Resizer({
  label,
  value,
  min,
  max,
  side,
  orientation = 'vertical',
  onChange,
  onReset,
  className,
  style,
}: Props) {
  const [dragging, setDragging] = useState(false)
  const start = useRef({ position: 0, value: 0 })
  const ceiling = Math.max(min, max)
  const horizontal = orientation === 'horizontal'
  const direction = side === 'right' || side === 'bottom' ? 1 : -1
  // The parent re-renders on every width change; keep the drag listeners and
  // the body cursor stable for the whole gesture.
  const live = useRef({ onChange, min, ceiling, direction, horizontal })
  useEffect(() => {
    live.current = { onChange, min, ceiling, direction, horizontal }
  })

  useEffect(() => {
    if (!dragging) return
    const move = (event: PointerEvent) => {
      const latest = live.current
      const position = latest.horizontal ? event.clientY : event.clientX
      const delta = (position - start.current.position) * latest.direction
      latest.onChange(
        clamp(start.current.value + delta, latest.min, latest.ceiling),
      )
    }
    const stop = () => setDragging(false)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    const previousCursor = document.body.style.cursor
    const previousSelect = document.body.style.userSelect
    document.body.style.cursor = live.current.horizontal ? 'row-resize' : 'col-resize'
    document.body.style.userSelect = 'none'
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousSelect
    }
  }, [dragging])

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 32 : 8
    const [less, more] = horizontal ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']
    if (event.key === less || event.key === more) {
      event.preventDefault()
      const delta = (event.key === more ? 1 : -1) * direction * step
      onChange(clamp(value + delta, min, ceiling))
      return
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      onChange(event.key === 'Home' ? min : ceiling)
    }
  }

  return (
    <div
      className={`${styles.handle} ${className ?? ''}`}
      style={style}
      role="separator"
      aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      data-orientation={orientation}
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={ceiling}
      aria-valuetext={`${Math.round(value)} px`}
      tabIndex={0}
      data-dragging={dragging ? 'true' : undefined}
      title={t('shell.resizer.hint', { label })}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        start.current = { position: horizontal ? event.clientY : event.clientX, value }
        setDragging(true)
      }}
      onKeyDown={onKeyDown}
      onDoubleClick={() => onReset?.()}
    />
  )
}
