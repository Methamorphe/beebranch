/**
 * Headless checks for the conflict resolver's pure logic: undecided regions
 * keep their markers, presets assemble the right lines, and sides are named
 * from the marker labels. No frontend test runner in the repo.
 * Run: node --experimental-strip-types scripts/conflict-resolution-check.ts
 */
import assert from 'node:assert/strict'
import {
  assembleRegions,
  choiceKind,
  countMarkers,
  firstMarkerLine,
  pairConflictLines,
  presetChoice,
  regionSpans,
  sideNames,
  sortieWindow,
} from '../src/components/conflictResolution.ts'
import type { ConflictRegion, ConflictView } from '../src/types/git.ts'

const working = [
  'name: app',
  '<<<<<<< Updated upstream',
  'version: 1.13',
  '=======',
  'version: 1.28',
  '>>>>>>> Stashed changes',
  'sdk: 3',
  '<<<<<<< Updated upstream',
  'a',
  '=======',
  'b',
  '>>>>>>> Stashed changes',
  '',
].join('\n')

const regions: ConflictRegion[] = [
  { index: 0, start: 2, end: 6, ours: ['version: 1.13'], base: [], theirs: ['version: 1.28'],
    oursLabel: 'Updated upstream', theirsLabel: 'Stashed changes' },
  { index: 1, start: 8, end: 12, ours: ['a'], base: [], theirs: ['b'],
    oursLabel: 'Updated upstream', theirsLabel: 'Stashed changes' },
]

// Nothing decided: the result is the working file, markers included.
assert.equal(assembleRegions(working, regions, {}), working)
assert.equal(countMarkers(working), 6)

// One decided, one pending: only the pending block keeps markers.
const partial = assembleRegions(working, regions, { 0: presetChoice(regions[0], 'theirs') })
assert.ok(partial.startsWith('name: app\nversion: 1.28\nsdk: 3\n<<<<<<< '))
assert.equal(countMarkers(partial), 3)

// Both decided: marker-free, trailing newline preserved.
const full = assembleRegions(working, regions, {
  0: presetChoice(regions[0], 'ours'),
  1: presetChoice(regions[1], 'both'),
})
assert.equal(full, 'name: app\nversion: 1.13\nsdk: 3\na\nb\n')
assert.equal(countMarkers(full), 0)

// The same selected order reaches the output preview and the saved file.
const reversed = { 0: { ...presetChoice(regions[0], 'both'), theirsFirst: true } }
assert.ok(assembleRegions(working, regions, reversed).startsWith('name: app\nversion: 1.28\nversion: 1.13\n'))
assert.deepEqual(sortieWindow(working, regions, reversed, 0)
  .filter((line) => line.role === 'focus').map((line) => line.text), ['version: 1.28', 'version: 1.13'])


// Choice kinds round-trip, and partial line picks read as custom.
for (const kind of ['ours', 'theirs', 'both'] as const) {
  assert.equal(choiceKind(presetChoice(regions[0], kind)), kind)
}
assert.equal(choiceKind({ ours: [false], theirs: [false], base: false }), 'custom')
const diff3: ConflictRegion = { ...regions[0], base: ['version: 1.27'] }
assert.equal(choiceKind(presetChoice(diff3, 'base')), 'base')
assert.ok(assembleRegions(working, [diff3], { 0: presetChoice(diff3, 'base') }).includes('version: 1.27'))

// Side names.
const view = (oursLabel: string, theirsLabel: string): ConflictView => ({
  path: 'pubspec.yaml', binary: false, tooLarge: false, eol: 'lf', hasMarkers: true,
  markerLines: [], resolved: false,
  regions: [{ ...regions[0], oursLabel, theirsLabel }],
})
const master = { kind: 'branch' as const, name: 'master' }
assert.deepEqual(sideNames(view('Updated upstream', 'Stashed changes'), master, undefined),
  { source: 'stash', ours: 'master' })
assert.deepEqual(sideNames(view('HEAD', 'feature'), master, { kind: 'merge' }),
  { source: 'merge', ours: 'master', theirs: 'feature' })
assert.deepEqual(sideNames(view('HEAD', 'abc1234 (fix)'), master, { kind: 'rebase', variant: 'merge' }),
  { source: 'rebase', theirs: 'abc1234 (fix)' })
assert.deepEqual(sideNames(view('HEAD', 'abc1234 (fix)'), master, { kind: 'sequencer', sequencer: 'cherryPick' }),
  { source: 'cherryPick', ours: 'master', theirs: 'abc1234 (fix)' })
assert.deepEqual(sideNames(null, { kind: 'detached', sha: 'abc' }, undefined), { source: 'unknown', ours: undefined, theirs: undefined })

// Only the tokens that differ are marked; a shared closing line stays plain.
const paired = pairConflictLines(
  ['export function renew(token: string) {', '  return client.post("/renew", { token })', '}'],
  ['export function refresh(token: string) {', '  return client.post("/refresh", { token })', '}'],
)
assert.equal(paired.length, 3)
assert.equal(paired[2]?.ours.kind, 'same')
assert.ok(paired[0]?.ours.tokens.some((token) => token.changed && token.text === 'renew'))
assert.ok(paired[0]?.theirs.tokens.some((token) => token.changed && token.text === 'refresh'))
assert.ok(paired[1]?.ours.tokens.some((token) => !token.changed && token.text === 'return'))
const extra = pairConflictLines(['only ours'], [])
assert.equal(extra[0]?.ours.kind, 'change')
assert.equal(extra[0]?.theirs.kind, 'pad')

// The output window frames the chosen lines and leaves an undecided block empty.
const decided = sortieWindow(working, regions, { 0: presetChoice(regions[0], 'ours') }, 0)
assert.deepEqual(decided.map((line) => [line.role, line.text]), [
  ['context', 'name: app'],
  ['focus', 'version: 1.13'],
  ['context', 'sdk: 3'],
  ['context', '<<<<<<< Updated upstream'],
])
const waiting = sortieWindow(working, regions, {}, 0)
assert.equal(waiting.find((line) => line.role === 'pending')?.number, 2)
assert.equal(waiting.find((line) => line.role === 'pending')?.end, 6)
assert.equal(waiting.some((line) => line.role === 'focus'), false)

// Editor focus: spans match the assembled text, whatever was decided before.
const spansUndecided = regionSpans(regions, {})
assert.deepEqual(spansUndecided[0], { start: 2, end: 6 })
assert.deepEqual(spansUndecided[1], { start: 8, end: 12 })
const picked = { 0: presetChoice(regions[0], 'ours') }
const spansPicked = regionSpans(regions, picked)
assert.deepEqual(spansPicked[0], { start: 2, end: 2 })
assert.deepEqual(spansPicked[1], { start: 4, end: 8 })
const assembled = assembleRegions(working, regions, picked).split('\n')
assert.equal(assembled[spansPicked[0].start - 1], 'version: 1.13')
assert.equal(assembled[spansPicked[1].start - 1], '<<<<<<< Updated upstream')
assert.equal(firstMarkerLine(assembleRegions(working, regions, picked)), 4)
assert.equal(firstMarkerLine('no markers\nhere'), null)

console.log('conflict-resolution-check: ok')
