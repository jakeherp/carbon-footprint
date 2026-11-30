import { useEffect, useState } from 'react'
import { MonthlyChart } from './components/MonthlyChart'
import { fmtKg, fmtNum } from './lib/format'
import { calculateFootprint } from './lib/footprint'
import type { EmissionSource, GasUnit } from './lib/types'

const PERIODS = [
  { days: 90, label: '3 months' },
  { days: 180, label: '6 months' },
  { days: 365, label: '12 months' },
]

// Colour follows the source, never its position, so adding flights later won't repaint these.
const COLORS: Record<string, string> = { gas: 'var(--series-1)', electricity: 'var(--series-2)' }
const colorOf = (key: string) => COLORS[key] ?? 'var(--text-muted)'

export default function App() {
  const [days, setDays] = useState(365)
  const [gasUnit, setGasUnit] = useState<GasUnit>('m3')
  const [sources, setSources] = useState<EmissionSource[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let current = true // ignore responses from a superseded request (fast period switching)
    setLoading(true)
    setError(null)
    calculateFootprint(days, gasUnit)
      .then((s) => current && setSources(s))
      .catch((e: unknown) => current && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => current && setLoading(false))
    return () => {
      current = false
    }
  }, [days, gasUnit])

  const total = sources?.reduce((a, s) => a + s.co2eKg, 0) ?? 0
  const byScope = (scope: number) => sources?.filter((s) => s.scope === scope).reduce((a, s) => a + s.co2eKg, 0) ?? 0

  return (
    <main>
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

      {error && <div className="error" role="alert"><strong>Couldn't calculate:</strong> {error}</div>}
      {loading && !sources && <p className="muted">Fetching meter readings and emission factors…</p>}

      {sources && (
        <div className={loading ? 'stale' : undefined}>
          <section className="kpis">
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
          </section>

          <section className="card">
            <h2>Monthly emissions <small className="muted">kgCO₂e</small></h2>
            <MonthlyChart sources={sources} colorOf={colorOf} />
          </section>

          <section className="card">
            <h2>Inventory</h2>
            <p className="muted">activity × emission factor = CO₂e. The factor choice has the biggest effect on the result, so its source is shown.</p>
            <table className="inventory">
              <thead>
                <tr>
                  <th>Scope</th><th>Source</th><th className="num">Activity</th>
                  <th className="num">Factor</th><th className="num">CO₂e</th><th>Factor source</th>
                </tr>
              </thead>
              <tbody>
                {sources.map((s) => (
                  <tr key={s.key}>
                    <td>{s.scope}</td>
                    <td><i className="swatch" style={{ background: colorOf(s.key) }} />{s.label}</td>
                    <td className="num">{fmtNum(s.totalActivity)} {s.activityUnit}</td>
                    <td className="num">{s.intensity.toFixed(4)} kg/{s.activityUnit}</td>
                    <td className="num">{fmtKg(s.co2eKg)}</td>
                    <td className="factor">
                      {s.factor.source} {s.factor.year} · {s.factor.region} · {s.factor.source_lca_activity.replace(/_/g, ' ')}
                      <code>{s.factor.activity_id}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted note">
              Scope 2 is location-based (average UK grid). The market-based figure for a renewable tariff would be
              lower. Under the GHG Protocol, organisations report both.
            </p>
          </section>
        </div>
      )}
    </main>
  )
}
