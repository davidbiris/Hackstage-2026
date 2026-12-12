// "Pe ritmul zilei": people in the monitored places through the night, observed (Live ops) vs forecast,
// one y axis, a dashed reference line at the live clock time, crosshair tooltip, table view.
// Series colours: the theme's --accent-avatar and --accent-2 (checked with the dataviz validator on the
// dark surface: both inside the lightness band, CVD ΔE 27).
import { useEffect, useMemo, useRef, useState } from 'react'
import { fmtMin } from '../../lib/time'
import { fmtCompact, fmtInt } from './common'
import type { DayPoint } from './useOverview'

const OBS = 'var(--accent-avatar)'
const FC = 'var(--accent-2)'
const H = 260
const M = { top: 14, right: 18, bottom: 28, left: 52 }

/** A round tick step (1, 2 or 5 × 10^k) giving at most 5 ticks up to v. */
function niceStep(v: number) {
  const raw = Math.max(1, v) / 4
  const p = 10 ** Math.floor(Math.log10(raw))
  const n = raw / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p
}

const nearest = (s: DayPoint[], m: number, within: number) => {
  let best: DayPoint | null = null
  for (const p of s) if (Math.abs(p.min - m) <= within && (!best || Math.abs(p.min - m) < Math.abs(best.min - m))) best = p
  return best
}

