import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api, errMsg, setApiUser, setUnauthorizedHandler, USER_KEY } from '../api/client'
import { useEvents, type EventData } from '../api/events'
import { getQueryData, invalidate, setQueryData, useQuery, type Query } from '../api/query'
import type { FriendsPayload, Group, User } from '../api/types'
import { buildWorld, type World } from '../lib/world'
import Onboarding from '../screens/Onboarding'
import { StateBox } from '../components/ui'

export interface Toast { id: number; text: string; tone: 'info' | 'error' }

interface Ctx {
  userId: string
  me: User | undefined
  switchProfile: () => void
  world: World
  favs: Set<string>
  favsReady: boolean
  toggleFav: (slotId: string) => void
  friendsQ: Query<FriendsPayload>
  groupsQ: Query<Group[]>
  groups: Group[]
  groupsOf: (friendId: string) => Group[]
  known: Record<string, User>
  sendRequest: (userId: string) => Promise<boolean>
  acceptRequest: (id: string) => Promise<boolean>
  declineRequest: (id: string) => Promise<boolean>
  cancelRequest: (id: string) => Promise<boolean>
  removeFriend: (userId: string) => Promise<boolean>
  createGroup: (name: string, members: string[]) => Promise<Group | null>
  renameGroup: (gid: string, name: string) => Promise<boolean>
  deleteGroup: (gid: string) => Promise<boolean>
  addMember: (gid: string, uid: string) => Promise<boolean>
  removeMember: (gid: string, uid: string) => Promise<boolean>
  toasts: Toast[]
  toast: (text: string, tone?: Toast['tone']) => void
  nudgeOpen: boolean
  setNudgeOpen: (v: boolean) => void
}
const C = createContext<Ctx>(null!)
export const useApp = () => useContext(C)
export const useWorld = () => useContext(C).world
export const firstName = (n: string) => n.split(' ')[0]

export function AppProvider({ children }: { children: ReactNode }) {
  // ?user= only sets the id for embeds, and is not persisted.
  const [embedUser] = useState(() => (window.location.pathname.startsWith('/embed') ? new URLSearchParams(window.location.search).get('user') : null))
  const [stored, setStored] = useState(() => localStorage.getItem(USER_KEY))
  // The organizer pages are not an attendee's: with no profile picked on this device they run as the first
  // user there is (not saved), instead of asking the organizer to pick an attendee.
  const { pathname } = useLocation()
  const organizer = /^\/(embed\/)?(admin|ops)(\/|$)/.test(pathname)
  const [fallback, setFallback] = useState<string | null | undefined>(undefined)
  const needFallback = organizer && !embedUser && !stored
  useEffect(() => {
    if (!needFallback || fallback !== undefined) return
    let alive = true
    api.users().then((u) => { if (alive) setFallback(u[0]?.id ?? null) }, () => { if (alive) setFallback(null) })
    return () => { alive = false }
  }, [needFallback, fallback])
  const userId = embedUser ?? stored ?? (needFallback ? fallback ?? null : null)
  setApiUser(userId)
  useEffect(() => {
    setUnauthorizedHandler(embedUser ? null : () => { localStorage.removeItem(USER_KEY); setStored(null) })
    return () => setUnauthorizedHandler(null)
  }, [embedUser])
  if (!userId && needFallback && fallback === undefined) return <div className="p-8 text-[14px]" style={{ color: 'var(--text-2)' }}>Se încarcă</div>
  if (!userId) {
    return (
      <div className="phone">
        <Onboarding onPick={(id) => { localStorage.setItem(USER_KEY, id); setStored(id) }} />
      </div>
    )
  }
  return <Session key={userId} userId={userId} onLogout={() => { localStorage.removeItem(USER_KEY); setStored(null) }}>{children}</Session>
}

