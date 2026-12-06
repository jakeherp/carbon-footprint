// Half-hourly readings for the readings page: raw Octopus intervals for both fuels, merged into one row
// per half-hour and priced with the same DESNZ factors as the dashboard.
import { estimateEnergy, findElectricityFactor, findGasFactor } from './climatiq'
import { fetchHalfHourly, GAS_M3_TO_KWH, type HalfHourlyEnergy } from './octopus'
import type { EmissionFactor, GasUnit } from './types'

export const HALF_HOUR_MS = 30 * 60_000

export interface Reading {
  /** Interval start, epoch milliseconds */
  start: number
  /** Minutes after midnight, UK time (for time-of-day filters) */
  minuteOfDay: number
  electricityKwh: number | null
  gasKwh: number | null
  electricityG: number | null
  gasG: number | null
  totalG: number
}

export interface FactorIntensity {
  factor: EmissionFactor
  kgPerKwh: number
}

export async function fetchReadings(days: number): Promise<HalfHourlyEnergy> {
  const since = new Date(Math.floor((Date.now() - days * 86_400_000) / HALF_HOUR_MS) * HALF_HOUR_MS)
  return fetchHalfHourly(since)
}

/** kgCO2e per kWh from one Climatiq estimate, so a year of readings costs one API call per fuel. */
export async function fetchIntensity(fuel: 'electricity' | 'gas'): Promise<FactorIntensity> {
  const factor = await (fuel === 'electricity' ? findElectricityFactor() : findGasFactor())
  const { co2e } = await estimateEnergy(factor.id, 1000)
  return { factor, kgPerKwh: co2e / 1000 }
}

const ukClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** Minutes after midnight in UK time (GMT or BST). */
function minuteOfDay(t: number) {
  const [h, m] = ukClock.format(t).split(':').map(Number)
  return h * 60 + m
}

export function buildReadings(
  raw: HalfHourlyEnergy,
  gasUnit: GasUnit,
  intensity: { electricity?: number; gas?: number },
): Reading[] {
  const gasScale = gasUnit === 'm3' ? GAS_M3_TO_KWH : 1
  const starts = new Set([...Object.keys(raw.electricityKwh), ...Object.keys(raw.gasRaw)])
  const rows: Reading[] = []
  for (const key of starts) {
    const start = Number(key)
    const e = raw.electricityKwh[key] ?? null
    const g = key in raw.gasRaw ? raw.gasRaw[key] * gasScale : null
    const electricityG = e !== null && intensity.electricity !== undefined ? e * intensity.electricity * 1000 : null
    const gasG = g !== null && intensity.gas !== undefined ? g * intensity.gas * 1000 : null
    rows.push({ start, minuteOfDay: minuteOfDay(start), electricityKwh: e, gasKwh: g, electricityG, gasG, totalG: (electricityG ?? 0) + (gasG ?? 0) })
  }
  return rows.sort((a, b) => a.start - b.start)
}

export interface ReadingStats {
  count: number
  first: number | null
  last: number | null
  /** Half-hours between the first and last reading with no reading for either fuel */
  missing: number
  electricityKwh: number
  gasKwh: number
  totalKg: number
  peak: Reading | null
}

export function summarise(rows: Reading[]): ReadingStats {
  let electricityKwh = 0, gasKwh = 0, totalG = 0
  let peak: Reading | null = null
  for (const r of rows) {
    electricityKwh += r.electricityKwh ?? 0
    gasKwh += r.gasKwh ?? 0
    totalG += r.totalG
    if (!peak || r.totalG > peak.totalG) peak = r
  }
  const first = rows[0]?.start ?? null
  const last = rows.at(-1)?.start ?? null
  const expected = first === null || last === null ? 0 : (last - first) / HALF_HOUR_MS + 1
  return { count: rows.length, first, last, missing: Math.max(0, Math.round(expected) - rows.length), electricityKwh, gasKwh, totalKg: totalG / 1000, peak }
}

export const TIME_OF_DAY = {
  all: { label: 'All day', test: () => true },
  peak: { label: 'Evening peak (16:00–19:00)', test: (m: number) => m >= 16 * 60 && m < 19 * 60 },
  night: { label: 'Overnight (00:00–07:00)', test: (m: number) => m < 7 * 60 },
} as const
export type TimeOfDay = keyof typeof TIME_OF_DAY
