// Organizer dashboard API (/api/admin/*, no X-User-Id): aggregate stats, fan clashes, any night's lineup,
// the festival recap, David's clipper sources and demo controls; plus Wrapped usage tracking (/api/me/wrapped/event) and the teammates'
// static pages under /team/*. Aggregates only: nothing here returns per-user data.
import { seedSimAttendance } from './seed.ts'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Context, Hono } from 'hono'
import { compress } from 'hono/compress'
import { allUserIds, inferAttendance, nightAttendance } from './content/attendance.ts'
import { personaLabels } from './content/build.ts'
import { generateRecapPost, oameni, roCount, roNum } from './content/copy.ts'
import { contentItems } from './content/creators.ts'
import { clipsFile, invalidSet } from './content/crowdAnalysis.ts'
import type { CaClip, CaSet } from './content/crowdAnalysis.ts'
import { clock } from './content/data.ts'
import type { ContentData, Moment, NightSlot } from './content/data.ts'
import { servePages } from './content/media.ts'
import { LABELS } from './content/persona.ts'
import type { Hub } from './events.ts'

const r2 = (x: number) => Math.round(x * 100) / 100
const count = (db: DatabaseSync, sql: string) => (db.prepare(sql).get() as { n: number }).n

// ---------- demo switches ----------

/** `test_clips`: clips without cleared rights (David's `blocked_rights`) may be approved and shown inside
 *  the attendee app, for the demo only. They can never be published. Off by default. */
export type DemoSettings = { wrapped_released: boolean; test_clips: boolean }
const DEMO_DEFAULTS: DemoSettings = { wrapped_released: true, test_clips: false }
const DEMO_KEYS = Object.keys(DEMO_DEFAULTS) as (keyof DemoSettings)[]

export function getDemo(db: DatabaseSync): DemoSettings {
  const rows = db.prepare('SELECT key, value FROM admin_settings').all() as { key: string; value: string }[]
  const out: DemoSettings = { ...DEMO_DEFAULTS }
  for (const r of rows) for (const k of DEMO_KEYS) if (r.key === k) out[k] = JSON.parse(r.value) === true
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
  const moments = cd.crowdAnalysis().moments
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
      // Clips of this set whose crowd number comes from the measured-counts file (the rest: the set's official figure, or no figure).
      measured: moments.filter((m) => m.slot_id === s.slot_id && m.night === s.night && m.count_source === 'measured').length,
    }
  })
}

// ---------- any night's lineup ----------

/** Every slot of a festival night (fixture nights from their files, the demo night from David's lineup). */
export function adminLineup(cd: ContentData, night: number) {
  const n = cd.festival().nights.find((x) => x.night === night)
  return {
    night,
    date: n?.date ?? null,
    source: n?.source === 'david' ? 'david' as const : 'fixture' as const,
    slots: cd.slots(night).map((s) => {
      const genre = cd.artist(s.artist_id).genre
      return {
        id: s.slot_id, artist_id: s.artist_id, artist: s.artist, stage_id: s.stage_id, stage_name: s.stage_name,
        start: s.start, end: s.end, genre, genre_label: cd.genreLabel(genre),
      }
    }),
  }
}

// ---------- whole-site forecast ----------

type RawTotals = { bin_minutes?: number; totals?: { ts?: string[]; on_site?: number[]; walking?: number[] } }

/** David's forecast `totals` (parallel arrays) zipped into points. Re-read when the file changes. */
export function forecastTotals(cd: ContentData) {
  let raw: RawTotals | null = null
  try { raw = cd.json<RawTotals | null>(cd.festival().sources.crowd_forecast, null) } catch (e) {
    console.warn('[data] crowd forecast unreadable:', (e as Error).message)
  }
  const t = raw?.totals ?? {}
  const ts = Array.isArray(t.ts) ? t.ts : []
  const on = Array.isArray(t.on_site) ? t.on_site : []
  const walk = Array.isArray(t.walking) ? t.walking : []
  const n = Math.min(ts.length, on.length, walk.length)
  const points = []
  for (let i = 0; i < n; i++) points.push({ ts: ts[i], on_site: Number(on[i]) || 0, walking: Number(walk[i]) || 0 })
  return { bin_minutes: raw?.bin_minutes ?? 5, points }
}