export default function DayChart({ observed, forecast, nowMin, liveUp }: { observed: DayPoint[]; forecast: DayPoint[]; nowMin: number; liveUp: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(800)
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.floor(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const all = [...observed, ...forecast]
  const x0 = all.length ? Math.min(...all.map((p) => p.min), nowMin) : 14 * 60
  const x1 = all.length ? Math.max(...all.map((p) => p.min), nowMin) : 26 * 60
  const dataMax = Math.max(1, ...all.map((p) => p.count))
  const yStep = niceStep(dataMax)
  const yMax = Math.ceil(dataMax / yStep) * yStep
  const iw = w - M.left - M.right, ih = H - M.top - M.bottom
  const sx = (m: number) => M.left + ((m - x0) / Math.max(1, x1 - x0)) * iw
  const sy = (v: number) => M.top + ih - (v / yMax) * ih
  const path = (s: DayPoint[]) => s.map((p, i) => `${i ? 'L' : 'M'}${sx(p.min).toFixed(1)},${sy(p.count).toFixed(1)}`).join('')

  const xTicks = useMemo(() => {
    const t: number[] = []
    for (let m = Math.ceil(x0 / 120) * 120; m <= x1; m += 120) t.push(m)
    return t
  }, [x0, x1])
  const yTicks = Array.from({ length: Math.round(yMax / yStep) + 1 }, (_, i) => i * yStep)

  const lastObs = observed[observed.length - 1]
  const hv = hover !== null ? { m: hover, o: nearest(observed, hover, 5), f: nearest(forecast, hover, 3) } : null

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect()
    const m = x0 + ((e.clientX - r.left) / r.width) * (x1 - x0)
    setHover(Math.round(m / 5) * 5)
  }

  const rows = useMemo(() => {
    const out: { m: number; o: number | null; f: number | null }[] = []
    for (let m = Math.ceil(x0 / 30) * 30; m <= x1; m += 30) out.push({ m, o: nearest(observed, m, 5)?.count ?? null, f: nearest(forecast, m, 3)?.count ?? null })
    return out
  }, [observed, forecast, x0, x1])

  return (
    <div>
      <div className="flex items-center gap-5 mb-3 text-[13px]" style={{ color: 'var(--text-sub)' }}>
        <span className="inline-flex items-center gap-2"><svg width="18" height="4" aria-hidden><line x1="1" y1="2" x2="17" y2="2" stroke={OBS} strokeWidth="2" strokeLinecap="round" /></svg>Observat (Live ops)</span>
        <span className="inline-flex items-center gap-2"><svg width="18" height="4" aria-hidden><line x1="1" y1="2" x2="17" y2="2" stroke={FC} strokeWidth="2" strokeLinecap="round" /></svg>Prognoză</span>
        <button className="ml-auto text-[13px] font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--text-2)' }} onClick={() => setTable((t) => !t)} aria-expanded={table}>
          {table ? 'Ascunde tabelul' : 'Vezi ca tabel'}
        </button>
      </div>
      <div ref={box} className="relative">
        <svg width={w} height={H} role="img" aria-label={`Oameni în locurile monitorizate de-a lungul serii, observat și prognoză. Acum ${fmtMin(nowMin)}.`} style={{ display: 'block' }}>
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={M.left} x2={w - M.right} y1={sy(v)} y2={sy(v)} stroke="var(--border)" strokeWidth={1} />
              <text x={M.left - 8} y={sy(v)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--text-2)" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtCompact(v)}</text>
            </g>
          ))}
          {xTicks.map((m) => (
            <text key={m} x={sx(m)} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--text-2)" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtMin(m)}</text>
          ))}
          {forecast.length > 1 && <path d={path(forecast)} fill="none" stroke={FC} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
          {observed.length > 1 && <path d={path(observed)} fill="none" stroke={OBS} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
          {/* live clock time: reference line, named with its value */}
          <line x1={sx(nowMin)} x2={sx(nowMin)} y1={M.top} y2={M.top + ih} stroke="var(--text-2)" strokeWidth={1.5} strokeDasharray="6 4" />
          <text x={sx(nowMin) + (sx(nowMin) > w - 90 ? -6 : 6)} y={M.top + 10} textAnchor={sx(nowMin) > w - 90 ? 'end' : 'start'} fontSize={12} fontWeight={600} fill="var(--text-sub)">acum {fmtMin(nowMin)}</text>
          {liveUp && lastObs && <circle cx={sx(lastObs.min)} cy={sy(lastObs.count)} r={4.5} fill={OBS} stroke="var(--surface)" strokeWidth={2} />}
          {hv && (
            <g pointerEvents="none">
              <line x1={sx(hv.m)} x2={sx(hv.m)} y1={M.top} y2={M.top + ih} stroke="var(--text-sub)" strokeWidth={1} />
              {hv.f && <circle cx={sx(hv.f.min)} cy={sy(hv.f.count)} r={4} fill={FC} stroke="var(--surface)" strokeWidth={2} />}
              {hv.o && <circle cx={sx(hv.o.min)} cy={sy(hv.o.count)} r={4} fill={OBS} stroke="var(--surface)" strokeWidth={2} />}
            </g>
          )}
          <rect x={M.left} y={M.top} width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
        </svg>
        {hv && (
          <div className="absolute pointer-events-none px-3 py-2 text-[13px]"
            style={{ top: M.top, left: Math.min(sx(hv.m) + 12, w - 190), width: 178, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 10 }}>
            <div className="mb-1 tabular-nums" style={{ color: 'var(--text-2)' }}>{fmtMin(hv.m)}</div>
            <TipRow color={OBS} value={hv.o ? fmtInt(hv.o.count) : '–'} label="observat" />
            <TipRow color={FC} value={hv.f ? fmtInt(hv.f.count) : '–'} label="prognoză" />
          </div>
        )}
      </div>
      {table && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-[13px] tabular-nums" style={{ borderCollapse: 'collapse' }}>
            <thead><tr style={{ color: 'var(--text-2)' }}>
              <th className="text-left font-semibold py-1.5 pr-4">Ora</th><th className="text-right font-semibold py-1.5 pr-4">Observat</th><th className="text-right font-semibold py-1.5">Prognoză</th>
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.m} style={{ borderTop: '1px solid var(--border)' }}>
                <td className="py-1.5 pr-4">{fmtMin(r.m)}</td>
                <td className="py-1.5 pr-4 text-right">{r.o !== null ? fmtInt(r.o) : '–'}</td>
                <td className="py-1.5 text-right">{r.f !== null ? fmtInt(r.f) : '–'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function TipRow({ color, value, label }: { color: string; value: string; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <svg width="12" height="4" aria-hidden><line x1="1" y1="2" x2="11" y2="2" stroke={color} strokeWidth="2" strokeLinecap="round" /></svg>
      <span className="font-semibold tabular-nums" style={{ color: 'var(--text)' }}>{value}</span>
      <span style={{ color: 'var(--text-2)' }}>{label}</span>
    </div>
  )
}
