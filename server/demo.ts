// Demo mode: when no API keys are configured (or DEMO=1), answer the Octopus, Climatiq and flights
// routes from synthetic data so the app runs straight after `git clone && npm install && npm run dev`.
//
// It intercepts at the HTTP layer, so the client code is the same in demo and live mode. The factor
// values below are ILLUSTRATIVE (rounded, in the range of the UK government 2026 conversion factors),
// and every demo factor is labelled "demo" in its source so it can't be mistaken for live data.
import type { Connect } from 'vite'
import type { Flight } from '../src/lib/types.ts'

const SOURCE = 'BEIS (demo values)'

interface DemoFactor {
  activity_id: string
  scope: string[]
  lca: string
  unit_type: 'Energy' | 'PassengerOverDistance'
  region: string
  kgPerUnit: number
  name: string
}

const pf = (route: string, dist: string, cls: string) =>
  `passenger_flight-route_type_${route}-aircraft_type_na-distance_${dist}-class_${cls}-rf_included-distance_uplift_included`

const FACTORS: DemoFactor[] = [
  { activity_id: 'fuel-type_natural_gas-fuel_use_na', scope: ['1'], lca: 'fuel_combustion', unit_type: 'Energy', region: 'GB', kgPerUnit: 0.183, name: 'Natural gas (gross CV)' },
  { activity_id: 'electricity-supply_grid-source_supplier_mix', scope: ['2'], lca: 'electricity_generation', unit_type: 'Energy', region: 'GB', kgPerUnit: 0.13, name: 'Electricity supplied from grid' },
  { activity_id: pf('domestic', 'na', 'na'), scope: ['3.6'], lca: 'fuel_combustion', unit_type: 'PassengerOverDistance', region: 'GB', kgPerUnit: 0.23, name: 'Flight, UK domestic' },
  { activity_id: pf('international', 'short_haul_lt_3700km', 'na'), scope: ['3.6'], lca: 'fuel_combustion', unit_type: 'PassengerOverDistance', region: 'GB', kgPerUnit: 0.13, name: 'Flight, short haul, average' },
  { activity_id: pf('international', 'short_haul_lt_3700km', 'economy'), scope: ['3.6'], lca: 'fuel_combustion', unit_type: 'PassengerOverDistance', region: 'GB', kgPerUnit: 0.13, name: 'Flight, short haul, economy' },
  { activity_id: pf('international', 'short_haul_lt_3700km', 'business'), scope: ['3.6'], lca: 'fuel_combustion', unit_type: 'PassengerOverDistance', region: 'GB', kgPerUnit: 0.2, name: 'Flight, short haul, business' },
  { activity_id: pf('international', 'long_haul_gt_3700km', 'na'), scope: ['3.6'], lca: 'fuel_combustion', unit_type: 'PassengerOverDistance', region: 'GB', kgPerUnit: 0.15, name: 'Flight, long haul, average' },
  { activity_id: pf('international', 'long_haul_gt_3700km', 'economy'), scope: ['3.6'], lca: 'fuel_combustion', unit_type: 'PassengerOverDistance', region: 'GB', kgPerUnit: 0.12, name: 'Flight, long haul, economy' },
  { activity_id: pf('international', 'long_haul_gt_3700km', 'premium_economy'), scope: ['3.6'], lca: 'fuel_combustion', unit_type: 'PassengerOverDistance', region: 'GB', kgPerUnit: 0.19, name: 'Flight, long haul, premium economy' },
  { activity_id: pf('international', 'long_haul_gt_3700km', 'business'), scope: ['3.6'], lca: 'fuel_combustion', unit_type: 'PassengerOverDistance', region: 'GB', kgPerUnit: 0.34, name: 'Flight, long haul, business' },
  { activity_id: pf('international', 'long_haul_gt_3700km', 'first'), scope: ['3.6'], lca: 'fuel_combustion', unit_type: 'PassengerOverDistance', region: 'GB', kgPerUnit: 0.47, name: 'Flight, long haul, first' },
  { activity_id: pf('outside_uk', 'na', 'na'), scope: ['3.6'], lca: 'fuel_combustion', unit_type: 'PassengerOverDistance', region: 'GLOBAL', kgPerUnit: 0.14, name: 'Flight, outside UK, average' },
  { activity_id: 'passenger_train-route_type_national_rail-fuel_source_na', scope: ['3.6'], lca: 'fuel_combustion', unit_type: 'PassengerOverDistance', region: 'GB', kgPerUnit: 0.035, name: 'National rail' },
  { activity_id: 'passenger_train-route_type_international_rail-fuel_source_na', scope: ['3.6'], lca: 'fuel_combustion', unit_type: 'PassengerOverDistance', region: 'GB', kgPerUnit: 0.005, name: 'International rail' },
]

const toSearchResult = (f: DemoFactor) => ({
  id: `demo-${f.activity_id}`,
  activity_id: f.activity_id,
  name: f.name,
  source: SOURCE,
  year: 2026,
  region: f.region,
  unit_type: f.unit_type,
  scopes: f.scope,
  source_lca_activity: f.lca,
})