function Session({ userId, onLogout, children }: { userId: string; onLogout: () => void; children: ReactNode }) {
  const worldQ = useQuery('world', api.world)
  const meQ = useQuery(`me:${userId}`, () => api.user(userId))
  const favKey = `fav:${userId}`, frKey = `fr:${userId}`, grKey = `gr:${userId}`
  const favQ = useQuery(favKey, api.myFavs)
  const friendsQ = useQuery(frKey, api.friends)
  const groupsQ = useQuery(grKey, api.groups)
  const [nudgeOpen, setNudgeOpen] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  const seq = useRef(0)

  const toast = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = ++seq.current
    setToasts((t) => [...t.slice(-2), { id, text, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500)
  }, [])

  useEvents(userId, async (type: string, d: EventData) => {
    switch (type) {
      case 'friend_request': {
        const f = await api.friends().catch(() => null)
        if (!f) { invalidate(frKey); break }
        setQueryData(frKey, f)
        const r = f.incoming.find((x) => x.id === d.request_id)
        if (r) toast(`${firstName(r.from.name)} ți-a trimis o cerere de prietenie`)
        break
      }
      case 'friend_request_updated': {
        const mine = getQueryData<FriendsPayload>(frKey)?.outgoing.find((r) => r.id === d.request_id)
        invalidate(frKey); invalidate(`ff:${userId}`); invalidate('glineup:')
        if (d.status === 'accepted' && mine) toast(`${firstName(mine.to.name)} a acceptat cererea`)
        break
      }
      case 'friend_removed': invalidate(frKey); invalidate(`ff:${userId}`); invalidate(grKey); invalidate('glineup:'); break
      case 'group_updated': {
        const prev = getQueryData<Group[]>(grKey)
        const gs = await api.groups().catch(() => null)
        if (!gs) { invalidate(grKey); break }
        setQueryData(grKey, gs)
        invalidate('glineup:')
        const g = gs.find((x) => x.id === d.group_id)
        if (g && prev && !prev.some((x) => x.id === g.id) && g.owner_id !== userId) toast(`Ai fost adăugat în grupul „${g.name}”`)
        break
      }
      case 'group_deleted': invalidate(grKey); invalidate('glineup:'); break
      case 'favorites_updated':
        if (d.user_id === userId) invalidate(favKey)
        else invalidate(`ff:${userId}`)
        invalidate('glineup:')
        break
      case 'lineup_changed': invalidate('world'); invalidate('map'); invalidate('admin:'); break
      case 'wrapped_updated': invalidate(`wrapped:${userId}`); invalidate(`tonight:${userId}`); invalidate('admin:'); break
      case 'content_updated': invalidate('creators:'); invalidate(`highlights:${userId}`); invalidate(`wrapped:${userId}`); invalidate('admin:'); break
      // Organizer demo switch (e.g. Wrapped released or held back): Home shows or hides the Wrapped card.
      case 'demo_updated': invalidate('demo'); invalidate(`wrapped:${userId}`); invalidate('admin:'); break
    }
  }, () => invalidate(''))

  const world = useMemo(() => (worldQ.data ? buildWorld(worldQ.data) : null), [worldQ.data])
  const favs = useMemo(() => new Set(favQ.data?.slot_ids ?? []), [favQ.data])
  const groups = useMemo(() => groupsQ.data ?? [], [groupsQ.data])
  const fr = friendsQ.data
  const known = useMemo(() => {
    const m: Record<string, User> = {}
    if (meQ.data) m[userId] = meQ.data
    for (const u of fr?.friends ?? []) m[u.id] = u
    for (const r of fr?.incoming ?? []) m[r.from.id] = r.from
    for (const r of fr?.outgoing ?? []) m[r.to.id] = r.to
    return m
  }, [meQ.data, fr, userId])

  const guard = useCallback(async <T,>(p: Promise<T>): Promise<T | null> => {
    try { return await p } catch (e) { toast(errMsg(e), 'error'); return null }
  }, [toast])
  const after = (...prefixes: string[]) => prefixes.forEach(invalidate)

  const toggleFav = useCallback((slotId: string) => {
    const cur = getQueryData<{ slot_ids: string[] }>(favKey)?.slot_ids ?? []
    const on = cur.includes(slotId)
    setQueryData(favKey, { slot_ids: on ? cur.filter((x) => x !== slotId) : [...cur, slotId] })
    ;(on ? api.removeFav(slotId) : api.addFav(slotId))
      .then((r) => setQueryData(favKey, r))
      .catch((e) => { invalidate(favKey); toast(errMsg(e), 'error') })
  }, [favKey, toast])

  const ok = useCallback(async (p: Promise<unknown>, ...prefixes: string[]) => {
    const r = await guard(p)
    if (r !== null) prefixes.forEach(invalidate)
    return r !== null
  }, [guard])

  const value = useMemo<Ctx | null>(() => world && {
    userId, me: meQ.data, switchProfile: onLogout, world, favs, favsReady: !!favQ.data, toggleFav, friendsQ, groupsQ, groups, known,
    groupsOf: (fid) => groups.filter((g) => g.member_ids.includes(fid)),
    sendRequest: (id) => ok(api.sendRequest(id), frKey),
    acceptRequest: (id) => ok(api.acceptRequest(id), frKey, `ff:${userId}`),
    declineRequest: (id) => ok(api.declineRequest(id), frKey),
    cancelRequest: (id) => ok(api.cancelRequest(id), frKey),
    removeFriend: (id) => ok(api.removeFriend(id), frKey, `ff:${userId}`, grKey, 'glineup:'),
    createGroup: async (name, members) => {
      const g = await guard(api.createGroup(name.trim() || 'Grup nou', members))
      if (g) after(grKey)
      return g
    },
    renameGroup: (gid, name) => ok(api.renameGroup(gid, name), grKey),
    deleteGroup: (gid) => ok(api.deleteGroup(gid), grKey, 'glineup:'),
    addMember: (gid, uid) => ok(api.addMember(gid, uid), grKey, 'glineup:'),
    removeMember: (gid, uid) => ok(api.removeMember(gid, uid), grKey, 'glineup:'),
    toasts, toast, nudgeOpen, setNudgeOpen,
  }, [world, userId, meQ.data, favs, favQ.data, toggleFav, friendsQ, groupsQ, groups, known, toasts, toast, nudgeOpen, ok, guard]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!value) {
    return (
      <div className="phone">
        <div className="scroll" style={{ padding: '120px var(--page-x) 24px' }}>
          <StateBox loading={worldQ.loading} error={worldQ.error} onRetry={worldQ.refetch} loadingText="Se încarcă festivalul…" />
          {worldQ.error && <button onClick={onLogout} className="w-full mt-3 py-2 text-[15px]" style={{ color: 'var(--text-2)' }}>Schimbă profilul</button>}
        </div>
      </div>
    )
  }
  return <C.Provider value={value}>{children}</C.Provider>
}

