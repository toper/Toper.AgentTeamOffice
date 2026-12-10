import { describe, expect, it } from 'vitest'
import { computeLayout, type Point } from '../src/scene/layout'

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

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