// ---------- attendance wrap (the night's attendance, aggregated) ----------

type RawForecastDay = { people_through_gates?: number; bin_minutes?: number }
type CameraAudience = {
  counting_since?: string; attendees?: number
  sets?: { artist?: string; artist_id?: string; start?: string; end?: string; set_start?: string; set_end?: string; people?: number | null; average?: number | null }[]
}

/** Place types counted as "visits" in the wrap, with their Romanian names. */
const VISIT_TYPES: [string, string][] = [['bar', 'Baruri'], ['food', 'Mâncare'], ['toilet', 'Toalete'], ['experience', 'Experiențe']]

/**
 * The demo night's attendance in one place, for the Creators "Prezență" tab. Two sources, never mixed:
 * - `day`, `stages`, `sets`, `places`: David's forecast of the simulated day (people per place every few
 *   minutes). A set's audience is the people at its stage while it plays; visits are the people who arrived
 *   at a place, summed over the day.
 * - `camera`: Nibiru Arena as Live ops' cameras counted it, every set of it (schedule/contracts/arena_audience.json,
 *   the clip map's counts_file), with the size of the camera day. That day is a bigger one than the
 *   forecast's, so those numbers stand on their own. A set before the cameras start has `people: null`;
 *   `from` is when measuring began for a set that started before then.
 * `post_ro` is a short Romanian post from the forecast day, from a fixed template.
 */
