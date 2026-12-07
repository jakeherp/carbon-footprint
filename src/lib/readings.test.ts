import { describe, expect, it } from 'vitest'
import { GAS_M3_TO_KWH } from './octopus'
import { buildReadings, HALF_HOUR_MS, summarise, TIME_OF_DAY } from './readings'

const t0 = Date.parse('2026-01-15T00:00:00Z')
const at = (i: number) => String(t0 + i * HALF_HOUR_MS)

describe('buildReadings', () => {
  it('merges both fuels into one row per half-hour, in time order', () => {
    const rows = buildReadings(
      { electricityKwh: { [at(1)]: 0.2, [at(0)]: 0.1 }, gasRaw: { [at(0)]: 0.05, [at(2)]: 0.07 } },
      'kWh',
      { electricity: 0.13, gas: 0.18 },
    )
    expect(rows.map((r) => r.start)).toEqual([t0, t0 + HALF_HOUR_MS, t0 + 2 * HALF_HOUR_MS])
    expect(rows[0]).toMatchObject({ electricityKwh: 0.1, gasKwh: 0.05 })
    expect(rows[1].gasKwh).toBeNull()
    expect(rows[2].electricityKwh).toBeNull()
    expect(rows[0].totalG).toBeCloseTo(0.1 * 130 + 0.05 * 180)
  })

  it('converts SMETS2 gas from m³ to kWh', () => {
    const [row] = buildReadings({ electricityKwh: {}, gasRaw: { [at(0)]: 1 } }, 'm3', {})
    expect(row.gasKwh).toBeCloseTo(GAS_M3_TO_KWH)
  })

  it('leaves CO2e empty when a factor is unavailable', () => {
    const [row] = buildReadings({ electricityKwh: { [at(0)]: 1 }, gasRaw: {} }, 'kWh', {})
    expect(row.electricityG).toBeNull()
    expect(row.totalG).toBe(0)
  })

  it('uses UK clock time for time of day, including British Summer Time', () => {
    const winter = Date.parse('2026-01-15T17:00:00Z') // 17:00 GMT
    const summer = Date.parse('2026-07-15T16:00:00Z') // 17:00 BST
    const rows = buildReadings({ electricityKwh: { [winter]: 1, [summer]: 1 }, gasRaw: {} }, 'kWh', {})
    expect(rows.map((r) => r.minuteOfDay)).toEqual([17 * 60, 17 * 60])
    expect(rows.every((r) => TIME_OF_DAY.peak.test(r.minuteOfDay))).toBe(true)
  })
})

describe('summarise', () => {
  it('counts the half-hours missing between the first and last reading', () => {
    const rows = buildReadings({ electricityKwh: { [at(0)]: 1, [at(1)]: 1, [at(4)]: 3 }, gasRaw: {} }, 'kWh', { electricity: 0.1 })
    const stats = summarise(rows)
    expect(stats.count).toBe(3)
    expect(stats.missing).toBe(2)
    expect(stats.electricityKwh).toBe(5)
    expect(stats.peak?.start).toBe(t0 + 4 * HALF_HOUR_MS)
    expect(stats.totalKg).toBeCloseTo(0.5)
  })

  it('handles an empty period', () => {
    expect(summarise([])).toMatchObject({ count: 0, missing: 0, peak: null, first: null })
  })
})
