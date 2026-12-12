// Organizer dashboard API (/api/admin/*, no X-User-Id): aggregate stats, fan clashes, David's clipper
// sources and demo controls; plus Wrapped usage tracking (/api/me/wrapped/event) and the teammates'
// static pages under /team/*. Aggregates only: nothing here returns per-user data.
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Context, Hono } from 'hono'
import { compress } from 'hono/compress'
import { allUserIds, inferAttendance, nightAttendance } from './content/attendance.ts'
import { personaLabels } from './content/build.ts'
import { contentItems } from './content/creators.ts'
import { clipsFile, invalidSet } from './content/crowdAnalysis.ts'
import type { CaClip, CaSet } from './content/crowdAnalysis.ts'
import { clock } from './content/data.ts'
import type { ContentData, NightSlot } from './content/data.ts'
import { servePages } from './content/media.ts'
import { LABELS } from './content/persona.ts'
import type { Hub } from './events.ts'

const r2 = (x: number) => Math.round(x * 100) / 100
const count = (db: DatabaseSync, sql: string) => (db.prepare(sql).get() as { n: number }).n

// ---------- demo switches ----------

export type DemoSettings = { wrapped_released: boolean }
const DEMO_DEFAULTS: DemoSettings = { wrapped_released: true }

export function getDemo(db: DatabaseSync): DemoSettings {
  const rows = db.prepare('SELECT key, value FROM admin_settings').all() as { key: string; value: string }[]
  const out: DemoSettings = { ...DEMO_DEFAULTS }
  for (const r of rows) if (r.key === 'wrapped_released') out.wrapped_released = JSON.parse(r.value) === true
  return out
}
export function setDemo(db: DatabaseSync, patch: Partial<DemoSettings>): DemoSettings {
  const up = db.prepare('INSERT INTO admin_settings (key, value) VALUES (?,?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
  for (const [k, v] of Object.entries(patch)) up.run(k, JSON.stringify(v))
  return getDemo(db)
}
export const WRAPPED_LOCKED_MSG = 'Wrapped-ul nu a fost lansat încă. Revino după festival.'

/** Clears night-card answers, Creators overrides and Wrapped events. Keeps users, friends, groups, favorites. */
export function resetDemo(db: DatabaseSync) {
  const cleared: Record<string, number> = {}
  db.exec('BEGIN')
  try {
    for (const t of ['attendance', 'attendance_nights', 'content_overrides', 'wrapped_events']) {
      cleared[t] = Number(db.prepare(`DELETE FROM ${t}`).run().changes)
    }
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return cleared
}

// ---------- stats ----------

export function adminStats(db: DatabaseSync, cd: ContentData) {
  const users = allUserIds(db)
  // Distinct users per favorited artist (demo night lineup, like /api/favorites/aggregate).
  const artistOf = new Map(cd.ds.getWorld().slots.map((s) => [s.id, s.artist_id]))
  const fans = new Map<string, Set<string>>()
  for (const r of db.prepare('SELECT user_id, slot_id FROM favorites').all() as { user_id: string; slot_id: string }[]) {
    const a = artistOf.get(r.slot_id)
    if (!a) continue
    let set = fans.get(a)
    if (!set) fans.set(a, (set = new Set()))
    set.add(r.user_id)
  }
  const top_artists = [...fans]
    .map(([artist_id, s]) => ({ artist_id, name: cd.artist(artist_id).name, count: s.size }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 10)

  const confirmations = cd.nights().map((night) => {
    let inferred = 0, confirmed = 0, confirmedOfInferred = 0
    for (const u of users) {
      const inf = inferAttendance(db, cd, u, night).length > 0
      const conf = nightAttendance(db, cd, u, night).some((r) => r.confirmed === true)
      if (inf) inferred++
      if (conf) confirmed++
      if (inf && conf) confirmedOfInferred++
    }
    return { night, inferred_users: inferred, confirmed_users: confirmed, rate: inferred ? r2(confirmedOfInferred / inferred) : 0 }
  })

  const personas = Object.fromEntries(LABELS.map((l) => [l, 0])) as Record<string, number>
  for (const label of personaLabels(db, cd).values()) personas[label] = (personas[label] ?? 0) + 1

  let minors = 0
  for (const r of db.prepare('SELECT json FROM profiles').all() as { json: string }[]) {
    try { if ((JSON.parse(r.json) as { is_minor?: boolean }).is_minor === true) minors++ } catch { /* skip a broken profile */ }
  }

  const ev = new Map((db.prepare('SELECT type, COUNT(*) AS n FROM wrapped_events GROUP BY type').all() as { type: string; n: number }[]).map((r) => [r.type, r.n]))
  const content = { draft: 0, approved: 0, published: 0 }
  for (const c of contentItems(db, cd)) content[c.status]++

  return {
    users: users.length,
    groups: count(db, 'SELECT COUNT(*) AS n FROM groups'),
    friendships: count(db, 'SELECT COUNT(*) AS n FROM friendships') / 2,
    favorites_total: count(db, 'SELECT COUNT(*) AS n FROM favorites'),
    top_artists,
    confirmations,
    personas,
    minors,
    wrapped: { opened: ev.get('opened') ?? 0, shared: ev.get('shared') ?? 0 },
    content,
  }
}

// ---------- fan clashes ----------

export type ClashPair = {
  slot_a: string; slot_b: string; artist_a: string; artist_b: string; stage_a: string; stage_b: string
  kind: 'overlap' | 'too_far'; fans: number
}

/**
 * Fan clashes on one night, from each user's schedule (the sets inferred from their favorites, as on the
 * night card). Two sets clash for a user when they overlap, or when the gap between the first one's end
 * and the second one's start is shorter than the walk between the two stages.
 */
export function fanClashes(db: DatabaseSync, cd: ContentData, night: number) {
  const slots = new Map(cd.slots(night).map((s) => [s.slot_id, s]))
  const walk = cd.ds.getWorld().walk
  const idx = new Map(walk.ids.map((id, i) => [id, i]))
  const walkMin = (a: string, b: string) => {
    if (a === b) return 0
    const i = idx.get(a), j = idx.get(b)
    return i === undefined || j === undefined ? null : walk.minutes[i][j]
  }
  const pairs = new Map<string, { a: NightSlot; b: NightSlot; kind: ClashPair['kind']; fans: Set<string> }>()
  const withClash = new Set<string>()
  for (const u of allUserIds(db)) {
    const mine = inferAttendance(db, cd, u, night).map((r) => slots.get(r.slot_id)).filter((s): s is NightSlot => !!s)
      .sort((x, y) => clock(x.start) - clock(y.start) || x.slot_id.localeCompare(y.slot_id))
    for (let i = 0; i < mine.length; i++) for (let j = i + 1; j < mine.length; j++) {
      const a = mine[i], b = mine[j]
      if (a.artist_id === b.artist_id) continue
      let kind: ClashPair['kind'] | null = null
      if (clock(a.start) < clock(b.end) && clock(b.start) < clock(a.end)) kind = 'overlap'
      else {
        const w = walkMin(a.stage_id, b.stage_id)
        if (w !== null && clock(b.start) - clock(a.end) < w) kind = 'too_far'
      }
      if (!kind) continue
      const key = `${a.slot_id}|${b.slot_id}`
      let p = pairs.get(key)
      if (!p) pairs.set(key, (p = { a, b, kind, fans: new Set() }))
      p.fans.add(u)
      withClash.add(u)
    }
  }
  const out: ClashPair[] = [...pairs.values()].map(({ a, b, kind, fans }) => ({
    slot_a: a.slot_id, slot_b: b.slot_id, artist_a: a.artist, artist_b: b.artist, stage_a: a.stage_id, stage_b: b.stage_id, kind, fans: fans.size,
  })).sort((x, y) => y.fans - x.fans || x.slot_a.localeCompare(y.slot_a) || x.slot_b.localeCompare(y.slot_b))
  return { night, fans_with_clash: withClash.size, pairs: out }
}

// ---------- David's clipper sets ----------

export function clipSources(cd: ContentData) {
  const sets = Array.isArray(cd.caMap().sets) ? cd.caMap().sets! : []
  const dataDir = cd.caDataDir()
  return sets.map((s: Partial<CaSet>) => {
    let clips: unknown = null
    if (!invalidSet(s)) {
      try { clips = cd.json<unknown>(clipsFile(dataDir, s as CaSet), null) } catch { clips = null }
    }
    const list = Array.isArray(clips) ? (clips as CaClip[]) : null
    return {
      set_dir: s.set_dir ?? null, night: s.night ?? null, poi_id: s.poi_id ?? null, slot_id: s.slot_id ?? null,
      artist: s.artist_id ? cd.artist(s.artist_id).name : null,
      connected: list !== null,
      clips: list?.length ?? 0,
      blocked: list?.filter((c) => c?.status === 'blocked_rights').length ?? 0,
    }
  })
}

// ---------- routes ----------

/** Teammates' static page folders served read only under /team/<same path>, nothing else. */
export const TEAM_DIRS = ['web/sim', 'web/map', 'data/map', 'forecast/sim/out']

type Deps = {
  db: DatabaseSync
  cd: ContentData
  hub: Hub
  caller: (c: Context) => { id: string }
  body: (c: Context) => Promise<Record<string, unknown>>
  fail: (status: number, msg: string) => never
}

export function registerAdminRoutes(app: Hono, { db, cd, hub, caller, body, fail }: Deps) {
  app.post('/api/me/wrapped/event', async (c) => {
    const me = caller(c)
    const type = (await body(c)).type
    if (type !== 'opened' && type !== 'shared') fail(400, 'type trebuie să fie "opened" sau "shared"')
    db.prepare('INSERT INTO wrapped_events (user_id, type, created_at) VALUES (?,?,?)').run(me.id, type as string, new Date().toISOString())
    return c.json({ ok: true }, 201)
  })

  app.get('/api/admin/stats', (c) => c.json(adminStats(db, cd)))

  app.get('/api/admin/clashes', (c) => {
    const raw = c.req.query('night')
    const night = raw === undefined || raw === '' ? cd.demoNight() : Number(raw)
    if (!cd.nights().includes(night)) fail(400, 'Noaptea nu există')
    return c.json(fanClashes(db, cd, night))
  })

  app.get('/api/admin/sources', (c) => c.json(clipSources(cd)))

  app.get('/api/admin/demo', (c) => c.json(getDemo(db)))
  app.post('/api/admin/demo', async (c) => {
    const b = await body(c)
    if (typeof b.wrapped_released !== 'boolean') fail(400, 'wrapped_released trebuie să fie true sau false')
    const demo = setDemo(db, { wrapped_released: b.wrapped_released as boolean })
    hub.broadcast('demo_updated', demo)
    return c.json(demo)
  })
  app.post('/api/admin/demo/reset', (c) => {
    const cleared = resetDemo(db)
    // Same events as a night-card confirm and a Creators edit, so every open screen refetches.
    for (const id of allUserIds(db)) hub.emit([id], 'wrapped_updated', { user_id: id, night: null })
    hub.broadcast('content_updated', { content_id: null, status: null, night: null, source: 'reset' })
    return c.json({ ok: true, cleared })
  })

  // Teammates' pages (e.g. /team/web/sim/index.html loads ../map/map.css, ../../data/map/nibiru_map.js).
  app.use('/team/*', compress())
  for (const d of TEAM_DIRS) {
    const prefix = `/team/${d}/`
    app.get(`/team/${d}`, (c) => c.redirect(prefix))
    app.get(`${prefix}*`, servePages(path.join(cd.root, ...d.split('/')), prefix))
  }
}
