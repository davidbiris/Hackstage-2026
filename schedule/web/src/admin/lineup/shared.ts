// Shared bits of the "Lineup și prognoză" tab: chart tokens, a small loader hook, formatting.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { errMsg } from '../../api/client'
import { labels as GENRE_LABELS } from '../../../../contracts/genre_map.json'

/**
 * Chart colours, all derived from the theme. The series green is the accent pulled 34% toward the page,
 * which puts it inside the dark-mode lightness band (OKLCH L 0.48–0.70) and above 3:1 on the surface;
 * checked with the dataviz validator against the theme's surface, together with the status red.
 */
export const CHART_VARS = {
  '--chart-series': 'color-mix(in srgb, var(--accent) 66%, var(--page))',
  '--chart-area': 'color-mix(in srgb, var(--accent) 10%, transparent)',
  // Second series (people walking, whole-site chart): accent_2 pulled 20% toward the page, validated with
  // the series green as a 2-slot dark palette on the surface (lightness, chroma, CVD ΔE 25, contrast ≥ 3:1).
  '--chart-series-2': 'color-mix(in srgb, var(--accent-2) 80%, var(--page))',
  '--chart-area-2': 'color-mix(in srgb, var(--accent-2) 16%, transparent)',
  '--chart-grid': 'color-mix(in srgb, var(--border) 70%, transparent)',
  '--chart-set': 'color-mix(in srgb, var(--text) 5%, transparent)',
  '--chart-over': 'color-mix(in srgb, var(--red) 14%, transparent)',
  '--chart-now': 'color-mix(in srgb, var(--text) 75%, transparent)',
} as CSSProperties

/** One set on a night's running order, whatever the source (world slots or a fixture night). */
export interface NightSlot { id: string; artist_id: string; artist: string; stage_id: string; start: string; end: string }

export const genreLabel = (g: string | undefined) => (g ? (GENRE_LABELS as Record<string, string>)[g] ?? g : '')

export const fmtNum = (n: number) => Math.round(n).toLocaleString('ro-RO')
/** Axis ticks: in full under 10,000, compact from there. */
export const fmtTick = (n: number, max: number) => (max >= 10000 ? (n === 0 ? '0' : `${Math.round(n / 1000)}k`) : fmtNum(n))
export const fans = (n: number) => (n === 1 ? '1 fan' : `${fmtNum(n)} fani`)

/** A round step so that max / step gives about `count` ticks. */
export function niceStep(max: number, count = 4) {
  const raw = Math.max(1, max / count)
  const p = 10 ** Math.floor(Math.log10(raw))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return m * p
  return 10 * p
}

export interface Load<T> { data: T | undefined; error: string | undefined; loading: boolean; reload: () => void }

/** Runs `fn` when `key` changes; keeps the previous data while a new key loads. */
export function useLoad<T>(fn: () => Promise<T>, key: string | number = ''): Load<T> {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const fnRef = useRef(fn)
  fnRef.current = fn
  useEffect(() => {
    let alive = true
    setLoading(true)
    setError(undefined)
    fnRef.current().then(
      (d) => { if (alive) { setData(d); setLoading(false) } },
      (e) => { if (alive) { setError(errMsg(e)); setLoading(false) } },
    )
    return () => { alive = false }
  }, [key, tick])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { data, error, loading, reload }
}

/** Width of an element, for SVG charts that fill their card. */
export function useWidth<E extends HTMLElement>() {
  const ref = useRef<E>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}
