/** GHG Protocol scopes. 1 = direct combustion, 2 = purchased energy, 3 = everything else (e.g. flights). */
export type Scope = 1 | 2 | 3

export interface EmissionFactor {
  id: string
  activity_id: string
  name: string
  source: string
  year: number
  region: string
  /** GHG Protocol (sub)scopes this factor is valid for, e.g. ["1", "3.10"] or ["3.3"]. */
  scopes: string[]
  /** Lifecycle stage, e.g. fuel_combustion, electricity_generation, well_to_tank. */
  source_lca_activity: string
  source_dataset?: string
}

/** One line of the inventory. Generic so non-energy sources (flights, purchases) can slot in later. */
export interface EmissionSource {
  key: string
  label: string
  scope: Scope
  activityUnit: string
  /** Activity amount per month, keyed "YYYY-MM". */
  monthlyActivity: Record<string, number>
  /** kgCO2e per month, keyed "YYYY-MM". */
  monthlyCo2eKg: Record<string, number>
  totalActivity: number
  co2eKg: number
  /** Average kgCO2e per activity unit (co2eKg / totalActivity). */
  intensity: number
  /** Factors used. Energy has one; flights use one per route type × haul × cabin. */
  factors: EmissionFactor[]
}

export type GasUnit = 'm3' | 'kWh'

/** One flight from Flighty (via flighty-mcp), as returned by /api/flights. */
export interface Flight {
  code: string
  airline: string
  from: string
  to: string
  fromCountry: string
  toCountry: string
  /** Local departure date, YYYY-MM-DD. */
  date: string
  /** Free text from Flighty's ticket, e.g. "Economy". */
  cabin: string | null
  /** Flighty's route distance; null if unknown. */
  distanceKm: number | null
}
