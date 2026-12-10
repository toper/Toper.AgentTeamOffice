import { describe, expect, it } from 'vitest'
import { computeLayout, type Point, type ShelfSlot } from '../src/scene/layout'

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

type Rect = { min: Point; max: Point }
const rect = ([x, z]: Point, left: number, right: number, back: number, front: number): Rect => ({
  min: [x - left, z - back],
  max: [x + right, z + front],
})
const overlap = (a: Rect, b: Rect) =>
  a.min[0] < b.max[0] && b.min[0] < a.max[0] && a.min[1] < b.max[1] && b.min[1] < a.max[1]
/** Desk, chair, helper stools and subagent spots. */
const deskArea = (position: Point) => rect(position, 1.7, 1.7, 0.7, 2)
/** Bookcases (0.5 deep) plus the browsing area in front, as an axis-aligned box for any facing. */
function shelfArea(s: ShelfSlot): Rect {
  const corners = [-1, 1].flatMap(a => [-0.3, 1.3].map(f => [(a * s.width) / 2, f]))
  const pts = corners.map(([along, fwd]) => [
    s.position[0] + along * Math.cos(s.facing) + fwd * Math.sin(s.facing),
    s.position[1] - along * Math.sin(s.facing) + fwd * Math.cos(s.facing),
  ])
  return {
    min: [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1]))],
    max: [Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))],
  }
}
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

  it('desks_do_not_overlap', () => {
    const { desks } = computeLayout(20)

    for (const a of desks)
      for (const b of desks) if (a !== b) expect(dist(a.position, b.position)).toBeGreaterThanOrEqual(2.5)
  })

  it('each_desk_has_2_helper_and_4_subagent_spots', () => {
    for (const desk of computeLayout(12).desks) {
      expect(desk.helperSpots).toHaveLength(2)
      expect(desk.subagentSpots).toHaveLength(4)
    }
  })

  it('room_grows_with_desk_count', () => {
    const area = (n: number) => {
      const { room } = computeLayout(n)
      return room.width * room.depth
    }

    expect(area(4)).toBeGreaterThan(area(1))
    expect(area(12)).toBeGreaterThan(area(4))
    expect(area(20)).toBeGreaterThan(area(12))
  })

  it('kitchen_does_not_overlap_desks_shelves_or_door', () => {
    for (let n = 0; n <= 20; n++) {
      const { room, desks, shelves, door, kitchen } = computeLayout(n)
      const occupied: Rect[] = [
        ...desks.map(d => deskArea(d.position)),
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
    for (let n = 0; n <= 20; n++) {
      const spots = computeLayout(n).shelves.flatMap(s => s.standSpots)

      expect(spots.length).toBeGreaterThanOrEqual(Math.max(4, Math.ceil(n / 2)))
    }
  })

  it('library_is_reachable_and_clear_of_desks_kitchen_and_door', () => {
    for (let n = 0; n <= 20; n++) {
      const { room, desks, shelves, door, kitchen } = computeLayout(n)
      const blocked: Rect[] = [...desks.map(d => deskArea(d.position)), kitchen, doorPath(door)]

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
      ...desks.flatMap(d => [d.position, ...d.helperSpots, ...d.subagentSpots]),
      ...shelves.flatMap(s => [s.position, ...s.standSpots]),
      door,
    ]

    for (const p of points) expect(inside(p)).toBe(true)
  })
})