/** Users by id: known ones from friends/requests/me, the rest fetched once. */
export function useUsers(ids: string[]): Record<string, User> {
  const { known } = useApp()
  const missing = ids.filter((id) => !known[id]).sort()
  const q = useQuery(missing.length ? `usr:${missing.join(',')}` : null, async () => {
    const list = await Promise.all(missing.map((id) => api.user(id).catch(() => null)))
    return Object.fromEntries(list.filter((u): u is User => !!u).map((u) => [u.id, u]))
  })
  return { ...known, ...(q.data ?? {}) }
}

/** Favorite slot ids of every friend. */
export function useFriendFavs() {
  const { userId, friendsQ } = useApp()
  const ids = (friendsQ.data?.friends ?? []).map((f) => f.id).sort()
  const q = useQuery(ids.length ? `ff:${userId}:${ids.join(',')}` : null, async () =>
    Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await api.userFavs(id).then((r) => r.slot_ids).catch(() => [] as string[])]))) as Record<string, string[]>)
  return { byId: q.data ?? ({} as Record<string, string[]>), loading: q.loading }
}

/** Navigation that keeps the embed prefix and ?user= param. */
export function useGo() {
  const nav = useNavigate()
  const { pathname } = useLocation()
  const { userId } = useApp()
  const embed = pathname.startsWith('/embed')
  return (screen: string, query = '') => nav(embed ? `/embed/${screen}?user=${userId}${query ? '&' + query : ''}` : `/${screen}${query ? '?' + query : ''}`)
}

/** Back button of a full-screen page: the screen the person came from, or Home when the page was opened
 *  directly (the router gives the first location of a visit the key "default", so there is nothing to go back to). */
export function useBack() {
  const nav = useNavigate()
  const { key } = useLocation()
  const go = useGo()
  return () => (key === 'default' ? go('home') : nav(-1))
}

export function useEmbed() {
  return useLocation().pathname.startsWith('/embed')
}
