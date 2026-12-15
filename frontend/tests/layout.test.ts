import { describe, expect, it } from 'vitest'
import {
  ARC_RADIUS,
  CHARACTER_SCALE,
  SEAT_DISTANCE,
  SIT_FORWARD,
  computeLayout,
  DESK_DEPTH,
  DESK_PITCH,
  MIN_SPOT_DISTANCE,
  PLANT_RADIUS,
  type DeskSlot,
  type Point,
  type ShelfSlot,
} from '../src/scene/layout'
import { MAX_VISIBLE_SUBAGENTS } from '../src/office/deskModel'

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
const forward = (facing: number): Point => [Math.sin(facing), Math.cos(facing)]
/** How far `p` lies ahead of a desk, along the seated person's view (negative = behind them). */
const ahead = (d: DeskSlot, p: Point) => {
  const [fx, fz] = forward(d.facing)
  return (p[0] - d.position[0]) * fx + (p[1] - d.position[1]) * fz
}
/** Sideways offset of `p` from the desk centre, across the seated person's view. */
const side = (d: DeskSlot, p: Point) => {
  const [fx, fz] = forward(d.facing)
  return (p[0] - d.position[0]) * fz - (p[1] - d.position[1]) * fx
}
/** Half the length of the Kenney desk top at scene scale (0.725 natively × 2). */
const DESK_HALF_WIDTH = 0.73

type Rect = { min: Point; max: Point }
const rect = ([x, z]: Point, left: number, right: number, back: number, front: number): Rect => ({
  min: [x - left, z - back],
  max: [x + right, z + front],
})
/** Areas that only touch (within float error) do not overlap. */
const TOUCH = 1e-6
const overlap = (a: Rect, b: Rect) =>
  a.min[0] < b.max[0] - TOUCH &&
  b.min[0] < a.max[0] - TOUCH &&
  a.min[1] < b.max[1] - TOUCH &&
  b.min[1] < a.max[1] - TOUCH
/** Axis-aligned box around a local rectangle (x along, z forward) placed at `origin` with yaw `facing`. */
function box(origin: Point, facing: number, along: [number, number], fwd: [number, number]): Rect {
  const pts = along.flatMap(a => fwd.map(f => [
    origin[0] + a * Math.cos(facing) + f * Math.sin(facing),
    origin[1] - a * Math.sin(facing) + f * Math.cos(facing),
  ]))
  return {
    min: [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1]))],
    max: [Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))],
  }
}
/** All spots of a desk (helpers and subagents). */
const spots = (d: DeskSlot) => [...d.helperSpots, ...d.subagentSpots]
/** Desk top plus the chair and the semicircle of spots behind the seated person. */
const deskArea = (d: DeskSlot) =>
  box(d.position, d.facing, [-DESK_PITCH / 2, DESK_PITCH / 2], [-(SEAT_DISTANCE + ARC_RADIUS + CLEARANCE), DESK_DEPTH / 2])
/** Half the minimum spot distance: a spot this close to an area edge may touch a neighbour's spot. */
const CLEARANCE = MIN_SPOT_DISTANCE / 2
/** Bookcases (0.5 deep) plus the browsing area in front. */
const shelfArea = (s: ShelfSlot) => box(s.position, s.facing, [-s.width / 2, s.width / 2], [-0.3, 1.3])
/** The way in through the door. */
const doorPath = (door: Point) => rect(door, 1, 1, 1.5, 0)

