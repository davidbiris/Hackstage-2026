// Marius's Live ops API (/live, proxied by Vite to port 8000), shared by the attendee app and the admin.
// Types follow anomaly-detection/live/api.py, engine.py and zones_api.py as of Dec 12 (evening: one shared
// festival day, times as "HH:MM"; the older ISO times still parse). When /live is unreachable every
// caller falls back: the clock stands at the first set, crowd comes from David's forecast, and there are no alerts.
import { ApiError } from '../api/client'

/** Where the Live ops API is mounted. Point it at a dead path to try the offline fallback. */
export const LIVE_BASE = '/live'

/** JSON request; errors become ApiError with our message, the server's { error } or FastAPI's { detail }. */
export async function request<T>(method: string, url: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'Nu mă pot conecta la server.')
  }
  if (!res.ok) {
    let msg = 'Ceva nu a mers. Încearcă din nou.'
    try {
      const j = await res.json()
      // Our server sends { error }, FastAPI sends { detail }.
      if (typeof j?.error === 'string') msg = j.error
      else if (typeof j?.detail === 'string') msg = j.detail
    } catch { /* keep default */ }
    throw new ApiError(res.status, msg)
  }
  return res.json() as Promise<T>
}
const e = encodeURIComponent
export const qs = (o: Record<string, string | number | undefined>) => {
  const s = Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${e(String(v))}`).join('&')
  return s ? `?${s}` : ''
}

export type Severity = 'info' | 'warning' | 'critical'
export type AlertType = 'flow_drop' | 'rush' | 'exodus' | 'crowd_leaving' | 'overcrowding' | 'evacuation'

/** Festival clock. Times are festival "HH:MM" (older servers: ISO, "2026-08-15T16:30"); `minute` counts
 *  from day_start. `day_end` is where the day stops: the last minute that can be jumped to is the one before. */
export interface LiveClock {
  ts: string; minute: number; running: boolean
  /** festival minutes per real second */
  speed: number
  day_start: string; day_end: string; step_minutes: number
  /** our festival night and its date, and the length of the day (newer servers) */
  night?: number; date?: string; day_minutes?: number
}
/** POST /live/clock body: any subset. `time` jumps ("HH:MM" or ISO). */
export interface ClockChange { running?: boolean; time?: string; speed?: number }

/** A monitored place, in the shared `poi` shape plus the map category. */
export interface LivePoi { id: string; type: string; name: string; x: number; y: number; capacity: number; category: string }

/** One place at one minute. Stages carry leave rates; other places carry the learned normal and the queue. */
export interface LivePoiState {
  poi_id: string; type: string; ts: string
  count: number; inflow: number; outflow: number
  severity: Severity | null
  /** 0 none, 1 info, 2 warning, 3 critical */
  level: number
  /** "camera" when the numbers come from counted camera crossings, else "simulated" */
  source?: string
  leave_rate?: number; expected_leave_rate?: number | null
  expected_in?: number; expected_out?: number; sigma_out?: number
  queue?: number; queue_wait_min?: number
}

export interface LiveAlert {
  id: string; ts: string; poi_id: string; type: AlertType | string
  level: number; severity: Severity; status: 'active' | 'resolved'
  minute: number; peak_severity: Severity; updated_ts: string; ended_ts: string | null
  message: string; action: string; peak_message: string; peak_action: string
  redirect_poi_id: string | null; redirect_walk_min?: number | null
  /** queue wait in minutes at the place and at the place guests are sent to (newer servers) */
  queue_wait_min?: number | null; redirect_queue_wait_min?: number | null
  signal?: string; observed?: number; baseline?: number; deviation_pct?: number; queue?: number
}

export interface LiveState { clock: LiveClock; ts: string; minute: number; pois: LivePoiState[]; alerts: LiveAlert[] }

/** `crowd_point` rows from the live counts (kind "observed"). */
export interface LiveCrowdPoint { poi_id: string; ts: string; count: number; inflow: number; outflow: number; kind: 'observed'; lineup_version: number | null }

export interface LiveScenario {
  id: string; kind: string; poi_id: string
  /** minutes from day_start */
  start: number; end: number
  params: Record<string, unknown>
  start_ts: string; end_ts: string
}
/** kind: clog, slow_service, outage, surge, exodus (toilet, bar, food, experience, gate); surge, show_stopped, exodus (stage). */
export interface NewScenario { kind: string; poi_id: string; start?: string; duration?: number; params?: Record<string, unknown> }

const L = (path: string) => `${LIVE_BASE}${path}`

export const live = {
  clock: () => request<LiveClock>('GET', L('/clock')),
  setClock: (change: ClockChange) => request<LiveClock>('POST', L('/clock'), change),
  pois: () => request<LivePoi[]>('GET', L('/pois')),
  state: () => request<LiveState>('GET', L('/state')),
  alerts: (status: 'active' | 'all' = 'active') => request<LiveAlert[]>('GET', L(`/alerts${qs({ status })}`)),
  /** Minute by minute, default the last 120 minutes up to now. */
  series: (poiId: string, q: { start?: string; end?: string } = {}) => request<LivePoiState[]>('GET', L(`/series/${e(poiId)}${qs(q)}`)),
  crowd: (q: { poi_id?: string; start?: string; end?: string; step?: number } = {}) => request<LiveCrowdPoint[]>('GET', L(`/crowd${qs(q)}`)),
  scenarios: () => request<LiveScenario[]>('GET', L('/scenarios')),
  addScenario: (s: NewScenario) => request<LiveScenario>('POST', L('/scenarios'), s),
  removeScenario: (id: string) => request<{ removed: string }>('DELETE', L(`/scenarios/${e(id)}`)),
  /** Start the day again: "demo" with the scripted incidents, "none" for a normal day. */
  reset: (script: 'demo' | 'none' = 'demo', seed?: number) => request<{ clock: LiveClock; scenarios: number }>('POST', L('/reset'), { script, ...(seed !== undefined ? { seed } : {}) }),
}
