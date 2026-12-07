import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AdviceCard } from '../components/AdviceCard'
import { FlightsCard } from '../components/FlightsCard'
import { MonthlyChart } from '../components/MonthlyChart'
import { fmtKg, fmtNum } from '../lib/format'
import { configQuery, footprintQuery } from '../lib/queries'
import type { GasUnit } from '../lib/types'

export const Route = createFileRoute('/')({ component: Dashboard })

const PERIODS = [
  { days: 90, label: '3 months' },
  { days: 180, label: '6 months' },
  { days: 365, label: '12 months' },
]

// Colour follows the source, never its position, so adding sources never repaints existing ones.
const COLORS: Record<string, string> = { gas: 'var(--series-1)', electricity: 'var(--series-2)', flights: 'var(--series-3)' }

const colorOf = (key: string) => COLORS[key] ?? 'var(--text-muted)'

/** Expand abbreviated units for assistive technology. */
function Unit({ unit }: { unit: string }) {
  return unit === 'pkm' ? <abbr title="passenger-kilometres">pkm</abbr> : <>{unit}</>
}

function Dashboard() {
  const [days, setDays] = useState(365)
  const [gasUnit, setGasUnit] = useState<GasUnit>('m3')
  const { data: config } = useQuery(configQuery)
  const query = useQuery({ ...footprintQuery(days, gasUnit, config?.flightsEnabled ?? false), enabled: !!config })

  // Before the config arrives the query is disabled but still pending, so count that as loading too
  const loading = !config || query.isFetching
  const error = query.error ? query.error.message : null
  // isPlaceholderData: the previous period's figures, shown dimmed while the new one loads
  const footprint = query.data?.footprint ?? null
  const levers = query.data?.levers ?? []
  const sources = footprint?.sources
  const total = sources?.reduce((a, s) => a + s.co2eKg, 0) ?? 0
  const byScope = (scope: number) => sources?.filter((s) => s.scope === scope).reduce((a, s) => a + s.co2eKg, 0) ?? 0

  return (
    <main id="main" tabIndex={-1} aria-busy={loading}>
      <header>
        <div>
          <h1>Household carbon footprint</h1>
          <p className="sub">Octopus meter data × Climatiq emission factors, using GHG Protocol scopes</p>
        </div>
        <div className="controls">
          <div className="segmented" role="group" aria-label="Period">
            {PERIODS.map((p) => (
              <button key={p.days} aria-pressed={days === p.days} onClick={() => setDays(p.days)}>
                {p.label}
              </button>
            ))}
          </div>
          <label className="select">
            Gas meter reports in
            <select value={gasUnit} onChange={(e) => setGasUnit(e.target.value as GasUnit)}>
              <option value="m3">m³ (SMETS2)</option>
              <option value="kWh">kWh (SMETS1)</option>
            </select>
          </label>
        </div>
      </header>

      {config?.demo && (
        <div className="demo-banner" role="status">
          <strong>Demo mode.</strong> Synthetic meter readings, sample flights and illustrative emission factors.
          Add Octopus and Climatiq keys to <code>.env.local</code> for live data.
        </div>
      )}
      {error && <div className="error" role="alert"><strong>Couldn't calculate:</strong> {error}</div>}
      {loading && !sources && <p className="muted">Fetching meter readings and emission factors…</p>}
      <p className="sr-only" role="status">
        {loading ? 'Loading…' : sources ? `Showing the last ${PERIODS.find((p) => p.days === days)?.label}: ${fmtNum(total / 1000, 2)} tonnes CO₂e` : ''}
      </p>

      {sources && (
        <div className={loading ? 'stale' : undefined}>
          <section className="kpis" aria-label="Totals">
            <div className="kpi hero">
              <span className="kpi-label">Total</span>
              <span className="kpi-value">{fmtNum(total / 1000, 2)}<small> tCO₂e</small></span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Scope 1 · direct (gas)</span>
              <span className="kpi-value">{fmtKg(byScope(1))}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Scope 2 · purchased electricity</span>
              <span className="kpi-value">{fmtKg(byScope(2))}</span>
            </div>
            {config?.flightsEnabled && (
              <div className="kpi">
                <span className="kpi-label">Scope 3 · flights</span>
                <span className="kpi-value">{footprint?.flightsError ? '–' : fmtKg(byScope(3))}</span>
              </div>
            )}
          </section>

          <section className="card" aria-label="Monthly emissions">
            <h2>Monthly emissions <small className="muted">kgCO₂e</small></h2>
            <MonthlyChart sources={sources} colorOf={colorOf} />
          </section>

          <section className="card" aria-label="Inventory">
            <h2>Inventory</h2>
            <p className="muted">activity × emission factor = CO₂e. The factor choice has the biggest effect on the result, so its source is shown.</p>
            <div className="table-scroll" role="region" aria-label="Inventory table" tabIndex={0}>
            <table className="inventory">
              <thead>
                <tr>
                  <th scope="col">Scope</th><th scope="col">Source</th><th scope="col" className="num">Activity</th>
                  <th scope="col" className="num">Factor</th><th scope="col" className="num">CO₂e</th><th scope="col">Factor source</th>
                </tr>
              </thead>
              <tbody>
                {sources.map((s) => (
                  <tr key={s.key}>
                    <td>{s.scope}</td>
                    <td className="nowrap"><i aria-hidden className="swatch" style={{ background: colorOf(s.key) }} />{s.label}</td>
                    <td className="num">{fmtNum(s.totalActivity)} <Unit unit={s.activityUnit} /></td>
                    <td className="num">{s.intensity.toFixed(4)} kg/<Unit unit={s.activityUnit} /></td>
                    <td className="num">{fmtKg(s.co2eKg)}</td>
                    <td className="factor">
                      {s.factors.map((f) => (
                        <div key={f.id}>
                          {f.source} {f.year} · {f.region} · {f.source_lca_activity.replace(/_/g, ' ')}
                          <code>{f.activity_id}</code>
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
      </div>
            <p className="muted note">
              Scope 2 is location-based (average UK grid). The market-based figure for a renewable tariff would be
              lower. Under the GHG Protocol, organisations report both.
            </p>
          </section>

          {config?.flightsEnabled && (
            <FlightsCard result={footprint?.flights ?? null} error={footprint?.flightsError ?? null} color={colorOf('flights')} />
          )}

          {config && <AdviceCard sources={sources} levers={levers} model={config.ollamaModel} days={days} />}
        </div>
      )}
    </main>
  )
}
