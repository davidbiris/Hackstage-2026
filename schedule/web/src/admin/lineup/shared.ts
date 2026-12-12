// Shared bits of the "Lineup" tab: chart tokens, a small loader hook, formatting.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { errMsg } from '../../api/client'
import { labels as GENRE_LABELS } from '../../../../contracts/genre_map.json'

/**
 * Chart colours, all derived from the theme. The series green is the accent pulled 34% toward the page,
 * which puts it inside the dark-mode lightness band (OKLCH L 0.48–0.70) and above 3:1 on the surface;
 * checked with the dataviz validator against the theme's surface.
 */
export const CHART_VARS = {
  '--chart-series': 'color-mix(in srgb, var(--accent) 66%, var(--page))',
  '--chart-grid': 'color-mix(in srgb, var(--border) 70%, transparent)',
  '--chart-now': 'color-mix(in srgb, var(--text) 75%, transparent)',
} as CSSProperties

/** One set on a night's running order, whatever the source (world slots or a fixture night). */
export interface NightSlot { id: string; artist_id: string; artist: string; stage_id: string; start: string; end: string }

export const genreLabel = (g: string | undefined) => (g ? (GENRE_LABELS as Record<string, string>)[g] ?? g : '')

export const fmtNum = (n: number) => Math.round(n).toLocaleString('ro-RO')
export const fans = (n: number) => (n === 1 ? '1 fan' : `${fmtNum(n)} fani`)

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
