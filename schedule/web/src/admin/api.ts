// Organizer dashboard data: Marius's Live ops API (/live/*, proxied by Vite to port 8000), our admin
// endpoints (/api/admin/*, see schedule/API.md) and the existing read-only festival endpoints.
// Types follow anomaly-detection/live/api.py and engine.py as of Dec 12.
import { api as appApi } from '../api/client'
import type { CrowdPayload, WorldData } from '../api/types'
import { request as req, qs } from '../lib/live'

// Live ops (/live): the client and types live in lib/live.ts, shared with the attendee app.
export { live, LIVE_BASE } from '../lib/live'
export type {
  AlertType, ClockChange, LiveAlert, LiveClock, LiveCrowdPoint, LivePoi, LivePoiState, LiveScenario, LiveState, NewScenario, Severity,
} from '../lib/live'

/** Marius's own Live ops page. It uses absolute /map/... paths, so it is embedded from his port, same host. */
export const OPS_DASHBOARD_URL = `${window.location.protocol}//${window.location.hostname}:8000/ops/`
/** David's crowd simulation page, served read only by our API under /team (see API.md). */
export const SIM_PAGE_URL = '/team/web/sim/index.html'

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
  /** clips whose crowd number comes from the measured counts per artist (the rest: official figure or forecast) */
  measured: number
}

/** `test_clips`: clips without cleared rights may be approved and shown in the attendee app (demo only, never published). */
export interface DemoSettings { wrapped_released: boolean; test_clips: boolean }
export interface DemoReset { ok: true; cleared: { attendance: number; attendance_nights: number; content_overrides: number; wrapped_events: number } }

export type AggregateRow = { artist_id: string; count: number }
export type PairRow = { artist_a: string; artist_b: string; count: number }

export const admin = {
  stats: () => req<AdminStats>('GET', '/api/admin/stats'),
  clashes: (night?: number) => req<Clashes>('GET', `/api/admin/clashes${qs({ night })}`),
  sources: () => req<ClipSource[]>('GET', '/api/admin/sources'),
  demo: () => req<DemoSettings>('GET', '/api/admin/demo'),
  setDemo: (s: Partial<DemoSettings>) => req<DemoSettings>('POST', '/api/admin/demo', s),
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

/** GET /api/admin/attendance: the demo night's attendance, aggregated. `day`, `stages`, `sets` and `places`
 *  come from David's forecast of the simulated day; `camera` is Marius's camera-counted main stage, on his own
 *  (bigger) day, so its numbers are not comparable with the rest. */
export interface AttendanceWrap {
  night: number; date: string | null; festival_name: string
  day: { people_through_gates: number | null; peak_on_site: { ts: string; count: number } | null; bin_minutes: number }
  stages: { stage_id: string; stage_name: string; capacity: number; peak: number | null; peak_ts: string | null; artist: string | null; fill: number | null }[]
  /** every set with people at its stage, biggest audience first */
  sets: { slot_id: string; artist: string; stage_id: string; stage_name: string; start: string; end: string; peak: number; peak_ts: string; average: number }[]
  /** people arriving at each kind of place, summed over the day */
  places: { type: string; label: string; places: number; visits: number; busiest: { poi_id: string; name: string; visits: number } | null }[]
  camera: { attendees: number | null; counting_since: string | null; sets: { artist: string; start: string; end: string; people: number; average: number | null }[] } | null
  /** short Romanian post from the forecast day, fixed template */
  post_ro: string
}
export const attendanceWrap = () => req<AttendanceWrap>('GET', '/api/admin/attendance')
