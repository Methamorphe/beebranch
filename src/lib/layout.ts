/** Persisted workspace geometry: navigation, inspector and history columns. */
export type GraphColumnWidths = {
  refs: number
  graph: number
  author: number
  date: number
}

export type LayoutPreferences = {
  sidebar: number
  inspector: number
  graph: GraphColumnWidths | null
  graphAuthorVisible: boolean
}

export const SIDEBAR_MIN = 180
export const SIDEBAR_MAX = 420
export const INSPECTOR_MIN = 300
export const INSPECTOR_MAX = 760
/** Absolute floor when fitting into a viewport: the user may still hide a column. */
export const MIN_MESSAGE_WIDTH = 160
export const DEFAULT_AUTHOR_WIDTH = 130
export const MIN_VISIBLE_AUTHOR_WIDTH = 88
export const COLUMN_FLOORS: GraphColumnWidths = {
  refs: 0,
  graph: 56,
  author: 0,
  date: 112,
}
export const COLUMN_CEILINGS: GraphColumnWidths = {
  refs: 260,
  graph: 420,
  author: 240,
  date: 200,
}

export function clamp(value: number, min: number, max: number) {
  const ceiling = Math.max(min, max)
  return Math.min(Math.max(value, min), ceiling)
}

export function defaultInspectorWidth() {
  return Math.round(clamp(window.innerWidth * 0.27, INSPECTOR_MIN, INSPECTOR_MAX))
}

export function defaultLayout(): LayoutPreferences {
  return { sidebar: 210, inspector: defaultInspectorWidth(), graph: null, graphAuthorVisible: true }
}

/** Clamp each column to its floor and ceiling without fitting a viewport. */
export function boundColumnWidths(wanted: GraphColumnWidths): GraphColumnWidths {
  return {
    refs: clamp(wanted.refs, COLUMN_FLOORS.refs, COLUMN_CEILINGS.refs),
    graph: clamp(wanted.graph, COLUMN_FLOORS.graph, COLUMN_CEILINGS.graph),
    author: clamp(wanted.author, COLUMN_FLOORS.author, COLUMN_CEILINGS.author),
    date: clamp(wanted.date, COLUMN_FLOORS.date, COLUMN_CEILINGS.date),
  }
}

/** Minimum inner width that keeps every requested column and the message. */
export function graphContentWidth(
  columns: GraphColumnWidths,
  message = MIN_MESSAGE_WIDTH,
) {
  return columns.refs + columns.graph + columns.author + columns.date + message
}

/**
 * The message column is flexible; extra width above the floors is given back
 * when `width` is tight. Remaining overflow is left in place so the graph can
 * scroll horizontally instead of dropping a column.
 */
export function clampColumnWidths(
  width: number,
  wanted: GraphColumnWidths,
  floors: GraphColumnWidths = COLUMN_FLOORS,
): GraphColumnWidths {
  const next = boundColumnWidths(wanted)
  let excess =
    next.refs + next.graph + next.author + next.date -
    (width - MIN_MESSAGE_WIDTH)
  for (const key of ['author', 'refs', 'date', 'graph'] as const) {
    if (excess <= 0) break
    const removable = Math.max(0, Math.min(excess, next[key] - floors[key]))
    next[key] -= removable
    excess -= removable
  }
  return next
}

/** Fit the display without changing the saved widths. Scroll below the readable floors. */
export function graphDisplayColumns(
  width: number,
  wanted: GraphColumnWidths,
  authorVisible: boolean,
): GraphColumnWidths {
  const columns = boundColumnWidths({
    ...wanted,
    author: authorVisible ? Math.max(MIN_VISIBLE_AUTHOR_WIDTH, wanted.author || DEFAULT_AUTHOR_WIDTH) : 0,
  })
  return clampColumnWidths(width, columns, {
    refs: 96,
    graph: 96,
    author: authorVisible ? MIN_VISIBLE_AUTHOR_WIDTH : 0,
    date: COLUMN_FLOORS.date,
  })
}

function readWidth(value: unknown, fallback: number, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value)
    ? clamp(value, min, max)
    : fallback
}

export function parseLayout(raw: string | null): LayoutPreferences {
  const base = defaultLayout()
  if (!raw) {
    return base
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      return base
    }
    const record = parsed as Record<string, unknown>
    const graphRaw = record.graph
    let graph: GraphColumnWidths | null = null
    if (graphRaw && typeof graphRaw === 'object') {
      const values = graphRaw as Record<string, unknown>
      if (
        [values.refs, values.graph, values.author, values.date].every(
          (value) => typeof value === 'number' && Number.isFinite(value),
        )
      ) {
        graph = {
          refs: readWidth(values.refs, COLUMN_FLOORS.refs, COLUMN_FLOORS.refs, COLUMN_CEILINGS.refs),
          graph: readWidth(values.graph, COLUMN_FLOORS.graph, COLUMN_FLOORS.graph, COLUMN_CEILINGS.graph),
          author: readWidth(values.author === 0 ? DEFAULT_AUTHOR_WIDTH : values.author,
            DEFAULT_AUTHOR_WIDTH, MIN_VISIBLE_AUTHOR_WIDTH, COLUMN_CEILINGS.author),
          date: readWidth(values.date, COLUMN_FLOORS.date, COLUMN_FLOORS.date, COLUMN_CEILINGS.date),
        }
      }
    }
    return {
      sidebar: readWidth(record.sidebar, base.sidebar, SIDEBAR_MIN, SIDEBAR_MAX),
      inspector: readWidth(record.inspector, base.inspector, INSPECTOR_MIN, INSPECTOR_MAX),
      graph,
      graphAuthorVisible: record.graphAuthorVisible !== false,
    }
  } catch {
    return base
  }
}
