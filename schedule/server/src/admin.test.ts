// node --test: organizer dashboard API (/api/admin/*), Wrapped tracking and the teammates' pages (/team/*),
// on an in-memory DB seeded with the demo users and the real festival data.
import assert from 'node:assert/strict'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import type { DatabaseSync } from 'node:sqlite'
import { clipSources, festivalRecap } from './admin.ts'
import { createApp } from './app.ts'
import { confirmAttendance, inferAttendance } from './content/attendance.ts'
import { momentVerb, oameni } from './content/copy.ts'
import { clock, ContentData, DEFAULT_ROOT } from './content/data.ts'
import type { Moment } from './content/data.ts'
import { FestivalDataSource } from './data/festival.ts'
import { openDb } from './db.ts'
import { Hub } from './events.ts'
import { seed } from './seed.ts'

// Tests run on the test data in schedule/contracts/fixtures (three nights, four users); the server itself loads none of it.
process.env.FIXTURES_DIR ??= path.join(DEFAULT_ROOT, 'schedule/contracts/fixtures')

let ds: FestivalDataSource
before(() => {
  ds = new FestivalDataSource(DEFAULT_ROOT, path.join(DEFAULT_ROOT, 'schedule/contracts/fixtures/festival.json'), path.join(DEFAULT_ROOT, 'schedule/contracts/fixtures/users.json'))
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
    assert.deepEqual(await (await req('GET', '/api/admin/demo')).json(), { wrapped_released: true, test_clips: false })
    assert.equal((await req('GET', '/api/me/wrapped', undefined, 'u_ana')).status, 200)
    assert.equal((await req('POST', '/api/admin/demo', { wrapped_released: 'nu' })).status, 400)
    assert.equal((await req('POST', '/api/admin/demo', { test_clips: 1 })).status, 400)
    assert.equal((await req('POST', '/api/admin/demo', {})).status, 400)
    assert.deepEqual(await (await req('POST', '/api/admin/demo', { wrapped_released: false })).json(), { wrapped_released: false, test_clips: false })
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

describe('GET /api/admin/lineup', () => {
  test("fixture nights 1–2 and David's night 3, with stage and genre names", async () => {
    const { cd, req } = setup()
    for (const night of [1, 2, 3]) {
      const r = await req('GET', `/api/admin/lineup?night=${night}`)
      assert.equal(r.status, 200)
      const l = await r.json()
      assert.equal(l.night, night)
      assert.equal(l.date, cd.nightDate(night))
      assert.equal(l.source, night === 3 ? 'david' : 'fixture')
      assert.equal(l.slots.length, cd.slots(night).length)
      assert.ok(l.slots.length > 0)
      for (const s of l.slots) {
        assert.deepEqual(Object.keys(s).sort(), ['artist', 'artist_id', 'end', 'genre', 'genre_label', 'id', 'stage_id', 'stage_name', 'start'])
        assert.equal(s.stage_name, cd.stageName(s.stage_id))
        assert.equal(s.genre, cd.artist(s.artist_id).genre)
        assert.equal(s.genre_label, cd.genreLabel(s.genre))
      }
    }
    const n1 = await (await req('GET', '/api/admin/lineup?night=1')).json()
    assert.ok(n1.slots.every((s: { id: string }) => s.id.startsWith('n1-')))
    assert.ok(n1.slots.some((s: { genre_label: string; genre: string }) => s.genre_label !== s.genre), 'labels resolved')
  })

  test('unknown night → 400 in Romanian', async () => {
    const { req } = setup()
    for (const q of ['9', '0', 'abc']) {
      const r = await req('GET', `/api/admin/lineup?night=${q}`)
      assert.equal(r.status, 400, q)
      assert.match((await r.json()).error, /Noaptea/)
    }
  })
})

describe('GET /api/admin/forecast/totals', () => {
  test('zips David\'s totals into points', async () => {
    const { cd, req } = setup()
    const r = await req('GET', '/api/admin/forecast/totals')
    assert.equal(r.status, 200)
    const t = await r.json()
    const raw = cd.json<{ bin_minutes: number; totals: { ts: string[]; on_site: number[]; walking: number[] } }>(cd.festival().sources.crowd_forecast, null as never)
    assert.equal(t.bin_minutes, raw.bin_minutes)
    assert.equal(t.points.length, raw.totals.ts.length)
    assert.ok(t.points.length > 0)
    for (const i of [0, Math.floor(t.points.length / 2), t.points.length - 1]) {
      assert.deepEqual(t.points[i], { ts: raw.totals.ts[i], on_site: raw.totals.on_site[i], walking: raw.totals.walking[i] })
    }
    assert.ok(t.points.some((p: { on_site: number }) => p.on_site > 0))
  })
})

describe('GET /api/admin/recap', () => {
  test('festival numbers from the Creators moments, and the Romanian post', async () => {
    const { cd, req } = setup()
    const r = await req('GET', '/api/admin/recap')
    assert.equal(r.status, 200)
    const x = await r.json()
    const moments = cd.moments()
    assert.equal(x.festival_name, cd.festivalName())
    assert.equal(x.total_moments, moments.length)
    assert.deepEqual(x.nights.map((n: { night: number }) => n.night), [1, 2, 3])
    assert.equal(x.nights.reduce((a: number, n: { moments: number }) => a + n.moments, 0), moments.length)
    for (const n of x.nights) {
      const mine = moments.filter((m) => m.night === n.night)
      assert.equal(n.date, cd.nightDate(n.night))
      assert.equal(n.peak?.count ?? null, mine.length ? Math.max(...mine.map((m) => m.count)) : null)
    }
    const max = Math.max(...moments.map((m) => m.count))
    assert.equal(x.biggest_moment.count, max)
    assert.deepEqual(Object.keys(x.biggest_moment).sort(), ['artist', 'count', 'moment_id', 'night', 'stage_name', 'ts', 'type'])
    assert.equal(x.peak_night, x.biggest_moment.night)
    assert.equal(x.top_moments.length, Math.min(5, moments.length))
    assert.deepEqual(x.top_moments[0], x.biggest_moment)
    for (let i = 1; i < x.top_moments.length; i++) assert.ok(x.top_moments[i - 1].count >= x.top_moments[i].count)
    // One row per artist, their biggest moment.
    assert.ok(x.top_artists_by_crowd.length <= 10)
    assert.equal(new Set(x.top_artists_by_crowd.map((a: { artist_id: string }) => a.artist_id)).size, x.top_artists_by_crowd.length)
    for (const a of x.top_artists_by_crowd) {
      assert.equal(a.peak_count, Math.max(...moments.filter((m) => m.artist_id === a.artist_id).map((m) => m.count)))
    }
    // The post: festival name, Romanian numbers, hashtag last, no number that is not in the data.
    const f = cd.festival()
    assert.ok(x.post_ro.startsWith(`${f.name} în cifre:`))
    assert.ok(x.post_ro.endsWith(`#${f.hashtag}`))
    assert.ok(x.post_ro.includes(`${oameni(max)} ${momentVerb(x.biggest_moment.type)} ${x.biggest_moment.artist}`), x.post_ro)
    assert.ok(!/\d,\d{3}/.test(x.post_ro), 'no English thousands separator')
  })

  test('no moments → empty numbers, still a post', () => {
    // No fixtures and no mapped clips (the repo's own map now has David's exported sets).
    const cd = new ContentData(ds, DEFAULT_ROOT, path.join(DEFAULT_ROOT, 'schedule/contracts/no-such-fixtures'), { map: { sets: [] } })
    const x = festivalRecap(cd)
    assert.equal(x.total_moments, 0)
    assert.equal(x.biggest_moment, null)
    assert.deepEqual(x.top_moments, [])
    assert.deepEqual(x.top_artists_by_crowd, [])
    assert.equal(x.peak_night, null)
    assert.ok(x.nights.every((n) => n.moments === 0 && n.peak === null))
    assert.equal(x.post_ro, `${cd.festivalName()} în cifre: 3 nopți și 0 momente. #${cd.festival().hashtag}`)
  })

  test('David\'s clips count, replacing the fixture moments of their slot', () => {
    const sample = path.join(DEFAULT_ROOT, 'schedule/contracts/fixtures/crowd-analysis-sample')
    const set = { set_dir: 'valea-sunetului-2026/ozuna', night: 3, poi_id: 'stage-A', slot_id: 'slot-05', artist_id: 'artist-ozuna', recording_start_ts: '23:20:00', crowd_size: 50000 }
    const cd = new ContentData(ds, DEFAULT_ROOT, undefined, { map: { sets: [set] }, dataDir: sample })
    const x = festivalRecap(cd)
    const moments: Moment[] = cd.moments()
    assert.ok(moments.some((m) => m.source === 'camera'))
    assert.equal(x.total_moments, moments.length)
    assert.equal(x.biggest_moment?.count, 50000)
    assert.equal(x.biggest_moment?.artist, cd.artist('artist-ozuna').name)
    assert.equal(x.peak_night, 3)
    assert.match(x.post_ro, /50\.000 de oameni/)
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