export function attendanceWrap(cd: ContentData) {
  const world = cd.ds.getWorld()
  const night = world.night
  const crowd = cd.ds.getCrowd()
  const poi = new Map(world.pois.map((p) => [p.id, p]))
  let raw: RawForecastDay | null = null
  try { raw = cd.json<RawForecastDay | null>(cd.festival().sources.crowd_forecast, null) } catch { raw = null }

  const totals = forecastTotals(cd).points
  const peakAll = totals.reduce<{ ts: string; count: number } | null>((best, p) => (!best || p.on_site > best.count ? { ts: p.ts, count: p.on_site } : best), null)

  // People at each stage over the night, then each set's audience from the points inside its hours.
  const byStage = new Map<string, { min: number; ts: string; count: number }[]>()
  for (const p of crowd) {
    if (poi.get(p.poi_id)?.type !== 'stage') continue
    byStage.set(p.poi_id, [...(byStage.get(p.poi_id) ?? []), { min: clock(p.ts.slice(0, 5)), ts: p.ts.slice(0, 5), count: p.count }])
  }
  const sets = cd.slots(night).map((s) => {
    const pts = (byStage.get(s.stage_id) ?? []).filter((p) => p.min >= clock(s.start) && p.min < clock(s.end))
    const top = pts.reduce<{ ts: string; count: number } | null>((b, p) => (!b || p.count > b.count ? { ts: p.ts, count: p.count } : b), null)
    return {
      slot_id: s.slot_id, artist: s.artist, stage_id: s.stage_id, stage_name: s.stage_name, start: s.start, end: s.end,
      peak: top?.count ?? null, peak_ts: top?.ts ?? null,
      average: pts.length ? Math.round(pts.reduce((t, p) => t + p.count, 0) / pts.length) : null,
    }
  }).filter((s) => s.peak !== null).sort((a, b) => b.peak! - a.peak! || clock(a.start) - clock(b.start))

  const stages = cd.stageIds().map((id) => {
    const pts = byStage.get(id) ?? []
    const top = pts.reduce<{ ts: string; count: number; min: number } | null>((b, p) => (!b || p.count > b.count ? p : b), null)
    const on = top ? cd.slots(night).find((s) => s.stage_id === id && clock(s.start) <= top.min && top.min < clock(s.end)) : undefined
    const capacity = poi.get(id)?.capacity ?? 0
    return { stage_id: id, stage_name: cd.stageName(id), capacity, peak: top?.count ?? null, peak_ts: top?.ts ?? null, artist: on?.artist ?? null, fill: top && capacity > 0 ? r2(top.count / capacity) : null }
  })

  const visits = new Map<string, number>()
  for (const p of crowd) visits.set(p.poi_id, (visits.get(p.poi_id) ?? 0) + (Number(p.inflow) || 0))
  const places = VISIT_TYPES.map(([type, label]) => {
    const rows = [...visits].filter(([id]) => poi.get(id)?.type === type).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    const total = rows.reduce((t, [, v]) => t + v, 0)
    return { type, label, places: rows.length, visits: total, busiest: rows[0] && rows[0][1] > 0 ? { poi_id: rows[0][0], name: poi.get(rows[0][0])!.name, visits: rows[0][1] } : null }
  }).filter((x) => x.places > 0)

  // Live ops' cameras at Nibiru Arena: every set there, measured or not, and the size of the day they counted.
  type CameraSet = { artist: string; start: string; end: string; from: string | null; people: number | null; average: number | null }
  let camera: { attendees: number | null; counting_since: string | null; sets: CameraSet[] } | null = null
  const countsFile = cd.caCountsFile()
  if (countsFile) {
    let aud: CameraAudience | null = null
    try { aud = cd.json<CameraAudience | null>(countsFile, null) } catch { aud = null }
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
    const rows: CameraSet[] = (aud?.sets ?? []).filter((s) => (s.set_start ?? s.start) && (s.set_end ?? s.end)).map((s) => {
      const start = (s.set_start ?? s.start)!, people = num(s.people)
      return {
        artist: s.artist ?? (s.artist_id ? cd.artist(s.artist_id).name : ''), start, end: (s.set_end ?? s.end)!,
        from: people !== null && s.start && s.start !== start ? s.start : null, people, average: num(s.average),
      }
    })
    if (rows.some((r) => r.people !== null)) camera = { attendees: num(aud?.attendees), counting_since: aud?.counting_since ?? null, sets: rows }
  }

  const gates = typeof raw?.people_through_gates === 'number' ? raw.people_through_gates : null
  const f = cd.festival()
  const best = sets[0]
  const bar = places.find((x) => x.type === 'bar'), food = places.find((x) => x.type === 'food')
  const post_ro = [
    `${f.name}, seara în cifre.`,
    gates !== null ? `${oameni(gates)} au intrat pe porți.` : '',
    peakAll ? `La ${peakAll.ts} erau ${roNum(peakAll.count)} pe teren, cel mai mult din toată seara.` : '',
    best ? `Cel mai plin set: ${best.artist}, cu ${oameni(best.peak!)} la ${best.stage_name}.` : '',
    bar && food ? `${roCount(bar.visits, 'o oprire', 'opriri')} la baruri și ${roNum(food.visits)} la mâncare.` : '',
    `#${f.hashtag}`,
  ].filter(Boolean).join(' ')

  return {
    night, date: cd.nightDate(night), festival_name: f.name,
    day: { people_through_gates: gates, peak_on_site: peakAll, bin_minutes: raw?.bin_minutes ?? 5 },
    stages, sets, places, camera, post_ro,
  }
}

// ---------- festival recap ("în cifre") ----------

/** A moment that has a crowd figure. */
type Counted = Moment & { count: number }
/** Highest count first, then earlier on the festival clock, then id. */
const byCount = (a: Counted, b: Counted) =>
  b.count - a.count || a.night - b.night || clock(a.ts) - clock(b.ts) || a.id.localeCompare(b.id)

