import { useEffect, useLayoutEffect, useRef } from 'react'
import p2 from './p2.module.css'

type Props = {
  value: string
  onChange?: (value: string) => void
  readOnly?: boolean
  disabled?: boolean
  ariaLabel: string
  /** Lines to bring into view and select; a new `key` re-focuses them. */
  focus?: { start: number; end: number; key: string } | null
}

/** Textarea with a line-number gutter that can jump to a span of lines. */
export function LineEditor({ value, onChange, disabled, readOnly, ariaLabel, focus }: Props) {
  const area = useRef<HTMLTextAreaElement | null>(null)
  const gutter = useRef<HTMLPreElement | null>(null)
  const count = value.split('\n').length
  const numbers = Array.from({ length: count }, (_, index) => index + 1).join('\n')
  const width = `${Math.max(2, String(count).length) + 1}ch`

  useLayoutEffect(() => {
    const el = area.current
    if (!el || !focus) return
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 19
    const lines = value.split('\n')
    const from = Math.max(0, Math.min(focus.start - 1, lines.length - 1))
    const to = Math.max(from, Math.min(focus.end - 1, lines.length - 1))
    const offset = lines.slice(0, from).join('\n').length + (from > 0 ? 1 : 0)
    const stop = offset + lines.slice(from, to + 1).join('\n').length
    el.focus({ preventScroll: true })
    el.setSelectionRange(offset, stop)
    el.scrollTop = Math.max(0, from * lineHeight - el.clientHeight / 3)
    if (gutter.current) gutter.current.scrollTop = el.scrollTop
    // Only a new key moves the view: typing must not yank the scroll back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.key])

  useEffect(() => {
    if (gutter.current && area.current) gutter.current.scrollTop = area.current.scrollTop
  }, [count])

  return (
    <div className={p2.lineEditor}>
      <pre ref={gutter} className={p2.lineGutter} style={{ width }} aria-hidden="true">
        {numbers}
      </pre>
      <textarea
        ref={area}
        className={p2.lineArea}
        value={value}
        disabled={disabled}
        readOnly={readOnly}
        wrap="off"
        spellCheck={false}
        aria-label={ariaLabel}
        onChange={(event) => onChange?.(event.target.value)}
        onScroll={(event) => {
          if (gutter.current) gutter.current.scrollTop = event.currentTarget.scrollTop
        }}
      />
    </div>
  )
}
