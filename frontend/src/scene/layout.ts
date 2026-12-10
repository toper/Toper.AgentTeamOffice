/** Floor coordinates [x, z] in scene units; the room is centred on the origin. */
export type Point = [number, number]

export interface DeskSlot {
  /** 1-based desk number, as assigned to users. */
  index: number
  /** Centre of the desk top. */
  position: Point
  /** Yaw (rad) of the person sitting at the desk; forward = (sin f, cos f). */
  facing: number
  /** Where the chair stands (the main character sits here). */
  seat: Point
  /** Two stools behind the chair for the user's other sessions. */
  helperSpots: Point[]
  /** Four standing spots behind the desk for subagents. */
  subagentSpots: Point[]
}

/** A run of bookcases (the library agents walk to): tall along the back wall, low under the windows. */
export interface ShelfSlot {
  kind: 'tall' | 'low'
  position: Point
  /** Yaw (rad) of the bookcase fronts; forward = (sin f, cos f). */
  facing: number
  /** Length of the bookcase run along the wall. */
  width: number
  /** Where agents stand while browsing, in front of the bookcases. */
  standSpots: Point[]
}

/** Decorative row of white cabinets along the back wall (not part of the library). */
export interface CabinetRow {
  position: Point
  width: number
}

/** Coffee corner: a round table with chairs and a counter with the coffee machine. */
export interface KitchenArea {
  min: Point
  max: Point
  table: Point
  chairs: Point[]
  counter: Point
}

export interface OfficeLayout {
  room: { width: number; depth: number }
  desks: DeskSlot[]
  shelves: ShelfSlot[]
  cabinets: CabinetRow[]
  door: Point
  kitchen: KitchenArea
}

/** Desks stand in two islands running front to back (along z); each island is a line of pairs. */
export const ISLANDS = 2
/** Desk top size (Kenney desk at scene scale): DESK_DEPTH across the island, DESK_PITCH along it. */
export const DESK_DEPTH = 1.12
export const DESK_PITCH = 2
/**
 * Half-width of an island's occupied strip, from its centre line: the desk (DESK_DEPTH) plus the
 * chair, stools and subagent spots behind it (local z up to SUBAGENT_ROW + 0.3).
 */
const ISLAND_HALF = 2.95
/** Free aisle between the strips of the two islands. */
const WALKWAY = 1
/** Wide enough for low bookcases under the windows plus a walkway in front of them. */
const SIDE_MARGIN = 2
const LIBRARY_DEPTH = 2.4
/** Strip along the front edge: the way in from the door and the coffee corner. */
const FRONT_DEPTH = 3
const BACK_SHELF_WIDTH = 4.4
const SIDE_SHELF_WIDTH = 3.2
/** Bookcase centre distance from the wall. */
const SHELF_INSET = 0.3
const KITCHEN_WIDTH = 3.4

// Offsets in the desk's frame: +z is behind the seated person, away from the desk and its partner.
const SUBAGENT_ROW = 2.05
const SEAT: Point = [0, 0.75]
const HELPERS: Point[] = [
  [-0.7, 1.35],
  [0.7, 1.35],
]
const SUBAGENTS: Point[] = [
  [-0.68, SUBAGENT_ROW],
  [-0.23, SUBAGENT_ROW],
  [0.23, SUBAGENT_ROW],
  [0.68, SUBAGENT_ROW],
]
// Shelf frame: x along the wall, z forward (away from the bookcases).
const SHELF_STAND: Point[] = [
  [-0.7, 0.95],
  [0, 0.95],
  [0.7, 0.95],
]

const round = (v: number) => Math.round(v * 1000) / 1000
const offset = ([x, z]: Point, dx: number, dz: number): Point => [round(x + dx), round(z + dz)]

/** Offset `local` (desk frame, see above) from `origin` for someone with the given yaw. */
function place(origin: Point, local: Point, facing: number): Point {
  const a = facing - Math.PI
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  return [round(origin[0] + local[0] * cos + local[1] * sin), round(origin[1] - local[0] * sin + local[1] * cos)]
}

function shelf(kind: ShelfSlot['kind'], position: Point, facing: number, width: number): ShelfSlot {
  const cos = Math.cos(facing)
  const sin = Math.sin(facing)
  return {
    kind,
    position,
    facing,
    width,
    // along-wall axis = (cos f, -sin f), forward = (sin f, cos f)
    standSpots: SHELF_STAND.map(([along, fwd]) => offset(position, along * cos + fwd * sin, -along * sin + fwd * cos)),
  }
}

