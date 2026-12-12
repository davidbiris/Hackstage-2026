// Organizer dashboard data: Marius's Live ops API (/live/*, proxied by Vite to port 8000), our admin
// endpoints (/api/admin/*, see schedule/API.md) and the existing read-only festival endpoints.
// Types follow anomaly-detection/live/api.py and engine.py as of Dec 12.
import { api as appApi, ApiError } from '../api/client'
import type { CrowdPayload, WorldData } from '../api/types'

/** Marius's own Live ops page. It uses absolute /map/... paths, so it is embedded from his port, same host. */
export const OPS_DASHBOARD_URL = `${window.location.protocol}//${window.location.hostname}:8000/ops/`
/** David's crowd simulation page, served read only by our API under /team (see API.md). */
export const SIM_PAGE_URL = '/team/web/sim/index.html'

async function req<T>(method: string, url: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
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
const qs = (o: Record<string, string | number | undefined>) => {
  const s = Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${e(String(v))}`).join('&')
  return s ? `?${s}` : ''
}

// ---------- Live ops (/live) ----------

export type Severity = 'info' | 'warning' | 'critical'
export type AlertType = 'flow_drop' | 'rush' | 'exodus' | 'crowd_leaving' | 'overcrowding' | 'evacuation'

/** Festival clock. Times are ISO festival times ("2026-08-15T16:30"); `minute` counts from day_start. */
export interface LiveClock {
  ts: string; minute: number; running: boolean
  /** festival minutes per real second */
  speed: number
  day_start: string; day_end: string; step_minutes: number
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

export const live = {
  clock: () => req<LiveClock>('GET', '/live/clock'),
  setClock: (change: ClockChange) => req<LiveClock>('POST', '/live/clock', change),
  pois: () => req<LivePoi[]>('GET', '/live/pois'),
  state: () => req<LiveState>('GET', '/live/state'),
  alerts: (status: 'active' | 'all' = 'active') => req<LiveAlert[]>('GET', `/live/alerts${qs({ status })}`),
  /** Minute by minute, default the last 120 minutes up to now. */
  series: (poiId: string, q: { start?: string; end?: string } = {}) => req<LivePoiState[]>('GET', `/live/series/${e(poiId)}${qs(q)}`),
  crowd: (q: { poi_id?: string; start?: string; end?: string; step?: number } = {}) => req<LiveCrowdPoint[]>('GET', `/live/crowd${qs(q)}`),
  scenarios: () => req<LiveScenario[]>('GET', '/live/scenarios'),
  addScenario: (s: NewScenario) => req<LiveScenario>('POST', '/live/scenarios', s),
  removeScenario: (id: string) => req<{ removed: string }>('DELETE', `/live/scenarios/${e(id)}`),
  /** Start the day again: "demo" with the scripted incidents, "none" for a normal day. */
  reset: (script: 'demo' | 'none' = 'demo', seed?: number) => req<{ clock: LiveClock; scenarios: number }>('POST', '/live/reset', { script, ...(seed !== undefined ? { seed } : {}) }),
}

// ---------- our admin API (/api/admin) ----------

export type PersonaLabel = 'front_row_fan' | 'partymaker' | 'chill_mode' | 'gasca_leader' | 'explorer' | 'headliner_hunter'

export interface AdminStats {
  users: number; groups: number; friendships: number; favorites_total: number
  top_artists: { artist_id: string; name: string; count: number }[]
  confirmations: { night: number; inferred_users: number; confirmed_users: number; rate: number }[]
  personas: Record<PersonaLabel, number>
  minors: number
  wrapped: { opened: number; shared: number }
  content: { draft: number; approved: number; published: number }
}

export interface ClashPair {
  slot_a: string; slot_b: string; artist_a: string; artist_b: string; stage_a: string; stage_b: string
  kind: 'overlap' | 'too_far'; fans: number
}
export interface Clashes { night: number; fans_with_clash: number; pairs: ClashPair[] }

export interface ClipSource {
  set_dir: string | null; night: number | null; poi_id: string | null; slot_id: string | null; artist: string | null
  connected: boolean; clips: number; blocked: number
}

export interface DemoSettings { wrapped_released: boolean }
export interface DemoReset { ok: true; cleared: { attendance: number; attendance_nights: number; content_overrides: number; wrapped_events: number } }

export type AggregateRow = { artist_id: string; count: number }
export type PairRow = { artist_a: string; artist_b: string; count: number }

export const admin = {
  stats: () => req<AdminStats>('GET', '/api/admin/stats'),
  clashes: (night?: number) => req<Clashes>('GET', `/api/admin/clashes${qs({ night })}`),
  sources: () => req<ClipSource[]>('GET', '/api/admin/sources'),
  demo: () => req<DemoSettings>('GET', '/api/admin/demo'),
  setDemo: (s: DemoSettings) => req<DemoSettings>('POST', '/api/admin/demo', s),
  resetDemo: () => req<DemoReset>('POST', '/api/admin/demo/reset'),

  // Existing read-only endpoints the dashboard also uses.
  world: (): Promise<WorldData> => appApi.world(),
  festival: () => req<FestivalInfo>('GET', '/api/festival'),
  crowd: (q: { ts?: string; poi?: string[] }): Promise<CrowdPayload> => appApi.crowd(q),
  favoritesAggregate: () => req<AggregateRow[]>('GET', '/api/favorites/aggregate'),
  favoritesPairs: () => req<PairRow[]>('GET', '/api/favorites/pairs'),
}

/** GET /api/festival: festival.json with stage names and nights flagged `available`. */
export interface FestivalInfo {
  name: string; hashtag: string; demo_night: number
  nights: { night: number; date: string; source: string; lineup: string; available: boolean }[]
  stages: { id: string; name: string }[]
  sources: Record<string, string>
  theme: Record<string, unknown>
}

// ---------- lineup, forecast totals and recap (/api/admin, see API.md) ----------

/** One slot of a festival night, with stage name and genre already resolved. */
export interface AdminLineupSlot {
  id: string; artist_id: string; artist: string
  stage_id: string; stage_name: string
  /** ISO festival times */
  start: string; end: string
  genre: string; genre_label: string
}
/** GET /api/admin/lineup?night=N. `source` "fixture" for our nights 1–2, "david" for David's night. */
export interface AdminLineup { night: number; date: string; source: 'fixture' | 'david'; slots: AdminLineupSlot[] }

/** GET /api/admin/forecast/totals: whole-site forecast, people on site and people walking between places. */
export interface ForecastTotals { bin_minutes: number; points: { ts: string; on_site: number; walking: number }[] }

export interface RecapMoment {
  moment_id: string; night: number; ts: string; artist: string; stage_name: string; count: number; type: string
}
export interface RecapNight {
  night: number; date: string; moments: number
  peak: { ts: string; poi_id: string; stage_name: string; count: number } | null
}
/** GET /api/admin/recap: the festival "în cifre", computed once on the server from the Creators moments. */
export interface Recap {
  festival_name: string
  nights: RecapNight[]
  total_moments: number
  biggest_moment: RecapMoment | null
  /** top 5 by count */
  top_moments: RecapMoment[]
  /** top 10, max moment count per artist */
  top_artists_by_crowd: { artist_id: string; artist: string; peak_count: number; night: number }[]
  peak_night: number | null
  /** short Romanian recap post, deterministic template */
  post_ro: string
}

export const adminLineup = (night: number) => req<AdminLineup>('GET', `/api/admin/lineup${qs({ night })}`)
export const forecastTotals = () => req<ForecastTotals>('GET', '/api/admin/forecast/totals')
export const recap = () => req<Recap>('GET', '/api/admin/recap')
