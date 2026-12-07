// Emission factors and estimates from Climatiq (via the /api/climatiq server route, which adds auth).
import type { EmissionFactor } from './types'

const BASE = '/api/climatiq/data/v1'
const FALLBACK_DATA_VERSION = '^21'
const GOV_SOURCES = ['DESNZ', 'BEIS'] // UK government conversion factors (BEIS was renamed DESNZ in 2023)

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) throw new Error(`Climatiq ${res.status}: ${(await res.text()).slice(0, 200)}`)
  return res.json() as Promise<T>
}

let dataVersion: Promise<string> | undefined
/** Latest major data version, so we get current factors without hardcoding a number. */
export function getDataVersion(): Promise<string> {
  dataVersion ??= call<{ latest_major?: number }>('/data-versions')
    .then((r) => (r.latest_major ? `^${r.latest_major}` : FALLBACK_DATA_VERSION))
    .catch(() => FALLBACK_DATA_VERSION)
  return dataVersion
}

/**
 * Newest UK-government factor for an activity that is valid for the given GHG scope.
 *
 * Climatiq publishes several factors per activity and year under the same activity_id, e.g. for gas
 * both `fuel_combustion` (Scope 1) and `well_to_tank` (Scope 3.3, upstream extraction & transport).
 * Filtering on `scopes` is what keeps the inventory from mixing them up.
 */
const factorCache = new Map<string, Promise<EmissionFactor>>()

export function findGovFactor(
  activityId: string,
  scope: string,
  opts: { unitType?: string; lca?: string; region?: string } = {},
): Promise<EmissionFactor> {
  const key = `${activityId}|${scope}|${opts.lca ?? ''}`
  let hit = factorCache.get(key)
  if (!hit) {
    hit = (async () => {
      const qs = new URLSearchParams({
        activity_id: activityId,
        region: opts.region ?? 'GB',
        unit_type: opts.unitType ?? 'Energy',
        data_version: await getDataVersion(),
        results_per_page: '100',
      })
      const { results } = await call<{ results: EmissionFactor[] }>(`/search?${qs}`)
      const pool = results.filter(
        (f) =>
          GOV_SOURCES.some((s) => f.source.includes(s)) &&
          f.scopes.includes(scope) &&
          (!opts.lca || f.source_lca_activity === opts.lca),
      )
      if (!pool.length) throw new Error(`No DESNZ/BEIS Scope ${scope} factor found for ${activityId}`)
      return pool.reduce((a, b) => (b.year > a.year ? b : a))
    })()
    hit.catch(() => factorCache.delete(key)) // don't cache failures
    factorCache.set(key, hit)
  }
  return hit
}

export const findElectricityFactor = () => findGovFactor('electricity-supply_grid-source_supplier_mix', '2')
export const findGasFactor = () => findGovFactor('fuel-type_natural_gas-fuel_use_na', '1')

/**
 * Passenger transport factors (flights, rail). Their well-to-tank twins share the activity_id AND
 * list scope 3.6 too, so the lifecycle stage has to be pinned as well as the scope.
 */
export const findTravelFactor = (activityId: string) =>
  findGovFactor(activityId, '3.6', {
    unitType: 'PassengerOverDistance',
    lca: 'fuel_combustion',
    region: activityId.includes('route_type_outside_uk') ? 'GLOBAL' : 'GB',
  })

interface EstimateResponse {
  co2e: number
  co2e_unit: string
  emission_factor: EmissionFactor
}

export async function estimatePassengerKm(factorId: string, km: number) {
  return call<EstimateResponse>('/estimate', {
    emission_factor: { id: factorId },
    parameters: { passengers: 1, distance: km, distance_unit: 'km' },
  })
}

export async function estimateEnergy(factorId: string, kwh: number) {
  return call<EstimateResponse>('/estimate', {
    emission_factor: { id: factorId },
    parameters: { energy: kwh, energy_unit: 'kWh' },
  })
}
