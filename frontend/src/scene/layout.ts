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
   * Where a seated character goes so its hips rest on the chair cushion: the seat moved
   * SIT_FORWARD towards the desk, at height SIT_HEIGHT.
   */
  sitPosition: Point
  /** Two spots beside the chair for the user's other sessions (helpers), facing the desk. */
  helperSpots: Spot[]
  /** Five spots on an arc behind the chair, facing the seat (MAX_VISIBLE_SUBAGENTS). */
  subagentSpots: Spot[]
  /** Where the "+N" label for subagents beyond the visible five goes: just behind the arc. */
  overflowBadgeSpot: Point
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
  /** Where people stand with their coffee: by the machine and around the table, facing it. */
  coffeeSpots: Spot[]
}

export interface OfficeLayout {
  room: { width: number; depth: number }
  desks: DeskSlot[]
  shelves: ShelfSlot[]
  cabinets: CabinetRow[]
  door: Point
  kitchen: KitchenArea
  /** Potted floor plants: room corners, both ends of each island, along the walls, by the door and the coffee. */
  plants: Point[]
}

/** Up to this many desks stand in two islands; more get a third (keeps the room from getting too deep). */
const TWO_ISLANDS_MAX_DESKS = 16
/** Desk top size (Kenney desk at scene scale): DESK_DEPTH across the island. */
export const DESK_DEPTH = 1.12
/** Characters are drawn at this fraction of the model scale (MODEL_SCALE in assets.ts). */
export const CHARACTER_SCALE = 0.85
/**
 * Minimum distance between any two standing spots. A character at CHARACTER_SCALE is about 0.5 wide
 * and 0.3 deep (arms down), so neighbours on the arc stand clear of each other.
 */
export const MIN_SPOT_DISTANCE = 0.9
/**
 * Lift of a seated character above the floor: the sitting clips lower the hips themselves, this puts them on
 * the Kenney office chair's cushion (found empirically).
 */
export const SIT_HEIGHT = 0.1
export const SIT_FORWARD = 0.12
/** Distance of the chair from the desk centre: the chair (~0.63 deep) is pushed up to the desk edge, so a typing person reaches the keyboard. */
export const SEAT_DISTANCE = 0.87
/** The keyboard lies this share of the desk depth from the desk's centre, towards the seated person. */
export const KEYBOARD_SHARE = 0.36
/**
 * Arc of subagent spots around the seat: five spots 32° apart (128° span), radius chosen so that
 * neighbours are MIN_SPOT_DISTANCE apart (2R sin 16° ≈ 0.91) and well clear of the chair.
 */
export const ARC_RADIUS = 1.65
const SUBAGENT_ANGLES = [-64, -32, 0, 32, 64]
/** Lateral reach of the arc's end spots from the seat (R sin 64°, ~1.48). */
const ARC_REACH = ARC_RADIUS * Math.sin((64 * Math.PI) / 180)
/**
 * Pair spacing along an island: the end spots of neighbouring arcs keep MIN_SPOT_DISTANCE
 * (arcs touch but do not interpenetrate). Rounded up to 0.1: 3.9.
 */
export const DESK_PITCH = Math.ceil((2 * ARC_REACH + MIN_SPOT_DISTANCE) * 10) / 10
/**
 * Helpers stand at the ends of the desk, on the desk side of the chair (away from the subagent arc
 * behind it), clear of the neighbours, and face the desk.
 */
const HELPERS: Point[] = [
  [-1.35, -0.82],
  [1.35, -0.82],
]
/** The "+N" badge sits this far behind the arc. */
const BADGE_GAP = 0.45
/**
 * Half-width of an island's occupied strip, from its centre line: half a desk, the seat, the arc
 * and the badge behind it, rounded up to 0.1 (3.9).
 */
export const ISLAND_HALF = Math.ceil((DESK_DEPTH / 2 + SEAT_DISTANCE + ARC_RADIUS + BADGE_GAP) * 10) / 10
/** Free aisle between the strips of neighbouring islands (walkable). */
const WALKWAY = 1.6
/** Wide enough for low bookcases under the windows plus a walkway in front of them. */
export const SIDE_MARGIN = 2
export const LIBRARY_DEPTH = 2.4
/** Strip along the front edge: the way in from the door and the coffee corner. */
export const FRONT_DEPTH = 3
const BACK_SHELF_WIDTH = 4.4
const SIDE_SHELF_WIDTH = 3.2
/** Bookcase centre distance from the wall. */
const SHELF_INSET = 0.3
const KITCHEN_WIDTH = 3.4
/** Floor plant centre distance from a wall. */
const PLANT_INSET = 0.4
/** Footprint of a potted floor plant (Kenney pottedPlant at scene scale is ~0.5 across). */
export const PLANT_RADIUS = 0.3
/** An island's end plants stand on its centre line (the join of the desks), this far inside its strip. */
const ISLAND_PLANT_INSET = 0.25
/** How far into the room the plant beside the door stands (from the front wall). */
const DOOR_PLANT_BACK = 1.1
/** Spacing of the plants along the right wall (the one without windows or bookcases). */
const WALL_PLANT_PITCH = 4

