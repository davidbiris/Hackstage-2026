import type { CrowdPayload, FriendRequest, FriendsPayload, Group, GroupLineup, MapGeometry, User, WorldData } from './types'

export const USER_KEY = 'ps_user_id'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Ceva nu a mers. Încearcă din nou.')

let apiUser: string | null = null
let onUnauthorized: (() => void) | null = null
export const setApiUser = (id: string | null) => { apiUser = id }
export const setUnauthorizedHandler = (f: (() => void) | null) => { onUnauthorized = f }

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(apiUser ? { 'X-User-Id': apiUser } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'Nu mă pot conecta la server.')
  }
  if (!res.ok) {
    let msg = 'Ceva nu a mers. Încearcă din nou.'
    try { const j = await res.json(); if (j?.error) msg = j.error } catch { /* keep default */ }
    if (res.status === 401) onUnauthorized?.()
    throw new ApiError(res.status, msg)
  }
  return res.json() as Promise<T>
}

const e = encodeURIComponent
export const api = {
  world: () => call<WorldData>('GET', '/world'),
  map: () => call<MapGeometry>('GET', '/map'),
  crowd: (q: { ts?: string; poi?: string[] }) =>
    call<CrowdPayload>('GET', `/crowd?${[q.ts ? `ts=${e(q.ts)}` : '', q.poi?.length ? `poi=${q.poi.map(e).join(',')}` : ''].filter(Boolean).join('&')}`),
  users: (q = '') => call<User[]>('GET', `/users?q=${e(q)}`),
  createUser: (name: string) => call<User>('POST', '/users', { name }),
  user: (id: string) => call<User>('GET', `/users/${e(id)}`),

  friends: () => call<FriendsPayload>('GET', '/me/friends'),
  sendRequest: (to_user_id: string) => call<FriendRequest>('POST', '/me/friend-requests', { to_user_id }),
  acceptRequest: (id: string) => call<{ ok: boolean }>('POST', `/me/friend-requests/${e(id)}/accept`),
  declineRequest: (id: string) => call<{ ok: boolean }>('POST', `/me/friend-requests/${e(id)}/decline`),
  cancelRequest: (id: string) => call<{ ok: boolean }>('DELETE', `/me/friend-requests/${e(id)}`),
  removeFriend: (userId: string) => call<{ ok: boolean }>('DELETE', `/me/friends/${e(userId)}`),

  myFavs: () => call<{ slot_ids: string[] }>('GET', '/me/favorites'),
  addFav: (slotId: string) => call<{ slot_ids: string[] }>('PUT', `/me/favorites/${e(slotId)}`),
  removeFav: (slotId: string) => call<{ slot_ids: string[] }>('DELETE', `/me/favorites/${e(slotId)}`),
  userFavs: (id: string) => call<{ slot_ids: string[] }>('GET', `/users/${e(id)}/favorites`),

  groups: () => call<Group[]>('GET', '/me/groups'),
  createGroup: (name: string, member_ids: string[]) => call<Group>('POST', '/me/groups', { name, member_ids }),
  renameGroup: (id: string, name: string) => call<Group>('PATCH', `/me/groups/${e(id)}`, { name }),
  deleteGroup: (id: string) => call<{ ok: boolean }>('DELETE', `/me/groups/${e(id)}`),
  addMember: (id: string, user_id: string) => call<Group>('POST', `/me/groups/${e(id)}/members`, { user_id }),
  removeMember: (id: string, userId: string) => call<Group>('DELETE', `/me/groups/${e(id)}/members/${e(userId)}`),
  groupLineup: (id: string) => call<GroupLineup>('GET', `/me/groups/${e(id)}/lineup`),
}