describe('computeLayout', () => {
  it('creates_deskCount_desks', () => {
    for (const n of [0, 1, 4, 5, 12, 20]) {
      const layout = computeLayout(n)

      expect(layout.desks).toHaveLength(n)
      expect(layout.desks.map(d => d.index)).toEqual(Array.from({ length: n }, (_, i) => i + 1))
    }
  })

  it('desks_and_their_spots_do_not_overlap', () => {
    // Back-to-back partners touch along the join.
    for (let n = 0; n <= 20; n++) {
      const { desks } = computeLayout(n)
      for (const a of desks) for (const b of desks) if (a !== b) expect(overlap(deskArea(a), deskArea(b))).toBe(false)
    }
  })

  it('desks_pair_up_back_to_back', () => {
    for (let n = 0; n <= 20; n++) {
      const { desks } = computeLayout(n)
      // Island = desks sharing a centre line (the join of each pair), in index order.
      const byCentre = new Map<number, DeskSlot[]>()
      for (const d of desks) {
        const centre = Math.round((d.position[0] + (Math.sin(d.facing) * DESK_DEPTH) / 2) * 1000)
        byCentre.set(centre, [...(byCentre.get(centre) ?? []), d])
      }
      const islands = [...byCentre.values()]
      for (const island of islands) {
        // Numbered island by island: consecutive indices.
        expect(island.map(d => d.index)).toEqual(island.map((_, k) => island[0].index + k))
        for (let j = 0; j + 1 < island.length; j += 2) {
          const [a, b] = [island[j], island[j + 1]]
          // Facing each other across the join, with the back edges meeting.
          expect(Math.abs(Math.abs(a.facing - b.facing) - Math.PI)).toBeLessThan(1e-9)
          expect(dist(a.position, b.position)).toBeCloseTo(DESK_DEPTH, 6)
          expect(ahead(a, b.position)).toBeCloseTo(DESK_DEPTH, 6)
        }
      }
      // Two islands up to 16 desks (12 = 2 × 6), three above; balanced.
      if (n > 1) expect(islands).toHaveLength(n > 16 ? 3 : 2)
      const sizes = islands.map(i => i.length)
      if (sizes.length) expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1)
    }
  })

  it('seat_and_spots_are_on_the_outer_side', () => {
    for (let n = 1; n <= 20; n++)
      for (const d of computeLayout(n).desks) {
        // The chair (~0.32 half-depth) is pushed up to the desk's front edge, not under the desk.
        expect(ahead(d, d.seat)).toBeLessThanOrEqual(-(DESK_DEPTH / 2 + 0.3))
        expect(ahead(d, d.seat)).toBeGreaterThanOrEqual(-(DESK_DEPTH / 2 + 0.5))
        // Subagents behind the chair; helpers on the desk side of the chair (away from the arc),
        // beside the desk's end on the person's half, never across it.
        for (const s of d.subagentSpots) expect(ahead(d, s.position)).toBeLessThan(ahead(d, d.seat))
        for (const s of d.helperSpots) {
          expect(ahead(d, s.position)).toBeGreaterThan(ahead(d, d.seat))
          expect(ahead(d, s.position)).toBeLessThan(0)
          expect(Math.abs(side(d, s.position))).toBeGreaterThanOrEqual(DESK_HALF_WIDTH + 0.5)
        }
        expect(ahead(d, d.overflowBadgeSpot)).toBeLessThan(Math.min(...d.subagentSpots.map(s => ahead(d, s.position))))
      }
  })

  it('subagent_spots_form_an_arc_behind_the_seat_facing_it', () => {
    for (const d of computeLayout(12).desks) {
      expect(d.subagentSpots).toHaveLength(MAX_VISIBLE_SUBAGENTS)
      for (const s of d.subagentSpots) {
        expect(dist(s.position, d.seat)).toBeCloseTo(ARC_RADIUS, 2)
        // Looking at the seat.
        const [fx, fz] = forward(s.facing)
        const to = [(d.seat[0] - s.position[0]) / ARC_RADIUS, (d.seat[1] - s.position[1]) / ARC_RADIUS]
        expect(fx * to[0] + fz * to[1]).toBeGreaterThan(0.99)
      }
      // Span between the two end spots: 120-130°.
      const [e1, e2] = [d.subagentSpots[0].position, d.subagentSpots[4].position]
      const cos = ((e1[0] - d.seat[0]) * (e2[0] - d.seat[0]) + (e1[1] - d.seat[1]) * (e2[1] - d.seat[1])) / ARC_RADIUS ** 2
      const span = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI
      expect(span).toBeGreaterThanOrEqual(120)
      expect(span).toBeLessThanOrEqual(130)
      // Helpers look at the desk.
      for (const s of d.helperSpots) {
        const [fx, fz] = forward(s.facing)
        const to = [d.position[0] - s.position[0], d.position[1] - s.position[1]]
        expect((fx * to[0] + fz * to[1]) / Math.hypot(to[0], to[1])).toBeGreaterThan(0.99)
      }
    }
  })

  it('sit_position_is_on_the_chair_towards_the_desk', () => {
    for (const d of computeLayout(12).desks) {
      expect(dist(d.sitPosition, d.seat)).toBeCloseTo(SIT_FORWARD, 3)
      expect(ahead(d, d.sitPosition)).toBeGreaterThan(ahead(d, d.seat))
    }
    expect(CHARACTER_SCALE).toBe(0.85)
  })

  it('characters_on_spots_keep_their_distance', () => {
    for (let n = 0; n <= 20; n++) {
      const { desks } = computeLayout(n)
      const all = desks.flatMap(d => spots(d).map(s => s.position))
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) expect(dist(all[i], all[j])).toBeGreaterThanOrEqual(MIN_SPOT_DISTANCE - 1e-9)
      for (const d of desks) {
        const area = deskArea(d)
        const inside = ([x, z]: Point) =>
          x - CLEARANCE >= area.min[0] - 1e-9 &&
          x + CLEARANCE <= area.max[0] + 1e-9 &&
          z - CLEARANCE >= area.min[1] - 1e-9 &&
          z + CLEARANCE <= area.max[1] + 1e-9
        // Clear of the own chair (~0.45 + a character) and inside the desk's own area (not a neighbour's).
        for (const s of spots(d)) {
          expect(dist(s.position, d.seat)).toBeGreaterThanOrEqual(0.45 + CLEARANCE)
          expect(inside(s.position)).toBe(true)
        }
        // The "+N" badge stays within the desk's own area too.
        const [bx, bz] = d.overflowBadgeSpot
        expect(bx >= area.min[0] - 1e-9 && bx <= area.max[0] + 1e-9 && bz >= area.min[1] - 1e-9 && bz <= area.max[1] + 1e-9).toBe(true)
      }
    }
  })

  it('each_desk_has_2_helper_and_max_visible_subagent_spots', () => {
    for (const desk of computeLayout(12).desks) {
      expect(desk.helperSpots).toHaveLength(2)
      expect(desk.subagentSpots).toHaveLength(MAX_VISIBLE_SUBAGENTS)
    }
  })

  it('room_grows_with_desk_count', () => {
    const area = (n: number) => {
      const { room } = computeLayout(n)
      return room.width * room.depth
    }

    for (let n = 1; n <= 20; n++) expect(area(n)).toBeGreaterThanOrEqual(area(n - 1))
    expect(area(12)).toBeGreaterThan(area(4))
    expect(area(20)).toBeGreaterThan(area(12))
  })

  it('coffee_spots_are_free_floor_in_the_room', () => {
    for (let n = 0; n <= 20; n++) {
      const { room, desks, kitchen } = computeLayout(n)
      for (const { position } of kitchen.coffeeSpots) {
        const person = rect(position, 0.2, 0.2, 0.2, 0.2)
        for (const r of [rect(kitchen.table, 0.6, 0.6, 0.6, 0.6), rect(kitchen.counter, 0.4, 0.4, 0.6, 0.6), ...kitchen.chairs.map(c => rect(c, 0.2, 0.2, 0.2, 0.2)), ...desks.map(deskArea)])
          expect(overlap(person, r)).toBe(false)
        expect(Math.abs(position[0])).toBeLessThan(room.width / 2 - 0.2)
        expect(Math.abs(position[1])).toBeLessThan(room.depth / 2 - 0.2)
      }
    }
  })

  it('kitchen_does_not_overlap_desks_shelves_or_door', () => {
    for (let n = 0; n <= 20; n++) {
      const { room, desks, shelves, door, kitchen } = computeLayout(n)
      const occupied: Rect[] = [
        ...desks.map(deskArea),
        ...shelves.map(shelfArea),
        doorPath(door),
      ]

      for (const r of occupied) expect(overlap(kitchen, r)).toBe(false)
      expect(kitchen.min[0]).toBeGreaterThanOrEqual(-room.width / 2)
      expect(kitchen.max[0]).toBeLessThanOrEqual(room.width / 2)
      expect(kitchen.min[1]).toBeGreaterThanOrEqual(-room.depth / 2)
      expect(kitchen.max[1]).toBeLessThanOrEqual(room.depth / 2)
      const EPS = 1e-9 // extents are sums of rounded coordinates and half-sizes
      const inKitchen = ([x, z]: Point) =>
        x >= kitchen.min[0] - EPS && x <= kitchen.max[0] + EPS && z >= kitchen.min[1] - EPS && z <= kitchen.max[1] + EPS
      for (const p of [kitchen.table, kitchen.counter, ...kitchen.chairs]) expect(inKitchen(p)).toBe(true)
      // Item extents: centres inflated by approximate model half-sizes (counter turned +-90 deg, ~2 long).
      const items: Rect[] = [
        rect(kitchen.table, 0.7, 0.7, 0.7, 0.7),
        rect(kitchen.counter, 0.4, 0.4, 1, 1),
        ...kitchen.chairs.map(c => rect(c, 0.3, 0.3, 0.3, 0.3)),
      ]
      for (const r of items) {
        expect(inKitchen(r.min) && inKitchen(r.max)).toBe(true)
        expect(Math.abs(r.min[0])).toBeLessThanOrEqual(room.width / 2 + EPS)
        expect(Math.abs(r.max[0])).toBeLessThanOrEqual(room.width / 2 + EPS)
        expect(Math.abs(r.min[1])).toBeLessThanOrEqual(room.depth / 2 + EPS)
        expect(Math.abs(r.max[1])).toBeLessThanOrEqual(room.depth / 2 + EPS)
      }
    }
  })

  it('library_grows_with_desk_count', () => {
    const count = (n: number) => computeLayout(n).shelves.flatMap(s => s.standSpots).length

    for (let n = 0; n <= 20; n++) {
      expect(count(n)).toBeGreaterThanOrEqual(Math.max(4, Math.ceil(n / 2)))
      // Going from two to three islands (17 desks) shortens the islands, so the library may shrink there.
      if (n > 0 && n !== 17) expect(count(n)).toBeGreaterThanOrEqual(count(n - 1))
    }
    expect(count(20)).toBeGreaterThan(count(0))
  })

  it('library_is_reachable_and_clear_of_desks_kitchen_and_door', () => {
    for (let n = 0; n <= 20; n++) {
      const { room, desks, shelves, door, kitchen } = computeLayout(n)
      const blocked: Rect[] = [...desks.map(deskArea), kitchen, doorPath(door)]

      for (const s of shelves) {
        const area = shelfArea(s)
        for (const b of blocked) expect(overlap(area, b)).toBe(false)
        for (const other of shelves) if (other !== s) expect(overlap(area, shelfArea(other))).toBe(false)
        expect(area.min[0]).toBeGreaterThanOrEqual(-room.width / 2 - 1e-9)
        expect(area.max[0]).toBeLessThanOrEqual(room.width / 2 + 1e-9)
        expect(area.min[1]).toBeGreaterThanOrEqual(-room.depth / 2 - 1e-9)
        expect(area.max[1]).toBeLessThanOrEqual(room.depth / 2 + 1e-9)
        // Each spot stands in front of its bookcases.
        for (const p of s.standSpots) {
          const ahead = (p[0] - s.position[0]) * Math.sin(s.facing) + (p[1] - s.position[1]) * Math.cos(s.facing)
          expect(ahead).toBeGreaterThan(0.5)
        }
      }
      for (const c of computeLayout(n).cabinets)
        for (const s of shelves) expect(overlap(rect(c.position, c.width / 2, c.width / 2, 0.3, 0.3), shelfArea(s))).toBe(false)
    }
  })

  it('everything_fits_in_the_room', () => {
    const { room, desks, shelves, door } = computeLayout(20)
    const inside = ([x, z]: Point) => Math.abs(x) <= room.width / 2 && Math.abs(z) <= room.depth / 2
    const points = [
      ...desks.flatMap(d => [d.position, ...spots(d).map(s => s.position)]),
      ...shelves.flatMap(s => [s.position, ...s.standSpots]),
      door,
    ]

    for (const p of points) expect(inside(p)).toBe(true)
  })

  it('plants_stand_in_the_room_clear_of_people_desks_shelves_door_and_kitchen', () => {
    for (let n = 1; n <= 20; n++) {
      const l = computeLayout(n)
      const { width, depth } = l.room
      expect(l.plants.length).toBeGreaterThanOrEqual(4 + 2 * (n > 16 ? 3 : 2))
      const spots: Point[] = [
        ...l.desks.flatMap(d => [d.seat, d.sitPosition, d.overflowBadgeSpot, ...d.helperSpots.map(s => s.position), ...d.subagentSpots.map(s => s.position)]),
        ...l.shelves.flatMap(s => s.standSpots),
        ...l.kitchen.chairs,
        l.kitchen.table,
        l.kitchen.counter,
      ]
      for (const p of l.plants) {
        expect(Math.abs(p[0])).toBeLessThanOrEqual(width / 2 - PLANT_RADIUS)
        expect(Math.abs(p[1])).toBeLessThanOrEqual(depth / 2 - PLANT_RADIUS)
        for (const s of spots) expect(dist(p, s)).toBeGreaterThanOrEqual(2 * PLANT_RADIUS)
        // Footprint of a rotated pot (~0.4 half-size) clear of the doorway (~1.2 wide, at the front wall).
        expect(Math.abs(p[0] - l.door[0]) < 0.6 + 0.4 && l.door[1] - p[1] < 0.3 + 0.4).toBe(false)
        for (const d of l.desks)
          expect(Math.abs(ahead(d, p)) < DESK_DEPTH / 2 + PLANT_RADIUS && Math.abs(side(d, p)) < DESK_HALF_WIDTH + PLANT_RADIUS).toBe(false)
        for (const s of l.shelves) {
          const [fx, fz] = forward(s.facing)
          const along = (p[0] - s.position[0]) * fz - (p[1] - s.position[1]) * fx
          const fwd = (p[0] - s.position[0]) * fx + (p[1] - s.position[1]) * fz
          expect(Math.abs(along) < s.width / 2 + PLANT_RADIUS && Math.abs(fwd) < 0.3 + PLANT_RADIUS).toBe(false)
        }
      }
      for (const [i, a] of l.plants.entries())
        for (const b of l.plants.slice(i + 1)) expect(dist(a, b)).toBeGreaterThanOrEqual(2 * PLANT_RADIUS)
    }
  })
})
