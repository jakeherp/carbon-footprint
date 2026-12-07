import { useQuery } from '@tanstack/react-query'
import { createFileRoute, stripSearchParams, type SearchSchemaInput } from '@tanstack/react-router'
import type { SortingState } from '@tanstack/react-table'
import { useMemo } from 'react'
import { ReadingsTable } from '../components/ReadingsTable'
import { fmtKg, fmtNum } from '../lib/format'
import { configQuery, intensityQuery, readingsQuery } from '../lib/queries'
import { buildReadings, summarise, TIME_OF_DAY, type TimeOfDay } from '../lib/readings'
import type { GasUnit } from '../lib/types'

const PERIODS = [
  { days: 30, label: '1 month' },
  { days: 90, label: '3 months' },
  { days: 365, label: '12 months' },
  { days: 730, label: '24 months' },
]
const SORTABLE = ['start', 'electricityKwh', 'gasKwh', 'electricityG', 'gasG', 'totalG']

interface Search {
  days: number
  gas: GasUnit
  time: TimeOfDay
  /** "<column>.<asc|desc>" */
  sort: string
}

const DEFAULTS: Search = { days: 365, gas: 'm3', time: 'all', sort: 'start.desc' }

// The whole view lives in the URL, so it survives reloads and can be shared or bookmarked
export const Route = createFileRoute('/readings')({
  // Typed as Partial so links can omit every parameter; values are still checked, since URLs are user input
  validateSearch: (s: Partial<Record<keyof Search, unknown>> & SearchSchemaInput): Search => {
    const [col, dir] = String(s.sort ?? '').split('.')
    return {
      days: PERIODS.some((p) => p.days === Number(s.days)) ? Number(s.days) : DEFAULTS.days,
      gas: s.gas === 'kWh' ? 'kWh' : DEFAULTS.gas,
      time: typeof s.time === 'string' && s.time in TIME_OF_DAY ? (s.time as TimeOfDay) : DEFAULTS.time,
      sort: SORTABLE.includes(col) && (dir === 'asc' || dir === 'desc') ? `${col}.${dir}` : DEFAULTS.sort,
    }
  },
  search: { middlewares: [stripSearchParams(DEFAULTS)] }, // keep default values out of the URL
  head: () => ({ meta: [{ title: 'Half-hourly readings · Household carbon footprint' }] }),
  component: Readings,
})

const timeLabel = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const dateLabel = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric' })

function Readings() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  // In-page view changes: replace the history entry and leave scroll positions alone
  const set = (patch: Partial<Search>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true, resetScroll: false })

  const { data: config } = useQuery(configQuery)
  const readings = useQuery(readingsQuery(search.days))
  const electricity = useQuery(intensityQuery('electricity'))
  const gas = useQuery(intensityQuery('gas'))

  // 35,000 rows for two years: build once per response or unit change, not per render
  const rows = useMemo(
    () =>
      readings.data
        ? buildReadings(readings.data, search.gas, { electricity: electricity.data?.kgPerKwh, gas: gas.data?.kgPerKwh })
        : [],
    [readings.data, search.gas, electricity.data, gas.data],
  )
  const stats = useMemo(() => summarise(rows), [rows])

  const [sortId, sortDir] = search.sort.split('.')
  const sorting: SortingState = [{ id: sortId, desc: sortDir === 'desc' }]
  const onSortingChange = (next: SortingState) =>
    set({ sort: next[0] ? `${next[0].id}.${next[0].desc ? 'desc' : 'asc'}` : DEFAULTS.sort })

  // Wait for the factors too (one quick call each), so CO₂e columns don't fill in after the table appears
  const factorsSettled = !electricity.isPending && !gas.isPending
  const loading = readings.isFetching || !factorsSettled
  const error = readings.error ?? electricity.error ?? gas.error
  const period = PERIODS.find((p) => p.days === search.days)?.label

  return (
    <main id="main" tabIndex={-1} aria-busy={loading}>
      <header>
        <div>
          <h1>Half-hourly readings</h1>
          <p className="sub">Every 30-minute interval from your smart meters, priced with the same factors as the footprint</p>
        </div>
        <div className="controls">
          <div className="segmented" role="group" aria-label="Period">
            {PERIODS.map((p) => (
              <button key={p.days} aria-pressed={search.days === p.days} onClick={() => set({ days: p.days })}>
                {p.label}
              </button>
            ))}
          </div>
          <label className="select">
            Gas meter reports in
            <select value={search.gas} onChange={(e) => set({ gas: e.target.value as GasUnit })}>
              <option value="m3">m³ (SMETS2)</option>
              <option value="kWh">kWh (SMETS1)</option>
            </select>
          </label>
        </div>
      </header>

      {config?.demo && (
        <div className="demo-banner" role="status">
          <strong>Demo mode.</strong> Synthetic half-hourly readings with a typical daily profile and a few gaps,
          and illustrative emission factors.
        </div>
      )}
      {error && <div className="error" role="alert"><strong>Couldn't load readings:</strong> {error.message}</div>}
      {loading && !readings.data && <p className="muted">Fetching every half-hourly reading for the last {period}…</p>}
      <p className="sr-only" role="status">
        {loading ? 'Loading…' : readings.data ? `Loaded ${fmtNum(stats.count)} half-hourly readings for the last ${period}` : ''}
      </p>

      {readings.data && factorsSettled && (
        <div className={readings.isPlaceholderData ? 'stale' : undefined}>
          <section className="kpis" aria-label="Period summary">
            <div className="kpi">
              <span className="kpi-label">Readings</span>
              <span className="kpi-value">{fmtNum(stats.count)}</span>
              {stats.first !== null && stats.last !== null && (
                <span className="kpi-note">{dateLabel.format(stats.first)} to {dateLabel.format(stats.last)}</span>
              )}
            </div>
            <div className="kpi">
              <span className="kpi-label">Missing half-hours</span>
              <span className="kpi-value">{fmtNum(stats.missing)}</span>
              <span className="kpi-note">Gaps where neither meter reported</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Total CO₂e</span>
              <span className="kpi-value">{fmtKg(stats.totalKg)}</span>
              <span className="kpi-note">{fmtNum(stats.electricityKwh)} kWh electricity, {fmtNum(stats.gasKwh)} kWh gas</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Highest half-hour</span>
              <span className="kpi-value">{stats.peak ? `${fmtNum(stats.peak.totalG)} g` : '–'}</span>
              {stats.peak && <span className="kpi-note">{timeLabel.format(stats.peak.start)}</span>}
            </div>
          </section>

          <section className="card" aria-label="All readings">
            <div className="card-head">
              <h2>All readings</h2>
              <label className="select">
                Time of day
                <select value={search.time} onChange={(e) => set({ time: e.target.value as TimeOfDay })}>
                  {Object.entries(TIME_OF_DAY).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
              </label>
            </div>
            <ReadingsTable data={rows} sorting={sorting} onSortingChange={onSortingChange} timeOfDay={search.time} />
            <p className="muted note">
              {electricity.data && gas.data ? (
                <>
                  CO₂e uses {electricity.data.factor.source} {electricity.data.factor.year} factors:{' '}
                  {electricity.data.kgPerKwh.toFixed(4)} kg/kWh for electricity and {gas.data.kgPerKwh.toFixed(4)} kg/kWh
                  for gas.{' '}
                </>
              ) : (
                'CO₂e is not available because the emission factors could not be loaded. '
              )}
              The electricity factor is an annual UK average, so it doesn't show that the grid is cleaner at some
              times of day than others.
            </p>
          </section>
        </div>
      )}
    </main>
  )
}
