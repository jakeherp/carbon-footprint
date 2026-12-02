// Flights → Scope 3 (business-travel style) emissions with DESNZ passenger-flight factors:
//   distance (passenger-km) × factor for route type × haul × cabin, radiative forcing included.
// Climatiq's /travel endpoints would do this for us but are premium-only, so we classify ourselves,
// which is also exactly what a corporate inventory tool does with expense/booking data.
import { estimatePassengerKm, findTravelFactor } from './climatiq'
import type { EmissionFactor, EmissionSource, Flight } from './types'

export type Cabin = 'economy' | 'premium_economy' | 'business' | 'first' | 'na'
export type RouteType = 'domestic' | 'international' | 'outside_uk'

export interface FlightRow extends Omit<Flight, 'distanceKm'> {
  distanceKm: number
  routeType: RouteType
  haul: 'short' | 'long' | null
  cabinClass: Cabin
  activityId: string
  co2eKg: number
}

const UK = new Set(['United Kingdom', 'UK', 'Great Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland'])
const LONG_HAUL_KM = 3700

export function cabinOf(text: string | null): Cabin {
  const t = (text ?? '').toLowerCase()
  if (/first/.test(t)) return 'first'
  if (/business|club|upper|polaris/.test(t)) return 'business'
  if (/premium/.test(t)) return 'premium_economy'
  if (/economy|coach|standard|basic|main/.test(t)) return 'economy'
  return 'na' // unknown → DESNZ "average passenger"
}

/** DESNZ splits flights into UK domestic, to/from the UK (short/long haul), and outside the UK. */
export function classify(f: Flight & { distanceKm: number }) {
  const fromUk = UK.has(f.fromCountry)
  const toUk = UK.has(f.toCountry)
  const routeType: RouteType = fromUk && toUk ? 'domestic' : fromUk || toUk ? 'international' : 'outside_uk'
  let cabin = cabinOf(f.cabin)
  let haul: FlightRow['haul'] = null
  let activityId: string
  const tail = 'rf_included-distance_uplift_included'

  if (routeType === 'domestic') {
    cabin = 'na' // DESNZ has no class split for domestic flights
    activityId = `passenger_flight-route_type_domestic-aircraft_type_na-distance_na-class_na-${tail}`
  } else if (routeType === 'international') {
    haul = f.distanceKm > LONG_HAUL_KM ? 'long' : 'short'
    // Short-haul only has economy/business factors
    if (haul === 'short' && cabin === 'premium_economy') cabin = 'economy'
    if (haul === 'short' && cabin === 'first') cabin = 'business'
    const d = haul === 'long' ? 'long_haul_gt_3700km' : 'short_haul_lt_3700km'
    activityId = `passenger_flight-route_type_international-aircraft_type_na-distance_${d}-class_${cabin}-${tail}`
  } else {
    activityId = `passenger_flight-route_type_outside_uk-aircraft_type_na-distance_na-class_${cabin}-${tail}`
  }
  return { routeType, haul, cabinClass: cabin, activityId }
}

export interface FlightResult {
  source: EmissionSource | null
  rows: FlightRow[]
  /** Flights without a known route distance (not counted). */
  skipped: Flight[]
}

export async function fetchFlights(since: Date): Promise<Flight[]> {
  const qs = new URLSearchParams({ since: since.toISOString().slice(0, 10) })
  const res = await fetch(`/api/flights?${qs}`)
  const body = (await res.json()) as { flights?: Flight[]; error?: string }
  if (!res.ok || !body.flights) throw new Error(body.error ?? `Flights ${res.status}`)
  return body.flights
}

/** kgCO2e per passenger-km for an activity (one estimate call, cached by the factor lookup). */
const intensityCache = new Map<string, Promise<{ perKm: number; factor: EmissionFactor }>>()
export function travelIntensity(activityId: string) {
  let hit = intensityCache.get(activityId)
  if (!hit) {
    hit = findTravelFactor(activityId).then(async (factor) => {
      const est = await estimatePassengerKm(factor.id, 1000)
      return { perKm: est.co2e / 1000, factor }
    })
    hit.catch(() => intensityCache.delete(activityId))
    intensityCache.set(activityId, hit)
  }
  return hit
}

export async function calculateFlights(flights: Flight[]): Promise<FlightResult> {
  const known = flights.filter((f): f is Flight & { distanceKm: number } => f.distanceKm != null)
  const skipped = flights.filter((f) => f.distanceKm == null)
  const classified = known.map((f) => ({ ...f, ...classify(f) }))

  const ids = [...new Set(classified.map((f) => f.activityId))]
  const intensities = new Map(await Promise.all(ids.map(async (id) => [id, await travelIntensity(id)] as const)))

  const rows: FlightRow[] = classified.map((f) => ({ ...f, co2eKg: f.distanceKm * intensities.get(f.activityId)!.perKm }))
  if (!rows.length) return { source: null, rows, skipped }

  const monthlyActivity: Record<string, number> = {}
  const monthlyCo2eKg: Record<string, number> = {}
  for (const r of rows) {
    const m = r.date.slice(0, 7)
    monthlyActivity[m] = (monthlyActivity[m] ?? 0) + r.distanceKm
    monthlyCo2eKg[m] = (monthlyCo2eKg[m] ?? 0) + r.co2eKg
  }
  const totalActivity = rows.reduce((a, r) => a + r.distanceKm, 0)
  const co2eKg = rows.reduce((a, r) => a + r.co2eKg, 0)

  return {
    rows,
    skipped,
    source: {
      key: 'flights',
      label: 'Flights',
      scope: 3,
      activityUnit: 'pkm',
      monthlyActivity,
      monthlyCo2eKg,
      totalActivity,
      co2eKg,
      intensity: co2eKg / totalActivity,
      factors: ids.map((id) => intensities.get(id)!.factor),
    },
  }
}
