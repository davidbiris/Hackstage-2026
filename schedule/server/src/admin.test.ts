// node --test: organizer dashboard API (/api/admin/*), Wrapped tracking and the teammates' pages (/team/*),
// on an in-memory DB seeded with the demo users and the real festival data.
import assert from 'node:assert/strict'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import type { DatabaseSync } from 'node:sqlite'
import { clipSources } from './admin.ts'
import { createApp } from './app.ts'
import { confirmAttendance, inferAttendance } from './content/attendance.ts'
import { clock, ContentData, DEFAULT_ROOT } from './content/data.ts'
import { FestivalDataSource } from './data/festival.ts'
import { openDb } from './db.ts'
import { Hub } from './events.ts'
import { seed } from './seed.ts'

let ds: FestivalDataSource
before(() => {
  ds = new FestivalDataSource(DEFAULT_ROOT, path.join(DEFAULT_ROOT, 'schedule/contracts/festival.json'), path.join(DEFAULT_ROOT, 'schedule/data/users.json'))
})
after(() => ds.close())

type Ev = { user: string; type: string; data: unknown }
function setup() {
  const db: DatabaseSync = openDb(':memory:')
  seed(db, ds)
  const hub = new Hub()
  const events: Ev[] = []
  for (const u of ['u_ana', 'u_mihai', 'u_teo', 'u_ioana']) hub.add(u, { send: (type, data) => events.push({ user: u, type, data }) })
  const app = createApp(db, ds, hub, { rootDir: DEFAULT_ROOT })
  const cd = new ContentData(ds, DEFAULT_ROOT)
  const req = (method: string, p: string, body?: unknown, user?: string) => app.request(p, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(user ? { 'X-User-Id': user } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  return { db, app, cd, events, req }
}

describe('GET /api/admin/stats', () => {
  test('aggregates only, with every field', async () => {
    const { req } = setup()
    const r = await req('GET', '/api/admin/stats')
    assert.equal(r.status, 200)
    const s = await r.json()
    assert.equal(s.users, 4)
    assert.equal(s.groups, 2)
    assert.equal(s.friendships, 4)
    assert.ok(s.favorites_total > 0)
    assert.ok(s.top_artists.length > 0 && s.top_artists.length <= 10)
    for (const a of s.top_artists) assert.deepEqual(Object.keys(a).sort(), ['artist_id', 'count', 'name'])
    assert.deepEqual(s.confirmations.map((c: { night: number }) => c.night), [1, 2, 3])
    assert.deepEqual(Object.keys(s.personas).sort(), ['chill_mode', 'explorer', 'front_row_fan', 'gasca_leader', 'headliner_hunter', 'partymaker'])
    assert.equal(Object.values(s.personas as Record<string, number>).reduce((a, b) => a + b, 0), 4)
    assert.equal(typeof s.minors, 'number')
    assert.deepEqual(s.wrapped, { opened: 0, shared: 0 })
    assert.deepEqual(Object.keys(s.content).sort(), ['approved', 'draft', 'published'])
    // No user ids or names anywhere.
    const raw = JSON.stringify(s)
    for (const x of ['u_ana', 'u_mihai', 'Ana', 'Mihai']) assert.ok(!raw.includes(x), x)
  })

  test('night 3 confirmations follow the night card', async () => {
    const { db, cd, req } = setup()
    const before = (await (await req('GET', '/api/admin/stats')).json()).confirmations.find((c: { night: number }) => c.night === 3)
    assert.equal(before.confirmed_users, 0)
    const sets = inferAttendance(db, cd, 'u_teo', 3).map((r) => ({ slot_id: r.slot_id, confirmed: true, stayed: 'full' as const }))
    confirmAttendance(db, cd, 'u_teo', { night: 3, sets, stayed_after_last_set: null, between_sets: null, unplanned_slot_ids: [] })
    const n3 = (await (await req('GET', '/api/admin/stats')).json()).confirmations.find((c: { night: number }) => c.night === 3)
    assert.equal(n3.confirmed_users, 1)
    assert.equal(n3.rate, Math.round((1 / n3.inferred_users) * 100) / 100)
  })
})

describe('POST /api/me/wrapped/event', () => {
  test('counts opens and shares', async () => {
    const { req } = setup()
    assert.equal((await req('POST', '/api/me/wrapped/event', { type: 'opened' }, 'u_ana')).status, 201)
    assert.equal((await req('POST', '/api/me/wrapped/event', { type: 'opened' }, 'u_mihai')).status, 201)
    assert.equal((await req('POST', '/api/me/wrapped/event', { type: 'shared' }, 'u_ana')).status, 201)
    assert.equal((await req('POST', '/api/me/wrapped/event', { type: 'liked' }, 'u_ana')).status, 400)
    assert.equal((await req('POST', '/api/me/wrapped/event', { type: 'opened' })).status, 401)
    assert.deepEqual((await (await req('GET', '/api/admin/stats')).json()).wrapped, { opened: 2, shared: 1 })
  })
})

describe('demo controls', () => {
  test('Wrapped is released by default; locking it returns 403 and tells everyone', async () => {
    const { req, events } = setup()
    assert.deepEqual(await (await req('GET', '/api/admin/demo')).json(), { wrapped_released: true })
    assert.equal((await req('GET', '/api/me/wrapped', undefined, 'u_ana')).status, 200)
    assert.equal((await req('POST', '/api/admin/demo', { wrapped_released: 'nu' })).status, 400)
    assert.deepEqual(await (await req('POST', '/api/admin/demo', { wrapped_released: false })).json(), { wrapped_released: false })
    const locked = await req('GET', '/api/me/wrapped', undefined, 'u_ana')
    assert.equal(locked.status, 403)
    assert.match((await locked.json()).error, /lansat/)
    assert.equal(events.filter((e) => e.type === 'demo_updated').length, 4)
    await req('POST', '/api/admin/demo', { wrapped_released: true })
    assert.equal((await req('GET', '/api/me/wrapped', undefined, 'u_ana')).status, 200)
  })

  test('reset clears answers, Creators edits and Wrapped events, keeps the social graph', async () => {
    const { db, cd, req, events } = setup()
    const sets = inferAttendance(db, cd, 'u_ana', 3).map((r) => ({ slot_id: r.slot_id, confirmed: true, stayed: 'full' as const }))
    confirmAttendance(db, cd, 'u_ana', { night: 3, sets, stayed_after_last_set: true, between_sets: null, unplanned_slot_ids: [] })
    const item = (await (await req('GET', '/api/creators/content')).json()).items[0]
    assert.equal((await req('PATCH', `/api/creators/content/${item.id}`, { status: 'published' })).status, 200)
    await req('POST', '/api/me/wrapped/event', { type: 'opened' }, 'u_ana')
    const counts = () => Object.fromEntries(['attendance', 'attendance_nights', 'content_overrides', 'wrapped_events', 'users', 'friendships', 'groups', 'favorites']
      .map((t) => [t, (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n]))
    const pre = counts()
    events.length = 0
    const r = await req('POST', '/api/admin/demo/reset')
    assert.equal(r.status, 200)
    const out = await r.json()
    assert.equal(out.ok, true)
    assert.equal(out.cleared.attendance_nights, 1)
    const post = counts()
    for (const t of ['attendance', 'attendance_nights', 'content_overrides', 'wrapped_events']) assert.equal(post[t], 0, t)
    for (const t of ['users', 'friendships', 'groups', 'favorites']) assert.equal(post[t], pre[t], t)
    assert.ok(events.some((e) => e.type === 'wrapped_updated' && e.user === 'u_ana'))
    assert.equal(events.filter((e) => e.type === 'content_updated').length, 4)
  })
})

describe('GET /api/admin/clashes', () => {
  test('overlapping favorites on different stages are a clash', async () => {
    const { db, cd, req } = setup()
    const slots = cd.slots(3)
    const pair = slots.flatMap((a) => slots.map((b) => [a, b] as const))
      .find(([a, b]) => a.slot_id < b.slot_id && a.artist_id !== b.artist_id && a.stage_id !== b.stage_id
        && clock(a.start) < clock(b.end) && clock(b.start) < clock(a.end))
    assert.ok(pair, 'night 3 has two overlapping sets')
    const r0 = await (await req('POST', '/api/users', { name: 'Fan Test' })).json()
    for (const s of pair!) db.prepare('INSERT INTO favorites (user_id, slot_id) VALUES (?,?)').run(r0.id, s.slot_id)
    const res = await (await req('GET', '/api/admin/clashes?night=3')).json()
    assert.equal(res.night, 3)
    assert.ok(res.fans_with_clash >= 1)
    const [first, second] = [...pair!].sort((x, y) => clock(x.start) - clock(y.start) || x.slot_id.localeCompare(y.slot_id))
    const p = res.pairs.find((x: { slot_a: string; slot_b: string }) => x.slot_a === first.slot_id && x.slot_b === second.slot_id)
    assert.ok(p)
    assert.equal(p.kind, 'overlap')
    assert.ok(p.fans >= 1)
    for (let i = 1; i < res.pairs.length; i++) assert.ok(res.pairs[i - 1].fans >= res.pairs[i].fans)
  })

  test('back to back on far stages is too_far; default night; unknown night 400', async () => {
    const { cd, req } = setup()
    const walk = ds.getWorld().walk
    const w = (a: string, b: string) => walk.minutes[walk.ids.indexOf(a)][walk.ids.indexOf(b)]
    const res = await (await req('GET', '/api/admin/clashes')).json()
    assert.equal(res.night, cd.demoNight())
    const idx = new Map(cd.slots(3).map((s) => [s.slot_id, s]))
    for (const p of res.pairs.filter((x: { kind: string }) => x.kind === 'too_far')) {
      const a = idx.get(p.slot_a)!, b = idx.get(p.slot_b)!
      assert.ok(clock(b.start) >= clock(a.end))
      assert.ok(clock(b.start) - clock(a.end) < w(a.stage_id, b.stage_id))
    }
    assert.equal((await req('GET', '/api/admin/clashes?night=9')).status, 400)
  })
})

describe('GET /api/admin/sources', () => {
  test('empty map gives an empty list', async () => {
    const { req } = setup()
    const r = await req('GET', '/api/admin/sources')
    assert.equal(r.status, 200)
    assert.ok(Array.isArray(await r.json()))
  })

  test('a mapped set with clips.json is connected, with clip and blocked counts', () => {
    const sample = path.join(DEFAULT_ROOT, 'schedule/contracts/fixtures/crowd-analysis-sample')
    const set = { set_dir: 'valea-sunetului-2026/ozuna', night: 3, poi_id: 'stage-A', slot_id: 'slot-05', artist_id: 'artist-ozuna', recording_start_ts: '23:20:00', crowd_size: null }
    const missing = { ...set, set_dir: 'valea-sunetului-2026/nobody' }
    const cd = new ContentData(ds, DEFAULT_ROOT, undefined, { map: { sets: [set, missing] }, dataDir: sample })
    const [a, b] = clipSources(cd)
    assert.equal(a.connected, true)
    assert.ok(a.clips >= 2)
    assert.ok(a.blocked >= 1)
    assert.equal(a.artist, cd.artist('artist-ozuna').name)
    assert.deepEqual({ connected: b.connected, clips: b.clips, blocked: b.blocked }, { connected: false, clips: 0, blocked: 0 })
  })
})

describe('/team/* (teammates\' pages, read only)', () => {
  test('serves the allowlisted folders with content types', async () => {
    const { app } = setup()
    const html = await app.request('/team/web/sim/index.html')
    assert.equal(html.status, 200)
    assert.match(html.headers.get('Content-Type') ?? '', /text\/html/)
    assert.equal((await app.request('/team/web/sim/')).status, 200)
    const redirect = await app.request('/team/web/sim')
    assert.equal(redirect.status, 302)
    assert.equal(redirect.headers.get('Location'), '/team/web/sim/')
    assert.match((await app.request('/team/web/map/map.css')).headers.get('Content-Type') ?? '', /text\/css/)
    assert.match((await app.request('/team/data/map/nibiru_map.js')).headers.get('Content-Type') ?? '', /javascript/)
    assert.match((await app.request('/team/data/map/nibiru_map.json')).headers.get('Content-Type') ?? '', /json/)
  })

  test('nothing outside the allowlist, no traversal, no unknown types', async () => {
    const { app } = setup()
    for (const p of [
      '/team/web/sim/../../schedule/contracts/festival.json',
      '/team/web/sim/..%2F..%2Fschedule%2Fcontracts%2Ffestival.json',
      '/team/web/sim/..%5C..%5Cschedule%5Ccontracts%5Cfestival.json',
      '/team/data/map/build_map.py',
      '/team/data/map/README.md',
      '/team/schedule/contracts/festival.json',
      '/team/forecast/model/crowd_forecast.json',
      '/team/web/sim/C:%2FWindows%2Fwin.ini',
    ]) assert.equal((await app.request(p)).status, 404, p)
  })
})
