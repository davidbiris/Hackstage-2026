// Small chart pieces for the Public and Creators tabs: one-series horizontal bars and a rate meter.
// Colours come from the theme only: the series is the accent pulled 34% toward the page, the same token
// as the Lineup tab's chart (validated there against the theme's surface).
import { useState, type ReactNode } from 'react'
import { fmtNum } from '../../lib/ro'

export const SERIES = 'color-mix(in srgb, var(--accent) 66%, var(--page))'
/** Unfilled track of a meter: a darker step of the same green on the dark surface. */
export const TRACK = 'color-mix(in srgb, var(--accent) 14%, var(--surface))'

export interface BarRow { key: string; label: string; value: number; tip?: ReactNode }

/** Horizontal bars, one series. Label left, bar from a shared baseline, the count at the tip, a tooltip on hover or focus. */
export function HBars({ rows, labelWidth = 170, empty }: { rows: BarRow[]; labelWidth?: number; empty: ReactNode }) {
  const [hover, setHover] = useState<string | null>(null)
  if (!rows.length) return <p className="m-0 text-[14px]" style={{ color: 'var(--text-2)' }}>{empty}</p>
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ul className="m-0 p-0 list-none flex flex-col gap-1">
      {rows.map((r) => {
        const on = hover === r.key
        return (
          <li key={r.key} tabIndex={0} className="relative grid items-center gap-3 py-1 outline-none" style={{ gridTemplateColumns: `minmax(90px, ${labelWidth}px) 1fr` }}
            onPointerEnter={() => setHover(r.key)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(r.key)} onBlur={() => setHover(null)}
            aria-label={`${r.label}: ${fmtNum(r.value)}`}>
            <span className="text-[14px] truncate" title={r.label}>{r.label}</span>
            <span className="flex items-center gap-2 min-w-0">
              {r.value > 0 && (
                <span style={{ width: `calc((100% - 56px) * ${r.value / max})`, minWidth: 3, height: 18, borderRadius: '0 4px 4px 0', background: SERIES, filter: on ? 'brightness(1.2)' : undefined }} />
              )}
              <span className="text-[13px] tabular-nums" style={{ color: 'var(--text-sub)' }}>{fmtNum(r.value)}</span>
            </span>
            {on && r.tip && (
              <span className="absolute z-10 px-3 py-2 text-[13px] whitespace-nowrap pointer-events-none"
                style={{ left: labelWidth + 12, bottom: 'calc(100% + 2px)', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8 }}>
                {r.tip}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** A thin rate meter (0–1): accent fill on a track of the same green. */
export function Meter({ rate, label }: { rate: number; label: string }) {
  const pct = Math.max(0, Math.min(1, rate)) * 100
  return (
    <div role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={label}
      className="w-full" style={{ height: 8, borderRadius: 4, background: TRACK, overflow: 'hidden' }}>
      {pct > 0 && <div style={{ width: `${pct}%`, height: '100%', borderRadius: 4, background: SERIES }} />}
    </div>
  )
}

/** Stat tile in the Acasă style. */
export function Tile({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="p-5 flex flex-col gap-2 min-w-0" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14 }}>
      <div className="text-[14px] font-semibold" style={{ color: 'var(--text-2)' }}>{label}</div>
      <div className="text-[32px] leading-none font-semibold" style={{ fontFamily: 'var(--font-head)' }}>{value}</div>
      {children && <div className="text-[13px] leading-snug" style={{ color: 'var(--text-2)' }}>{children}</div>}
    </div>
  )
}

export const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '0%')

/** "2026-08-15" gives "15 aug". */
export const shortDate = (iso: string | undefined) =>
  iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' }).replace('.', '') : ''
