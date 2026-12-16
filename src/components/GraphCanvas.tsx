import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
  type ReactNode,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import type { CommitSummary, GraphRow, RefEntry } from '../types/git'
import {
  COLUMN_CEILINGS,
  COLUMN_FLOORS,
  DEFAULT_AUTHOR_WIDTH,
  MIN_VISIBLE_AUTHOR_WIDTH,
  MIN_MESSAGE_WIDTH,
  boundColumnWidths,
  graphContentWidth,
  graphDisplayColumns,
  type GraphColumnWidths,
} from '../lib/layout'
import { Resizer } from './Resizer'
import { GraphDropPicker, GraphRefPopover, type DropAnchor, type RefAnchor } from './GraphRefPopover'
import { useI18n, type I18n } from '../i18n'
import { preferenceGet } from '../ipc/commands'
import {
  GRAPH_DATE_PREFERENCE,
  applyStoredGraphDate,
  formatGraphCommitDate,
  getGraphDateFormat,
  graphDateEpoch,
  onGraphDateFormatChanged,
  type GraphDateFormat,
} from '../lib/graphDate'
import { refsInFolder } from '../lib/branchTree'
import {
  dropBranchesFromRefs,
  dropTargetsForCommit,
  foldCommitPills,
  graphCommitRefs,
  graphRefGroupKey,
  graphRefKind,
  graphRefLabel,
  graphRemoteGlyph,
  graphRemoteUrl,
  isCheckoutableRef,
  resolveGraphRef,
  type GraphRefKind,
  type GraphRemoteUrl,
} from '../lib/graphRefs'
import { graphBranchFocus, graphClosestBranches } from '../lib/graphBranchFocus'
import { authorAvatarStyle } from '../lib/authorAvatar'
import { parseHexColor, pillFill, readableTextColor } from '../lib/contrast'
import {
  ARCHIVE,
  AZURE_MARK,
  CIRCLE_DASHED,
  CLOUD,
  GITHUB_MARK,
  LAPTOP,
  GITLAB_MARK,
  TAG,
  strokeLucideIcon,
  type LucideCanvasNode,
} from '../lib/lucideCanvas'
import { ToolbarIcon } from './ToolbarIcon'
import { graphWipLane } from '../lib/graphWip'
import styles from './GraphCanvas.module.css'

export type MrBadge = {
  iid: number
  status: string
  state: string
}

/** Click modifiers that change what a row click means. Shift extends the
 * selection towards the previously picked commit; the platform modifier
 * (`⌘`/`Ctrl`) compares that commit with the clicked one only, skipping
 * everything in between. */
export type SelectModifiers = {
  shift: boolean
  meta: boolean
}

type Props = {
  worktreeRow?: ReactNode
  headerTools?: ReactNode
  columnWidths?: GraphColumnWidths | null
  authorVisible?: boolean
  onColumnWidthsChange?: (widths: GraphColumnWidths | null) => void
  commits: CommitSummary[]
  rows: GraphRow[]
  selected?: string
  reveal?: { sha: string; serial: number }
  /** Author email to keep at full opacity; other commits are dimmed. */
  highlightAuthor?: string | null
  /** SHAs matching the in-graph find query; drawn with a soft row tint. */
  findHits?: ReadonlySet<string>
  mrBadges?: Record<string, MrBadge>
  refEntries?: RefEntry[]
  remoteUrls?: GraphRemoteUrl[]
  checkoutDisabled?: boolean
  onCheckoutRef?: (raw: string) => void
  onSelect: (sha: string, modifiers: SelectModifiers) => void
  onContextMenu?: (commit: CommitSummary, stash: string | undefined, x: number, y: number) => void
  onRefContextMenu?: (entry: RefEntry, x: number, y: number) => void
  onRefDrop?: (source: RefEntry, target: RefEntry, x: number, y: number) => void
  branchTarget?: string | null
  branchName?: string
  onBranchName?: (value: string) => void
  onBranchSubmit?: () => void
  onBranchCancel?: () => void
  onBranchRequest?: (sha: string | null) => void
  onLoadMore: () => void
  loading: boolean
  generation: number
  theme?: string
  picked?: string[]
  /**
   * Branch pinned to the left: its lane is drawn in column 0 from `row` down,
   * so the lineage stays anchored whatever the graph does around it.
   */
  pin?: { row: number; lane: number } | null
}

const BRANCH_FOCUS_DELAY = 450
const UNFOCUSED_ALPHA = 0.22
/** Ghost chip drawn on a hovered commit that is not itself a branch tip. */
const GHOST_CHIP_ALPHA = 0.42
/** Chip-to-node stems of branches that are not HEAD, hovered, or focused. */
const INACTIVE_STEM_ALPHA = 0.2
const ROW_HEIGHT = 32
const OVERSCAN = 8
/** Edge band, in px, that scrolls the history while a branch chip is dragged. */
const DRAG_SCROLL_EDGE = 44
const DRAG_SCROLL_MIN = 6
const DRAG_SCROLL_EXTRA = 18
/** Comfortable-density graph node: initials disc plus lane ring, within 32 px rows. */
const AVATAR_NODE_RADIUS = 11
const AVATAR_LANE_RING = 2.25

/** Constant distance between two lanes: the graph column grows with the lane
 * count instead of squeezing every lane into a fixed width, which used to turn
 * a branched history into an unreadable ladder. */
const LANE_PITCH = 22

/** Lane centres inside the graph column, matching the canvas draw. */
function graphLaneLayout(col: { refs: number; graph: number }, maxLanes: number) {
  const pitch = Math.min(
    LANE_PITCH,
    Math.max(10, (col.graph - 16) / Math.max(1, maxLanes)),
  )
  const graphLeft =
    col.refs + Math.max(8, (col.graph - pitch * maxLanes) / 2) + pitch / 2
  return {
    pitch,
    graphLeft,
    laneX: (lane: number) => graphLeft + lane * pitch,
  }
}

/** After a branch is pinned, its lane and column 0 swap from that row down. */
function visualNodeLane(
  nodeLane: number,
  index: number,
  pin: { row: number; lane: number } | null,
) {
  if (!pin || index < pin.row) {
    return nodeLane
  }
  if (nodeLane === 0) {
    return pin.lane
  }
  if (nodeLane === pin.lane) {
    return 0
  }
  return nodeLane
}
/** Commit dot radius, measured from the benchmark client: 11 px across on a 28 px row. */
const NODE_RADIUS = 5.5
/** Half of the stash medallion: a dashed rounded square the width of a lane,
 * the node the benchmark client draws for a stash entry. */
const STASH_RADIUS = 10
/** Radius of the corner that turns a parent edge into its lane. */
const ELBOW_RADIUS = 7
const LANE_COLORS = [
  '#4c8dff',
  '#a970ff',
  '#2fd39a',
  '#ff5d6c',
  '#ffa236',
  '#ffd257',
  '#2bc3d9',
  '#f472b6',
]
const LIGHT_LANE_COLORS = [
  '#1f5fd0',
  '#6b3fc0',
  '#0d7a4f',
  '#c02a3a',
  '#9a4a05',
  '#7a6200',
  '#0a6b7a',
  '#a01f6b',
]

function isHeadCommit(commit: { refs: string[] }) {
  return commit.refs.some((raw) => raw === 'HEAD' || raw.startsWith('HEAD -> '))
}

function lanePalette(light: boolean) {
  return light ? LIGHT_LANE_COLORS : LANE_COLORS
}

/**
 * Column layout. The reference column follows the longest label (between 96
 * and 220 px). Columns keep their comfortable widths; a narrow viewport
 * scrolls horizontally instead of dropping the author or the labels.
 */
function defaultColumns(lanes: number, desiredRefs = 140): GraphColumnWidths {
  // Lanes need 22 px each plus a 9 px gutter on both sides: a two-lane history
  // stays at the 64 px floor, nine lanes take 216 px. The column grows with the
  // history instead of squeezing the lanes together.
  const graph = Math.min(COLUMN_CEILINGS.graph, Math.max(64, lanes * LANE_PITCH + 18))
  // Date and time on one line. 150 px fits a 12-hour system date
  // (`12/31/2026, 12:00 PM`, about 122 px at 12 px) plus the cell padding.
  const refs = Math.max(96, Math.min(desiredRefs, COLUMN_CEILINGS.refs))
  return boundColumnWidths({ refs, graph, author: DEFAULT_AUTHOR_WIDTH, date: 150 })
}

/** Linear blend used for branch-tinted rows. */
function mix(color: string, target: string, ratio: number) {
  const from = parseHexColor(color)
  const to = parseHexColor(target)
  if (!from || !to) return color
  const channel = (index: number) => Math.round(from[index]! + (to[index]! - from[index]!) * ratio)
  return `rgb(${channel(0)} ${channel(1)} ${channel(2)})`
}
function drawGraphAuthorNode(
  context: CanvasRenderingContext2D,
  nodeX: number,
  y: number,
  radius: number,
  laneColorValue: string,
  avatar: ReturnType<typeof authorAvatarStyle>,
  rowBackground: string,
  fontFamily: string,
  accentRing: boolean,
  accentColor: string,
) {
  const inner = Math.max(4, radius - AVATAR_LANE_RING)
  if (accentRing) {
    context.fillStyle = rowBackground
    context.beginPath()
    context.arc(nodeX, y, radius + 2.4, 0, Math.PI * 2)
    context.fill()
  }
  context.fillStyle = laneColorValue
  context.beginPath()
  context.arc(nodeX, y, radius, 0, Math.PI * 2)
  context.fill()
  context.fillStyle = avatar.fill
  context.beginPath()
  context.arc(nodeX, y, inner, 0, Math.PI * 2)
  context.fill()
  context.fillStyle = avatar.label
  context.font = `600 ${Math.max(8, Math.round(inner * 0.92))}px ${fontFamily}`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(avatar.initials, nodeX, y + 0.5)
  context.textAlign = 'left'
  context.textBaseline = 'alphabetic'
  if (accentRing) {
    context.strokeStyle = accentColor
    context.lineWidth = 1.5
    context.beginPath()
    context.arc(nodeX, y, radius + 3.2, 0, Math.PI * 2)
    context.stroke()
    context.lineWidth = 2
  }
}

