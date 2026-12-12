// Small pieces shared by the Acasă, Live ops and Setări tabs: polling, panels, severity, place names.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { errMsg } from '../../api/client'
import type { Poi } from '../../api/types'
import type { LiveAlert, LivePoi, Severity } from '../api'

/** Runs `load` now and every `ms` (when ms > 0). Keeps the last good data when a later call fails. */
export function usePoll<T>(load: () => Promise<T>, ms: number, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const loadRef = useRef(load)
  loadRef.current = load
  const seq = useRef(0)

  const run = useCallback(async () => {
    const my = ++seq.current
    try {
      const d = await loadRef.current()
      if (my !== seq.current) return
      setData(d); setError(null)
    } catch (e) {
      if (my !== seq.current) return
      setError(errMsg(e))
    }
    if (my === seq.current) setLoading(false)
  }, [])

  useEffect(() => {
    void run()
    if (ms <= 0) return () => { seq.current++ }
    const t = setInterval(() => void run(), ms)
    return () => { clearInterval(t); seq.current++ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, ms, ...deps])

  return { data, error, loading, reload: run, setData }
}

export function PageTitle({ title, sub, right }: { title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-end gap-4 mb-6 flex-wrap">
      <div className="min-w-0">
        <h1 className="font-head m-0" style={{ fontSize: 28, fontWeight: 900 }}>{title}</h1>
        {sub && <p className="m-0 mt-1 text-[15px]" style={{ color: 'var(--text-2)' }}>{sub}</p>}
      </div>
      {right && <div className="ml-auto">{right}</div>}
    </div>
  )
}

export function Panel({ title, note, right, children, className = '', style }: { title?: string; note?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <section className={`p-5 ${className}`} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, ...style }}>
      {(title || right) && (
        <div className="flex items-start gap-3 mb-4">
          <div className="min-w-0">
            {title && <h2 className="font-head m-0 text-[15px]" style={{ fontWeight: 800 }}>{title}</h2>}
            {note && <div className="mt-1 text-[13px]" style={{ color: 'var(--text-2)' }}>{note}</div>}
          </div>
          {right && <div className="ml-auto shrink-0">{right}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

/** Inline note for an offline source or a failed call (never a red error wall). */
export function Notice({ tone = 'amber', children }: { tone?: 'amber' | 'red' | 'neutral'; children: ReactNode }) {
  const c = tone === 'neutral' ? ['var(--surface-2)', 'var(--text-2)'] : tone === 'red' ? ['var(--red-bg)', 'var(--red)'] : ['var(--amber-bg)', 'var(--amber)']
  return <div className="px-3 py-2 text-[13px] font-semibold" style={{ background: c[0], color: c[1], borderRadius: 10 }}>{children}</div>
}

type BtnTone = 'primary' | 'outline' | 'danger' | 'ghost'
export function Btn({ children, onClick, tone = 'outline', disabled, type = 'button', title, className = '', pressed }: {
  children: ReactNode; onClick?: () => void; tone?: BtnTone; disabled?: boolean; type?: 'button' | 'submit'; title?: string; className?: string; pressed?: boolean
}) {
  const s: Record<BtnTone, CSSProperties> = {
    primary: { background: 'var(--accent)', color: 'var(--on-accent)', border: '1px solid var(--accent)' },
    outline: { background: pressed ? 'var(--surface-2)' : 'transparent', color: pressed ? 'var(--text)' : 'var(--text-sub)', border: '1px solid var(--border)' },
    danger: { background: 'var(--red-bg)', color: 'var(--red)', border: '1px solid color-mix(in srgb, var(--red) 35%, transparent)' },
    ghost: { background: 'transparent', color: 'var(--text-2)', border: '1px solid transparent' },
  }
  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title} aria-pressed={pressed}
      className={`inline-flex items-center justify-center gap-2 h-9 px-3 text-[14px] font-semibold whitespace-nowrap disabled:opacity-40 ${className}`}
      style={{ borderRadius: 10, ...s[tone] }}>
      {children}
    </button>
  )
}

export const SEV_ORDER: Severity[] = ['critical', 'warning', 'info']
export const SEV_LABEL: Record<Severity, string> = { critical: 'Critic', warning: 'Atenție', info: 'Info' }
export const sevColor = (s: Severity) => (s === 'critical' ? 'var(--red)' : s === 'warning' ? 'var(--amber)' : 'var(--text-sub)')
export const sevBg = (s: Severity) => (s === 'critical' ? 'var(--red-bg)' : s === 'warning' ? 'var(--amber-bg)' : 'var(--surface-2)')

/** Severity always as a label, never colour alone. */
export function SevTag({ s }: { s: Severity }) {
  return (
    <span className="inline-flex items-center gap-1.5 px-2 h-6 text-[12px] font-semibold whitespace-nowrap" style={{ background: sevBg(s), color: sevColor(s), borderRadius: 6 }}>
      <span aria-hidden style={{ width: 7, height: 7, borderRadius: 2, background: sevColor(s) }} />{SEV_LABEL[s]}
    </span>
  )
}

/** Highest level first, then most recent. */
export const byUrgency = (a: LiveAlert, b: LiveAlert) => b.level - a.level || (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0)

/** Place names from Live ops first, then the festival map. */
export function placeNamer(livePois: LivePoi[] | null | undefined, worldPois: Poi[] | null | undefined) {
  const m = new Map<string, string>()
  for (const p of worldPois ?? []) m.set(p.id, p.name)
  for (const p of livePois ?? []) m.set(p.id, p.name)
  return (id: string | null | undefined) => (id ? m.get(id) ?? id : '')
}

/** The place types Live ops watches (anomaly-detection/README.md): the same 136 places on both sides. */
export const MONITORED_TYPES = new Set(['gate', 'stage', 'bar', 'food', 'toilet', 'experience'])

export const fmtInt = (n: number) => Math.round(n).toLocaleString('ro-RO')
export const fmtCompact = (n: number) => (Math.abs(n) >= 10000 ? `${(n / 1000).toLocaleString('ro-RO', { maximumFractionDigits: 1 })}K` : fmtInt(n))
