/** Floor coordinates [x, z] in scene units; the room is centred on the origin. */
export type Point = [number, number]

/** Where a character stands and which way it looks (yaw, forward = (sin f, cos f)). */
export interface Spot {
  position: Point
  facing: number
}

export interface DeskSlot {
  /** 1-based desk number, as assigned to users. */
  index: number
  /** Centre of the desk top. */
  position: Point
  /** Yaw (rad) of the person sitting at the desk; forward = (sin f, cos f). */
  facing: number
  /** Where the chair stands (the main character sits here). */
  seat: Point
  /**
   * Where a character in the 'sit' pose goes so its hips rest on the chair cushion: the seat moved
   * SIT_FORWARD towards the desk, at height SIT_HEIGHT.
   */
  sitPosition: Point
  /**
   * Two spots at the ends of a semicircle around the seat (beside the chair) for the user's other
   * sessions, facing the seat.
   */
  helperSpots: Spot[]
  /** Four spots on the same semicircle, behind the chair, facing the seat. */
  subagentSpots: Spot[]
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

/** Up to this many desks stand in two islands; more get a third (keeps the room from getting too deep). */
const TWO_ISLANDS_MAX_DESKS = 12
/** Desk top size (Kenney desk at scene scale): DESK_DEPTH across the island. */
export const DESK_DEPTH = 1.12
/** Characters are drawn at this fraction of the model scale (MODEL_SCALE in assets.ts). */
export const CHARACTER_SCALE = 0.85
/**
 * Room a standing character takes, as a circle: a Kenney mini character at CHARACTER_SCALE is
 * ~1.3 wide (arms, big head) and ~0.8 deep.
 */
export const CHARACTER_RADIUS = 0.65
/** Seated pose ('sit' clip) on the Kenney office chair, found empirically. */
export const SIT_HEIGHT = 0.55
export const SIT_FORWARD = 0.12
/** Distance of the chair from the desk centre: the chair (~0.63 deep) stands clear of the desk edge. */
export const SEAT_DISTANCE = 1.2
/**
 * Radius of the semicircle of helper/subagent spots around the seat: six characters 36° apart
 * need a chord of at least 2 * CHARACTER_RADIUS (2R sin 18° >= 1.3).
 */
export const ARC_RADIUS = 2.15
/** Pair spacing along an island: two neighbouring semicircles (R + character) side by side, plus a gap. */
export const DESK_PITCH = 2 * (ARC_RADIUS + CHARACTER_RADIUS) + 0.2
/**
 * Half-width of an island's occupied strip, from its centre line: half a desk plus the seat and the
 * semicircle behind it.
 */
// Rounded up to 0.1 so room sizes stay round numbers (4.6).
const ISLAND_HALF = Math.ceil((DESK_DEPTH / 2 + SEAT_DISTANCE + ARC_RADIUS * Math.cos(Math.PI / 10) + CHARACTER_RADIUS) * 10) / 10
/** Free aisle between the strips of the two islands. */
const WALKWAY = 2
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
const SEAT: Point = [0, SEAT_DISTANCE]
/**
 * Spot angles on the semicircle, from straight behind the seat (0) to beside it (±90°): a 180° arc,
 * 36° apart. The outer two are the helpers (beside the chair), the inner four the subagents.
 */
const HELPER_ANGLES = [-90, 90]
const SUBAGENT_ANGLES = [-54, -18, 18, 54]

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
  const seat = place(position, SEAT, facing)
  const onArc = (degrees: number): Spot => {
    const a = (degrees * Math.PI) / 180
    const p = place(position, [SEAT[0] + ARC_RADIUS * Math.sin(a), SEAT[1] + ARC_RADIUS * Math.cos(a)], facing)
    return { position: p, facing: round(Math.atan2(seat[0] - p[0], seat[1] - p[1])) }
  }
  return {
    index,
    position,
    facing,
    seat,
    sitPosition: place(position, [0, SEAT_DISTANCE - SIT_FORWARD], facing),
    helperSpots: HELPER_ANGLES.map(onArc),
    subagentSpots: SUBAGENT_ANGLES.map(onArc),
  }
}

/**
 * Pure office plan. Desks form islands of back-to-back pairs (monitors facing each other across the
 * join, chairs on the outer sides), running from the back wall towards the front: two islands up to
 * 12 desks, three above (so 20 desks stay at 4 pairs per island instead of a very deep room). Desks
 * are split evenly (the first islands get the extra ones) and numbered island by island, pair by
 * pair, west seat first. Each seat has a semicircle of six spots behind it for helpers and subagents.
 * Around them: a library of bookcases along the back wall (-z) and under the windows of the left
 * wall (-x); the door on the front (+z) edge; a coffee corner in the front-right corner.
 */
export function computeLayout(deskCount: number): OfficeLayout {
  const count = Math.max(0, Math.floor(deskCount))
  const islands = count > TWO_ISLANDS_MAX_DESKS ? 3 : 2
  const perIsland = Array.from({ length: islands }, (_, i) => Math.floor(count / islands) + (i < count % islands ? 1 : 0))
  const pairs = Math.max(1, Math.ceil(perIsland[0] / 2))
  const islandLength = pairs * DESK_PITCH
  const width = 2 * SIDE_MARGIN + islands * 2 * ISLAND_HALF + (islands - 1) * WALKWAY
  const depth = LIBRARY_DEPTH + islandLength + FRONT_DEPTH
  const back = -depth / 2
  const islandStart = back + LIBRARY_DEPTH

  const desks: DeskSlot[] = []
  perIsland.forEach((n, island) => {
    const centre = (island - (islands - 1) / 2) * (2 * ISLAND_HALF + WALKWAY)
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