/** A plausible UK home: gas heating with a winter peak, electricity with a smaller one. */
function dailyUsage(kind: 'electricity' | 'gas', day: Date) {
  const winter = (1 + Math.cos(((day.getUTCMonth() + day.getUTCDate() / 31) / 12) * 2 * Math.PI)) / 2 // 1 in Jan, 0 in Jul
  const wobble = 0.85 + 0.3 * Math.abs(Math.sin(day.getTime() / 86_400_000)) // deterministic day-to-day noise
  return kind === 'gas' ? (0.35 + 3.2 * winter) * wobble : (7 + 4 * winter) * wobble // m³ / kWh
}

const DEMO_FLIGHTS: Omit<Flight, 'date'>[] = [
  { code: 'BA1432', airline: 'British Airways', from: 'LHR', to: 'EDI', fromCountry: 'United Kingdom', toCountry: 'United Kingdom', cabin: 'Economy', distanceKm: 534 },
  { code: 'BA1437', airline: 'British Airways', from: 'EDI', to: 'LHR', fromCountry: 'United Kingdom', toCountry: 'United Kingdom', cabin: 'Economy', distanceKm: 534 },
  { code: 'LX325', airline: 'SWISS', from: 'LHR', to: 'ZRH', fromCountry: 'United Kingdom', toCountry: 'Switzerland', cabin: 'Economy', distanceKm: 788 },
  { code: 'LX318', airline: 'SWISS', from: 'ZRH', to: 'LHR', fromCountry: 'Switzerland', toCountry: 'United Kingdom', cabin: null, distanceKm: 788 },
  { code: 'BA117', airline: 'British Airways', from: 'LHR', to: 'JFK', fromCountry: 'United Kingdom', toCountry: 'United States', cabin: 'Economy', distanceKm: 5555 },
  { code: 'BA112', airline: 'British Airways', from: 'JFK', to: 'LHR', fromCountry: 'United States', toCountry: 'United Kingdom', cabin: 'Business', distanceKm: 5555 },
]
// Spread through the past year: ~11, 10, 7, 7, 4, 4 months ago
const FLIGHT_MONTHS_AGO = [11, 10.9, 7, 6.9, 4, 3.8]

export function isDemo(env: Record<string, string>) {
  return env.DEMO === '1' || !env.OCTOPUS_API_KEY || !env.OCTOPUS_ACCOUNT || !env.CLIMATIQ_API_KEY
}

export function demoMiddleware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    const url = new URL(req.url ?? '', 'http://localhost')
    const p = url.pathname
    const json = (body: unknown) => {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(body))
    }

    // ---- Octopus ----
    if (p === '/api/octopus/account/') {
      return json({
        properties: [{
          moved_out_at: null,
          electricity_meter_points: [{ mpan: 'DEMO-MPAN', is_export: false, meters: [{ serial_number: 'DEMO-E' }] }],
          gas_meter_points: [{ mprn: 'DEMO-MPRN', meters: [{ serial_number: 'DEMO-G' }] }],
        }],
      })
    }
    const meter = p.match(/^\/api\/octopus\/(electricity|gas)-meter-points\/.+\/consumption\/$/)
    if (meter) {
      const kind = meter[1] as 'electricity' | 'gas'
      const from = new Date(url.searchParams.get('period_from') ?? Date.now() - 365 * 86_400_000)
      const results = []
      for (let t = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()); t < Date.now(); t += 86_400_000) {
        const day = new Date(t)
        results.push({ interval_start: day.toISOString(), consumption: Number(dailyUsage(kind, day).toFixed(3)) })
      }
      return json({ next: null, results })
    }

    // ---- Climatiq ----
    if (p === '/api/climatiq/data/v1/data-versions') return json({ latest_major: 39 })
    if (p === '/api/climatiq/data/v1/search') {
      const id = url.searchParams.get('activity_id')
      return json({ results: FACTORS.filter((f) => f.activity_id === id).map(toSearchResult) })
    }
    if (p === '/api/climatiq/data/v1/estimate' && req.method === 'POST') {
      let raw = ''
      req.on('data', (c: Buffer) => (raw += c))
      req.on('end', () => {
        const body = JSON.parse(raw) as { emission_factor: { id: string }; parameters: Record<string, number> }
        const f = FACTORS.find((x) => `demo-${x.activity_id}` === body.emission_factor.id)
        if (!f) {
          res.statusCode = 400
          return json({ error: 'unknown demo factor' })
        }
        const amount = f.unit_type === 'Energy' ? body.parameters.energy : body.parameters.distance * (body.parameters.passengers ?? 1)
        json({ co2e: amount * f.kgPerUnit, co2e_unit: 'kg', emission_factor: toSearchResult(f) })
      })
      return
    }

    // ---- Flights (normally flighty-mcp) ----
    if (p === '/api/flights') {
      const since = url.searchParams.get('since') ?? ''
      const flights = DEMO_FLIGHTS.map((f, i) => ({
        ...f,
        date: new Date(Date.now() - FLIGHT_MONTHS_AGO[i] * 30.4 * 86_400_000).toISOString().slice(0, 10),
      })).filter((f) => f.date >= since)
      return json({ flights })
    }

    next()
  }
}
