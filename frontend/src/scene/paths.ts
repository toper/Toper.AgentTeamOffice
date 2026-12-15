import { DESK_DEPTH, FRONT_DEPTH, ISLAND_HALF, LIBRARY_DEPTH, type OfficeLayout, type Point, type ShelfSlot, type Spot } from './layout'

/** The floor strip of an island of desks with their chairs, helpers and subagent arcs. */
export interface IslandArea {
  centre: number
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/** Corridors run this far outside an island strip (inside the walkway / side margin). */
const CORRIDOR_GAP = 0.5
/** The front aisle runs this far in front of the islands, clear of the coffee corner furniture. */
const FRONT_AISLE_GAP = 0.3
/** The back aisle runs this far behind the islands, in front of the people at the back shelves. */
const BACK_AISLE_GAP = 0.6
const EPS = 1e-6

export function islandsOf(layout: OfficeLayout): IslandArea[] {
  const back = -layout.room.depth / 2
  const front = layout.room.depth / 2
  // Desks stand half a desk depth on either side of their island's centre line, facing it.
  const centres = new Set(
    layout.desks.map(d => Math.round((d.position[0] + (d.facing > 0 ? DESK_DEPTH : -DESK_DEPTH) / 2) * 100) / 100),
  )
  return [...centres].map(centre => ({
    centre,
    minX: centre - ISLAND_HALF,
    maxX: centre + ISLAND_HALF,
    minZ: back + LIBRARY_DEPTH,
    maxZ: front - FRONT_DEPTH,
  }))
}

const inside = (r: IslandArea, [x, z]: Point) => x > r.minX + EPS && x < r.maxX - EPS && z > r.minZ + EPS && z < r.maxZ - EPS

/** Does segment a→b pass through the inside of the rectangle (Liang–Barsky clipping)? */
function crosses(r: IslandArea, a: Point, b: Point): boolean {
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  let t0 = 0
  let t1 = 1
  const edges: [number, number][] = [
    [-dx, a[0] - (r.minX + 0.05)],
    [dx, r.maxX - 0.05 - a[0]],
    [-dz, a[1] - (r.minZ + 0.05)],
    [dz, r.maxZ - 0.05 - a[1]],
  ]
  for (const [p, q] of edges) {
    if (Math.abs(p) < EPS) {
      if (q < 0) return false
      continue
    }
    const t = q / p
    if (p < 0) t0 = Math.max(t0, t)
    else t1 = Math.min(t1, t)
    if (t0 >= t1) return false
  }
  return true
}

/**
 * A walk from `from` to `to` that does not cut through the desks: out of a desk along its own lane
 * (constant z) to the corridor beside the island, along corridors and the front or back aisle, and
 * into the target desk along its lane. Free walks (e.g. between shelves) are straight lines.
 */
export function planRoute(layout: OfficeLayout, from: Point, to: Point): Point[] {
  const islands = islandsOf(layout)
  const lane = (p: Point): Point | undefined => {
    const island = islands.find(r => inside(r, p))
    if (!island) return undefined
    const side = p[0] < island.centre ? -1 : 1
    return [island.centre + side * (ISLAND_HALF + CORRIDOR_GAP), p[1]]
  }

  const route: Point[] = [from]
  const exit = lane(from)
  const entry = lane(to)
  const a = exit ?? from
  const b = entry ?? to
  if (exit) route.push(exit)
  const blocked = (p: Point, q: Point) => islands.some(r => crosses(r, p, q))
  if (blocked(a, b)) {
    const front = layout.room.depth / 2 - FRONT_DEPTH + FRONT_AISLE_GAP
    const back = -layout.room.depth / 2 + LIBRARY_DEPTH - BACK_AISLE_GAP
    const cost = (z: number) => Math.abs(a[1] - z) + Math.abs(b[1] - z)
    const via = (z: number): Point[] => [[a[0], z], [b[0], z]]
    const clear = (z: number) => {
      const [p, q] = via(z)
      return !blocked(a, p) && !blocked(p, q) && !blocked(q, b)
    }
    const aisles = [front, back].sort((x, y) => cost(x) - cost(y))
    route.push(...via(aisles.find(clear) ?? aisles[0]))
  }
  if (entry) route.push(entry)
  route.push(to)
  return route.filter((p, i) => i === 0 || Math.hypot(p[0] - route[i - 1][0], p[1] - route[i - 1][1]) > EPS)
}

/** Stand spots of one kind (shelves, coffee), handed out so that characters do not pile up. */
export class SpotPool {
  private readonly spots: readonly Spot[]
  private readonly taken = new Map<string, Spot>()

  constructor(spots: readonly Spot[]) {
    this.spots = spots
  }

  /** Whether a spot of its own is left for `id`. */
  hasFree(id: string): boolean {
    return this.taken.has(id) || new Set(this.taken.values()).size < this.spots.length
  }

  /** The nearest free spot to `near` (or the nearest one at all when every spot is taken). */
  reserve(id: string, near: Point): Spot {
    const own = this.taken.get(id)
    if (own) return own
    const used = new Set(this.taken.values())
    const distance = (s: Spot) => Math.hypot(s.position[0] - near[0], s.position[1] - near[1])
    const byDistance = [...this.spots].sort((x, y) => distance(x) - distance(y))
    const spot = byDistance.find(s => !used.has(s)) ?? byDistance[0]
    this.taken.set(id, spot)
    return spot
  }

  release(id: string): void {
    this.taken.delete(id)
  }
}

/** Stand spots at the library shelves; people face the bookcases, i.e. against the shelf's forward direction. */
export class ShelfSpots extends SpotPool {
  constructor(shelves: readonly ShelfSlot[]) {
    super(shelves.flatMap(s => s.standSpots.map(position => ({ position, facing: s.facing + Math.PI }))))
  }
}