// Offsets in the desk's frame: +z is behind the seated person, away from the desk and its partner.
const SEAT: Point = [0, SEAT_DISTANCE]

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
    helperSpots: HELPERS.map(([x, z]) => {
      const p = place(position, [SEAT[0] + x, SEAT[1] + z], facing)
      return { position: p, facing: round(Math.atan2(position[0] - p[0], position[1] - p[1])) }
    }),
    subagentSpots: SUBAGENT_ANGLES.map(onArc),
    overflowBadgeSpot: place(position, [0, SEAT[1] + ARC_RADIUS + BADGE_GAP], facing),
  }
}

/**
 * Pure office plan. Desks form islands of back-to-back pairs (monitors facing each other across the
 * join, chairs on the outer sides), running from the back wall towards the front: two islands up to
 * 16 desks (12 desks = 2 × 6, 16 = 2 × 8, ~19 units deep), three above (20 desks = 4 pairs per
 * island instead of 5). Desks
 * are split evenly (the first islands get the extra ones) and numbered island by island, pair by
 * pair, west seat first. Each seat has two helper spots beside the chair and an arc of five subagent
 * spots behind it.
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
  const counter: Point = [round(right - 0.4), round(front - 2)]
  const towards = (position: Point, to: Point): Spot => ({ position, facing: round(Math.atan2(to[0] - position[0], to[1] - position[1])) })
  const kitchen: KitchenArea = {
    min: [round(right - KITCHEN_WIDTH), round(front - FRONT_DEPTH)],
    max: [round(right), round(front)],
    table,
    chairs: [offset(table, -0.85, 0), offset(table, 0.85, 0), offset(table, 0, -0.85), offset(table, 0, 0.85)],
    counter,
    coffeeSpots: [
      towards([round(right - 1.15), round(front - 2.75)], counter),
      towards([round(right - 2.6), round(front - 2.75)], table),
      towards([round(right - 3.3), round(front - 1.9)], table),
      towards([round(right - 3.3), round(front - 1)], table),
    ],
  }

  // Floor plants stand where nobody walks or stands: the back corners, the island ends on the line where
  // the desks meet (people sit and stand on the outer sides), the gaps between the bookcase runs under the
  // windows, along the bare right wall, beside the door and in the corner behind the coffee table.
  const left = -width / 2
  const islandEnd = islandStart + islandLength
  const plants: Point[] = [
    [round(left + PLANT_INSET), round(back + PLANT_INSET)],
    [round(right - PLANT_INSET), round(back + PLANT_INSET)],
  ]
  for (let island = 0; island < islands; island++) {
    const centre = round((island - (islands - 1) / 2) * (2 * ISLAND_HALF + WALKWAY))
    plants.push([centre, round(islandStart + ISLAND_PLANT_INSET)], [centre, round(islandEnd - ISLAND_PLANT_INSET)])
  }
  // Between two runs of low bookcases only when the gap leaves room for the pot.
  if (islandLength / sideRuns - SIDE_SHELF_WIDTH >= 2 * PLANT_RADIUS + 0.1)
    for (let i = 1; i < sideRuns; i++) plants.push([round(left + PLANT_INSET), round(islandStart + (i * islandLength) / sideRuns)])
  const wallPlants = Math.max(1, Math.floor(islandLength / WALL_PLANT_PITCH))
  for (let i = 0; i < wallPlants; i++)
    plants.push([round(right - PLANT_INSET), round(islandStart + ((i + 0.5) * islandLength) / wallPlants)])
  // The one by the door stands back from the doorway, so its footprint (up to ~0.4 when rotated) clears the frame.
  plants.push([round(left + PLANT_INSET), round(front - DOOR_PLANT_BACK)], [round(right - PLANT_INSET), round(front - PLANT_INSET)])

  return {
    room: { width: round(width), depth: round(depth) },
    desks,
    shelves,
    cabinets,
    door: [round(left + 1.2), round(front)],
    kitchen,
    plants,
  }
}
