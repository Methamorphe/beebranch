import type { GraphRow } from '../types/git'

export type GraphPin = { row: number; lane: number } | null

function swappedLane(lane: number, pin: GraphPin) {
  if (!pin) return lane
  if (lane === 0) return pin.lane
  if (lane === pin.lane) return 0
  return lane
}

/** Column a rail is drawn in at `index`: below a pinned tip, column 0 and the
 * pinned lane trade places. */
function railColumn(lane: number, index: number, pin: GraphPin) {
  return pin && index > pin.row ? swappedLane(lane, pin) : lane
}

/** Column a node is drawn in at `index`: the pinned tip already sits in column 0. */
function nodeColumn(lane: number, index: number, pin: GraphPin) {
  return pin && index >= pin.row ? swappedLane(lane, pin) : lane
}

/**
 * Column the working-tree marker sits in, above the HEAD commit at `headIndex`.
 *
 * The marker stays in HEAD's column when nothing is drawn there between the
 * top of the history and HEAD. When a newer commit occupies that column (a
 * branch started from HEAD continues its first-parent lane), the marker moves
 * to the first free column right of HEAD, so it never reads as sitting on the
 * other branch: the dashed link then runs down that column to HEAD's row.
 */
export function graphWipLane(rows: GraphRow[], headIndex: number, pin: GraphPin): number | null {
  const head = rows[headIndex]
  if (headIndex < 0 || !head) return null
  const headLane = nodeColumn(head.nodeLane, headIndex, pin)
  const occupied = new Set<number>()
  for (let index = 0; index <= headIndex; index += 1) {
    const row = rows[index]
    if (!row) continue
    const boundary = pin !== null && index === pin.row
    for (const rail of row.rails) {
      // On HEAD's row only what comes down from above can cross the link.
      if (index === headIndex && !rail.fromTop) continue
      occupied.add(railColumn(rail.lane, index, pin))
      if (boundary && index < headIndex) occupied.add(swappedLane(rail.lane, pin))
    }
    if (index < headIndex) occupied.add(nodeColumn(row.nodeLane, index, pin))
  }
  if (!occupied.has(headLane)) return headLane
  let lane = headLane + 1
  while (occupied.has(lane)) lane += 1
  return lane
}
