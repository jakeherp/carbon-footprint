import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { EmissionSource } from '../lib/types'
import { fmtKg, monthLabel } from '../lib/format'

/** Stacked monthly kgCO2e, one segment per source. Colour follows the source key, not its rank. */
export function MonthlyChart({ sources, colorOf }: { sources: EmissionSource[]; colorOf: (key: string) => string }) {
  const [hover, setHover] = useState<number | null>(null)
  // Only keyboard navigation is announced; announcing every mouse hover would be noise
  const [viaKeyboard, setViaKeyboard] = useState(false)
  // Draw at the real pixel width so axis text stays at its CSS size instead of scaling down on phones
  const plotRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(760)
  useEffect(() => {
    const el = plotRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.round(entry.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // WCAG 1.4.13: content shown on hover must be dismissible without moving the pointer
  useEffect(() => {
    if (hover === null) return
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setHover(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hover])

  const months = [...new Set(sources.flatMap((s) => Object.keys(s.monthlyCo2eKg)))].sort()
  // Stack order: Scope 1 at the baseline, then Scope 2, then Scope 3
  const stack = [...sources].sort((a, b) => a.scope - b.scope)
  const rows = months.map((m) => ({
    month: m,
    parts: stack.map((s) => ({ key: s.key, label: s.label, kg: s.monthlyCo2eKg[m] ?? 0 })),
  }))
  const max = Math.max(1, ...rows.map((r) => r.parts.reduce((a, p) => a + p.kg, 0)))
  const step = niceCeil(max / 4)
  const yMax = step * Math.ceil(max / step)
  const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step)

  const W = width, H = 280, padL = 44, padR = 8, padT = 12, padB = 28
  const plotW = W - padL - padR, plotH = H - padT - padB
  const band = plotW / Math.max(1, rows.length)
  const barW = Math.min(36, band * 0.6)
  const y = (v: number) => padT + plotH - (v / yMax) * plotH
  const GAP = 2

  const totalOf = (r: (typeof rows)[number]) => r.parts.reduce((a, p) => a + p.kg, 0)
  const describe = (r: (typeof rows)[number]) =>
    `${monthLabel(r.month, true)}: total ${fmtKg(totalOf(r))}; ` + r.parts.map((p) => `${p.label} ${fmtKg(p.kg)}`).join(', ')

  const onKeyDown = (e: KeyboardEvent) => {
    const last = rows.length - 1
    const next =
      e.key === 'ArrowRight' ? Math.min(last, (hover ?? -1) + 1)
      : e.key === 'ArrowLeft' ? Math.max(0, (hover ?? rows.length) - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : undefined
    if (next === undefined) return
    e.preventDefault()
    setViaKeyboard(true)
    setHover(next)
  }

  const peak = rows.reduce<(typeof rows)[number] | null>((a, r) => (!a || totalOf(r) > totalOf(a) ? r : a), null)

  return (
    <div className="chart">
      <div className="legend">
        {stack.map((s) => (
          <span key={s.key}>
            <i aria-hidden style={{ background: colorOf(s.key) }} /> {s.label} <small>Scope {s.scope}</small>
          </span>
        ))}
      </div>
      <div
        ref={plotRef}
        className="chart-plot"
        role="group"
        tabIndex={0}
        aria-label={
          `Monthly emissions chart, ${rows.length} months` +
          (peak ? `, highest ${monthLabel(peak.month, true)} at ${fmtKg(totalOf(peak))}` : '') +
          '. Use the left and right arrow keys to read each month.'
        }
        onKeyDown={onKeyDown}
        onBlur={() => {
          setHover(null)
          setViaKeyboard(false)
        }}
      >
        {/* The picture is for sighted users; keyboard announcements and the table carry the same data */}
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false">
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
                  {/* Thin out labels when columns are narrower than a label (~32 px) */}
                  {i % Math.ceil(32 / band) ? '' : monthLabel(r.month)}
                </text>
                {/* Hit target: the full column, wider than the bar */}
                <rect data-testid={`month-${r.month}`} x={cx - band / 2} y={padT} width={band} height={plotH} fill="transparent"
                  onMouseEnter={() => {
                    setViaKeyboard(false)
                    setHover(i)
                  }}
                  onMouseLeave={() => setHover(null)} />
              </g>
            )
          })}
        </svg>
        {hover !== null && (
          <div className="tooltip" data-testid="chart-tooltip" aria-hidden="true" style={{ left: `${clampPct(((padL + band * hover + band / 2) / W) * 100)}%` }}>
            <strong>{monthLabel(rows[hover].month, true)}</strong>
            {[...rows[hover].parts].reverse().map((p) => (
              <div key={p.key}>
                <i aria-hidden style={{ background: colorOf(p.key) }} /> {p.label} <span>{fmtKg(p.kg)}</span>
              </div>
            ))}
            <div className="tooltip-total">
              Total <span>{fmtKg(totalOf(rows[hover]))}</span>
            </div>
          </div>
        )}
      </div>
      <p className="sr-only" aria-live="polite" data-testid="chart-announcer">
        {viaKeyboard && hover !== null ? describe(rows[hover]) : ''}
      </p>
      <details>
        <summary>Show as table</summary>
        <div className="table-scroll" role="region" aria-label="Monthly emissions table" tabIndex={0}>
          <table>
            <caption className="sr-only">Monthly emissions in kg CO₂e by source</caption>
            <thead>
              <tr>
                <th scope="col">Month</th>
                {stack.map((s) => <th scope="col" className="num" key={s.key}>{s.label}</th>)}
                <th scope="col" className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.month}>
                  <th scope="row">{monthLabel(r.month, true)}</th>
                  {r.parts.map((p) => <td className="num" key={p.key}>{fmtKg(p.kg)}</td>)}
                  <td className="num">{fmtKg(totalOf(r))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}

/** Keep the tooltip inside the plot near the edges (it is centred on the column). */
const clampPct = (pct: number) => Math.min(85, Math.max(15, pct))

function niceCeil(v: number) {
  const mag = 10 ** Math.floor(Math.log10(v))
  return [1, 2, 2.5, 5, 10].map((n) => n * mag).find((n) => n >= v) ?? v
}