function fitText(context: CanvasRenderingContext2D, text: string, width: number) {
  if (width <= 0) return ''
  if (context.measureText(text).width <= width) return text
  let low = 0, high = text.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (context.measureText(text.slice(0, middle) + '…').width <= width) low = middle
    else high = middle - 1
  }
  return text.slice(0, low) + '…'
}

type FrameStats = {
  p50: number
  p95: number
  missed: number
}

/** All refs shown on one row, in draw order. */
type BadgeRef = {
  raw: string
  label: string
  kind: GraphRefKind
  /** Remotes folded into this pill, with the URL used to pick the forge mark. */
  remotes: { name: string; url?: string }[]
}

const BADGE_ICON_WIDTH = 12
/** Horizontal pitch between two glyphs inside one pill. */
const BADGE_ICON_PITCH = 15

function remoteGlyph(remote: { name: string; url?: string }): LucideCanvasNode[] {
  const mark = graphRemoteGlyph(remote.name, remote.url)
  if (mark === 'gitlab') return GITLAB_MARK
  if (mark === 'github') return GITHUB_MARK
  if (mark === 'azure') return AZURE_MARK
  return CLOUD
}

/** Branch + forge logos, or a tag. Same marks as the hover list. */
function badgeGlyphs(ref: BadgeRef): LucideCanvasNode[][] {
  if (ref.kind === 'tag') return [TAG]
  if (ref.kind === 'other') return []
  const glyphs: LucideCanvasNode[][] = []
  if (ref.kind === 'head' || ref.kind === 'local') glyphs.push(LAPTOP)
  for (const remote of ref.remotes) glyphs.push(remoteGlyph(remote))
  if (glyphs.length === 0) glyphs.push(CLOUD)
  return glyphs
}

function badgeIconsWidth(ref: BadgeRef) {
  const count = badgeGlyphs(ref).length
  return count === 0 ? 0 : BADGE_ICON_WIDTH + (count - 1) * BADGE_ICON_PITCH
}

function drawBadgeIcons(
  context: CanvasRenderingContext2D,
  ref: BadgeRef,
  x: number,
  y: number,
  color: string,
) {
  badgeGlyphs(ref).forEach((glyph, index) => {
    strokeLucideIcon(
      context,
      glyph,
      x + BADGE_ICON_WIDTH / 2 + index * BADGE_ICON_PITCH,
      y,
      BADGE_ICON_WIDTH,
      color,
      1.5,
    )
  })
}

function badgeTitle(ref: BadgeRef, t: I18n['t']) {
  if (ref.kind === 'tag') return `${ref.label} · ${t('graph.ref.kind.tag')}`
  const marks: string[] = []
  if (ref.kind === 'head') marks.push(t('graph.ref.kind.active'))
  else if (ref.kind === 'local') marks.push(t('graph.ref.kind.local'))
  marks.push(...ref.remotes.map((remote) => remote.name))
  if (marks.length === 0) marks.push(t('graph.ref.kind.remote'))
  return `${ref.label} · ${marks.join(', ')}`
}

/** A stash entry is not a commit dot: Lucide `Archive` on a knock-out pad with a
 * permanent lane contour. Selection adds a dashed accent ring. */
function drawStashNode(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  background: string,
  ring: string | null,
) {
  const pad = STASH_RADIUS + 2
  context.save()
  context.fillStyle = background
  context.beginPath()
  context.roundRect(x - pad, y - pad, pad * 2, pad * 2, 5)
  context.fill()
  context.strokeStyle = color
  context.lineWidth = ring ? 1.75 : 1.25
  context.beginPath()
  context.roundRect(x - pad, y - pad, pad * 2, pad * 2, 5)
  context.stroke()
  strokeLucideIcon(context, ARCHIVE, x, y, STASH_RADIUS * 1.7, color, 1.5)
  if (ring) {
    strokeLucideIcon(context, CIRCLE_DASHED, x, y, (STASH_RADIUS + 4) * 2, ring, 1.4)
  }
  context.restore()
}

declare global {
  interface Window {
    __beebranchGraphStats?: FrameStats
  }
}

function percentile(values: number[], ratio: number): number {
  if (values.length === 0) {
    return 0
  }
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))
  return sorted[index] ?? 0
}

