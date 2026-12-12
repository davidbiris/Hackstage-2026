import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { compress } from 'hono/compress'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import type { DataSource } from './data/source.ts'
import type { Hub } from './events.ts'
import { ContentData } from './content/data.ts'
import { registerContentRoutes } from './content/routes.ts'
import { registerAdminRoutes } from './admin.ts'

type User = { id: string; name: string; avatar_seed: string }
type FriendRequest = { id: string; from_user_id: string; to_user_id: string; status: 'pending' | 'accepted' | 'declined'; created_at: string }
type Group = { id: string; name: string; owner_id: string; member_ids: string[]; created_at: string }

class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
const fail = (status: number, msg: string): never => { throw new ApiError(status, msg) }

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const newId = (p: string) => `${p}_${randomUUID().replace(/-/g, '').slice(0, 12)}`

/** opts.rootDir: repo root (default: resolved from this file); opts.fixturesDir: test fixtures (default: FIXTURES_DIR, else none). */
export function createApp(db: DatabaseSync, ds: DataSource, hub: Hub, opts: { rootDir?: string; fixturesDir?: string | null } = {}) {
  const app = new Hono()
  app.use('*', cors({ origin: '*', allowHeaders: ['Content-Type', 'X-User-Id'], allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] }))
  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: err.message }, err.status as 400)
    console.error(err)
    return c.json({ error: 'Eroare internă a serverului' }, 500)
  })
  app.notFound((c) => c.json({ error: 'Nu am găsit resursa' }, 404))

  // ---------- helpers ----------
  const q = <T>(sql: string, ...p: (string | number)[]) => db.prepare(sql).all(...p) as T[]
  const q1 = <T>(sql: string, ...p: (string | number)[]) => db.prepare(sql).get(...p) as T | undefined
  const run = (sql: string, ...p: (string | number)[]) => { db.prepare(sql).run(...p) }

  const getUser = (id: string) => q1<User>('SELECT id, name, avatar_seed FROM users WHERE id = ?', id)
  const userOr404 = (id: string) => getUser(id) ?? fail(404, 'Utilizatorul nu există')
  const caller = (c: Context): User => {
    const id = c.req.header('X-User-Id')
    return (id && getUser(id)) || fail(401, 'Neautentificat: profil necunoscut')
  }
  const body = async (c: Context): Promise<Record<string, unknown>> => {
    try {
      const b = await c.req.json()
      return b && typeof b === 'object' ? b : {}
    } catch { return fail(400, 'Corp JSON invalid') }
  }
  const str = (v: unknown, what: string, max = 80) => {
    const s = typeof v === 'string' ? v.trim() : ''
    if (!s) fail(400, `${what} este obligatoriu`)
    return s.slice(0, max)
  }
  const areFriends = (a: string, b: string) => !!q1('SELECT 1 FROM friendships WHERE user_id = ? AND friend_id = ?', a, b)
  const friendIds = (id: string) => q<{ friend_id: string }>('SELECT friend_id FROM friendships WHERE user_id = ?', id).map((r) => r.friend_id)
  const getReq = (id: string) => q1<FriendRequest>('SELECT * FROM friend_requests WHERE id = ?', id)

  const memberIds = (gid: string) => q<{ user_id: string }>('SELECT user_id FROM group_members WHERE group_id = ? ORDER BY seq', gid).map((r) => r.user_id)
  const getGroup = (gid: string): Group | undefined => {
    const g = q1<Omit<Group, 'member_ids'>>('SELECT * FROM groups WHERE id = ?', gid)
    return g && { ...g, member_ids: memberIds(gid) }
  }
  const groupFor = (u: User, gid: string): Group => {
    const g = getGroup(gid) ?? fail(404, 'Grupul nu există')
    if (!g.member_ids.includes(u.id)) fail(403, 'Nu faci parte din acest grup')
    return g
  }
  const nextSeq = (gid: string) => (q1<{ m: number | null }>('SELECT MAX(seq) AS m FROM group_members WHERE group_id = ?', gid)?.m ?? -1) + 1
  const favs = (uid: string) => q<{ slot_id: string }>('SELECT slot_id FROM favorites WHERE user_id = ? ORDER BY slot_id', uid).map((r) => r.slot_id)

  const makeFriends = (a: string, b: string) => {
    run('INSERT OR IGNORE INTO friendships (user_id, friend_id) VALUES (?,?)', a, b)
    run('INSERT OR IGNORE INTO friendships (user_id, friend_id) VALUES (?,?)', b, a)
  }
  const acceptRequest = (r: FriendRequest) => {
    run("UPDATE friend_requests SET status = 'accepted' WHERE id = ?", r.id)
    makeFriends(r.from_user_id, r.to_user_id)
    hub.emit([r.from_user_id, r.to_user_id], 'friend_request_updated', { request_id: r.id, status: 'accepted' })
  }

  // ---------- world (read-only, from DataSource) ----------
  // Big read-only payloads are gzipped (never the SSE stream).
  for (const p of ['/api/world', '/api/map', '/api/crowd']) app.use(p, compress())
  app.get('/api/world', (c) => c.json(ds.getWorld()))
  app.get('/api/festival', (c) => c.json(ds.getFestival()))
  app.get('/api/map', (c) => c.json(ds.getMap()))
  app.get('/api/crowd', (c) => {
    const tsQ = c.req.query('ts')
    const poiQ = c.req.query('poi')
    let ts: string | undefined
    if (tsQ !== undefined) {
      const m = /^(\d{1,2}):(\d{2})$/.exec(tsQ)
      if (!m || +m[1] > 23 || +m[2] > 59) fail(400, 'Parametrul ts trebuie să fie HH:MM')
      const min = +m![1] * 60 + +m![2]
      const bin = min - (min % 5)
      ts = `${String(Math.floor(bin / 60)).padStart(2, '0')}:${String(bin % 60).padStart(2, '0')}`
    }
    const pois = poiQ ? new Set(poiQ.split(',').map((x) => x.trim()).filter(Boolean)) : null
    if (!ts && !pois) fail(400, 'Cere ts=HH:MM sau poi=id1,id2')
    const points = ds.getCrowd().filter((p) => (!ts || p.ts === ts) && (!pois || pois.has(p.poi_id)))
    return c.json({ ts: ts ?? null, points })
  })

  // ---------- users ----------
  app.get('/api/users', (c) => {
    const needle = norm(c.req.query('q') ?? '')
    const all = q<User>('SELECT id, name, avatar_seed FROM users ORDER BY name')
    return c.json(needle ? all.filter((u) => norm(u.name).includes(needle)) : all)
  })
  app.post('/api/users', async (c) => {
    const name = str((await body(c)).name, 'Numele')
    const id = newId('u')
    run('INSERT INTO users (id, name, avatar_seed, created_at) VALUES (?,?,?,?)', id, name, id, new Date().toISOString())
    return c.json(getUser(id), 201)
  })
  app.get('/api/users/:id', (c) => c.json(userOr404(c.req.param('id'))))
  app.get('/api/users/:id/favorites', (c) => {
    const me = caller(c)
    const target = userOr404(c.req.param('id'))
    if (target.id !== me.id && !areFriends(me.id, target.id)) fail(403, 'Doar prietenii pot vedea favoritele')
    return c.json({ slot_ids: favs(target.id) })
  })

  // ---------- friends ----------
  app.get('/api/me/friends', (c) => {
    const me = caller(c)
    const friends = q<User>('SELECT u.id, u.name, u.avatar_seed FROM friendships f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? ORDER BY u.name', me.id)
    const incoming = q<FriendRequest>("SELECT * FROM friend_requests WHERE to_user_id = ? AND status = 'pending' ORDER BY created_at", me.id)
      .map((r) => ({ ...r, from: getUser(r.from_user_id)! }))
    const outgoing = q<FriendRequest>("SELECT * FROM friend_requests WHERE from_user_id = ? AND status = 'pending' ORDER BY created_at", me.id)
      .map((r) => ({ ...r, to: getUser(r.to_user_id)! }))
    return c.json({ friends, incoming, outgoing })
  })

  app.post('/api/me/friend-requests', async (c) => {
    const me = caller(c)
    const toId = str((await body(c)).to_user_id, 'Destinatarul', 100)
    if (toId === me.id) fail(400, 'Nu îți poți trimite cerere ție')
    userOr404(toId)
    if (areFriends(me.id, toId)) fail(409, 'Sunteți deja prieteni')
    const mine = q1<FriendRequest>("SELECT * FROM friend_requests WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending'", me.id, toId)
    if (mine) fail(409, 'Cererea a fost deja trimisă')
    const theirs = q1<FriendRequest>("SELECT * FROM friend_requests WHERE from_user_id = ? AND to_user_id = ? AND status = 'pending'", toId, me.id)
    if (theirs) {
      acceptRequest(theirs)
      return c.json(getReq(theirs.id))
    }
    const id = newId('fr')
    run('INSERT INTO friend_requests (id, from_user_id, to_user_id, status, created_at) VALUES (?,?,?,?,?)', id, me.id, toId, 'pending', new Date().toISOString())
    hub.emit([toId], 'friend_request', { request_id: id })
    return c.json(getReq(id), 201)
  })

  const pendingReq = (id: string) => {
    const r = getReq(id) ?? fail(404, 'Cererea nu există')
    return r
  }
  const mustBePending = (r: FriendRequest) => { if (r.status !== 'pending') fail(409, 'Cererea nu mai este în așteptare') }

  app.post('/api/me/friend-requests/:id/accept', (c) => {
    const me = caller(c)
    const r = pendingReq(c.req.param('id'))
    if (r.to_user_id !== me.id) fail(403, 'Doar destinatarul poate accepta')
    mustBePending(r)
    acceptRequest(r)
    return c.json({ ok: true })
  })
  app.post('/api/me/friend-requests/:id/decline', (c) => {
    const me = caller(c)
    const r = pendingReq(c.req.param('id'))
    if (r.to_user_id !== me.id) fail(403, 'Doar destinatarul poate refuza')
    mustBePending(r)
    run("UPDATE friend_requests SET status = 'declined' WHERE id = ?", r.id)
    hub.emit([r.from_user_id, r.to_user_id], 'friend_request_updated', { request_id: r.id, status: 'declined' })
    return c.json({ ok: true })
  })
  app.delete('/api/me/friend-requests/:id', (c) => {
    const me = caller(c)
    const r = pendingReq(c.req.param('id'))
    if (r.from_user_id !== me.id) fail(403, 'Doar expeditorul poate anula cererea')
    mustBePending(r)
    run('DELETE FROM friend_requests WHERE id = ?', r.id)
    hub.emit([r.from_user_id, r.to_user_id], 'friend_request_updated', { request_id: r.id, status: 'declined' })
    return c.json({ ok: true })
  })

  app.delete('/api/me/friends/:userId', (c) => {
    const me = caller(c)
    const other = c.req.param('userId')
    if (!areFriends(me.id, other)) fail(404, 'Nu sunteți prieteni')
    run('DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)', me.id, other, other, me.id)
    // Drop them from groups the caller owns.
    const owned = q<{ group_id: string }>('SELECT g.id AS group_id FROM groups g JOIN group_members m ON m.group_id = g.id WHERE g.owner_id = ? AND m.user_id = ?', me.id, other)
    for (const { group_id } of owned) {
      run('DELETE FROM group_members WHERE group_id = ? AND user_id = ?', group_id, other)
      hub.emit([...memberIds(group_id), other], 'group_updated', { group_id })
    }
    hub.emit([me.id, other], 'friend_removed', { user_id: other })
    return c.json({ ok: true })
  })

  // ---------- favorites ----------
  const notifyFavs = (uid: string) => hub.emit(friendIds(uid), 'favorites_updated', { user_id: uid })
  app.get('/api/me/favorites', (c) => c.json({ slot_ids: favs(caller(c).id) }))
  app.put('/api/me/favorites/:slotId', (c) => {
    const me = caller(c)
    const slotId = c.req.param('slotId')
    if (!ds.getWorld().slots.some((s) => s.id === slotId)) fail(404, 'Slotul nu există')
    run('INSERT OR IGNORE INTO favorites (user_id, slot_id) VALUES (?,?)', me.id, slotId)
    notifyFavs(me.id)
    return c.json({ slot_ids: favs(me.id) })
  })
  app.delete('/api/me/favorites/:slotId', (c) => {
    const me = caller(c)
    run('DELETE FROM favorites WHERE user_id = ? AND slot_id = ?', me.id, c.req.param('slotId'))
    notifyFavs(me.id)
    return c.json({ slot_ids: favs(me.id) })
  })

  /** userId -> set of artist ids they favorited (current lineup only). */
  const artistSets = () => {
    const artistOf = new Map(ds.getWorld().slots.map((s) => [s.id, s.artist_id]))
    const out = new Map<string, Set<string>>()
    for (const r of q<{ user_id: string; slot_id: string }>('SELECT user_id, slot_id FROM favorites')) {
      const a = artistOf.get(r.slot_id)
      if (!a) continue
      let set = out.get(r.user_id)
      if (!set) out.set(r.user_id, (set = new Set()))
      set.add(a)
    }
    return out
  }
  app.get('/api/favorites/aggregate', (c) => {
    const counts = new Map<string, number>()
    for (const set of artistSets().values()) for (const a of set) counts.set(a, (counts.get(a) ?? 0) + 1)
    return c.json([...counts].map(([artist_id, count]) => ({ artist_id, count })).sort((x, y) => y.count - x.count || x.artist_id.localeCompare(y.artist_id)))
  })
  app.get('/api/favorites/pairs', (c) => {
    const counts = new Map<string, number>()
    for (const set of artistSets().values()) {
      const arr = [...set].sort()
      for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
        const k = `${arr[i]}\u0000${arr[j]}`
        counts.set(k, (counts.get(k) ?? 0) + 1)
      }
    }
    return c.json([...counts].map(([k, count]) => {
      const [artist_a, artist_b] = k.split('\u0000')
      return { artist_a, artist_b, count }
    }).sort((x, y) => y.count - x.count || x.artist_a.localeCompare(y.artist_a) || x.artist_b.localeCompare(y.artist_b)))
  })

  // ---------- groups ----------
  app.get('/api/me/groups', (c) => {
    const me = caller(c)
    const ids = q<{ group_id: string }>('SELECT m.group_id FROM group_members m JOIN groups g ON g.id = m.group_id WHERE m.user_id = ? ORDER BY g.created_at, g.id', me.id)
    return c.json(ids.map((r) => getGroup(r.group_id)!))
  })
  app.post('/api/me/groups', async (c) => {
    const me = caller(c)
    const b = await body(c)
    const name = str(b.name, 'Numele grupului')
    const raw = Array.isArray(b.member_ids) ? b.member_ids : []
    const others = [...new Set(raw.filter((x): x is string => typeof x === 'string' && x !== me.id))]
    for (const id of others) {
      userOr404(id)
      if (!areFriends(me.id, id)) fail(403, 'Poți adăuga în grup doar prieteni')
    }
    const gid = newId('g')
    run('INSERT INTO groups (id, name, owner_id, created_at) VALUES (?,?,?,?)', gid, name, me.id, new Date().toISOString())
    ;[me.id, ...others].forEach((u, i) => run('INSERT INTO group_members (group_id, user_id, seq) VALUES (?,?,?)', gid, u, i))
    const g = getGroup(gid)!
    hub.emit(g.member_ids, 'group_updated', { group_id: gid })
    return c.json(g, 201)
  })
  app.patch('/api/me/groups/:id', async (c) => {
    const me = caller(c)
    const g = groupFor(me, c.req.param('id'))
    run('UPDATE groups SET name = ? WHERE id = ?', str((await body(c)).name, 'Numele grupului'), g.id)
    hub.emit(g.member_ids, 'group_updated', { group_id: g.id })
    return c.json(getGroup(g.id))
  })
  app.delete('/api/me/groups/:id', (c) => {
    const me = caller(c)
    const g = groupFor(me, c.req.param('id'))
    if (g.owner_id !== me.id) fail(403, 'Doar proprietarul poate șterge grupul')
    run('DELETE FROM groups WHERE id = ?', g.id)
    hub.emit(g.member_ids, 'group_deleted', { group_id: g.id })
    return c.json({ ok: true })
  })
  app.post('/api/me/groups/:id/members', async (c) => {
    const me = caller(c)
    const g = groupFor(me, c.req.param('id'))
    const uid = str((await body(c)).user_id, 'Utilizatorul', 100)
    userOr404(uid)
    if (g.member_ids.includes(uid)) fail(409, 'Utilizatorul este deja în grup')
    if (!areFriends(me.id, uid)) fail(403, 'Poți adăuga în grup doar prieteni')
    run('INSERT INTO group_members (group_id, user_id, seq) VALUES (?,?,?)', g.id, uid, nextSeq(g.id))
    const out = getGroup(g.id)!
    hub.emit(out.member_ids, 'group_updated', { group_id: g.id })
    return c.json(out)
  })
  app.delete('/api/me/groups/:id/members/:userId', (c) => {
    const me = caller(c)
    const g = groupFor(me, c.req.param('id'))
    const target = c.req.param('userId')
    if (!g.member_ids.includes(target)) fail(404, 'Utilizatorul nu este în grup')
    if (target !== me.id && g.owner_id !== me.id) fail(403, 'Doar proprietarul poate scoate alți membri')
    run('DELETE FROM group_members WHERE group_id = ? AND user_id = ?', g.id, target)
    const rest = memberIds(g.id)
    if (rest.length === 0) {
      run('DELETE FROM groups WHERE id = ?', g.id)
      hub.emit(g.member_ids, 'group_deleted', { group_id: g.id })
      return c.json({ ...g, member_ids: [] })
    }
    if (g.owner_id === target) run('UPDATE groups SET owner_id = ? WHERE id = ?', rest[0], g.id)
    hub.emit([...rest, target], 'group_updated', { group_id: g.id })
    return c.json(getGroup(g.id))
  })
  app.get('/api/me/groups/:id/lineup', (c) => {
    const me = caller(c)
    const g = groupFor(me, c.req.param('id'))
    return c.json({ members: g.member_ids.map((id) => ({ user: getUser(id)!, slot_ids: favs(id) })) })
  })

  // ---------- SSE ----------
  app.get('/api/events', (c) => {
    const uid = c.req.query('user') ?? ''
    if (!uid || !getUser(uid)) return c.json({ error: 'Neautentificat: profil necunoscut' }, 401)
    return streamSSE(c, async (stream) => {
      const handle = {
        send: (type: string, data: unknown) => { void stream.writeSSE({ event: type, data: JSON.stringify(data) }) },
      }
      hub.add(uid, handle)
      let open = true
      stream.onAbort(() => { open = false; hub.remove(uid, handle) })
      await stream.write(': connected\n\n')
      while (open) {
        await stream.sleep(20_000)
        if (open) await stream.write(': ping\n\n')
      }
    })
  })

  // ---------- content layer (persona, Wrapped, night card, highlights, creators stand-in, media) ----------
  const cd = new ContentData(ds, opts.rootDir, opts.fixturesDir)
  registerContentRoutes(app, { db, cd, hub, caller, body, fail })

  // ---------- organizer dashboard (/api/admin/*), Wrapped tracking, teammates' pages (/team/*) ----------
  registerAdminRoutes(app, { db, cd, hub, caller, body, fail })

  return app
}
