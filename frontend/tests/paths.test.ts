import { describe, expect, it } from 'vitest'
import { computeLayout, type Point } from '../src/scene/layout'
import { islandsOf, planRoute, ShelfSpots, SpotPool } from '../src/scene/paths'

const layout = computeLayout(12)
const islands = islandsOf(layout)

/** Does the open segment a→b pass through the inside of an island strip (shrunk by a margin)? */
function crossesIsland(a: Point, b: Point, margin = 0.05): boolean {
  for (let i = 1; i < 50; i++) {
    const t = i / 50
    const x = a[0] + (b[0] - a[0]) * t
    const z = a[1] + (b[1] - a[1]) * t
    if (islands.some(r => x > r.minX + margin && x < r.maxX - margin && z > r.minZ + margin && z < r.maxZ - margin)) return true
  }
  return false
}

describe('planRoute', () => {
  it('starts_and_ends_at_the_given_points', () => {
    const to = layout.desks[5].sitPosition
    const route = planRoute(layout, layout.door, to)

    expect(route[0]).toEqual(layout.door)
    expect(route.at(-1)).toEqual(to)
  })

  it('only_the_lanes_into_and_out_of_a_desk_cross_an_island', () => {
    const targets: Point[] = [
      ...layout.desks.flatMap(d => [d.sitPosition, ...d.subagentSpots.map(s => s.position)]),
      ...layout.shelves.flatMap(s => s.standSpots),
    ]
    for (const from of [layout.door, layout.desks[0].subagentSpots[2].position, layout.desks[11].sitPosition])
      for (const to of targets) {
        const route = planRoute(layout, from, to)
        for (let i = 0; i < route.length - 1; i++) {
          if (!crossesIsland(route[i], route[i + 1])) continue
          // Only a lane straight out of (or into) a desk, along its z, may run inside an island.
          expect(i === 0 || i === route.length - 2).toBe(true)
          expect(route[i][1]).toBeCloseTo(route[i + 1][1])
        }
      }
  })

  it('a_short_free_walk_is_a_straight_line', () => {
    const [shelf] = layout.shelves
    expect(planRoute(layout, shelf.standSpots[0], shelf.standSpots[2])).toEqual([shelf.standSpots[0], shelf.standSpots[2]])
  })
})

describe('SpotPool', () => {
  it('tells_when_no_spot_of_its_own_is_left', () => {
    const pool = new SpotPool([{ position: [0, 0], facing: 0 }, { position: [1, 0], facing: 0 }])
    pool.reserve('a', [0, 0])
    expect(pool.hasFree('b')).toBe(true)
    pool.reserve('b', [0, 0])

    expect(pool.hasFree('a')).toBe(true)
    expect(pool.hasFree('c')).toBe(false)
    pool.release('a')
    expect(pool.hasFree('c')).toBe(true)
  })
})

describe('ShelfSpots', () => {
  it('gives_the_nearest_free_spot_and_frees_it_on_release', () => {
    const spots = new ShelfSpots(layout.shelves)
    const near = layout.shelves[0].standSpots[1]

    const a = spots.reserve('a', near)
    const b = spots.reserve('b', near)
    expect(a.position).toEqual(near)
    expect(b.position).not.toEqual(near)
    expect(a.facing).toBeCloseTo(layout.shelves[0].facing + Math.PI)

    spots.release('a')
    expect(spots.reserve('c', near).position).toEqual(near)
  })

  it('the_same_id_keeps_its_spot', () => {
    const spots = new ShelfSpots(layout.shelves)
    const first = spots.reserve('a', layout.door)

    expect(spots.reserve('a', [0, 0])).toEqual(first)
  })

  it('when_all_are_taken_spots_are_shared', () => {
    const spots = new ShelfSpots(layout.shelves)
    const count = layout.shelves.reduce((n, s) => n + s.standSpots.length, 0)
    for (let i = 0; i < count; i++) spots.reserve(`x${i}`, [0, 0])

    expect(spots.reserve('extra', [0, 0])).toBeDefined()
  })
})
