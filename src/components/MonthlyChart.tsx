import { useState } from 'react'
import type { EmissionSource } from '../lib/types'
import { fmtKg, monthLabel } from '../lib/format'

/** Stacked monthly kgCO2e, one segment per source. Colour follows the source key, not its rank. */
export function MonthlyChart({ sources, colorOf }: { sources: EmissionSource[]; colorOf: (key: string) => string }) {
  const [hover, setHover] = useState<number | null>(null)

  const months = [...new Set(sources.flatMap((s) => Object.keys(s.monthlyActivity)))].sort()
  // Stack order: Scope 1 at the baseline, then Scope 2, then Scope 3
  const stack = [...sources].sort((a, b) => a.scope - b.scope)
  const rows = months.map((m) => ({
    month: m,
    parts: stack.map((s) => ({ key: s.key, label: s.label, kg: (s.monthlyActivity[m] ?? 0) * s.intensity })),
  }))
  const max = Math.max(1, ...rows.map((r) => r.parts.reduce((a, p) => a + p.kg, 0)))
  const step = niceCeil(max / 4)
  const yMax = step * Math.ceil(max / step)
  const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step)

  const W = 760, H = 280, padL = 48, padR = 8, padT = 12, padB = 28
  const plotW = W - padL - padR, plotH = H - padT - padB
  const band = plotW / Math.max(1, rows.length)
  const barW = Math.min(36, band * 0.6)
  const y = (v: number) => padT + plotH - (v / yMax) * plotH
  const GAP = 2

  return (
    <div className="chart">
      <div className="legend" aria-hidden>
        {stack.map((s) => (
          <span key={s.key}>
            <i style={{ background: colorOf(s.key) }} /> {s.label} <small>Scope {s.scope}</small>
          </span>
        ))}
      </div>
      <div className="chart-plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Monthly emissions in kgCO2e by source">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className="grid" />
              <text x={padL - 8} y={y(t)} className="axis" textAnchor="end" dominantBaseline="middle">
                {Math.round(t)}
              </text>
            </g>
          ))}
          {rows.map((r, i) => {
            const cx = padL + band * i + band / 2
            let acc = 0
            const visible = r.parts.filter((p) => p.kg > 0)
            return (
              <g key={r.month}>
                {visible.map((p, j) => {
                  const y0 = y(acc), y1 = y(acc + p.kg)
                  acc += p.kg
                  const isTop = j === visible.length - 1
                  const h = Math.max(0, y0 - y1 - (j > 0 ? GAP : 0))
                  const top = y1
                  const rr = isTop ? Math.min(4, h) : 0
                  const x = cx - barW / 2
                  // Rounded top corners only on the topmost segment
                  const d = `M${x},${top + h} V${top + rr} Q${x},${top} ${x + rr},${top} H${x + barW - rr} Q${x + barW},${top} ${x + barW},${top + rr} V${top + h} Z`
                  return <path key={p.key} d={d} fill={colorOf(p.key)} opacity={hover === null || hover === i ? 1 : 0.45} />
                })}
                <text x={cx} y={H - 8} className="axis" textAnchor="middle">
                  {rows.length > 14 && i % 2 ? '' : monthLabel(r.month)}
                </text>
                {/* Hit target: the full column, wider than the bar */}
                <rect x={cx - band / 2} y={padT} width={band} height={plotH} fill="transparent"
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
              </g>
            )
          })}
        </svg>
        {hover !== null && (
          <div className="tooltip" style={{ left: `${((padL + band * hover + band / 2) / W) * 100}%` }}>
            <strong>{monthLabel(rows[hover].month, true)}</strong>
            {[...rows[hover].parts].reverse().map((p) => (
              <div key={p.key}>
                <i style={{ background: colorOf(p.key) }} /> {p.label} <span>{fmtKg(p.kg)}</span>
              </div>
            ))}
            <div className="tooltip-total">
              Total <span>{fmtKg(rows[hover].parts.reduce((a, p) => a + p.kg, 0))}</span>
            </div>
          </div>
        )}
      </div>
      <details>
        <summary>Show as table</summary>
        <table>
          <thead>
            <tr><th>Month</th>{stack.map((s) => <th key={s.key}>{s.label}</th>)}<th>Total</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.month}>
                <td>{monthLabel(r.month, true)}</td>
                {r.parts.map((p) => <td key={p.key}>{fmtKg(p.kg)}</td>)}
                <td>{fmtKg(r.parts.reduce((a, p) => a + p.kg, 0))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}

function niceCeil(v: number) {
  const mag = 10 ** Math.floor(Math.log10(v))
  return [1, 2, 2.5, 5, 10].map((n) => n * mag).find((n) => n >= v) ?? v
}
