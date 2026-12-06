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

/** Sum consumption per month ("YYYY-MM"), following pagination. */
async function monthlyConsumption(path: string, since: Date): Promise<Record<string, number>> {
  const qs = new URLSearchParams({ period_from: since.toISOString(), group_by: 'day', page_size: '25000' })
  let url: string | null = `${BASE}${path}?${qs}`
  const months: Record<string, number> = {}
  while (url) {
    const page: ConsumptionPage = await get<ConsumptionPage>(url)
    for (const r of page.results) {
      const m = r.interval_start.slice(0, 7)
      months[m] = (months[m] ?? 0) + r.consumption
    }
    url = page.next ? page.next.replace(/^https:\/\/api\.octopus\.energy\/v1/, BASE) : null
  }
  return months
}

/** A meter point can have several meters over time (replacements); use the newest that has data. */
async function firstMeterWithData(kind: 'electricity' | 'gas', pointId: string, meters: Meter[], since: Date) {
  for (const m of [...meters].reverse()) {
    const data = await monthlyConsumption(`/${kind}-meter-points/${pointId}/meters/${m.serial_number}/consumption/`, since)
    if (Object.keys(data).length) return data
  }
  return {}
}

function addInto(target: Record<string, number>, src: Record<string, number>, scale = 1) {
  for (const [k, v] of Object.entries(src)) target[k] = (target[k] ?? 0) + v * scale
}

export interface HouseholdEnergy {
  electricityKwh: Record<string, number>
  /** Raw gas readings in the meter's own unit (m³ for SMETS2, kWh for SMETS1). */
  gasRaw: Record<string, number>
}

export async function fetchHouseholdEnergy(since: Date): Promise<HouseholdEnergy> {
  const account = await get<{ properties: Property[] }>(`${BASE}/account/`)
  const prop = account.properties.find((p) => !p.moved_out_at) ?? account.properties[0]
  if (!prop) throw new Error('No properties on this Octopus account')

  const electricityKwh: Record<string, number> = {}
  for (const mp of prop.electricity_meter_points) {
    if (mp.is_export) continue // solar export isn't consumption
    addInto(electricityKwh, await firstMeterWithData('electricity', mp.mpan, mp.meters, since))
  }

  const gasRaw: Record<string, number> = {}
  for (const mp of prop.gas_meter_points) {
    addInto(gasRaw, await firstMeterWithData('gas', mp.mprn, mp.meters, since))
  }

  return { electricityKwh, gasRaw }
}

/** Ofgem standard conversion: m³ × volume correction × calorific value (MJ/m³) ÷ 3.6 = kWh. */
export const GAS_M3_TO_KWH = (1.02264 * 39.5) / 3.6
