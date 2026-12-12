// One forecast line chart: people at a place every 5 minutes, against its capacity (dashed reference line),
// with the sets shaded, the over-capacity ranges flagged and the live clock marked. Crosshair tooltip on hover
// and on keyboard focus (arrow keys). Optionally a second series drawn as a band under the line (a part of
// the line's total, e.g. people walking out of everyone on site), same axis.
import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import { fmtMin } from '../../lib/time'
import { fmtNum, fmtTick, niceStep, useWidth } from './shared'

export interface Pt { m: number; count: number }
export interface SetBand { start: number; end: number; label: string }
/** A second series that is part of the main one (never above it): drawn as a band from 0, same y axis. */
export interface UnderSeries { pts: Pt[]; name: string }

const H = 190
const M = { top: 26, right: 14, bottom: 26, left: 46 }

/** Over-capacity ranges as [start, end) minutes; each 5-minute point over the line covers its own bin. */
export function overRanges(pts: Pt[], capacity: number, step = 5): [number, number][] {
  const out: [number, number][] = []
  if (!capacity) return out
  for (const p of pts) {
    if (p.count <= capacity) continue
    const last = out[out.length - 1]
    if (last && last[1] >= p.m) last[1] = p.m + step
    else out.push([p.m, p.m + step])
  }
  return out
}

