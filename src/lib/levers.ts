// Reduction levers with savings computed in code from the inventory. The local LLM only ranks and
// explains these: a 4B model is good at wording, bad at arithmetic, so it never produces numbers.
import { travelIntensity, type FlightRow } from './flights'
import type { EmissionSource } from './types'

export interface Lever {
  id: string
  title: string
  scope: 1 | 2 | 3
  savingKg: number
  /** How the number was derived, shown to the user. */
  basis: string
  /** Plain-language facts for the model: what the option means for this household, and what it doesn't. */
  context: string
}

// Assumptions, stated so they can be challenged
const THERMOSTAT_SAVING = 0.1 // ~10% of space-heating gas per 1 °C (Energy Saving Trust guidance)
const BOILER_EFFICIENCY = 0.9
const HEAT_PUMP_SCOP = 3.0
const RAIL_MAX_KM = 800 // flights this short usually have a practical rail alternative

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

export async function computeLevers(sources: EmissionSource[], flights: FlightRow[]): Promise<Lever[]> {
  const levers: Lever[] = []
  const gas = sources.find((s) => s.key === 'gas')
  const elec = sources.find((s) => s.key === 'electricity')

  if (gas) {
    // Baseload = hot water & cooking (the lowest full month); the rest is space heating. The first
    // and last months of the window are partial, so they can't set the baseload.
    const ordered = Object.entries(gas.monthlyActivity).sort(([x], [y]) => x.localeCompare(y))
    const full = ordered.slice(1, -1).map(([, v]) => v)
    const baseload = full.length ? Math.min(...full) : 0
    const heatingKwh = sum(ordered.map(([, v]) => Math.max(0, v - baseload)))
    const heatingKg = heatingKwh * gas.intensity
    if (heatingKg > 0)
      levers.push({
        id: 'thermostat',
        title: 'Turn the thermostat down 1 °C',
        scope: 1,
        savingKg: heatingKg * THERMOSTAT_SAVING,
        basis: `${Math.round(heatingKwh)} kWh of space heating (gas above the summer baseload) × ${THERMOSTAT_SAVING * 100}%`,
        context: 'Lower the heating set point by 1 °C. Free and immediate. Applies to space heating only, not hot water.',
      })
    if (elec) {
      const heatDemand = gas.totalActivity * BOILER_EFFICIENCY
      const hpKg = (heatDemand / HEAT_PUMP_SCOP) * elec.intensity
      levers.push({
        id: 'heat_pump',
        title: 'Replace the gas boiler with a heat pump',
        scope: 1,
        savingKg: gas.co2eKg - hpKg,
        basis: `${Math.round(heatDemand)} kWh heat ÷ SCOP ${HEAT_PUMP_SCOP} × grid ${elec.intensity.toFixed(3)} kg/kWh, vs gas`,
        context:
          'Replace the gas boiler with an air-source heat pump, which runs on electricity. Large upfront cost and ' +
          'an installer survey are needed; government grants may apply. Saving grows as the grid decarbonises.',
      })
    }
  }

  const short = flights.filter((f) => f.distanceKm <= RAIL_MAX_KM)
  if (short.length) {
    const rail = await Promise.all(
      short.map(async (f) => {
        const id = `passenger_train-route_type_${f.routeType === 'domestic' ? 'national' : 'international'}_rail-fuel_source_na`
        return f.co2eKg - f.distanceKm * (await travelIntensity(id)).perKm
      }),
    )
    levers.push({
      id: 'rail',
      title: 'Take the train instead of short flights',
      scope: 3,
      savingKg: sum(rail),
      basis: `${short.length} flight(s) ≤ ${RAIL_MAX_KM} km (${short.map((f) => `${f.from}→${f.to}`).join(', ')}) vs DESNZ rail factor`,
      context:
        `Take the train instead of these short flights: ${short.map((f) => `${f.from}→${f.to}`).join(', ')}. ` +
        'These routes have rail connections. Only these routes, no others.',
    })
  }

  const premium = flights.filter((f) => f.cabinClass === 'business' || f.cabinClass === 'first' || f.cabinClass === 'premium_economy')
  if (premium.length) {
    const savings = await Promise.all(
      premium.map(async (f) => f.co2eKg - f.distanceKm * (await travelIntensity(f.activityId.replace(/class_\w+?-rf/, 'class_economy-rf'))).perKm),
    )
    levers.push({
      id: 'economy',
      title: 'Fly economy instead of premium cabins',
      scope: 3,
      savingKg: sum(savings),
      basis: `${premium.length} premium-cabin flight(s): more floor space per seat means a larger share of the aircraft's emissions`,
      context:
        `Book economy instead of premium cabins on routes like ${premium.map((f) => `${f.from}→${f.to}`).join(', ')}. ` +
        'Same trip, same plane; a premium seat takes more space so carries more of the emissions.',
    })
  }

  const long = flights.filter((f) => f.haul === 'long' || f.distanceKm > 3700)
  if (long.length) {
    const biggest = long.reduce((a, b) => (b.co2eKg > a.co2eKg ? b : a))
    levers.push({
      id: 'skip_long_haul',
      title: 'Replace one long-haul trip',
      scope: 3,
      savingKg: biggest.co2eKg,
      basis: `largest single flight: ${biggest.from}→${biggest.to} (${Math.round(biggest.distanceKm)} km)`,
      context:
        `Avoid one long-haul trip such as ${biggest.from}→${biggest.to} entirely: there is no rail alternative across ` +
        'an ocean, so the options are a video call, combining trips, or fewer but longer visits.',
    })
  }

  return levers.filter((l) => l.savingKg > 1).sort((a, b) => b.savingKg - a.savingKg)
}
