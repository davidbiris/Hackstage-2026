// Field names follow the shared contract (see "Shared contract" in the plan).
export type PoiType = 'stage' | 'gate' | 'bar' | 'food' | 'toilet'

export interface Poi { id: string; type: PoiType; name: string; x: number; y: number; capacity: number }
export interface WalkTime { from_poi: string; to_poi: string; minutes: number; meters: number }
export interface Artist { id: string; name: string; genre: string; popularity: number }
export interface Slot { id: string; artist_id: string; stage_id: string; start: string; end: string; lineup_version: number }
export interface CrowdPoint { poi_id: string; ts: string; density: number; wait_min: number }
export interface Alert {
  id: string; type: 'queue'; poi_id: string; alt_poi_id: string
  queue_min: number; alt_queue_min: number; ts: string
}
export interface Favorite { user_id: string; artist_id: string }
export interface Friendship { user_id: string; friend_id: string }
export interface User { id: string; name: string; email: string; initial: string }
export interface LineupChange { slot_id: string; text: string }

export type TimelineEntry =
  | { kind: 'show'; slot_id: string; crowd: number }
  | { kind: 'clash'; slot_ids: [string, string]; split_at: string }
  | { kind: 'break'; break_type: 'meal' | 'bar'; poi_id: string; alt_poi_id?: string; start: string; end: string; queue_min: number; alt_queue_min?: number }
  | { kind: 'hint'; text: string; leave_at: string; at: string }

export type Level = 'calm' | 'mid' | 'busy'