/**
 * Festival-wide numbers from the moments the Creators tab uses (fixtures plus David's clips), and a
 * short Romanian post from a deterministic template (copy.ts generateRecapPost, the LLM hook).
 * A moment without a crowd figure (`count: null`) counts as a moment but is in no peak or ranking.
 */
export function festivalRecap(cd: ContentData) {
  const nights = cd.nights()
  const all = cd.moments().filter((m) => nights.includes(m.night))
  const moments = all.filter((m): m is Counted => m.count !== null).sort(byCount)
  const slots = cd.slotIndex()
  const artistOf = (m: Moment) => slots.get(m.slot_id)?.artist ?? cd.artist(m.artist_id).name
  const view = (m: Counted) => ({
    moment_id: m.id, night: m.night, ts: m.ts, artist: artistOf(m), stage_name: cd.stageName(m.poi_id), count: m.count, type: m.type,
  })

  const perNight = nights.map((night) => {
    const top = moments.find((m) => m.night === night)
    return {
      night, date: cd.nightDate(night), moments: all.filter((m) => m.night === night).length,
      peak: top ? { ts: top.ts, poi_id: top.poi_id, stage_name: cd.stageName(top.poi_id), count: top.count } : null,
    }
  })

  const best = new Map<string, Counted>()
  for (const m of moments) if (!best.has(m.artist_id)) best.set(m.artist_id, m) // sorted: the first is the max
  const top_artists_by_crowd = [...best.values()].slice(0, 10)
    .map((m) => ({ artist_id: m.artist_id, artist: artistOf(m), peak_count: m.count, night: m.night }))

  const biggest = moments[0] ?? null
  const peak_night = biggest ? biggest.night : null
  const f = cd.festival()
  return {
    festival_name: f.name,
    nights: perNight,
    total_moments: all.length,
    biggest_moment: biggest ? view(biggest) : null,
    top_moments: moments.slice(0, 5).map(view),
    top_artists_by_crowd,
    peak_night,
    post_ro: generateRecapPost({
      festival: { name: f.name, hashtag: f.hashtag },
      nights: nights.length,
      total_moments: all.length,
      biggest: biggest ? { artist: artistOf(biggest), count: biggest.count, type: biggest.type, night: biggest.night } : null,
      peak_night,
    }),
  }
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

  app.get('/api/admin/lineup', (c) => {
    const raw = c.req.query('night')
    const night = raw === undefined || raw === '' ? cd.demoNight() : Number(raw)
    if (!cd.nights().includes(night)) fail(400, 'Noaptea nu există')
    return c.json(adminLineup(cd, night))
  })

  app.get('/api/admin/recap', (c) => c.json(festivalRecap(cd)))

  app.get('/api/admin/attendance', (c) => c.json(attendanceWrap(cd)))

  app.get('/api/admin/sources', (c) => c.json(clipSources(cd)))

  app.get('/api/admin/demo', (c) => c.json(getDemo(db)))
  app.post('/api/admin/demo', async (c) => {
    const b = await body(c)
    const patch: Partial<DemoSettings> = {}
    for (const k of DEMO_KEYS) {
      if (b[k] === undefined) continue
      if (typeof b[k] !== 'boolean') fail(400, `${k} trebuie să fie true sau false`)
      patch[k] = b[k] as boolean
    }
    if (!Object.keys(patch).length) fail(400, 'Trimite wrapped_released sau test_clips')
    const demo = setDemo(db, patch)
    hub.broadcast('demo_updated', demo)
    // Test clips appear in or leave Creators, Highlights and the Wrapped: same event as a Creators edit.
    if (patch.test_clips !== undefined) hub.broadcast('content_updated', { content_id: null, status: null, night: null, source: 'demo' })
    return c.json(demo)
  })
  app.post('/api/admin/demo/reset', (c) => {
    const cleared = resetDemo(db)
    seedSimAttendance(db, cd.ds) // the simulated attendees' night comes back as David's simulation had it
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
