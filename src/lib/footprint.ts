// activity data × emission factor = CO2e, classified by GHG Protocol scope.
import { estimateEnergy, findElectricityFactor, findGasFactor } from './climatiq'
import { fetchHouseholdEnergy, GAS_M3_TO_KWH } from './octopus'
import type { EmissionFactor, EmissionSource, GasUnit, Scope } from './types'

const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0)

async function buildSource(
  key: string,
  label: string,
  scope: Scope,
  monthlyKwh: Record<string, number>,
  factorP: Promise<EmissionFactor>,
): Promise<EmissionSource> {
  const total = sum(monthlyKwh)
  const factor = await factorP
  // One estimate call for the total (keeps us well inside the free-tier quota), then
  // apply the same intensity per month.
  const est = await estimateEnergy(factor.id, total)
  return {
    key,
    label,
    scope,
    activityUnit: 'kWh',
    monthlyActivity: monthlyKwh,
    totalActivity: total,
    co2eKg: est.co2e,
    intensity: total ? est.co2e / total : 0,
    factor, // the search result carries scopes/lca stage; the estimate's echo of it may not
  }
}

export async function calculateFootprint(days: number, gasUnit: GasUnit): Promise<EmissionSource[]> {
  const since = new Date(Date.now() - days * 86_400_000)
  const { electricityKwh, gasRaw } = await fetchHouseholdEnergy(since)

  const scale = gasUnit === 'm3' ? GAS_M3_TO_KWH : 1
  const gasKwh = Object.fromEntries(Object.entries(gasRaw).map(([m, v]) => [m, v * scale]))

  const jobs: Promise<EmissionSource>[] = []
  if (sum(gasKwh) > 0) jobs.push(buildSource('gas', 'Gas', 1, gasKwh, findGasFactor()))
  if (sum(electricityKwh) > 0)
    jobs.push(buildSource('electricity', 'Electricity', 2, electricityKwh, findElectricityFactor()))
  if (!jobs.length) throw new Error('Octopus returned no consumption data for this period.')
  return Promise.all(jobs)
}