export function GraphCanvas({
  worktreeRow,
  headerTools,
  columnWidths = null,
  authorVisible = true,
  onColumnWidthsChange,
  commits,
  rows,
  selected,
  reveal,
  highlightAuthor = null,
  findHits,
  mrBadges,
  onSelect,
  refEntries = [],
  remoteUrls = [],
  checkoutDisabled = false,
  onCheckoutRef,
  onContextMenu,
  onRefContextMenu,
  onRefDrop,
  branchTarget = null,
  branchName = '',
  onBranchName,
  onBranchSubmit,
  onBranchCancel,
  onBranchRequest,
  onLoadMore,
  loading,
  generation,
  theme,
  picked = [],
  pin = null,
}: Props) {
  const [viewportWidth, setViewportWidth] = useState(1000)
  const { locale, t } = useI18n()
  const [dateFormat, setDateFormat] = useState<GraphDateFormat>(getGraphDateFormat)
  const headIndex = useMemo(() => commits.findIndex(isHeadCommit), [commits])
  const hasWorktree = Boolean(worktreeRow)
  /** Column of the working-tree marker, linked to HEAD by a dashed line. */
  const wipLane = useMemo(
    () => (hasWorktree ? graphWipLane(rows, headIndex, pin) : null),
    [hasWorktree, rows, headIndex, pin],
  )
  const maxLanes = useMemo(
    () => rows.reduce((max, row) => Math.max(max, row.laneCount), wipLane === null ? 1 : wipLane + 1),
    [rows, wipLane],
  )
  // Every visible ref of a commit, in draw order. Locals and remotes that
  // share a short name on the same commit fold into one pill: `develop`,
  // `origin/develop` and `gitlab/develop` are one branch, with a glyph per remote.
  const decorations = useMemo(() => {
    const map = new Map<string, BadgeRef[]>()
    for (const commit of commits) {
      if (commit.refs.length === 0) continue
      const decorated = graphCommitRefs(commit, refEntries)
      const { visible, remotes } = foldCommitPills(decorated)
      const refs = visible.map((decoration) => {
        const entry = decoration.entry
        const branch =
          entry && (entry.kind === 'branch' || entry.kind === 'remoteBranch') ? entry : undefined
        return {
          raw: decoration.raw,
          label: branch ? graphRefGroupKey(branch) : graphRefLabel(decoration.raw),
          kind: graphRefKind(decoration.raw, entry),
          remotes: (remotes.get(decoration.key) ?? []).map((name) => ({
            name,
            url: graphRemoteUrl(name, remoteUrls),
          })),
        }
      })
      if (refs.length > 0) map.set(commit.sha, refs)
    }
    return map
  }, [commits, refEntries, remoteUrls])
  const refsWidth = useMemo(() => {
    let longest = 0
    let extraIcons = 0
    for (const refs of decorations.values()) {
      for (const ref of refs) {
        longest = Math.max(longest, ref.label.length)
        extraIcons = Math.max(extraIcons, Math.max(0, badgeGlyphs(ref).length - 1))
      }
    }
    return Math.min(220, Math.max(140, Math.round(longest * 7.1 + 58 + extraIcons * BADGE_ICON_PITCH)))
  }, [decorations])
  const wantedColumns = useMemo(
    () => boundColumnWidths(columnWidths ?? defaultColumns(maxLanes, refsWidth)),
    [columnWidths, maxLanes, refsWidth],
  )
  const layout = useMemo(
    () => graphDisplayColumns(viewportWidth, wantedColumns, authorVisible),
    [viewportWidth, wantedColumns, authorVisible],
  )
  const contentWidth = useMemo(
    () => Math.max(viewportWidth, graphContentWidth(layout)),
    [viewportWidth, layout],
  )
  const closestBranches = useMemo(() => {
    const tips: [string, BadgeRef[]][] = []
    for (const [sha, refs] of decorations) {
      const branches = refs.filter((ref) => ref.kind === 'head' || ref.kind === 'local' || ref.kind === 'remote')
      if (branches.length > 0) tips.push([sha, branches])
    }
    return graphClosestBranches(commits, tips, (ref) => ref.label)
  }, [commits, decorations])
  const laneLayout = useMemo(() => graphLaneLayout(layout, maxLanes), [layout, maxLanes])
  const headLane = useMemo(() => {
    const index = headIndex >= 0 ? headIndex : 0
    const logical = rows[index]?.nodeLane ?? 0
    const palette = lanePalette(theme === 'light')
    return {
      index,
      sha: commits[index]?.sha ?? '',
      logical,
      x: laneLayout.laneX(visualNodeLane(logical, index, pin)) - layout.refs,
      wipX: laneLayout.laneX(wipLane ?? visualNodeLane(logical, index, pin)) - layout.refs,
      color: palette[logical % palette.length]!,
    }
  }, [commits, rows, headIndex, wipLane, pin, laneLayout, layout.refs, theme])
  const maxColumn = (key: keyof GraphColumnWidths) => COLUMN_CEILINGS[key]
  const resizeColumn = (key: keyof GraphColumnWidths, value: number) => {
    onColumnWidthsChange?.(boundColumnWidths({ ...wantedColumns, [key]: value }))
  }
  const [refHover, setRefHover] = useState<RefAnchor | null>(null)
  const dragStart = useRef<{ entry: RefEntry; x: number; y: number } | null>(null)
  const dragPointerId = useRef<number | null>(null)
  const dragTargetRect = useRef<{ x: number; y: number; width: number; height: number } | null>(null)
  const dragTargetEntry = useRef<RefEntry | null>(null)
  const dragPoint = useRef({ x: 0, y: 0 })
  const dragScrollDir = useRef(0)
  const externalDropEl = useRef<HTMLElement | null>(null)
  const [drag, setDrag] = useState<{
    entry: RefEntry
    x: number
    y: number
    target: RefEntry | null
    pick: DropAnchor & { choices: RefEntry[] } | null
  } | null>(null)
  const [pendingPick, setPendingPick] = useState<{
    source: RefEntry
    choices: RefEntry[]
    anchor: DropAnchor
  } | null>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const dropPickRef = useRef<HTMLDivElement>(null)
  const dropHoldRef = useRef<{
    entry: RefEntry | null
    rect: { x: number; y: number; width: number; height: number } | null
    pick: (DropAnchor & { choices: RefEntry[] }) | null
    commitSha?: string
  } | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const refRects = useRef<{ commit: CommitSummary; raw: string; x:number; y:number; width:number; height:number; overflow?: boolean }[]>([])
  /** Commits whose subject does not fit the message column, filled by `draw`.
   * Only those rows deserve the hover tooltip: a subject that is fully
   * readable already makes the popup noise. */
  const truncatedSubjects = useRef<Set<string>>(new Set())
  const cancelRefClose = () => { if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null } }
  const closeRefSoon = () => { cancelRefClose(); closeTimer.current = setTimeout(() => { if (!popupRef.current?.contains(document.activeElement)) setRefHover(null) }, 140) }
  const checkoutRef = (raw: string) => {
    if (checkoutDisabled || !isCheckoutableRef(resolveGraphRef(raw, refEntries))) return
    hoverBranch(null)
    cancelRefClose()
    setRefHover(null)
    onCheckoutRef?.(raw)
  }
  const [focusTip, setFocusTip] = useState<string | null>(null)
  const focusCandidate = useRef<string | null>(null)
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const branchFocus = useMemo(
    () => focusTip ? graphBranchFocus(commits, rows, focusTip) : null,
    [commits, rows, focusTip],
  )
  /** Commits by someone else while "highlight my commits" is on. */
  const mineDimmed = useMemo(() => {
    const email = highlightAuthor?.trim().toLowerCase()
    if (!email) return null
    return new Set(commits.filter((commit) => commit.author.email.toLowerCase() !== email).map((commit) => commit.sha))
  }, [commits, highlightAuthor])
  const hoverBranch = useCallback((tip: string | null) => {
    if (focusCandidate.current === tip) return
    focusCandidate.current = tip
    if (focusTimer.current) clearTimeout(focusTimer.current)
    focusTimer.current = null
    setFocusTip(null)
    if (tip) focusTimer.current = setTimeout(() => {
      focusTimer.current = null
      setFocusTip(tip)
    }, BRANCH_FOCUS_DELAY)
  }, [])
  useEffect(() => {
    const clear = () => hoverBranch(null)
    clear()
    window.addEventListener('blur', clear)
    window.addEventListener('resize', clear)
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') clear() }
    document.addEventListener('keydown', escape)
    return () => {
      if (focusTimer.current) clearTimeout(focusTimer.current)
      window.removeEventListener('blur', clear)
      window.removeEventListener('resize', clear)
      document.removeEventListener('keydown', escape)
    }
  }, [generation, hoverBranch])
  const hoveredRef = useRef<number | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const headClipRef = useRef<HTMLDivElement>(null)
  const revealed = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (!reveal || revealed.current === reveal.serial) return
    const index = commits.findIndex((commit) => commit.sha === reveal.sha)
    const container = containerRef.current
    if (index < 0 || !container) return
    revealed.current = reveal.serial
    const top = index * ROW_HEIGHT
    if (top < container.scrollTop || top + ROW_HEIGHT > container.scrollTop + container.clientHeight) {
      container.scrollTop = Math.max(0, top - container.clientHeight / 3)
    }
  }, [reveal, commits])
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scrollTopRef = useRef(0)
  const drawRef = useRef<() => void>(() => {})
  const frameRef = useRef<number | null>(null)
  const frameTimes = useRef<number[]>([])
  const lastFrame = useRef(0)
  const statsRef = useRef<FrameStats>({ p50: 16, p95: 16, missed: 0 })

  const scheduleDraw = useCallback(() => {
    if (frameRef.current !== null) {
      return
    }
    frameRef.current = window.requestAnimationFrame((time) => {
      frameRef.current = null
      if (lastFrame.current > 0) {
        const delta = time - lastFrame.current
        frameTimes.current.push(delta)
        if (frameTimes.current.length > 240) {
          frameTimes.current.shift()
        }
      }
      lastFrame.current = time
      drawRef.current()
    })
  }, [])

  const draw = useCallback(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas) {
      return
    }
    const ratio = window.devicePixelRatio || 1
    const width = contentWidth
    const height = container.clientHeight
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      canvas.width = Math.floor(width * ratio)
      canvas.height = Math.floor(height * ratio)
    }
    // The canvas stays pinned by CSS while the spacer supplies the full
    // history height. Width follows the column layout so a narrow viewport
    // scrolls sideways instead of clipping author, date or labels.
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`

    const context = canvas.getContext('2d')
    if (!context) {
      return
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, width, height)
    refRects.current = []
    truncatedSubjects.current.clear()
    context.textBaseline = 'middle'
    const computed = getComputedStyle(canvas)
    const light = computed.colorScheme === 'light'
    const laneColors = light ? LIGHT_LANE_COLORS : LANE_COLORS
    const fontFamily = computed.getPropertyValue('--sans').trim()
    const textColor = computed.getPropertyValue('--text').trim() || '#e1e5ec'
    const mutedColor = computed.getPropertyValue('--muted').trim() || '#8992a2'
    const accentColor = computed.getPropertyValue('--accent').trim() || '#f5bb45'
    const accentTextColor =
      computed.getPropertyValue('--accent-text').trim() || accentColor
    const warningColor = computed.getPropertyValue('--warning').trim() || '#f0a45b'
    const infoColor = computed.getPropertyValue('--info').trim() || '#81a9ef'
    const borderColor = computed.getPropertyValue('--border').trim()
    const raisedColor = computed.getPropertyValue('--surface-raised').trim()
    const bgColor = computed.getPropertyValue('--bg').trim() || '#181b22'

    const col = layout
    const scrollTop = scrollTopRef.current
    const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
    const last = Math.min(
      commits.length - 1,
      Math.ceil((scrollTop + height) / ROW_HEIGHT) + OVERSCAN,
    )

    // Constant pitch, centred in the column: lanes never hug the labels and
    // never compress unless the column itself was dragged narrower.
    const { laneX } = graphLaneLayout(col, maxLanes)
    const messageX = col.refs + col.graph + 14
    const messageRight = width - col.author - col.date
    const stripInset = 3
    const avatarNodes = document.documentElement.dataset.density !== 'compact'
    /** Corner radius for an elbow, capped by half the run and half a row. */
    const corner = (from: number, to: number) =>
      Math.min(ELBOW_RADIUS, Math.abs(to - from) / 2, ROW_HEIGHT / 2 - 1)
    const laneColor = (lane: number) => laneColors[lane % laneColors.length]!
    /**
     * Pin to left: below the pinned tip, columns 0 and `pin.lane` trade places.
     * The boundary row draws both halves so the swap reads as the branch
     * stepping left instead of a hole in the rail.
     */
    const swapLane = (lane: number) =>
      pin ? (lane === 0 ? pin.lane : lane === pin.lane ? 0 : lane) : lane
    const laneAt = (lane: number, index: number) =>
      pin && index > pin.row ? swapLane(lane) : lane
    const alphaFor = (sha: string) => branchFocus
      ? branchFocus.ancestors.has(sha) ? 1 : UNFOCUSED_ALPHA
      : mineDimmed?.has(sha) ? UNFOCUSED_ALPHA : 1
    const stemLit = (sha: string, index: number) =>
      isHeadCommit(commits[index] ?? { refs: [] })
      || hoveredRef.current === index
      || Boolean(branchFocus?.ancestors.has(sha))
    const stemAlpha = (sha: string, index: number) =>
      stemLit(sha, index) ? 1 : INACTIVE_STEM_ALPHA
    const emphasisFor = (sha: string, index: number) =>
      sha === selected
        ? 0.5
        : picked.includes(sha)
          ? 0.34
          : findHits?.has(sha)
            ? 0.22
            : hoveredRef.current === index
              ? 0.18
              : 0

    // 1. Row emphasis stays neutral: only the graph column carries the branch
    // colors, so a selected row lifts the surface instead of tinting the row.
    for (let index = first; index <= last; index += 1) {
      const commit = commits[index]
      if (!commit) continue
      context.globalAlpha = 1
      const y = index * ROW_HEIGHT - scrollTop + ROW_HEIGHT / 2
      const emphasis = emphasisFor(commit.sha, index) * alphaFor(commit.sha)
      if (emphasis > 0) {
        context.globalAlpha = emphasis
        context.fillStyle = findHits?.has(commit.sha) && commit.sha !== selected && !picked.includes(commit.sha)
          ? accentColor
          : raisedColor
        context.beginPath()
        context.roundRect(6, y - ROW_HEIGHT / 2 + stripInset, Math.max(0, width - 12), ROW_HEIGHT - stripInset * 2, 4)
        context.fill()
        context.globalAlpha = 1
      }
      if (commit.sha === selected || picked.includes(commit.sha)) {
        context.globalAlpha = alphaFor(commit.sha)
        context.fillStyle = accentColor
        context.fillRect(2, y - ROW_HEIGHT / 2 + stripInset, 2, ROW_HEIGHT - stripInset * 2)
      }
    }

    context.globalAlpha = 1

    // 2. Lane rails. A lane keeps its column until the row of the commit it
    // heads to: an inherited lane is crossed edge to edge, while a lane opened
    // by an extra parent starts under that commit's elbow and a lane that ends
    // on the commit stops where its rounded corner begins.
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.lineWidth = 2
    context.save()
    context.beginPath()
    context.rect(col.refs, 0, col.graph, height)
    context.clip()
    for (let index = first; index <= last; index += 1) {
      const row = rows[index]
      if (!row) continue
      const top = index * ROW_HEIGHT - scrollTop
      const center = top + ROW_HEIGHT / 2
      const boundary = pin !== null && index === pin.row
      const nodeLane = boundary ? swapLane(row.nodeLane) : laneAt(row.nodeLane, index)
      const nodeX = laneX(nodeLane)
      const strokeRail = (lane: number, path: Path2D) => {
        const focus = branchFocus?.lanes[index]
        if (!focus) { context.stroke(path); return }
        if (focus.top.has(lane) === focus.bottom.has(lane)) {
          context.save()
          context.globalAlpha = focus.top.has(lane) ? 1 : UNFOCUSED_ALPHA
          context.stroke(path)
          context.restore()
          return
        }
        // Split at the node: incoming children need not belong to this branch.
        for (const [highlighted, y] of [[focus.top.has(lane), top], [focus.bottom.has(lane), center]] as const) {
          context.save()
          context.beginPath()
          context.rect(col.refs, y, col.graph, ROW_HEIGHT / 2)
          context.clip()
          context.globalAlpha = highlighted ? 1 : UNFOCUSED_ALPHA
          context.stroke(path)
          context.restore()
        }
      }
      for (const rail of row.rails) {
        const path = new Path2D()
        const topLane = laneAt(rail.lane, index)
        const bottomLane = boundary ? swapLane(rail.lane) : topLane
        if (!rail.fromTop) {
          // Opened by this commit's parent edge: the rail starts below the dot.
          const x = laneX(bottomLane)
          const start = center + corner(x, nodeX)
          const end = rail.toBottom ? top + ROW_HEIGHT : center
          if (end - start < 0.5) continue
          context.strokeStyle = laneColor(bottomLane)
          path.moveTo(x, start)
          path.lineTo(x, end)
          strokeRail(rail.lane, path)
          continue
        }
        const xTop = laneX(topLane)
        const xBottom = laneX(bottomLane)
        // A lane arriving on this commit stops where its corner turns.
        const arrival = rail.lane !== row.nodeLane && row.arrivals.includes(rail.lane)
        const end = rail.toBottom
          ? top + ROW_HEIGHT
          : center - (arrival ? corner(xTop, nodeX) : 0)
        context.strokeStyle = laneColor(bottomLane)
        path.moveTo(xTop, top)
        if (topLane === bottomLane) {
          if (end - top < 0.5) continue
          path.lineTo(xTop, end)
        } else {
          // Pin boundary: the incoming column steps to the pinned column on
          // the centerline instead of leaving a gap between the two rows.
          path.lineTo(xTop, center)
          path.lineTo(xBottom, center)
          if (rail.toBottom) path.lineTo(xBottom, end)
        }
        strokeRail(rail.lane, path)
      }
    }

    // 3. Lane joins. The horizontal run sits on the commit's centerline: a
    // lane arriving from above curves in with its corner above the centerline,
    // an extra parent curves away below it. The benchmark client anchors the join on the
    // commit the line lands on, not on the commit it leaves, so a branch folds
    // into the parent instead of dropping into the parent's lane early.
    for (let index = first; index <= last; index += 1) {
      const row = rows[index]
      if (!row) continue
      const center = index * ROW_HEIGHT - scrollTop + ROW_HEIGHT / 2
      const boundary = pin !== null && index === pin.row
      const nodeLane = boundary ? swapLane(row.nodeLane) : laneAt(row.nodeLane, index)
      const nodeX = laneX(nodeLane)
      const lanes = [...new Set([...row.arrivals, ...row.departures])].sort(
        (left, right) => left - right,
      )
      for (const laneIndex of lanes) {
        if (laneIndex === row.nodeLane) continue
        context.strokeStyle = laneColor(laneIndex)
        if (row.departures.includes(laneIndex)) {
          context.globalAlpha = alphaFor(commits[index]!.sha)
          const x = laneX(boundary ? swapLane(laneIndex) : laneAt(laneIndex, index))
          if (x !== nodeX) {
            const radius = corner(nodeX, x)
            const sign = x > nodeX ? 1 : -1
            context.beginPath()
            context.moveTo(nodeX, center)
            context.lineTo(x - sign * radius, center)
            context.arcTo(x, center, x, center + radius, radius)
            context.stroke()
          }
        }
        if (row.arrivals.includes(laneIndex)) {
          context.globalAlpha = !branchFocus || branchFocus.lanes[index]?.top.has(laneIndex) ? 1 : UNFOCUSED_ALPHA
          const x = laneX(laneAt(laneIndex, index))
          if (x !== nodeX) {
            const radius = corner(nodeX, x)
            const sign = x > nodeX ? 1 : -1
            context.beginPath()
            context.moveTo(nodeX, center)
            context.lineTo(x - sign * radius, center)
            context.arcTo(x, center, x, center - radius, radius)
            context.stroke()
          }
        }
      }
    }

    // 3b. Working-tree link: a dashed line from the WIP marker above the
    // history down to HEAD. When a newer branch occupies HEAD's column, the
    // marker sits in a free column and the line turns into HEAD on its row.
    const headRow = rows[headIndex]
    if (wipLane !== null && headRow) {
      const headCenter = headIndex * ROW_HEIGHT - scrollTop + ROW_HEIGHT / 2
      const headX = laneX(pin !== null && headIndex >= pin.row ? swapLane(headRow.nodeLane) : headRow.nodeLane)
      const wipX = laneX(wipLane)
      context.save()
      context.beginPath()
      context.rect(col.refs, 0, col.graph, height)
      context.clip()
      context.globalAlpha = 1
      context.strokeStyle = laneColor(headRow.nodeLane)
      context.lineWidth = 1.5
      context.setLineDash([3, 3])
      context.beginPath()
      context.moveTo(wipX, -scrollTop)
      if (wipX === headX) {
        context.lineTo(wipX, headCenter)
      } else {
        const radius = corner(headX, wipX)
        const sign = wipX > headX ? 1 : -1
        context.lineTo(wipX, headCenter - radius)
        context.arcTo(wipX, headCenter, wipX - sign * radius, headCenter, radius)
        context.lineTo(headX, headCenter)
      }
      context.stroke()
      context.restore()
    }

    // 4. Commit nodes are drawn after every edge, so no line overpaints a dot.
    // The gap ring keeps the dot readable where a rail touches it and the HEAD
    // commit gets an accent ring.
    for (let index = first; index <= last; index += 1) {
      const commit = commits[index]
      const row = rows[index]
      if (!commit || !row) continue
      const y = index * ROW_HEIGHT - scrollTop + ROW_HEIGHT / 2
      const boundary = pin !== null && index === pin.row
      const nodeLane = boundary ? swapLane(row.nodeLane) : laneAt(row.nodeLane, index)
      const nodeX = laneX(nodeLane)
      context.globalAlpha = alphaFor(commit.sha)
      const isSelected = commit.sha === selected
      const headCommit = isHeadCommit(commit)
      const accentRing = isSelected || headCommit
      const rowBackground = mix(bgColor, raisedColor, emphasisFor(commit.sha, index))
      const lane = laneColor(row.nodeLane)
      if (row.stash) {
        drawStashNode(
          context,
          nodeX,
          y,
          lane,
          rowBackground,
          isSelected ? accentColor : null,
        )
        continue
      }
      if (avatarNodes) {
        const radius = isSelected ? AVATAR_NODE_RADIUS + 1 : AVATAR_NODE_RADIUS
        drawGraphAuthorNode(
          context,
          nodeX,
          y,
          radius,
          lane,
          authorAvatarStyle(commit.author.name, commit.author.email, light),
          rowBackground,
          fontFamily,
          accentRing,
          accentColor,
        )
        continue
      }
      const radius = isSelected ? NODE_RADIUS + 1 : NODE_RADIUS
      if (accentRing) {
        context.fillStyle = rowBackground
        context.beginPath()
        context.arc(nodeX, y, radius + 2.4, 0, Math.PI * 2)
        context.fill()
      }
      context.fillStyle = lane
      context.beginPath()
      context.arc(nodeX, y, radius, 0, Math.PI * 2)
      context.fill()
      if (accentRing) {
        context.strokeStyle = accentColor
        context.lineWidth = 1.5
        context.beginPath()
        context.arc(nodeX, y, radius + 3.2, 0, Math.PI * 2)
        context.stroke()
        context.lineWidth = 2
      }
    }
    context.restore()

    // 5. Reference pills, message and columns.
    for (let index = first; index <= last; index += 1) {
      const commit = commits[index]
      const row = rows[index]
      if (!commit || !row) {
        continue
      }
      const y = index * ROW_HEIGHT - scrollTop + ROW_HEIGHT / 2
      context.globalAlpha = alphaFor(commit.sha)
      const nodeColor = laneColor(row.nodeLane)

      // One branch pill on the row; extra names live in `+N` and in the hover
      // list, so the canvas keeps room for the graph instead of repeating them.
      const refs = decorations.get(commit.sha)
      let lastChipRight = 0
      const drawnLabels = new Set<string>()
      let cursorX = 12
      if (col.refs > 0 && refs) {
        context.font = `600 11px ${fontFamily}`
        const extraCount = Math.max(0, refs.length - 1)
        const overflowWidth = extraCount > 0 ? context.measureText(`+${extraCount}`).width + 16 : 0
        const cap = extraCount > 0 ? 1 : refs.length
        let drawn = 0
        for (const ref of refs) {
          if (drawn >= cap) break
          // A pill carries the same hue as the rail it sits on, filled solid so
          // the label separates from the row; the ink flips to dark or light
          // whichever contrasts more on that fill. Mid-tone fills are darkened
          // just enough for one ink to clear WCAG AA (`pillFill`).
          const fill = pillFill(
            ref.kind === 'head'
              ? accentColor
              : ref.kind === 'tag'
                ? warningColor
                : ref.kind === 'remote'
                  ? infoColor
                  : ref.kind === 'local'
                    ? nodeColor
                    : raisedColor,
          )
          const tone = ref.kind === 'other' ? mutedColor : readableTextColor(fill)
          const iconsWidth = badgeIconsWidth(ref)
          const available = col.refs - 10 - cursorX - iconsWidth - 14 - overflowWidth
          if (available < 20) break
          const label = fitText(context, ref.label, available)
          const chipWidth = Math.min(
            col.refs - 8 - cursorX - overflowWidth,
            context.measureText(label).width + iconsWidth + 16,
          )
          if (chipWidth < iconsWidth + 12) break
          context.fillStyle = fill
          context.beginPath()
          context.roundRect(cursorX, y - 10, chipWidth, 20, 4)
          context.fill()
          drawBadgeIcons(context, ref, cursorX + 5, y, tone)
          context.fillStyle = tone
          context.fillText(label, cursorX + 5 + iconsWidth + 4, y)
          refRects.current.push({ commit, raw: ref.raw, x: cursorX, y: y - 10, width: chipWidth, height: 20 })
          drawnLabels.add(ref.label)
          lastChipRight = cursorX + chipWidth
          cursorX += chipWidth + 4
          drawn += 1
        }
        const extra = refs.length - drawn
        if (extra > 0) {
          const label = `+${extra}`
          const chipWidth = context.measureText(label).width + 12
          if (cursorX + chipWidth <= col.refs - 8) {
            context.fillStyle = raisedColor
            context.beginPath()
            context.roundRect(cursorX, y - 10, chipWidth, 20, 4)
            context.fill()
            context.fillStyle = mutedColor
            context.fillText(label, cursorX + 6, y)
            refRects.current.push({ commit, raw: refs[refs.length - 1]!.raw, x: cursorX, y: y - 10, width: chipWidth, height: 20, overflow: true })
            lastChipRight = cursorX + chipWidth
            cursorX += chipWidth + 4
          }
        }
      }
      if (col.refs > 0 && hoveredRef.current === index) {
        const ghosts = (closestBranches.get(commit.sha)?.refs ?? []).filter(
          (ref) => !drawnLabels.has(ref.label) && !refs?.some((item) => item.label === ref.label),
        )
        if (ghosts.length > 0) {
          context.save()
          context.font = `600 11px ${fontFamily}`
          context.globalAlpha = alphaFor(commit.sha) * GHOST_CHIP_ALPHA
          for (const ref of ghosts) {
            const fill = pillFill(
              ref.kind === 'head'
                ? accentColor
                : ref.kind === 'remote'
                  ? infoColor
                  : nodeColor,
            )
            const tone = readableTextColor(fill)
            const iconsWidth = badgeIconsWidth(ref)
            const available = col.refs - 10 - cursorX - iconsWidth - 14
            if (available < 20) break
            const label = fitText(context, ref.label, available)
            const chipWidth = Math.min(
              col.refs - 8 - cursorX,
              context.measureText(label).width + iconsWidth + 16,
            )
            if (chipWidth < iconsWidth + 12) break
            context.fillStyle = fill
            context.beginPath()
            context.roundRect(cursorX, y - 10, chipWidth, 20, 4)
            context.fill()
            drawBadgeIcons(context, ref, cursorX + 5, y, tone)
            context.fillStyle = tone
            context.fillText(label, cursorX + 5 + iconsWidth + 4, y)
            lastChipRight = cursorX + chipWidth
            cursorX += chipWidth + 4
          }
          context.restore()
        }
      }
      if (lastChipRight > 0) {
        const nodeX = laneX(visualNodeLane(row.nodeLane, index, pin))
        const isSelected = commit.sha === selected
        const headCommit = isHeadCommit(commit)
        const radius = row.stash
          ? STASH_RADIUS + 2
          : avatarNodes
            ? isSelected ? AVATAR_NODE_RADIUS + 1 : AVATAR_NODE_RADIUS
            : isSelected ? NODE_RADIUS + 1 : NODE_RADIUS
        const stemEnd = nodeX - radius - (headCommit || isSelected ? 4 : 1.5)
        if (stemEnd > lastChipRight + 1) {
          context.save()
          context.globalAlpha = stemAlpha(commit.sha, index)
          context.strokeStyle = nodeColor
          context.lineWidth = 2
          context.lineCap = 'round'
          context.beginPath()
          context.moveTo(lastChipRight, y)
          context.lineTo(stemEnd, y)
          context.stroke()
          context.restore()
        }
      }

      context.save()
      context.beginPath()
      context.rect(messageX, y - ROW_HEIGHT / 2, Math.max(0, messageRight - messageX - 12), ROW_HEIGHT)
      context.clip()
      let cursor = messageX
      context.font = `12px ${fontFamily}`
      if (mrBadges) {
        const badge = commit.refs.map((ref) => mrBadges[ref.replace('HEAD -> ', '').replace(/^origin\//, '')]).find(Boolean)
        if (badge) {
          const badgeText = `!${badge.iid}`
          context.fillStyle = badge.state === 'success' ? computed.getPropertyValue('--success').trim() : badge.state === 'failed' ? computed.getPropertyValue('--error').trim() : mutedColor
          context.fillText(badgeText, cursor, y)
          cursor += context.measureText(badgeText).width + 12
        }
      }
      const subjectWidth = messageRight - cursor - 16
      if (context.measureText(commit.subject).width > subjectWidth) {
        truncatedSubjects.current.add(commit.sha)
      }
      context.fillStyle = textColor
      context.fillText(fitText(context, commit.subject, subjectWidth), cursor, y)
      context.restore()
      context.font = `11px ${fontFamily}`
      context.fillStyle = mutedColor
      if (col.author) {
        context.fillText(
          fitText(context, commit.author.name, col.author - 20),
          width - col.author - col.date + 10,
          y,
        )
      }
      if (col.date) {
        context.fillText(
          fitText(context, formatGraphCommitDate(commit.committer.timestamp, dateFormat, locale), col.date - 16),
          width - col.date + 8,
          y,
        )
      }

    }

    context.globalAlpha = 1
    const dropRect = dragTargetRect.current
    if (dropRect) {
      context.strokeStyle = accentTextColor
      context.lineWidth = 2
      context.beginPath()
      context.roundRect(dropRect.x - 1, dropRect.y - 1, dropRect.width + 2, dropRect.height + 2, 5)
      context.stroke()
    }

    context.strokeStyle = borderColor
    context.lineWidth = 1
    for (const x of [col.refs, col.refs + col.graph, ...(col.author ? [width - col.author - col.date] : []), ...(col.date ? [width - col.date] : [])]) {
      if (x > 0) { context.beginPath(); context.moveTo(x + .5, 0); context.lineTo(x + .5, height); context.stroke() }
    }
  }, [commits, rows, selected, findHits, mrBadges, picked, maxLanes, layout, decorations, closestBranches, pin, locale, dateFormat, branchFocus, contentWidth, mineDimmed, headIndex, wipLane])

  useLayoutEffect(() => {
    drawRef.current = draw
  }, [draw])

  useEffect(() => {
    const times = frameTimes.current
    const stats: FrameStats = {
      p50: percentile(times, 0.5),
      p95: percentile(times, 0.95),
      missed: times.filter((value) => value > 50).length,
    }
    statsRef.current = stats
    window.__beebranchGraphStats = stats
    const timer = window.setInterval(() => {
      if (times.length > 0) {
        statsRef.current = {
          p50: percentile(times, 0.5),
          p95: percentile(times, 0.95),
          missed: times.filter((value) => value > 50).length,
        }
        window.__beebranchGraphStats = statsRef.current
      }
    }, 500)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    scheduleDraw()
    void document.fonts.ready.then(scheduleDraw)
    if (commits.length > 0) {
      performance.mark('graph.first-page')
    }
  }, [scheduleDraw, draw, commits.length, generation, theme])

  useEffect(() => {
    const epoch = graphDateEpoch()
    let cancelled = false
    void preferenceGet(GRAPH_DATE_PREFERENCE)
      .then((raw) => {
        if (!cancelled) applyStoredGraphDate(raw, epoch)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => onGraphDateFormatChanged(setDateFormat), [])

  useEffect(() => {
    const container = containerRef.current
    if (!container) {
      return
    }
    const observer = new ResizeObserver(() => { setViewportWidth(container.clientWidth); scheduleDraw() })
    observer.observe(container)
    return () => observer.disconnect()
  }, [scheduleDraw])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: light)')
    media.addEventListener('change', scheduleDraw)
    const observer = new MutationObserver(scheduleDraw)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-density'],
    })
    return () => { media.removeEventListener('change', scheduleDraw); observer.disconnect() }
  }, [scheduleDraw])

  const pointIn = (el: HTMLElement | null, clientX: number, clientY: number, pad = 12) => {
    if (!el) return false
    const rect = el.getBoundingClientRect()
    return clientX >= rect.left - pad && clientX <= rect.right + pad && clientY >= rect.top - pad && clientY <= rect.bottom + pad
  }

  const hitDropChoice = (popup: HTMLElement | null, clientX: number, clientY: number) => {
    if (!popup) return null
    for (const row of popup.querySelectorAll('[data-drop-ref]')) {
      const rect = row.getBoundingClientRect()
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        return row.getAttribute('data-drop-ref')
      }
    }
    return null
  }

  const markExternalDrop = (el: HTMLElement | null) => {
    if (externalDropEl.current === el) return
    if (externalDropEl.current) externalDropEl.current.removeAttribute('data-drop')
    externalDropEl.current = el
    if (el) el.setAttribute('data-drop', 'true')
  }

  const hitRef = (clientX: number, clientY: number) => {
    const bounds = canvasRef.current?.getBoundingClientRect()
    if (!bounds) return
    const x = clientX - bounds.left, y = clientY - bounds.top
    return refRects.current.find((rect) => x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height)
  }

  const chooseDrop = (
    choices: RefEntry[],
    clientX: number,
    clientY: number,
    pick: (DropAnchor & { choices: RefEntry[] }) | null,
    rect: { x: number; y: number; width: number; height: number } | null,
    fallback: RefEntry | null = null,
  ) => {
    if (choices.length === 0) return null
    if (!pick) return { entry: choices[0]!, rect, pick: null }
    const fullName = hitDropChoice(dropPickRef.current, clientX, clientY)
    return {
      entry: choices.find((item) => item.fullName === fullName) ?? fallback ?? null,
      rect,
      pick,
    }
  }

  const keepDropPick = (clientX: number, clientY: number) => {
    const hold = dropHoldRef.current
    if (!hold?.pick) return null
    if (pointIn(dropPickRef.current, clientX, clientY)) {
      return chooseDrop(hold.pick.choices, clientX, clientY, hold.pick, hold.rect, hold.entry)
    }
    if (!hold.commitSha) return null
    const bounds = canvasRef.current?.getBoundingClientRect()
    if (!bounds) return null
    const index = Math.floor((scrollTopRef.current + clientY - bounds.top) / ROW_HEIGHT)
    if (commits[index]?.sha !== hold.commitSha) return null
    return chooseDrop(hold.pick.choices, clientX, clientY, hold.pick, hold.rect, hold.entry)
  }

  /** Canvas branch badge, a navigator row, or a folder of several branches. */
  const resolveDropTarget = (clientX: number, clientY: number, source: RefEntry) => {
    const hold = dropHoldRef.current
    const reuseHeldPick = () => {
      if (!hold?.pick) return null
      markExternalDrop(null)
      const found = chooseDrop(hold.pick.choices, clientX, clientY, hold.pick, hold.rect, hold.entry)
      dropHoldRef.current = found ? { ...found, commitSha: hold.commitSha } : hold
      return found
    }

    // The picker is `pointer-events: none` during a drag (canvas capture),
    // so chips of the rows underneath would otherwise steal the target.
    if (hold?.pick && pointIn(dropPickRef.current, clientX, clientY, 8)) {
      return reuseHeldPick()
    }

    const hit = hitRef(clientX, clientY)
    if (hold?.pick && hit && hit.commit.sha === hold.commitSha) {
      return reuseHeldPick()
    }

    const held = keepDropPick(clientX, clientY)
    if (held) {
      markExternalDrop(null)
      dropHoldRef.current = { ...held, commitSha: hold?.commitSha ?? dropHoldRef.current?.commitSha }
      return held
    }

    if (hit) {
      markExternalDrop(null)
      const choices = dropTargetsForCommit(hit.commit, refEntries, source)
      const branches = dropBranchesFromRefs(choices)
      const chipEntry = !hit.overflow
        ? graphCommitRefs(hit.commit, refEntries).find((item) => item.raw === hit.raw)?.entry
        : undefined
      const fallback = chipEntry
        ? branches.find((branch) => branch.name === graphRefGroupKey(chipEntry))?.target ?? null
        : null
      const bounds = canvasRef.current?.getBoundingClientRect()
      const pick =
        branches.length > 1 && bounds
          ? {
              choices,
              left: bounds.left + hit.x,
              top: bounds.top + hit.y,
              bottom: bounds.top + hit.y + hit.height,
            }
          : null
      const found = pick
        ? chooseDrop(choices, clientX, clientY, pick, {
            x: hit.x,
            y: hit.y,
            width: hit.width,
            height: hit.height,
          }, fallback)
        : branches[0]
          ? {
              entry: fallback ?? branches[0].target,
              rect: { x: hit.x, y: hit.y, width: hit.width, height: hit.height },
              pick: null,
            }
          : null
      dropHoldRef.current = found ? { ...found, commitSha: hit.commit.sha } : null
      return found
    }
    // Skip the canvas itself: with pointer capture it sits under the cursor
    // even when the gesture visually left the graph for the left panel.
    const stack =
      typeof document.elementsFromPoint === 'function'
        ? document.elementsFromPoint(clientX, clientY)
        : [document.elementFromPoint(clientX, clientY)].filter(Boolean)
    const fromNavigator = (node: Element | null) =>
      node?.closest<HTMLElement>('[data-repository-section="local"], [data-repository-section="remotes"]')
    const row = stack
      .map((node) =>
        node instanceof Element ? node.closest<HTMLElement>('[data-ref]') : null,
      )
      .find(
        (candidate) =>
          Boolean(candidate) &&
          Boolean(fromNavigator(candidate)) &&
          (candidate?.getAttribute('data-ref')?.startsWith('refs/heads/') ||
            candidate?.getAttribute('data-ref')?.startsWith('refs/remotes/')),
      )
    if (row) {
      const fullName = row.getAttribute('data-ref')
      const entry = refEntries.find((candidate) => candidate.fullName === fullName)
      if (
        !entry ||
        entry.symref ||
        (entry.kind !== 'branch' && entry.kind !== 'remoteBranch') ||
        entry.fullName === source.fullName
      ) {
        markExternalDrop(null)
        dropHoldRef.current = null
        return null
      }
      markExternalDrop(row)
      dropHoldRef.current = null
      return { entry, rect: null, pick: null }
    }
    const folder = stack
      .map((node) => (node instanceof Element ? node.closest<HTMLElement>('[data-folder]') : null))
      .find((candidate) => fromNavigator(candidate))
    if (!folder) {
      markExternalDrop(null)
      dropHoldRef.current = null
      return null
    }
    const key = folder.getAttribute('data-folder') ?? ''
    const split = key.indexOf(':')
    const scope = split >= 0 ? key.slice(0, split) : ''
    const path = split >= 0 ? key.slice(split + 1) : key
    const pool = refEntries.filter((entry) =>
      scope === 'remotes' ? entry.kind === 'remoteBranch' : entry.kind === 'branch',
    )
    const choices = refsInFolder(pool, path).filter(
      (entry) =>
        !entry.symref &&
        (entry.kind === 'branch' || entry.kind === 'remoteBranch') &&
        entry.fullName !== source.fullName,
    )
    if (choices.length === 0) {
      markExternalDrop(null)
      dropHoldRef.current = null
      return null
    }
    markExternalDrop(folder)
    const box = folder.getBoundingClientRect()
    const branches = dropBranchesFromRefs(choices)
    const pick =
      branches.length > 1
        ? { choices, left: box.left, top: box.top, bottom: box.bottom }
        : null
    const found = pick
      ? chooseDrop(choices, clientX, clientY, pick, null)
      : branches[0]
        ? { entry: branches[0].target, rect: null, pick: null }
        : null
    dropHoldRef.current = found
    return found
  }
  const resolveDropTargetRef = useRef(resolveDropTarget)
  useEffect(() => {
    resolveDropTargetRef.current = resolveDropTarget
  })
  const updateDragScroll = (clientX: number, clientY: number) => {
    const container = containerRef.current
    if (!container) {
      dragScrollDir.current = 0
      return
    }
    const rect = container.getBoundingClientRect()
    if (clientX < rect.left || clientX > rect.right) {
      dragScrollDir.current = 0
      return
    }
    if (clientY < rect.top + DRAG_SCROLL_EDGE) {
      dragScrollDir.current = -Math.min(1, (rect.top + DRAG_SCROLL_EDGE - clientY) / DRAG_SCROLL_EDGE)
      return
    }
    if (clientY > rect.bottom - DRAG_SCROLL_EDGE) {
      dragScrollDir.current = Math.min(1, (clientY - (rect.bottom - DRAG_SCROLL_EDGE)) / DRAG_SCROLL_EDGE)
      return
    }
    dragScrollDir.current = 0
  }
  const releaseDragCapture = () => {
    const canvas = canvasRef.current
    const pointerId = dragPointerId.current
    dragPointerId.current = null
    if (canvas && pointerId !== null && canvas.hasPointerCapture(pointerId)) {
      canvas.releasePointerCapture(pointerId)
    }
  }

  const isDragging = drag !== null
  useEffect(() => {
    if (!pendingPick) return
    const close = (event: PointerEvent) => {
      if (dropPickRef.current?.contains(event.target as Node)) return
      setPendingPick(null)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [pendingPick])
  useEffect(() => {
    if (!isDragging) return
    const clearExternalDrop = () => {
      const el = externalDropEl.current
      if (!el) return
      el.removeAttribute('data-drop')
      externalDropEl.current = null
    }
    const abort = () => {
      dragStart.current = null
      dragTargetRect.current = null
      dragTargetEntry.current = null
      clearExternalDrop()
      releaseDragCapture()
      setDrag(null)
      setPendingPick(null)
      scheduleDraw()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') abort()
    }
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('keydown', escape)
      clearExternalDrop()
      dragScrollDir.current = 0
    }
  }, [isDragging, scheduleDraw])

  useEffect(() => {
    if (!isDragging) {
      dragScrollDir.current = 0
      return
    }
    let frame = 0
    const tick = () => {
      const dir = dragScrollDir.current
      const container = containerRef.current
      if (dir !== 0 && container) {
        const max = Math.max(0, container.scrollHeight - container.clientHeight)
        const delta = dir * (DRAG_SCROLL_MIN + Math.abs(dir) * DRAG_SCROLL_EXTRA)
        const next = Math.max(0, Math.min(max, container.scrollTop + delta))
        if (next !== container.scrollTop) {
          container.scrollTop = next
          const source = dragStart.current?.entry
          if (source) {
            const found = resolveDropTargetRef.current(dragPoint.current.x, dragPoint.current.y, source)
            dragTargetRect.current = found?.rect ?? null
            dragTargetEntry.current = found?.entry ?? null
            const nextTarget = found?.entry ?? null
            setDrag((current) => {
              if (!current) return current
              const nextPick = found?.pick ?? null
              if (
                current.target?.fullName === nextTarget?.fullName &&
                current.pick?.choices === nextPick?.choices &&
                current.pick?.left === nextPick?.left &&
                current.pick?.top === nextPick?.top
              ) {
                return current
              }
              return { ...current, target: nextTarget, pick: nextPick }
            })
          }
        }
      }
      frame = window.requestAnimationFrame(tick)
    }
    frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frame)
  }, [isDragging])

  useEffect(() => {
    if (!branchTarget) return
    const index = commits.findIndex((commit) => commit.sha === branchTarget)
    const container = containerRef.current
    if (index < 0 || !container) return
    const top = index * ROW_HEIGHT
    if (top < container.scrollTop || top + ROW_HEIGHT > container.scrollTop + container.clientHeight) {
      container.scrollTop = Math.max(0, top - container.clientHeight / 4)
      scrollTopRef.current = container.scrollTop
      scheduleDraw()
    }
  }, [branchTarget, commits, scheduleDraw])

  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current) }, [])

  useEffect(() => {
    if (!refHover) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape' || event.metaKey || event.ctrlKey) setRefHover(null) }
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && popupRef.current?.contains(event.target)) return
      if (event.target !== canvasRef.current) setRefHover(null)
    }
    const resize = () => setRefHover(null)
    document.addEventListener('keydown', close)
    document.addEventListener('pointerdown', outside)
    window.addEventListener('resize', resize)
    window.addEventListener('blur', resize)
    return () => { document.removeEventListener('keydown', close); document.removeEventListener('pointerdown', outside); window.removeEventListener('resize', resize); window.removeEventListener('blur', resize) }
  }, [refHover])

  const onScroll = () => {
    hoverBranch(null)
    cancelRefClose()
    setRefHover(null)
    // Rows moved under a still cursor: drop the tooltip measured for the
    // previous offset instead of leaving a stale subject on screen.
    if (canvasRef.current) canvasRef.current.title = ''
    hoveredRef.current = null
    const container = containerRef.current
    if (!container) {
      return
    }
    scrollTopRef.current = container.scrollTop
    const head = headClipRef.current
    if (head && head.scrollLeft !== container.scrollLeft) head.scrollLeft = container.scrollLeft
    if (
      !loading &&
      container.scrollTop + container.clientHeight >
        container.scrollHeight - ROW_HEIGHT * 4
    ) {
      onLoadMore()
    }
    scheduleDraw()
  }

  const onCanvasPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    hoverBranch(null)
    if (event.button === 0 && !branchTarget) {
      const hit = hitRef(event.clientX, event.clientY)
      if (hit && !hit.overflow) {
        const entry = resolveGraphRef(hit.raw, refEntries)
        if (entry && (entry.kind === 'branch' || entry.kind === 'remoteBranch')) {
          cancelRefClose()
          setPendingPick(null)
          dragStart.current = { entry, x: event.clientX, y: event.clientY }
          dragPointerId.current = event.pointerId
          // Keep receiving moves/up outside the canvas so drops can land on
          // the left-panel branch list (issue #19).
          event.currentTarget.setPointerCapture(event.pointerId)
          return
        }
      }
    }
    onPointer(event)
  }

  const onCanvasPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const start = dragStart.current
    if (start) {
      if (!drag && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) {
        return
      }
      if (!drag) {
        setRefHover(null)
      }
      dragPoint.current = { x: event.clientX, y: event.clientY }
      updateDragScroll(event.clientX, event.clientY)
      const found = resolveDropTarget(event.clientX, event.clientY, start.entry)
      dragTargetRect.current = found?.rect ?? null
      dragTargetEntry.current = found?.entry ?? null
      scheduleDraw()
      setPendingPick(null)
      setDrag({
        entry: start.entry,
        x: event.clientX,
        y: event.clientY,
        target: found?.entry ?? null,
        pick: found?.pick ?? null,
      })
      return
    }
    const bounds = event.currentTarget.getBoundingClientRect()
    const index = Math.floor((scrollTopRef.current + event.clientY - bounds.top) / ROW_HEIGHT)
    const hit = hitRef(event.clientX, event.clientY)
    const hoveredEntry = hit && !hit.overflow ? resolveGraphRef(hit.raw, refEntries) : undefined
    if (isCheckoutableRef(hoveredEntry)) {
      hoverBranch(hit!.commit.sha)
    } else {
      const commit = commits[index]
      hoverBranch(commit ? (closestBranches.get(commit.sha)?.tip ?? null) : null)
    }
    if (hit) {
      const refs = decorations.get(hit.commit.sha)
      // One branch (locals + remotes of the same name count as one) leaves
      // nothing to choose between: keep the tooltip, skip the menu. The `+N`
      // chip always opens the list so the overflowed names (e.g. `main`) show.
      if (!hit.overflow && (refs?.length ?? hit.commit.refs.length) < 2) {
        if (refHover) closeRefSoon()
        const ref = refs?.[0]
        event.currentTarget.title = ref ? badgeTitle(ref, t) : ''
      } else {
        cancelRefClose()
        event.currentTarget.title = ''
        setRefHover((current) => current?.commit.sha === hit.commit.sha ? current : { commit:hit.commit, left:bounds.left + hit.x, top:bounds.top + hit.y, bottom:bounds.top + hit.y + hit.height })
      }
    } else {
      if (refHover) closeRefSoon()
      const commit = commits[index]
      const pointerX = event.clientX - bounds.left
      const overGraph =
        pointerX >= layout.refs && pointerX < layout.refs + layout.graph
      if (commit && overGraph) {
        event.currentTarget.title = `${commit.author.name}\n${commit.author.email}`
      } else if (commit && truncatedSubjects.current.has(commit.sha)) {
        // Only truncated subjects need the popup; readable rows stay quiet.
        event.currentTarget.title = `${commit.subject}\n${commit.author.name} · ${commit.sha.slice(0, 12)}`
      } else {
        event.currentTarget.title = ''
      }
    }
    if (hoveredRef.current !== index) { hoveredRef.current = index; scheduleDraw() }
  }

  const endDragGesture = (event: ReactPointerEvent<HTMLCanvasElement>, commit: boolean) => {
    const start = dragStart.current
    dragStart.current = null
    releaseDragCapture()
    if (drag && commit) {
      // Re-resolve at release: the last move may have been between rows.
      const found = start
        ? resolveDropTarget(event.clientX, event.clientY, start.entry)
        : null
      const target = found?.entry ?? dragTargetEntry.current ?? drag.target
      const pick = found?.pick ?? drag.pick
      dropHoldRef.current = null
      dragTargetRect.current = null
      dragTargetEntry.current = null
      markExternalDrop(null)
      setDrag(null)
      scheduleDraw()
      if (start && target && onRefDrop) {
        onRefDrop(start.entry, target, event.clientX, event.clientY)
        return
      }
      if (start && pick && dropBranchesFromRefs(pick.choices).length > 1) {
        setPendingPick({ source: start.entry, choices: pick.choices, anchor: pick })
      }
      return
    }
    dropHoldRef.current = null
    dragTargetRect.current = null
    dragTargetEntry.current = null
    markExternalDrop(null)
    if (drag) {
      setDrag(null)
      scheduleDraw()
    }
  }

  const onCanvasPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    endDragGesture(event, true)
  }

  const onCanvasPointerCancel = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    endDragGesture(event, false)
  }

  const onPointer = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    // A badge click must not resize the graph before the second click arrives.
    if (hitRef(event.clientX, event.clientY)) return
    setRefHover(null)
    const bounds = event.currentTarget.getBoundingClientRect()
    const index = Math.floor(
      (scrollTopRef.current + (event.clientY - bounds.top)) / ROW_HEIGHT,
    )
    const commit = commits[index]
    if (commit) {
      onSelect(commit.sha, {
        shift: event.shiftKey,
        meta: event.metaKey || event.ctrlKey,
      })
    }
  }

  const onContextMenuEvent = (event: ReactMouseEvent<HTMLCanvasElement>) => {
    event.preventDefault()
    setRefHover(null)
    const hit = hitRef(event.clientX, event.clientY)
    if (hit && onRefContextMenu) {
      const entry = resolveGraphRef(hit.raw, refEntries)
      if (entry && (entry.kind === 'branch' || entry.kind === 'remoteBranch')) {
        onRefContextMenu(entry, event.clientX, event.clientY)
        return
      }
    }
    if (!onContextMenu) {
      return
    }
    const bounds = event.currentTarget.getBoundingClientRect()
    const index = Math.floor(
      (scrollTopRef.current + (event.clientY - bounds.top)) / ROW_HEIGHT,
    )
    const commit = commits[index]
    if (commit) {
      onSelect(commit.sha, { shift: false, meta: false })
      onContextMenu(commit, rows[index]?.stash, event.clientX, event.clientY)
    }
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (commits.length === 0) {
      return
    }
    const current = commits.findIndex((commit) => commit.sha === selected)
    const index = current >= 0 ? current : 0
    if ((event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) && onContextMenu) {
      event.preventDefault()
      const bounds = event.currentTarget.getBoundingClientRect()
      onContextMenu(commits[index]!, rows[index]?.stash, bounds.left + 120, Math.max(bounds.top, bounds.top + index * ROW_HEIGHT - scrollTopRef.current))
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault()
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? commits.length - 1 : Math.max(0, Math.min(commits.length - 1, current < 0 ? 0 : index + (event.key === 'ArrowDown' ? 1 : -1)))
      const commit = commits[next]
      if (commit) {
        onSelect(commit.sha, {
          shift: event.shiftKey,
          meta: event.metaKey || event.ctrlKey,
        })
        const container = containerRef.current
        if (container) {
          const top = next * ROW_HEIGHT
          if (top < container.scrollTop) container.scrollTop = top
          else if (top + ROW_HEIGHT > container.scrollTop + container.clientHeight) container.scrollTop = top + ROW_HEIGHT - container.clientHeight
          scrollTopRef.current = container.scrollTop
          scheduleDraw()
        }
      }
    }

  }

  return (
    <div className={styles.wrap} style={{ '--refs-width': `${layout.refs}px`, '--graph-width': `${layout.graph}px`, '--graph-head-x': `${headLane.x}px`, '--graph-wip-x': `${headLane.wipX}px`, '--graph-head-color': headLane.color, '--author-width': `${layout.author}px`, '--date-width': `${layout.date}px`, '--graph-content-width': `${contentWidth}px` } as React.CSSProperties}>
      <div className={styles.headClip} ref={headClipRef} data-role="graph-head" onScroll={(event) => {
        const container = containerRef.current
        const left = event.currentTarget.scrollLeft
        if (container && container.scrollLeft !== left) container.scrollLeft = left
      }}>
        <div className={styles.headInner}>
          <div className={styles.columns} data-role="graph-columns" style={{ gridTemplateColumns: `${layout.refs}px ${layout.graph}px minmax(${MIN_MESSAGE_WIDTH}px,1fr) ${layout.author}px ${layout.date}px` }}>
        <div className={styles.refsHeader}>
          <span>{layout.refs ? t('graph.column.refs') : ''}</span>
          {layout.refs && onBranchRequest ? (
            <button type="button" className={styles.addRef} data-frame="icon" title={t('graph.branch.createTitle')} aria-label={t('graph.branch.create')} onClick={() => onBranchRequest(selected ?? null)}><ToolbarIcon name="plus" size={14} /></button>
          ) : null}
        </div>
        <span>{t('graph.column.graph')}</span><div className={styles.messageHeader}><span>{t('graph.column.message')}</span>{headerTools}</div><span data-column="author">{layout.author ? t('graph.column.author') : ''}</span><span>{layout.date ? t('graph.column.date') : ''}</span>
      </div>
      {([
        ['refs', 'graph.resizer.refs', 'right'],
        ['graph', 'graph.resizer.graph', 'right'],
        ['author', 'graph.resizer.author', 'left'],
        ['date', 'graph.resizer.date', 'left'],
      ] as const).map(([key, labelKey, side]) => {
        if (key === 'author' && layout.author === 0) return null
        const boundary =
          key === 'refs'
            ? layout.refs
            : key === 'graph'
              ? layout.refs + layout.graph
              : key === 'author'
                ? contentWidth - layout.author - layout.date
                : contentWidth - layout.date
        return (
          <Resizer
            key={key}
            className={styles.columnResizer}
            style={{ left: Math.max(4, boundary) }}
            label={t(labelKey)}
            side={side}
            value={layout[key]}
            min={key === 'author' ? MIN_VISIBLE_AUTHOR_WIDTH : COLUMN_FLOORS[key]}
            max={maxColumn(key)}
            onChange={(value) => resizeColumn(key, value)}
            onReset={() => onColumnWidthsChange?.(null)}
          />
        )
      })}
      {worktreeRow}
        </div>
      </div>
      <div className={styles.scroll} style={{ top: worktreeRow ? 64 : 32 }} ref={containerRef} onScroll={onScroll} data-role="graph-scroll">
        <div
          className={styles.spacer}
          style={{ height: Math.max(1, commits.length * ROW_HEIGHT) }}
        />
        {branchTarget ? (() => {
          const index = commits.findIndex((commit) => commit.sha === branchTarget)
          if (index < 0) return null
          return (
            <form
              className={styles.createRow}
              style={{ top: index * ROW_HEIGHT, width: layout.refs > 0 ? Math.max(180, layout.refs - 16) : 220 }}
              onSubmit={(event) => { event.preventDefault(); onBranchSubmit?.() }}
            >
              <input
                autoFocus
                value={branchName}
                onChange={(event) => onBranchName?.(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') { event.preventDefault(); onBranchCancel?.() }
                }}
                placeholder={t('graph.branch.namePlaceholder')}
                aria-label={t('graph.branch.nameLabel')}
                spellCheck={false}
              />
              <button type="submit" className={styles.createSubmit} disabled={branchName.trim().length === 0} aria-label={t('graph.branch.createSubmit')} title={t('graph.branch.createSubmit')}>↵</button>
            </form>
          )
        })() : null}
        <canvas
          ref={canvasRef}
          className={styles.canvas}
          data-branch-focus={focusTip ?? undefined}
          data-dragging={drag ? 'true' : undefined}
          data-row-height={ROW_HEIGHT}
          data-head-x={headLane.x + layout.refs}
          data-content-width={contentWidth}
          role="img"
          tabIndex={0}
          aria-label={t('graph.canvas.aria', { count: commits.length })}
          onPointerMove={onCanvasPointerMove}
          onPointerLeave={(event) => {
            if (drag) return
            if (!(event.relatedTarget instanceof Node && popupRef.current?.contains(event.relatedTarget))) hoverBranch(null)
            hoveredRef.current = null
            scheduleDraw()
            if (!(event.relatedTarget instanceof Node && popupRef.current?.contains(event.relatedTarget))) closeRefSoon()
          }}
          onDoubleClick={(event) => {
            const hit = hitRef(event.clientX, event.clientY)
            if (hit && !hit.overflow) { event.preventDefault(); checkoutRef(hit.raw) }
          }}
          onPointerDown={onCanvasPointerDown}
          onPointerUp={onCanvasPointerUp}
          onPointerCancel={onCanvasPointerCancel}
          onContextMenu={onContextMenuEvent}
          onKeyDown={onKeyDown}
        />
      </div>
      {drag ? (
        <div
          className={styles.dragGhost}
          data-target={drag.target ? 'true' : 'false'}
          style={{ left: drag.x + 14, top: drag.y + 12 }}
          role="status"
        >
          <strong>{drag.entry.name}</strong>
          <span>
            {drag.target
              ? `→ ${graphRefGroupKey(drag.target)}`
              : drag.pick
                ? t('graph.drop.pick')
                : t('graph.drop.hint')}
          </span>
        </div>
      ) : null}
      {drag?.pick ? (
        <GraphDropPicker
          anchor={drag.pick}
          choices={drag.pick.choices}
          current={drag.target?.fullName ?? null}
          interactive={false}
          elementRef={dropPickRef}
          remoteUrls={remoteUrls}
        />
      ) : null}
      {!drag && pendingPick ? (
        <GraphDropPicker
          anchor={pendingPick.anchor}
          choices={pendingPick.choices}
          current={null}
          interactive
          elementRef={dropPickRef}
          remoteUrls={remoteUrls}
          onChoose={(entry) => {
            const { source, anchor } = pendingPick
            setPendingPick(null)
            onRefDrop?.(source, entry, anchor.left, anchor.bottom)
          }}
          onClose={() => setPendingPick(null)}
        />
      ) : null}
      {refHover ? <GraphRefPopover anchor={refHover} entries={refEntries} remoteUrls={remoteUrls} disabled={checkoutDisabled || !onCheckoutRef} elementRef={popupRef} onEnter={cancelRefClose} onLeave={() => { hoverBranch(null); closeRefSoon() }} onHoverRef={(raw) => { const entry = raw ? resolveGraphRef(raw, refEntries) : undefined; hoverBranch(isCheckoutableRef(entry) ? refHover.commit.sha : null) }} onCheckout={checkoutRef} onRefMenu={onRefContextMenu ? (entry, x, y) => { hoverBranch(null); setRefHover(null); onRefContextMenu(entry, x, y) } : undefined} onClose={() => { hoverBranch(null); setRefHover(null); canvasRef.current?.focus() }} /> : null}
      <span className={styles.srOnly} role="status" data-role="graph-selection">{selected ? commits.find((commit) => commit.sha === selected)?.subject : ''}</span>
    </div>
  )
}

