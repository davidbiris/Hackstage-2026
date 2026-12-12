// Shared contract shapes (see docs/Hackstage_plan_3_workstreams_and_how_they_link.md). Do not change them.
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
