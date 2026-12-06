// Activity data from the Octopus Energy API (via the /api/octopus server route, which adds auth).

const BASE = '/api/octopus'

interface Meter {
  serial_number: string
}
interface ElectricityMeterPoint {
  mpan: string
  is_export: boolean
  meters: Meter[]
}
interface GasMeterPoint {
  mprn: string
  meters: Meter[]
}
interface Property {
  moved_out_at: string | null
  electricity_meter_points: ElectricityMeterPoint[]
  gas_meter_points: GasMeterPoint[]
}
interface ConsumptionPage {
  next: string | null
  results: { consumption: number; interval_start: string }[]
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path)
  if (!res.ok) throw new Error(`Octopus ${res.status}: ${(await res.text()).slice(0, 200)}`)
  return res.json() as Promise<T>
}

type Interval = ConsumptionPage['results'][number]

/** Every reading since `since`, following pagination. Half-hourly unless `groupBy` is set. */
async function consumption(path: string, since: Date, groupBy?: 'day'): Promise<Interval[]> {
  const qs = new URLSearchParams({ period_from: since.toISOString(), page_size: '25000', order_by: 'period' })
  if (groupBy) qs.set('group_by', groupBy)
  let url: string | null = `${BASE}${path}?${qs}`
  const out: Interval[] = []
  while (url) {
    const page: ConsumptionPage = await get<ConsumptionPage>(url)
    out.push(...page.results)
    url = page.next ? page.next.replace(/^https:\/\/api\.octopus\.energy\/v1/, BASE) : null
  }
  return out
}

/** A meter point can have several meters over time (replacements); use the newest that has data. */
async function firstMeterWithData(kind: 'electricity' | 'gas', pointId: string, meters: Meter[], since: Date, groupBy?: 'day') {
  for (const m of [...meters].reverse()) {
    const data = await consumption(`/${kind}-meter-points/${pointId}/meters/${m.serial_number}/consumption/`, since, groupBy)
    if (data.length) return data
  }
  return []
}

/** The current property's import electricity meter points and gas meter points. */
async function meterPoints() {
  const account = await get<{ properties: Property[] }>(`${BASE}/account/`)
  const prop = account.properties.find((p) => !p.moved_out_at) ?? account.properties[0]
  if (!prop) throw new Error('No properties on this Octopus account')
  return {
    electricity: prop.electricity_meter_points.filter((mp) => !mp.is_export).map((mp) => ({ id: mp.mpan, meters: mp.meters })),
    gas: prop.gas_meter_points.map((mp) => ({ id: mp.mprn, meters: mp.meters })),
  }
}

/** Readings for every meter point of one fuel, summed by key (several points can share a key). */
async function sumByKey(
  kind: 'electricity' | 'gas',
  points: { id: string; meters: Meter[] }[],
  since: Date,
  groupBy: 'day' | undefined,
  keyOf: (interval: Interval) => string,
) {
  const out: Record<string, number> = {}
  for (const p of points) {
    for (const r of await firstMeterWithData(kind, p.id, p.meters, since, groupBy)) {
      const k = keyOf(r)
      out[k] = (out[k] ?? 0) + r.consumption
    }
  }
  return out
}

export interface HouseholdEnergy {
  electricityKwh: Record<string, number>
  /** Raw gas readings in the meter's own unit (m³ for SMETS2, kWh for SMETS1). */
  gasRaw: Record<string, number>
}

/** Daily readings summed per month ("YYYY-MM"). */
export async function fetchHouseholdEnergy(since: Date): Promise<HouseholdEnergy> {
  const points = await meterPoints()
  const month = (r: Interval) => r.interval_start.slice(0, 7)
  const [electricityKwh, gasRaw] = await Promise.all([
    sumByKey('electricity', points.electricity, since, 'day', month),
    sumByKey('gas', points.gas, since, 'day', month),
  ])
  return { electricityKwh, gasRaw }
}

export interface HalfHourlyEnergy {
  /** Keyed by interval start in epoch milliseconds (Octopus mixes "Z" and "+01:00" offsets). */
  electricityKwh: Record<string, number>
  gasRaw: Record<string, number>
}

/** Every half-hourly reading since `since`. A year is about 17,500 intervals per fuel. */
export async function fetchHalfHourly(since: Date): Promise<HalfHourlyEnergy> {
  const points = await meterPoints()
  const instant = (r: Interval) => String(Date.parse(r.interval_start))
  const [electricityKwh, gasRaw] = await Promise.all([
    sumByKey('electricity', points.electricity, since, undefined, instant),
    sumByKey('gas', points.gas, since, undefined, instant),
  ])
  return { electricityKwh, gasRaw }
}

/** Ofgem standard conversion: m³ × volume correction × calorific value (MJ/m³) ÷ 3.6 = kWh. */
export const GAS_M3_TO_KWH = (1.02264 * 39.5) / 3.6
