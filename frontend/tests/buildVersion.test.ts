import { describe, expect, it } from 'vitest'
import { formatBuildVersion, resolveBuildVersion } from '../src/buildVersion'

describe('formatBuildVersion', () => {
  it('formats_winter_time_in_warsaw_utc_plus_1', () => {
    expect(formatBuildVersion(new Date('2026-12-10T13:32:59Z'))).toBe('2026.12.10-1432')
  })

  it('formats_summer_time_in_warsaw_utc_plus_2', () => {
    expect(formatBuildVersion(new Date('2026-07-01T06:05:00Z'))).toBe('2026.07.01-0805')
  })

  it('rolls_over_to_next_day_and_uses_00_for_midnight', () => {
    expect(formatBuildVersion(new Date('2026-12-31T23:00:00Z'))).toBe('2027.01.01-0000')
  })
})

describe('resolveBuildVersion', () => {
  const now = new Date('2026-12-10T13:32:00Z')

  it('uses_env_value_when_set', () => {
    expect(resolveBuildVersion(' 2026.12.09-0800 ', now)).toBe('2026.12.09-0800')
  })

  it('computes_from_time_when_env_missing_or_blank', () => {
    expect(resolveBuildVersion(undefined, now)).toBe('2026.12.10-1432')
    expect(resolveBuildVersion('  ', now)).toBe('2026.12.10-1432')
  })
})
