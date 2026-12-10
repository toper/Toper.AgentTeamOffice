import { describe, expect, it } from 'vitest'
import { CHARACTERS } from '../src/scene/assets'
import { lighten, modelFor, planCharacters, SUBAGENT_SCALE, taskPlate } from '../src/scene/characterPlan'
import { CHARACTER_SCALE, computeLayout } from '../src/scene/layout'
import { session, subagent, user } from './fixtures'

const at = (second: number) => `2026-12-10T10:00:${String(second).padStart(2, '0')}+00:00`
const slot = computeLayout(12).desks[0]
const jarek = user(1, { displayName: 'Jarek', color: '#2c7be5' })

const byKind = (plan: ReturnType<typeof planCharacters>, kind: string) => plan.characters.filter(c => c.kind === kind)

describe('planCharacters', () => {
  it('main_label_is_display_name', () => {
    const plan = planCharacters(jarek, [session('1:a', 1, at(1))], [], slot)

    const [main] = byKind(plan, 'main')
    expect(main.label).toBe('Jarek')
    expect(main.id).toBe('1:a')
    expect(main.home).toEqual(slot.sitPosition)
    expect(main.facing).toBe(slot.facing)
    expect(main.seated).toBe(true)
    expect(main.scale).toBe(CHARACTER_SCALE)
    expect(main.tint).toBe('base')
  })

  it('subagent_label_has_agent_type_or_agent', () => {
    const plan = planCharacters(
      jarek,
      [session('1:a', 1, at(1))],
      [subagent('x', '1:a', 1, at(2), { agentType: 'Explore' }), subagent('y', '1:a', 1, at(3), { agentType: null })],
      slot,
    )

    expect(byKind(plan, 'subagent').map(c => c.label).sort()).toEqual(['Jarek · Explore', 'Jarek · agent'])
  })

  it('helper_label_has_folder', () => {
    const plan = planCharacters(
      jarek,
      [session('1:a', 1, at(5)), session('1:b', 1, at(1), { folder: 'ToperTriton', branch: 'dev', title: 'Silnik' })],
      [],
      slot,
    )

    const [helper] = byKind(plan, 'helper')
    expect(helper.label).toBe('Jarek · ToperTriton')
    expect(helper.plate).toEqual({ line1: 'Jarek · ToperTriton · dev', line2: 'Silnik', tooltip: 'ToperTriton · dev\nSilnik' })
    expect(helper.home).toEqual(slot.helperSpots[0].position)
    expect(helper.seated).toBe(false)
  })

  it('subagents_use_desk_subagent_spots', () => {
    const subagents = [1, 2, 3, 4, 5].map(i => subagent(`s${i}`, '1:a', 1, at(i)))
    const plan = planCharacters(jarek, [session('1:a', 1, at(1))], subagents, slot)

    const spots = byKind(plan, 'subagent').map(c => ({ position: c.home, facing: c.facing }))
    expect(spots).toHaveLength(5)
    expect(new Set(spots.map(s => JSON.stringify(s)))).toEqual(new Set(slot.subagentSpots.map(s => JSON.stringify(s))))
  })

  it('subagent_scale_smaller', () => {
    const plan = planCharacters(jarek, [session('1:a', 1, at(1))], [subagent('x', '1:a', 1, at(2))], slot)

    const [agent] = byKind(plan, 'subagent')
    expect(SUBAGENT_SCALE).toBeCloseTo(0.75 * CHARACTER_SCALE)
    expect(agent.scale).toBe(SUBAGENT_SCALE)
    expect(agent.tint).toBe('light')
  })

  it('subagents_beyond_five_overflow', () => {
    const subagents = [1, 2, 3, 4, 5, 6, 7].map(i => subagent(`s${i}`, '1:a', 1, at(i)))
    const plan = planCharacters(jarek, [session('1:a', 1, at(1))], subagents, slot)

    expect(byKind(plan, 'subagent')).toHaveLength(5)
    expect(plan.overflow).toBe(2)
  })

  it('subagents_keep_their_spot_and_stay_visible_when_others_get_newer', () => {
    const sessions = [session('1:a', 1, at(1))]
    const first = planCharacters(jarek, sessions, [1, 2, 3, 4, 5].map(i => subagent(`s${i}`, '1:a', 1, at(i))), slot)
    const homeOf = (plan: typeof first, id: string) => plan.characters.find(c => c.id === id)?.home

    // s6 is newest and s1 gets a fresh event: the visible five and their spots do not change.
    const next = [2, 3, 4, 5].map(i => subagent(`s${i}`, '1:a', 1, at(i)))
    next.push(subagent('s1', '1:a', 1, at(20)), subagent('s6', '1:a', 1, at(30)))
    const second = planCharacters(jarek, sessions, next, slot, first.memory)

    for (const id of ['s1', 's2', 's3', 's4', 's5']) expect(homeOf(second, id)).toEqual(homeOf(first, id))
    expect(homeOf(second, 's6')).toBeUndefined()
    expect(second.overflow).toBe(1)

    // When s3 ends, s6 takes its spot.
    const third = planCharacters(jarek, sessions, next.filter(a => a.key !== 's3'), slot, second.memory)
    expect(homeOf(third, 's6')).toEqual(homeOf(first, 's3'))
    expect(third.overflow).toBe(0)
  })

  it('main_stays_while_active_even_if_another_session_is_fresher', () => {
    const first = planCharacters(jarek, [session('1:a', 1, at(5)), session('1:b', 1, at(1))], [], slot)
    expect(byKind(first, 'main')[0].id).toBe('1:a')

    const busy = planCharacters(jarek, [session('1:a', 1, at(5)), session('1:b', 1, at(9))], [], slot, first.memory)
    expect(byKind(busy, 'main')[0].id).toBe('1:a')

    const idle = planCharacters(
      jarek,
      [session('1:a', 1, at(5), { state: 'idle' }), session('1:b', 1, at(9))],
      [],
      slot,
      busy.memory,
    )
    expect(byKind(idle, 'main')[0].id).toBe('1:b')
    expect(byKind(idle, 'helper')[0].id).toBe('1:a')
  })

  it('other_users_and_orphan_subagents_are_ignored', () => {
    const plan = planCharacters(
      jarek,
      [session('1:a', 1, at(1)), session('2:a', 2, at(2))],
      [subagent('x', '2:a', 2, at(3)), subagent('y', '1:zz', 1, at(3))],
      slot,
    )

    expect(plan.characters.map(c => c.id)).toEqual(['1:a'])
  })

  it('no_session_means_nobody_at_the_desk', () => {
    const plan = planCharacters(jarek, [], [], slot)

    expect(plan.characters).toEqual([])
    expect(plan.task).toBeNull()
  })

  it('everyone_shares_the_users_colour_and_model', () => {
    const plan = planCharacters(jarek, [session('1:a', 1, at(1))], [subagent('x', '1:a', 1, at(2))], slot)

    expect(new Set(plan.characters.map(c => c.color))).toEqual(new Set(['#2c7be5']))
    expect(new Set(plan.characters.map(c => c.model))).toEqual(new Set([modelFor(1)]))
  })
})