export default function ForecastChart({ pts, domain, capacity, sets = [], now, label, name = 'persoane', under }: {
  pts: Pt[]
  /** what the main series counts, in the tooltip */
  name?: string
  under?: UnderSeries
  domain: [number, number]
  capacity?: number
  sets?: SetBand[]
  now: number | null
  /** accessible name */
  label: string
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const peak = Math.max(0, ...pts.map((p) => p.count))
  const yMaxRaw = Math.max(peak, capacity ?? 0) * 1.08 || 1
  const step = niceStep(yMaxRaw)
  const yMax = Math.ceil(yMaxRaw / step) * step
  const w = Math.max(width, 200)
  const iw = w - M.left - M.right
  const ih = H - M.top - M.bottom
  const x = (m: number) => M.left + ((m - domain[0]) / (domain[1] - domain[0])) * iw
  const y = (v: number) => M.top + ih - (v / yMax) * ih
  const yTicks: number[] = []
  for (let v = 0; v <= yMax + 0.5; v += step) yTicks.push(v)
  const hourPx = (60 / (domain[1] - domain[0])) * iw
  const every = hourPx >= 46 ? 60 : hourPx >= 23 ? 120 : 180
  const xTicks: number[] = []
  for (let m = Math.ceil(domain[0] / every) * every; m <= domain[1]; m += every) xTicks.push(m)

  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.m).toFixed(1)},${y(p.count).toFixed(1)}`).join('')
  const areaOf = (ps: Pt[], l: string) => (ps.length ? `${l}L${x(ps[ps.length - 1].m).toFixed(1)},${y(0)}L${x(ps[0].m).toFixed(1)},${y(0)}Z` : '')
  const area = areaOf(pts, line)
  const uPts = under?.pts ?? []
  const uLine = uPts.map((p, i) => `${i ? 'L' : 'M'}${x(p.m).toFixed(1)},${y(p.count).toFixed(1)}`).join('')
  const uAt = new Map(uPts.map((p) => [p.m, p.count]))
  const over = capacity ? overRanges(pts, capacity) : []
  const nowIn = now !== null && now >= domain[0] && now <= domain[1]

  const pick = (e: PointerEvent<SVGRectElement>) => {
    if (!pts.length) return
    const r = e.currentTarget.getBoundingClientRect()
    const m = domain[0] + ((e.clientX - r.left) / r.width) * (domain[1] - domain[0])
    let best = 0
    for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i].m - m) < Math.abs(pts[best].m - m)) best = i
    setHover(best)
  }
  const key = (e: KeyboardEvent) => {
    if (!pts.length) return
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      const d = e.key === 'ArrowRight' ? 1 : -1
      setHover((h) => Math.min(pts.length - 1, Math.max(0, (h ?? (d > 0 ? -1 : pts.length)) + d)))
    }
  }
  const hp = hover !== null ? pts[hover] : null
  const hset = hp ? sets.find((s) => hp.m >= s.start && hp.m < s.end) : undefined

  return (
    <div ref={ref} className="relative">
      <svg width={w} height={H} role="img" aria-label={label} className="block" style={{ overflow: 'visible' }}>
        {/* sets */}
        {sets.map((s) => {
          const x0 = Math.max(x(s.start), M.left), x1 = Math.min(x(s.end), M.left + iw)
          if (x1 <= x0) return null
          const lw = s.label.length * 6.2 + 8
          // the live clock label sits on the same row, so a set label that would touch it is left to the tooltip
          const clear = !nowIn || x(now!) < x0 - 34 || x(now!) > x0 + lw + 4
          const fits = x1 - x0 > lw && clear
          return (
            <g key={`${s.start}-${s.label}`}>
              <rect x={x0} y={M.top} width={x1 - x0} height={ih} fill="var(--chart-set)" />
              {fits && <text x={x0 + 4} y={M.top - 8} fontSize={11} fill="var(--text-2)">{s.label}</text>}
            </g>
          )
        })}
        {/* over capacity */}
        {over.map(([a, b]) => (
          <rect key={a} x={x(a)} y={M.top} width={Math.max(2, x(Math.min(b, domain[1])) - x(a))} height={ih} fill="var(--chart-over)" />
        ))}
        {/* grid and axes */}
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={M.left} x2={M.left + iw} y1={y(v)} y2={y(v)} stroke="var(--chart-grid)" strokeWidth={1} />
            <text x={M.left - 8} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--text-2)" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtTick(v, yMax)}</text>
          </g>
        ))}
        {xTicks.map((m) => (
          <text key={m} x={x(m)} y={H - 6} fontSize={11} textAnchor="middle" fill="var(--text-2)" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtMin(m)}</text>
        ))}
        {/* data */}
        {under ? (
          <>
            <path d={areaOf(uPts, uLine)} fill="var(--chart-area-2)" />
            <path d={uLine} fill="none" stroke="var(--chart-series-2)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          </>
        ) : <path d={area} fill="var(--chart-area)" />}
        <path d={line} fill="none" stroke="var(--chart-series)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {/* capacity reference line, over the area, named at its end */}
        {!!capacity && (
          <g>
            <line x1={M.left} x2={M.left + iw} y1={y(capacity)} y2={y(capacity)} stroke="var(--text-2)" strokeWidth={1.5} strokeDasharray="6 4" />
            <text x={M.left + iw} y={y(capacity) - 6} fontSize={11} textAnchor="end" fill="var(--text-sub)" style={{ fontVariantNumeric: 'tabular-nums' }}>capacitate {fmtNum(capacity)}</text>
          </g>
        )}
        {/* live clock */}
        {nowIn && (
          <g>
            <line x1={x(now!)} x2={x(now!)} y1={M.top - 4} y2={M.top + ih} stroke="var(--chart-now)" strokeWidth={1.5} />
            <text x={x(now!)} y={M.top - 8} fontSize={11} fontWeight={600} textAnchor={x(now!) > M.left + iw - 20 ? 'end' : 'middle'} fill="var(--text)">acum</text>
          </g>
        )}
        {/* crosshair */}
        {hp && (
          <g pointerEvents="none">
            <line x1={x(hp.m)} x2={x(hp.m)} y1={M.top} y2={M.top + ih} stroke="var(--text-2)" strokeWidth={1} />
            {under && uAt.has(hp.m) && <circle cx={x(hp.m)} cy={y(uAt.get(hp.m)!)} r={4.5} fill="var(--chart-series-2)" stroke="var(--surface)" strokeWidth={2} />}
            <circle cx={x(hp.m)} cy={y(hp.count)} r={4.5} fill="var(--chart-series)" stroke="var(--surface)" strokeWidth={2} />
          </g>
        )}
        <rect x={M.left} y={M.top} width={iw} height={ih} fill="transparent" tabIndex={0} aria-label={`${label}. Săgețile stânga și dreapta mută cursorul.`}
          onPointerMove={pick} onPointerLeave={() => setHover(null)} onFocus={() => setHover((h) => h ?? 0)} onBlur={() => setHover(null)} onKeyDown={key}
          style={{ outline: 'none', cursor: 'crosshair' }} />
      </svg>
      {hp && (
        <div className="absolute pointer-events-none px-3 py-2 text-[13px] leading-snug whitespace-nowrap z-10"
          style={{
            top: 0, left: Math.min(Math.max(x(hp.m) + 12, 0), w - (under ? 230 : 190)),
            background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, minWidth: 150,
          }}>
          <div className="text-[16px] font-bold tabular-nums">{fmtNum(hp.count)} <span className="text-[13px] font-normal" style={{ color: 'var(--text-2)' }}>{name}</span></div>
          {under && uAt.has(hp.m) && (
            <div className="tabular-nums"><span className="font-semibold">{fmtNum(uAt.get(hp.m)!)}</span> <span style={{ color: 'var(--text-2)' }}>{under.name}</span></div>
          )}
          <div style={{ color: 'var(--text-2)' }}>
            la {fmtMin(hp.m)}{capacity ? `, ${Math.round((hp.count / capacity) * 100)}% din capacitate` : ''}
          </div>
          {hset && <div style={{ color: 'var(--text-sub)' }}>pe scenă: {hset.label}</div>}
        </div>
      )}
    </div>
  )
}