function desk(index: number, position: Point, facing: number): DeskSlot {
  return {
    index,
    position,
    facing,
    seat: place(position, SEAT, facing),
    helperSpots: HELPERS.map(o => place(position, o, facing)),
    subagentSpots: SUBAGENTS.map(o => place(position, o, facing)),
  }
}

/**
 * Pure office plan. Desks form two islands of back-to-back pairs (monitors facing each other across
 * the join, chairs on the outer sides), running from the back wall towards the front. Desks are
 * split evenly (island 1 gets the odd one) and numbered island by island, pair by pair, west seat
 * first. The islands only grow longer, so the room grows in depth; up to 20 desks that stays
 * reasonable (5 pairs, ~15 units deep), so no third island is added.
 * Around them: a library of bookcases along the back wall (-z) and under the windows of the left
 * wall (-x); the door on the front (+z) edge; a coffee corner in the front-right corner.
 */
export function computeLayout(deskCount: number): OfficeLayout {
  const count = Math.max(0, Math.floor(deskCount))
  const perIsland = [Math.ceil(count / 2), Math.floor(count / 2)]
  const pairs = Math.max(1, Math.ceil(perIsland[0] / 2))
  const islandLength = pairs * DESK_PITCH
  const width = 2 * SIDE_MARGIN + ISLANDS * 2 * ISLAND_HALF + (ISLANDS - 1) * WALKWAY
  const depth = LIBRARY_DEPTH + islandLength + FRONT_DEPTH
  const back = -depth / 2
  const islandStart = back + LIBRARY_DEPTH

  const desks: DeskSlot[] = []
  perIsland.forEach((n, island) => {
    const centre = (island - (ISLANDS - 1) / 2) * (2 * ISLAND_HALF + WALKWAY)
    for (let j = 0; j < n; j++) {
      const z = round(islandStart + (Math.floor(j / 2) + 0.5) * DESK_PITCH)
      // West desk: person faces east (+x), towards the join; east desk faces west.
      const west = j % 2 === 0
      desks.push(
        desk(desks.length + 1, [round(centre + (west ? -1 : 1) * (DESK_DEPTH / 2)), z], west ? Math.PI / 2 : -Math.PI / 2),
      )
    }
  })

  // Library: tall bookcases along the back wall (facing +z) and runs of low ones under the windows
  // of the left wall (facing +x), as many as fit along the islands, so it grows with the desks.
  const shelves: ShelfSlot[] = [-1, 1].map(side =>
    shelf('tall', [round((side * width) / 4), round(back + SHELF_INSET)], 0, BACK_SHELF_WIDTH),
  )
  const sideRuns = Math.max(1, Math.floor(islandLength / (SIDE_SHELF_WIDTH + 0.4)))
  for (let i = 0; i < sideRuns; i++)
    shelves.push(
      shelf('low', [round(-width / 2 + SHELF_INSET), round(islandStart + ((i + 0.5) * islandLength) / sideRuns)], Math.PI / 2, SIDE_SHELF_WIDTH),
    )

  // White cabinets fill the gap between the two back-wall runs.
  const gap = width / 2 - BACK_SHELF_WIDTH - 0.4
  const cabinets: CabinetRow[] = gap >= 1 ? [{ position: [0, round(back + SHELF_INSET)], width: round(gap) }] : []

  // Coffee corner in the front-right corner, across the room from the door (front-left).
  const front = depth / 2
  const right = width / 2
  const table: Point = [round(right - 1.9), round(front - 1.5)]
  const kitchen: KitchenArea = {
    min: [round(right - KITCHEN_WIDTH), round(front - FRONT_DEPTH)],
    max: [round(right), round(front)],
    table,
    chairs: [offset(table, -0.85, 0), offset(table, 0.85, 0), offset(table, 0, -0.85), offset(table, 0, 0.85)],
    counter: [round(right - 0.4), round(front - 2)],
  }

  return {
    room: { width: round(width), depth: round(depth) },
    desks,
    shelves,
    cabinets,
    door: [round(-width / 2 + 1.2), round(front)],
    kitchen,
  }
}
