// Run: node --experimental-strip-types scripts/graph-layout-check.ts
import assert from 'node:assert/strict'
import {
  MIN_MESSAGE_WIDTH,
  boundColumnWidths,
  clampColumnWidths,
  graphContentWidth,
  graphDisplayColumns,
  parseLayout,
} from '../src/lib/layout.ts'

const comfortable = boundColumnWidths({ refs: 140, graph: 64, author: 130, date: 150 })
assert.equal(comfortable.refs, 140)
assert.equal(comfortable.author, 130)
assert.equal(comfortable.date, 150)

const minInner = graphContentWidth(comfortable)
assert.equal(minInner, 140 + 64 + 130 + 150 + MIN_MESSAGE_WIDTH)
assert.ok(minInner > 400, 'a phone-sized graph pane still overflows and must scroll')
assert.ok(minInner < 900, 'a desktop history pane keeps every column without scrolling')

const narrowViewport = 400
const contentWidth = Math.max(narrowViewport, graphContentWidth(comfortable))
const scrolling = clampColumnWidths(contentWidth, comfortable)
assert.deepEqual(scrolling, comfortable, 'a narrow viewport keeps every column and scrolls')
assert.ok(contentWidth > narrowViewport)

const wide = clampColumnWidths(1600, comfortable)
assert.deepEqual(wide, comfortable)

const hiddenAuthor = boundColumnWidths({ ...comfortable, author: 0 })
assert.equal(hiddenAuthor.author, 0)
assert.equal(graphContentWidth(hiddenAuthor, MIN_MESSAGE_WIDTH), 140 + 64 + 0 + 150 + MIN_MESSAGE_WIDTH)

Object.defineProperty(globalThis, 'window', { value: { innerWidth: 1280 }, configurable: true })
const legacy = parseLayout(JSON.stringify({ graph: hiddenAuthor }))
assert.equal(legacy.graphAuthorVisible, true)
assert.equal(legacy.graph?.author, comfortable.author, 'a legacy zero width restores the default')
const hidden = parseLayout(JSON.stringify({ graphAuthorVisible: false, graph: { ...comfortable, author: 150 } }))
assert.equal(hidden.graphAuthorVisible, false)
assert.equal(hidden.graph?.author, 150, 'an explicit hide keeps the user’s preferred width')
assert.equal(graphDisplayColumns(700, comfortable, false).author, 0)
assert.deepEqual(graphDisplayColumns(1200, comfortable, true), comfortable, 'comfortable widths are kept when there is room')
const compact = graphDisplayColumns(550, comfortable, true)
assert.ok(compact.author >= 88 && graphContentWidth(compact) <= 550, 'compact defaults keep Author visible')
const savedDebugWidths = { refs: 260, graph: 260, author: 130, date: 200 }
const compactDebug = graphDisplayColumns(612, savedDebugWidths, true)
assert.ok(compactDebug.author >= 88 && graphContentWidth(compactDebug) <= 612, 'saved wide columns fit beside the inspector')
assert.deepEqual(graphDisplayColumns(1200, savedDebugWidths, true), savedDebugWidths, 'opening the inspector does not change saved widths')
assert.ok(graphContentWidth(graphDisplayColumns(400, comfortable, true)) > 400, 'very narrow graphs still scroll')

console.log('Graph layout: bound columns, content width and overflow-without-dropping passed.')