describe('taskPlate', () => {
  it('two_lines_with_folder_branch_and_title', () => {
    expect(taskPlate(session('1:a', 1, at(1), { folder: 'app', branch: 'main', title: 'Napraw logowanie' }))).toEqual({
      line1: 'app · main',
      line2: 'Napraw logowanie',
      tooltip: 'app · main\nNapraw logowanie',
    })
  })

  it('one_line_without_title', () => {
    expect(taskPlate(session('1:a', 1, at(1), { folder: 'app', branch: null, title: null }))).toEqual({
      line1: 'app',
      line2: null,
      tooltip: 'app',
    })
  })

  it('long_title_is_shortened_but_full_in_tooltip', () => {
    const title = 'x'.repeat(100)
    const plate = taskPlate(session('1:a', 1, at(1), { folder: 'app', branch: 'main', title }))

    expect(plate.line2).toBe('x'.repeat(39) + '…')
    expect(plate.tooltip).toBe(`app · main\n${title}`)
  })
})

describe('colours_and_models', () => {
  it('lighten_moves_35_percent_towards_white', () => {
    expect(lighten('#000000', 0.35)).toBe('#595959')
    expect(lighten('#ffffff', 0.35)).toBe('#ffffff')
    expect(lighten('#2c7be5', 0.35)).toBe('#76a9ee')
  })

  it('model_is_deterministic_per_user', () => {
    expect(modelFor(7)).toBe(modelFor(7))
    expect(CHARACTERS).toContain(modelFor(7))
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map(modelFor)).size).toBeGreaterThan(3)
  })
})
