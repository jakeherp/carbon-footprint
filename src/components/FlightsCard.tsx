import type { FlightResult } from '../lib/flights'
import { fmtKg, fmtNum } from '../lib/format'

const ROUTE: Record<string, string> = { domestic: 'UK domestic', international: 'To/from UK', outside_uk: 'Outside UK' }

export function FlightsCard({ result, error, color }: { result: FlightResult | null; error: string | null; color: string }) {
  return (
    <section className="card" aria-label="Flights">
      <h2>
        <i aria-hidden className="swatch" style={{ background: color }} />
        Flights <small className="muted">Scope 3 · from Flighty via MCP</small>
      </h2>
      {error && <div className="error" role="alert"><strong>Flights unavailable:</strong> {error}</div>}
      {result && !result.rows.length && !result.skipped.length && <p className="muted">No flights in this period.</p>}
      {result && result.rows.length > 0 && (
        <div className="table-scroll" role="region" aria-label="Flights table" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Date</th><th scope="col">Flight</th><th scope="col">Route</th><th scope="col" className="num">Distance</th>
              <th scope="col">Type</th><th scope="col">Cabin</th><th scope="col" className="num">CO₂e</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((f, i) => (
              <tr key={`${f.code}-${f.date}-${i}`}>
                <td>{new Date(f.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</td>
                <td>{f.code}</td>
                <td>{f.from} → {f.to}</td>
                <td className="num">{fmtNum(f.distanceKm)} km</td>
                <td>{ROUTE[f.routeType]}{f.haul ? `, ${f.haul} haul` : ''}</td>
                <td>
                  {f.cabin ?? 'Not recorded'}
                  {/* DESNZ has no class split for UK domestic, and unknown cabins use the average passenger */}
                  {f.cabinClass === 'na' && <small className="muted"> · average factor</small>}
                </td>
                <td className="num">{fmtKg(f.co2eKg)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
      {result && result.skipped.length > 0 && (
        <p className="muted note">
          Not counted (no route distance in Flighty): {result.skipped.map((f) => `${f.code} ${f.from}→${f.to}`).join(', ')}
        </p>
      )}
      <p className="muted note">
        DESNZ passenger-flight factors, including radiative forcing (non-CO₂ warming at altitude) and the 8% uplift for
        indirect routing. Unknown cabin uses the average-passenger factor.
      </p>
    </section>
  )
}
