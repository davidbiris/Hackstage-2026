// Shared contract shapes (see Hackstage plan 3 workstreams and how they link.md). Do not change them.
export type PoiType = 'stage' | 'gate' | 'bar' | 'food' | 'toilet' | 'experience' | 'shop' | 'service' | 'outside'
export interface Poi { id: string; type: PoiType; name: string; x: number; y: number; capacity: number }
export interface WalkTime { from_poi: string; to_poi: string; minutes: number; meters: number }
export interface Artist { id: string; name: string; genre: string; popularity: number }
export interface Slot { id: string; artist_id: string; stage_id: string; start: string; end: string; lineup_version: number }
export interface CrowdPoint { poi_id: string; ts: string; count: number; inflow: number; outflow: number; kind: 'observed' | 'forecast'; lineup_version: number }
export interface Alert {
  id: string; ts: string; poi_id: string; type: string; severity: 'info' | 'warning' | 'critical'
  message: string; action: string; redirect_poi_id: string
}

// Our API (schedule/API.md).
export interface User { id: string; name: string; avatar_seed: string }
export interface FriendRequest { id: string; from_user_id: string; to_user_id: string; status: 'pending' | 'accepted' | 'declined'; created_at: string }
export interface Group { id: string; name: string; owner_id: string; member_ids: string[]; created_at: string }
/** walk_time as a matrix: minutes[i][j] from ids[i] to ids[j]; meters = minutes × 60 × walk_speed_mps. */
export interface WalkMatrix { ids: string[]; minutes: number[][]; walk_speed_mps: number }
export interface WorldData { lineup_version: number; night: number; date: string; pois: Poi[]; walk: WalkMatrix; artists: Artist[]; slots: Slot[] }
export interface CrowdPayload { ts: string | null; points: CrowdPoint[] }
export interface MapGeometry { width_m: number; height_m: number; roads: [number, number, number, number][]; areas: { kind: string; polygon?: [number, number][]; circle?: { x: number; y: number; r: number } }[] }
export interface FriendsPayload {
  friends: User[]
  incoming: (FriendRequest & { from: User })[]
  outgoing: (FriendRequest & { to: User })[]
}
export interface GroupLineup { members: { user: User; slot_ids: string[] }[] }

// Wrapped, night card and Creators (schedule/docs/wrapped_and_creators_spec.md, schedule/docs/hackstage_content_plan.md).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface WrappedCard { type: string; duration_ms: number; palette?: string | null; props: Record<string, any> }
export interface WrappedPayload { user_id: string; scope: string; locale: string; cards: WrappedCard[]; share: { summary_png: string | null } }

export type Stayed = 'full' | 'part'
export interface TonightMoment { moment_id: string; ts: string; count: number; type: string }
export interface TonightSet {
  slot_id: string; artist_id: string; artist: string; stage_id: string; stage_name: string; start: string; end: string
  inferred: boolean; confirmed: boolean | null; stayed: Stayed | null; moment: TonightMoment | null
}
export interface TonightPayload { night: number; date: string; sets: TonightSet[]; lineup: TonightSet[]; between_sets_options: { type: string; label: string }[]; answered: boolean }
export interface ConfirmBody {
  night: number
  sets: { slot_id: string; confirmed: boolean; stayed: Stayed | null }[]
  stayed_after_last_set: boolean | null
  between_sets: string | null
  unplanned_slot_ids: string[]
}
export interface UnlockedMoment { moment_id: string; slot_id: string; artist: string; ts: string; count: number; video: string | null }
export interface ConfirmResult { ok: boolean; unlocked: UnlockedMoment[] }

export interface Moment {
  id: string; night: number; ts: string; poi_id: string; slot_id: string; artist_id: string; type: string; count: number
  energy?: number; duration_s?: number; artist?: string; stage_name?: string
  /** Real clips only: where `count` came from (the set's official figure, the measured counts per artist, the forecast). */
  count_source?: 'official' | 'measured' | 'forecast'
}
export type CaptionKey = 'tiktok_ro' | 'instagram_ro' | 'instagram_en' | 'story_ro'
export type Captions = Record<CaptionKey, string>
export type ContentStatus = 'draft' | 'approved' | 'rejected'
export interface ContentItem {
  id: string; night: number; kind: string; moment_ids: string[]; video_path: string | null; thumbnail_path: string | null
  captions: Captions; status: ContentStatus; moments: Moment[]
  /** Creators API only: a crowd-analysis clip without cleared rights (internal testing). It can be approved
   *  only while the organizer's "test clips" demo switch is on, and never published. */
  rights_blocked?: boolean
}
export interface HighlightItem extends ContentItem {
  been_here: boolean; video?: string | null; caption?: string; artists?: string[]
  /** a clip without cleared rights, shown only while the organizer's "test clips" demo switch is on */
  test_only?: boolean
}
