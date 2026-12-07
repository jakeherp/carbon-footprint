// TanStack Query definitions. Query owns caching, de-duplication and stale-request handling, so
// components never fetch in effects or track which response belongs to which request.
import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import { calculateFootprint } from './footprint'
import { computeLevers } from './levers'
import { fetchIntensity, fetchReadings } from './readings'
import type { GasUnit } from './types'

export interface Config {
  demo: boolean
  ollamaModel: string
  flightsEnabled: boolean
}

const FALLBACK_CONFIG: Config = { demo: false, ollamaModel: 'qwen3.5:4b', flightsEnabled: false }

export const configQuery = queryOptions({
  queryKey: ['config'],
  queryFn: async (): Promise<Config> => {
    const res = await fetch('/api/config').catch(() => null)
    return res?.ok ? ((await res.json()) as Config) : FALLBACK_CONFIG
  },
  staleTime: Infinity,
})

export const footprintQuery = (days: number, gasUnit: GasUnit, withFlights: boolean) =>
  queryOptions({
    queryKey: ['footprint', { days, gasUnit, withFlights }],
    queryFn: async () => {
      const footprint = await calculateFootprint(days, gasUnit, withFlights)
      const levers = await computeLevers(footprint.sources, footprint.flights?.rows ?? [])
      return { footprint, levers }
    },
    // Keep showing the previous period (dimmed) while the next one loads
    placeholderData: keepPreviousData,
    retry: false, // a retry repeats every Climatiq call, and the free tier has a quota
  })

/** Raw half-hourly readings. The gas unit is applied afterwards, so toggling it doesn't refetch. */
export const readingsQuery = (days: number) =>
  queryOptions({
    queryKey: ['readings', { days }],
    queryFn: () => fetchReadings(days),
    placeholderData: keepPreviousData,
  })

/** kgCO2e/kWh per fuel. Factors change once a year, so these never go stale within a session. */
export const intensityQuery = (fuel: 'electricity' | 'gas') =>
  queryOptions({ queryKey: ['intensity', fuel], queryFn: () => fetchIntensity(fuel), staleTime: Infinity })
