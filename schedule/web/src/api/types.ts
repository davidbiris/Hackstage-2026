import type { Artist, Poi, Slot, WalkTime } from '../mock/types'

export type { Artist, Poi, Slot, WalkTime }
export interface User { id: string; name: string; avatar_seed: string }
export interface FriendRequest { id: string; from_user_id: string; to_user_id: string; status: 'pending' | 'accepted' | 'declined'; created_at: string }
export interface Group { id: string; name: string; owner_id: string; member_ids: string[]; created_at: string }
export interface WorldData { lineup_version: number; pois: Poi[]; walk_times: WalkTime[]; artists: Artist[]; slots: Slot[] }
export interface FriendsPayload {
  friends: User[]
  incoming: (FriendRequest & { from: User })[]
  outgoing: (FriendRequest & { to: User })[]
}
export interface GroupLineup { members: { user: User; slot_ids: string[] }[] }
