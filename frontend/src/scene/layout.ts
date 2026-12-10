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
  /** Two stools next to the desk for the user's other sessions. */
  helperSpots: Point[]
  /** Four standing spots behind the desk for subagents. */
  subagentSpots: Point[]
}

export interface ShelfSlot {
  position: Point
  /** Yaw (rad) of the cabinet fronts. */
  facing: number
  /** Length of the cabinet row along the wall. */
  width: number
  standSpots: Point[]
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
  door: Point
  kitchen: KitchenArea
}

export const DESKS_PER_ROW = 4
const CELL_WIDTH = 3.4
const CELL_DEPTH = 3.8
const SIDE_MARGIN = 1
const LIBRARY_DEPTH = 2.4
/** Strip along the front edge: the way in from the door and the coffee corner. */
const FRONT_DEPTH = 3
const SHELF_WIDTH = 4.4
const KITCHEN_WIDTH = 3.4
/** Everyone at a desk looks towards the back wall (where the library is). */
const DESK_FACING = Math.PI

// Offsets in the desk's frame: +z is behind the seated person, away from the desk.
const SEAT: Point = [0, 0.75]
const HELPERS: Point[] = [
  [-1.25, 0.8],
  [1.25, 0.8],
]
const SUBAGENTS: Point[] = [
  [-1.2, 1.7],
  [-0.4, 1.7],
  [0.4, 1.7],
  [1.2, 1.7],
]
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

/**
 * Pure office plan: rows of up to four desks, a library (row of cabinets) along the back wall (-z),
 * the door on the opposite (front, +z) edge and a coffee corner in the front-right corner. The room widens up to four desks, then grows in depth
 * row by row.
 */
export function computeLayout(deskCount: number): OfficeLayout {
  const count = Math.max(0, Math.floor(deskCount))
  const cols = Math.min(DESKS_PER_ROW, Math.max(2, count))
  const rows = Math.max(1, Math.ceil(count / DESKS_PER_ROW))
  const width = cols * CELL_WIDTH + 2 * SIDE_MARGIN
  const depth = LIBRARY_DEPTH + rows * CELL_DEPTH + FRONT_DEPTH
  const back = -depth / 2

  const desks: DeskSlot[] = []
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / DESKS_PER_ROW)
    const inRow = Math.min(DESKS_PER_ROW, count - row * DESKS_PER_ROW)
    const col = i % DESKS_PER_ROW
    const position: Point = [
      round((col - (inRow - 1) / 2) * CELL_WIDTH),
      round(back + LIBRARY_DEPTH + row * CELL_DEPTH + 1.3),
    ]
    desks.push({
      index: i + 1,
      position,
      facing: DESK_FACING,
      seat: place(position, SEAT, DESK_FACING),
      helperSpots: HELPERS.map(o => place(position, o, DESK_FACING)),
      subagentSpots: SUBAGENTS.map(o => place(position, o, DESK_FACING)),
    })
  }

  // Cabinets face the room (+z); the stand spots are in front of them.
  const shelfCount = cols >= 3 ? 2 : 1
  const shelves: ShelfSlot[] = Array.from({ length: shelfCount }, (_, i) => {
    const position: Point = [round(shelfCount === 1 ? 0 : (i === 0 ? -1 : 1) * (width / 4)), round(back + 0.35)]
    return {
      position,
      facing: 0,
      width: SHELF_WIDTH,
      standSpots: SHELF_STAND.map(([x, z]) => [round(position[0] + x), round(position[1] + z)] as Point),
    }
  })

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
    door: [round(-width / 2 + 1.2), round(front)],
    kitchen,
  }
}
