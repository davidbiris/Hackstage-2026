// Builds the Wrapped thin-slice fixtures into schedule/contracts/fixtures/.
//   node scripts/build_fixtures.ts               (JSON + clips, from schedule/server)
//   node scripts/build_fixtures.ts --skip-clips  (JSON only)
// Deterministic: fixed data plus a seeded PRNG. Re-running gives byte-identical files.
// Night 3 is David's real night (data/lineup/nibiru_day.json). Nights 1 and 2 are fixtures built
// only from David's artists (data/lineup/artists.json) and stages (data/map/nibiru_map.json).
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

const ROOT = resolve(import.meta.dirname, '..', '..', '..')
const OUT = join(ROOT, 'schedule', 'contracts', 'fixtures')
const CLIPS = join(OUT, 'clips')
const SKIP_CLIPS = process.argv.includes('--skip-clips')

// ---------- types ----------
type Artist = { id: string; name: string; genre: string; venues: string[] }
type Slot = { id: string; stage_id: string; artist_id: string; artist: string; start: string; end: string; billing: number; lineup_version: number }
type Lineup = { label: string; date: string; gates_open?: string; note: string; source?: string; slots: Slot[] }
type Poi = { id: string; type: string; capacity?: number }
type Stayed = 'full' | 'part'
type Attendance = { user_id: string; slot_id: string; night: number; inferred: boolean; confirmed: boolean | null; stayed: Stayed | null; confirmed_at: string | null }
type NightRow = { user_id: string; night: number; stayed_after_last_set: boolean; between_sets: string | null; unplanned_slot_ids: string[] }
type Moment = { id: string; night: number; ts: string; poi_id: string; slot_id: string; artist_id: string; type: string; count: number; energy: number; duration_s: number; footage_id: string | null; clip_start: number | null; clip_end: number | null; source: string }

// ---------- helpers ----------
const readJson = <T>(p: string): T => JSON.parse(readFileSync(join(ROOT, p), 'utf8')) as T
const writeJson = (name: string, data: unknown) => {
  writeFileSync(join(OUT, name), JSON.stringify(data, null, 2) + '\n', 'utf8')
  console.log('  wrote', 'schedule/contracts/fixtures/' + name)
}
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error('fixture check failed: ' + msg)
}
/** Festival-clock minutes; times before 12:00 belong to the night after midnight. */
const clock = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return (h < 12 ? h + 24 : h) * 60 + m
}
const hhmm = (mins: number) => {
  const m = ((mins % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
const minutes = (s: Slot) => clock(s.end) - clock(s.start)
// mulberry32
function prng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = prng(20260718)
const pick = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1))
const roNum = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const enNum = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
/** Romanian plural: 1 → singular, 2–19 → "N pl", 20+ (and 0) → "N de pl" (on the last two digits). */
const roCount = (n: number, one: string, pl: string) => {
  if (n === 1) return one
  const r = n % 100
  return r >= 1 && r <= 19 ? `${n} ${pl}` : `${n} de ${pl}`
}
const nopti = (n: number) => roCount(n, 'o noapte', 'nopți')
const round1 = (x: number) => Math.round(x * 10) / 10

// ---------- David's data ----------
const artists = readJson<Artist[]>('data/lineup/artists.json')
const artistById = new Map(artists.map((a) => [a.id, a]))
const night3 = readJson<Lineup>('data/lineup/nibiru_day.json')
const map = readJson<{ pois: Poi[] }>('data/map/nibiru_map.json')
const stages = map.pois.filter((p) => p.type === 'stage')
const capacity = new Map(stages.map((s) => [s.id, s.capacity ?? 0]))
assert(stages.length === 4, 'map has 4 stages')
const placeTypes = new Set(map.pois.map((p) => p.type))

// ---------- fixture lineups (nights 1 and 2) ----------
// [stage, artist id, start, end, billing]. Same running-order pattern as David's night.
type Row = [string, string, string, string, number]
const N1: Row[] = [
  ['stage-A', 'artist-dj-faby', '18:00', '19:00', 1],
  ['stage-A', 'artist-keri-hilson', '19:15', '20:15', 1],
  ['stage-A', 'artist-eve', '20:30', '21:40', 2],
  ['stage-A', 'artist-busta-rhymes', '21:55', '23:05', 2],
  ['stage-A', 'artist-nicky-jam', '23:20', '00:50', 3],
  ['stage-A', 'artist-black-coffee', '01:05', '03:00', 2],
  ['stage-B', 'artist-lidia-buble', '19:00', '19:45', 1],
  ['stage-B', 'artist-alina-eremia', '20:00', '20:45', 1],
  ['stage-B', 'artist-smiley', '21:00', '22:00', 2],
  ['stage-B', 'artist-delia', '22:15', '23:15', 2],
  ['stage-B', 'artist-irina-rimes', '23:30', '00:30', 2],
  ['stage-C', 'artist-pepe', '20:00', '21:00', 2],
  ['stage-C', 'artist-bere-gratis', '21:15', '22:15', 1],
  ['stage-C', 'artist-adrian-minune', '22:30', '23:45', 3],
  ['stage-C', 'artist-vunk', '00:00', '01:30', 2],
  ['stage-D', 'artist-dracea', '20:00', '21:15', 2],
  ['stage-D', 'artist-frinculescu', '22:00', '23:15', 2],
]
const N2: Row[] = [
  ['stage-A', 'artist-dj-asto', '18:00', '19:00', 1],
  ['stage-A', 'artist-killa-fonic', '19:15', '20:15', 1],
  ['stage-A', 'artist-alex-velea', '20:30', '21:40', 2],
  ['stage-A', 'artist-fat-joe', '21:55', '23:05', 2],
  ['stage-A', 'artist-timbaland', '23:20', '00:50', 3],
  ['stage-A', 'artist-hugel', '01:05', '03:00', 2],
  ['stage-B', 'artist-florian-rus', '19:00', '19:45', 1],
  ['stage-B', 'artist-iraida', '20:00', '20:45', 1],
  ['stage-B', 'artist-the-motans', '21:00', '22:00', 2],
  ['stage-B', 'artist-holy-molly', '22:15', '23:15', 2],
  ['stage-B', 'artist-antonia', '23:30', '00:30', 2],
  ['stage-C', 'artist-holograf', '20:00', '21:00', 2],
  ['stage-C', 'artist-iuly-neamtu', '21:15', '22:15', 1],
  ['stage-C', 'artist-jean-de-la-craiova', '22:30', '23:45', 3],
  ['stage-C', 'artist-vali-vijelie', '00:00', '01:30', 2],
  ['stage-D', 'artist-bordea', '20:00', '21:15', 2],
  ['stage-D', 'artist-dracea', '22:00', '23:15', 2],
]
const weekday = (date: string) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(date + 'T12:00:00Z').getUTCDay()]
function buildLineup(night: number, date: string, rows: Row[]): Lineup {
  const slots = rows.map(([stage_id, artist_id, start, end, billing], i): Slot => {
    const a = artistById.get(artist_id)
    assert(a, `artist ${artist_id} exists`)
    assert(a.venues.includes(stage_id), `${artist_id} plays ${stage_id}`)
    return { id: `n${night}-slot-${String(i + 1).padStart(2, '0')}`, stage_id, artist_id, artist: a.name, start, end, billing, lineup_version: 1 }
  })
  const d = new Date(date + 'T12:00:00Z')
  const pretty = `${weekday(date)} ${d.getUTCDate()} July ${d.getUTCFullYear()}`
  return {
    label: `Night ${night}, ${pretty} (fixture running order)`,
    date,
    gates_open: night3.gates_open ?? '16:00',
    note: 'Fixture night. Artists and stages are from the real lineup and map; the running order is invented. Some resident DJs and comedians also play another night.',
    source: 'fixture',
    slots,
  }
}
const n1 = buildLineup(1, '2026-07-16', N1)
const n2 = buildLineup(2, '2026-07-17', N2)
const nights: Lineup[] = [n1, n2, night3]
const slotById = new Map<string, { slot: Slot; night: number }>()
nights.forEach((l, i) => l.slots.forEach((s) => slotById.set(s.id, { slot: s, night: i + 1 })))
for (const l of nights) {
  const seen = new Set<string>()
  for (const s of l.slots) {
    assert(!seen.has(s.artist_id), `${s.artist_id} only once in ${l.date}`)
    seen.add(s.artist_id)
    assert(capacity.has(s.stage_id), `stage ${s.stage_id} exists`)
    assert(clock(s.start) >= clock('18:00') && clock(s.end) <= clock('03:00') && clock(s.end) > clock(s.start), `${s.id} times`)
  }
  // no overlaps on a stage
  for (const st of capacity.keys()) {
    const ss = l.slots.filter((s) => s.stage_id === st).sort((a, b) => clock(a.start) - clock(b.start))
    for (let i = 1; i < ss.length; i++) assert(clock(ss[i].start) >= clock(ss[i - 1].end), `${ss[i].id} overlaps on stage`)
  }
}
/** slot id by night + artist (artists can repeat across nights, never within one). */
const slotOf = (night: number, artistId: string) => {
  const s = nights[night - 1].slots.find((x) => x.artist_id === artistId)
  assert(s, `night ${night} has ${artistId}`)
  return s.id
}

// ---------- profiles ----------
const seedUsers = readJson<{ id: string; name: string }[]>('schedule/data/users.json')
const firstName = (id: string) => {
  const u = seedUsers.find((x) => x.id === id)
  assert(u, `seed user ${id}`)
  return u.name.split(' ')[0]
}
const profiles = [
  { user_id: 'u_ana', display_name: firstName('u_ana'), age_band: '18-24', is_minor: false, country: 'RO', county: 'Cluj', city: 'Cluj-Napoca',
    reasons: ['gasca', 'festival'], genres: ['pop', 'latin', 'hip_hop'], interests: ['show_uri', 'artificii', 'restaurante'], group_type: 'gasca_fete', push_opt_in: true },
  { user_id: 'u_mihai', display_name: firstName('u_mihai'), age_band: '18-24', is_minor: false, country: 'RO', county: 'București', city: 'București',
    reasons: ['petrec', 'festival'], genres: ['hip_hop'], interests: ['show_uri', 'terasa_vip'], group_type: 'solo', push_opt_in: true },
  { user_id: 'u_teo', display_name: firstName('u_teo'), age_band: '25-34', is_minor: false, country: 'RO', county: 'Constanța', city: 'Constanța',
    reasons: ['relaxez'], genres: ['house', 'melodic', 'pop'], interests: ['plaja', 'piscina', 'restaurante'], group_type: 'cuplu', push_opt_in: true },
  { user_id: 'u_ioana', display_name: firstName('u_ioana'), age_band: '14-17', is_minor: true, country: 'RO', county: 'Brașov', city: 'Brașov',
    reasons: ['explorez', 'festival'], genres: ['pop', 'latin'], interests: ['show_uri', 'parc_distractii', 'shopping'], group_type: 'familie', push_opt_in: true },
]
const ALLOWED = {
  reasons: ['petrec', 'relaxez', 'festival', 'familia', 'explorez', 'gasca'],
  genres: ['techno', 'house', 'afrobeats', 'latin', 'pop', 'hip_hop', 'melodic', 'drum_and_bass'],
  interests: ['show_uri', 'restaurante', 'parc_distractii', 'artificii', 'plaja', 'terasa_vip', 'piscina', 'shopping'],
  group_type: ['solo', 'cuplu', 'gasca_fete', 'gasca_baieti', 'gasca_studenti', 'familie', 'vip', 'teambuilding'],
}
for (const p of profiles) {
  for (const k of ['reasons', 'genres', 'interests'] as const) for (const v of p[k]) assert(ALLOWED[k].includes(v), `${p.user_id} ${k} ${v}`)
  assert(ALLOWED.group_type.includes(p.group_type), `${p.user_id} group_type`)
}
// Seed friendships (schedule/server/src/seed.ts). Ioana's only friend is Ana.
const FRIENDS: Record<string, string[]> = {
  u_ana: ['u_mihai', 'u_teo', 'u_ioana'],
  u_mihai: ['u_ana', 'u_teo'],
  u_teo: ['u_ana', 'u_mihai'],
  u_ioana: ['u_ana'],
}
const USERS = ['u_ana', 'u_mihai', 'u_teo', 'u_ioana']

// ---------- favorites (artist ids) ----------
// A user's schedule for a night = that night's slots whose artist is a favorite.
const favorites: { user_id: string; artist_ids: string[] }[] = [
  { user_id: 'u_ana', artist_ids: ['artist-alina-eremia', 'artist-delia', 'artist-nicky-jam', 'artist-the-motans', 'artist-holy-molly', 'artist-theo-rose', 'artist-ozuna'] },
  { user_id: 'u_mihai', artist_ids: ['artist-dj-faby', 'artist-keri-hilson', 'artist-busta-rhymes', 'artist-nicky-jam', 'artist-dj-asto', 'artist-timbaland', 'artist-hugel', 'artist-ozuna'] },
  { user_id: 'u_teo', artist_ids: ['artist-delia', 'artist-vunk', 'artist-holograf', 'artist-antonia', 'artist-ozuna'] },
  { user_id: 'u_ioana', artist_ids: ['artist-alina-eremia', 'artist-nicky-jam', 'artist-holograf', 'artist-the-motans', 'artist-antonia', 'artist-emaa', 'artist-theo-rose', 'artist-ozuna'] },
]
const favOf = (uid: string) => favorites.find((f) => f.user_id === uid)!.artist_ids
const scheduleOf = (uid: string, night: number) =>
  nights[night - 1].slots.filter((s) => favOf(uid).includes(s.artist_id)).sort((a, b) => clock(a.start) - clock(b.start))

// ---------- answers on the night card (nights 1 and 2) ----------
// Per user per night: answer per scheduled artist (true = was there), unplanned artists, stayed per attended artist.
type Card = { yes: Record<string, Stayed>; no: string[]; unplanned: Record<string, Stayed>; stayed_after_last_set: boolean; between_sets: string | null }
const CARDS: Record<string, Record<number, Card>> = {
  u_ana: {
    1: { yes: { 'artist-alina-eremia': 'full', 'artist-nicky-jam': 'full' }, no: ['artist-delia'], unplanned: { 'artist-busta-rhymes': 'full' }, stayed_after_last_set: true, between_sets: 'bar' },
    2: { yes: { 'artist-the-motans': 'full' }, no: ['artist-holy-molly'], unplanned: { 'artist-dj-asto': 'full' }, stayed_after_last_set: false, between_sets: 'food' },
  },
  u_mihai: {
    1: { yes: { 'artist-dj-faby': 'full', 'artist-busta-rhymes': 'part', 'artist-nicky-jam': 'full' }, no: ['artist-keri-hilson'], unplanned: {}, stayed_after_last_set: true, between_sets: 'stage' },
    2: { yes: { 'artist-dj-asto': 'full', 'artist-hugel': 'full' }, no: ['artist-timbaland'], unplanned: {}, stayed_after_last_set: false, between_sets: 'stage' },
  },
  u_teo: {
    1: { yes: { 'artist-delia': 'part' }, no: ['artist-vunk'], unplanned: {}, stayed_after_last_set: false, between_sets: 'bar' },
    2: { yes: { 'artist-holograf': 'full' }, no: ['artist-antonia'], unplanned: {}, stayed_after_last_set: false, between_sets: 'food' },
  },
  u_ioana: {
    1: { yes: { 'artist-alina-eremia': 'full', 'artist-nicky-jam': 'full' }, no: [], unplanned: { 'artist-busta-rhymes': 'full' }, stayed_after_last_set: false, between_sets: 'food' },
    2: { yes: { 'artist-holograf': 'full', 'artist-the-motans': 'part' }, no: ['artist-antonia'], unplanned: { 'artist-dj-asto': 'full', 'artist-dracea': 'part' }, stayed_after_last_set: false, between_sets: 'experience' },
  },
}

const sets: Attendance[] = []
const nightRows: NightRow[] = []
for (const uid of USERS) {
  for (const night of [1, 2]) {
    const card = CARDS[uid][night]
    const sched = scheduleOf(uid, night)
    const schedArtists = sched.map((s) => s.artist_id)
    const answered = [...Object.keys(card.yes), ...card.no].sort()
    assert(JSON.stringify(answered) === JSON.stringify([...schedArtists].sort()), `${uid} n${night}: card answers = schedule (${schedArtists})`)
    const unplannedSlots = Object.keys(card.unplanned).map((a) => slotOf(night, a))
    for (const a of Object.keys(card.unplanned)) assert(!favOf(uid).includes(a), `${uid} unplanned ${a} is not a favorite`)
    // attended sets must not overlap by more than a part-set's worth (only 'part' sets may overlap)
    const attended = [...Object.entries(card.yes), ...Object.entries(card.unplanned)].map(([a, st]) => ({ s: nights[night - 1].slots.find((x) => x.id === slotOf(night, a))!, st }))
      .sort((x, y) => clock(x.s.start) - clock(y.s.start))
    for (let i = 1; i < attended.length; i++) {
      const prev = attended[i - 1], cur = attended[i]
      if (clock(cur.s.start) < clock(prev.s.end)) assert(prev.st === 'part' || cur.st === 'part', `${uid} n${night} overlap ${prev.s.id}/${cur.s.id} needs a part`)
    }
    const lastEnd = Math.max(...attended.map((x) => clock(x.s.end)))
    const confirmedAt = hhmm(lastEnd + 5 * pick(2, 8))
    for (const s of sched) {
      const yes = card.yes[s.artist_id]
      sets.push({ user_id: uid, slot_id: s.id, night, inferred: true, confirmed: !!yes, stayed: yes ?? null, confirmed_at: confirmedAt })
    }
    for (const [a, st] of Object.entries(card.unplanned))
      sets.push({ user_id: uid, slot_id: slotOf(night, a), night, inferred: false, confirmed: true, stayed: st, confirmed_at: confirmedAt })
    assert(card.between_sets === null || placeTypes.has(card.between_sets), `between_sets ${card.between_sets} is a map type`)
    nightRows.push({ user_id: uid, night, stayed_after_last_set: card.stayed_after_last_set, between_sets: card.between_sets, unplanned_slot_ids: unplannedSlots })
  }
  // Night 3: inferred from the schedule, not answered yet (left for the night card).
  const sched3 = scheduleOf(uid, 3)
  for (let i = 1; i < sched3.length; i++) assert(clock(sched3[i].start) >= clock(sched3[i - 1].end), `${uid} night-3 schedule overlaps`)
  for (const s of sched3) sets.push({ user_id: uid, slot_id: s.id, night: 3, inferred: true, confirmed: null, stayed: null, confirmed_at: null })
}
sets.sort((a, b) => a.night - b.night || USERS.indexOf(a.user_id) - USERS.indexOf(b.user_id) || clock(slotById.get(a.slot_id)!.slot.start) - clock(slotById.get(b.slot_id)!.slot.start))

// ---------- moments ----------
// [night, artist, ts, type, count, energy, clip seconds (null = no clip)]
type MRow = [number, string, string, string, number, number, number | null]
const MOMENTS: MRow[] = [
  [1, 'artist-delia', '22:50', 'jump', 8400, 2.8, 8],
  [1, 'artist-adrian-minune', '23:10', 'singalong', 3900, 3.1, null],
  [1, 'artist-nicky-jam', '00:05', 'jump', 10400, 3.5, 10],
  [2, 'artist-the-motans', '21:35', 'singalong', 8700, 2.7, null],
  [2, 'artist-jean-de-la-craiova', '23:15', 'singalong', 3950, 2.9, null],
  [2, 'artist-timbaland', '00:10', 'jump', 10100, 3.3, null],
  [2, 'artist-hugel', '01:45', 'surge', 9600, 2.6, null],
  [3, 'artist-inna', '22:40', 'singalong', 9800, 3.0, null],
  [3, 'artist-carla-s-dreams', '22:50', 'singalong', 8300, 2.7, null],
  [3, 'artist-tzanca-uraganu', '23:15', 'jump', 4000, 3.2, null],
  [3, 'artist-ozuna', '23:50', 'jump', 11000, 3.7, 12],
]
const PEAK_S = 4 // the moment sits 4 s into each placeholder clip
const stageCode = (poi: string) => poi.replace('stage-', 'stage')
const moments: Moment[] = []
const footage: { id: string; poi_id: string; night: number; path: string; festival_start_ts: string; offset_s: number; duration_s: number; status: string }[] = []
const perNight: Record<number, number> = {}
for (const [night, artistId, ts, type, count, energy, clipS] of MOMENTS) {
  const slotId = slotOf(night, artistId)
  const slot = slotById.get(slotId)!.slot
  perNight[night] = (perNight[night] ?? 0) + 1
  const id = `m_n${night}_${String(perNight[night]).padStart(4, '0')}`
  assert(clock(ts) >= clock(slot.start) && clock(ts) < clock(slot.end) && clock(ts) % 5 === 0, `${id} ts inside slot, 5-min step`)
  assert(count <= capacity.get(slot.stage_id)!, `${id} count <= capacity`)
  const footage_id = clipS === null ? null : `f_${stageCode(slot.stage_id)}_n${night}`
  if (footage_id && clipS !== null)
    footage.push({ id: footage_id, poi_id: slot.stage_id, night, path: `media/clips/${id}.mp4`, festival_start_ts: ts, offset_s: PEAK_S, duration_s: clipS, status: 'ready' })
  moments.push({
    id, night, ts, poi_id: slot.stage_id, slot_id: slotId, artist_id: artistId, type, count, energy,
    duration_s: 5 * pick(3, 6),
    footage_id, clip_start: clipS === null ? null : 0, clip_end: clipS, source: 'replay',
  })
}

// ---------- content ----------
const artistName = (id: string) => artistById.get(id)!.name
const captions = (m: Moment) => {
  const ro = `${roNum(m.count)} de oameni au sărit la ${artistName(m.artist_id)} 🔥 Noaptea ${m.night} la #{festival_hashtag}`
  const en = `${enNum(m.count)} people jumped at ${artistName(m.artist_id)} 🔥 Night ${m.night} at #{festival_hashtag}`
  return { tiktok_ro: ro, instagram_ro: ro, instagram_en: en, story_ro: ro }
}
const reelMoments = moments.filter((m) => m.night === 3).sort((a, b) => b.count * b.energy - a.count * a.energy).slice(0, 3)
const clipped = moments.filter((m) => m.footage_id)
const biggestN3 = moments.filter((m) => m.night === 3).sort((a, b) => b.count - a.count)[0]
assert(clipped.includes(biggestN3), 'biggest night-3 moment has a clip')
assert(clipped.every((m) => m.type === 'jump'), 'clipped moments are jumps (fallback caption says "au sărit")')
const content = [
  { id: 'c_n3_reel', night: 3, kind: 'reel', moment_ids: reelMoments.map((m) => m.id), video_path: 'media/clips/c_n3_reel.mp4', thumbnail_path: 'media/clips/c_n3_reel.jpg', captions: captions(reelMoments[0]), status: 'draft' },
  ...clipped.map((m) => ({ id: `c_${m.id}`, night: m.night, kind: 'clip', moment_ids: [m.id], video_path: `media/clips/${m.id}.mp4`, thumbnail_path: `media/clips/${m.id}.jpg`, captions: captions(m), status: 'draft' })),
]

// ---------- persona numbers (B4) ----------
const confirmedSets = (uid: string) => sets.filter((r) => r.user_id === uid && r.confirmed === true)
const genreOf = (slotId: string) => artistById.get(slotById.get(slotId)!.slot.artist_id)!.genre
const stats = (uid: string) => {
  const mine = confirmedSets(uid)
  const genreCount: Record<string, number> = {}
  for (const r of mine) genreCount[genreOf(r.slot_id)] = (genreCount[genreOf(r.slot_id)] ?? 0) + 1
  const [topGenre, topN] = Object.entries(genreCount).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]
  const topFull = mine.filter((r) => genreOf(r.slot_id) === topGenre && r.stayed === 'full').length
  const friendsAt = (slotId: string) => FRIENDS[uid].filter((f) => sets.some((r) => r.user_id === f && r.slot_id === slotId && r.confirmed === true))
  const sharedStrict = mine.filter((r) => friendsAt(r.slot_id).length >= 2).length
  const sharedAny = mine.filter((r) => friendsAt(r.slot_id).length >= 1).length
  const distinctFriends = new Set(mine.flatMap((r) => friendsAt(r.slot_id))).size
  const stagesSeen = new Set(mine.map((r) => slotById.get(r.slot_id)!.slot.stage_id))
  const nightsWithSets = new Set(mine.map((r) => r.night))
  const nr = nightRows.filter((r) => r.user_id === uid)
  const mins = mine.reduce((t, r) => t + minutes(slotById.get(r.slot_id)!.slot) * (r.stayed === 'part' ? 0.5 : 1), 0)
  const headliners = mine.filter((r) => slotById.get(r.slot_id)!.slot.billing === 3).length
  return {
    sets: mine.length, minutes: mins, hours: round1(mins / 60), nights: nightsWithSets.size, stages: stagesSeen.size, genreCount, topGenre, topN, topShare: topN / mine.length,
    topFullShare: topFull / topN, sharedStrict, sharedAny, distinctFriends, stayedAfterNights: nr.filter((r) => r.stayed_after_last_set).length,
    chillNights: nr.filter((r) => ['bar', 'food', 'experience'].includes(r.between_sets ?? '')).length, setsPerNight: mine.length / 2, headliners,
    favorites: favOf(uid).length,
  }
}
const S = Object.fromEntries(USERS.map((u) => [u, stats(u)])) as Record<string, ReturnType<typeof stats>>
const maxSets = Math.max(...USERS.map((u) => S[u].sets))
// u_mihai: front_row_fan (latin), twist
assert(S.u_mihai.topGenre === 'latin_global_pop' && S.u_mihai.topShare >= 0.75 && S.u_mihai.topFullShare >= 0.8, 'mihai front_row_fan latin')
assert(S.u_mihai.stayedAfterNights < 2 && S.u_mihai.sets < maxSets, 'mihai is not a revealed partymaker')
assert(S.u_mihai.distinctFriends < 2 && S.u_mihai.sharedStrict === 0, 'mihai is not a gasca leader')
// u_ana: gasca_leader
assert(S.u_ana.sharedStrict / S.u_ana.sets >= 0.6 && S.u_ana.distinctFriends >= 2, 'ana gasca_leader')
assert(S.u_ana.topShare < 0.6 && S.u_ana.stages < 4, 'ana not front_row_fan / explorer')
// u_teo: chill_mode
assert(S.u_teo.setsPerNight <= 1 && S.u_teo.chillNights === 2 && S.u_teo.sets < 3, 'teo chill_mode (declared, <3 confirmed)')
assert(S.u_teo.favorites > 4 && S.u_teo.sharedAny === 0, 'teo not headliner_hunter (declared) / gasca')
// u_ioana: explorer
assert(S.u_ioana.stages === 4 && S.u_ioana.topShare < 0.6 && S.u_ioana.stayedAfterNights === 0 && S.u_ioana.distinctFriends < 2, 'ioana explorer')
for (const u of USERS) assert(S[u].headliners / S[u].sets < 0.5, `${u} not headliner_hunter`)

// Every demo user: a confirmed moment on nights 1–2, and a clipped night-3 moment in their night-3 schedule.
const userMoment = (uid: string) =>
  moments.filter((m) => m.night <= 2 && confirmedSets(uid).some((r) => r.slot_id === m.slot_id)).sort((a, b) => b.count - a.count)[0]
const unlock3 = (uid: string) => moments.filter((m) => m.night === 3 && sets.some((r) => r.user_id === uid && r.night === 3 && r.slot_id === m.slot_id))
for (const u of USERS) {
  const m = userMoment(u)
  assert(m && m.footage_id, `${u} has a clipped confirmed moment on nights 1–2`)
  assert(unlock3(u).some((x) => x.footage_id), `${u} unlocks a night-3 clip`)
}

// ---------- Wrapped payloads (spec section 7) ----------
// Lineup genre labels from schedule/contracts/genre_map.json (fallback if that file is missing).
const GENRE_LABEL: Record<string, string> = existsSync(join(ROOT, 'schedule', 'contracts', 'genre_map.json'))
  ? readJson<{ labels: Record<string, string> }>('schedule/contracts/genre_map.json').labels
  : { latin_global_pop: 'Latin' }
const ONBOARDING_LABEL: Record<string, string> = { hip_hop: 'hip-hop' }
const FESTIVAL_NIGHTS = nights.length
const clipLenMs = (m: Moment) => (m.clip_end ?? 0) * 1000
const topArtists = (uid: string) => {
  const rows = confirmedSets(uid).map((r) => {
    const s = slotById.get(r.slot_id)!.slot
    const mins = minutes(s) * (r.stayed === 'part' ? 0.5 : 1)
    const nMoments = moments.filter((m) => m.slot_id === r.slot_id).length
    return { name: s.artist, mins, nMoments, order: r.night * 10000 + clock(s.start) }
  })
  return rows.sort((a, b) => b.mins - a.mins || b.nMoments - a.nMoments || a.order - b.order).slice(0, 3).map((r) => r.name)
}
const PERSONA: Record<string, { label: string; genre: string | null; declared: string; twist: boolean; copy: string }> = {
  u_mihai: {
    label: 'front_row_fan', genre: S.u_mihai.topGenre, declared: 'partymaker', twist: true,
    copy: `Ai zis că asculți ${ONBOARDING_LABEL.hip_hop}. Ai fost la ${S.u_mihai.topN} seturi de ${GENRE_LABEL[S.u_mihai.topGenre]}. Bine ai venit, Front-Row Fan · ${GENRE_LABEL[S.u_mihai.topGenre]}.`,
  },
  u_ana: {
    label: 'gasca_leader', genre: null, declared: 'gasca_leader', twist: false,
    copy: `Ai fost la ${S.u_ana.sharedStrict} din ${S.u_ana.sets} seturi cu cel puțin doi prieteni. Nu te-ai mișcat niciodată fără gașcă.`,
  },
  u_teo: {
    label: 'chill_mode', genre: null, declared: 'chill_mode', twist: false,
    copy: `${S.u_teo.sets} seturi în ${nopti(S.u_teo.nights)}, iar între ele barurile și locurile de mâncare au fost scena ta principală.`,
  },
  u_ioana: {
    label: 'explorer', genre: null, declared: 'explorer', twist: false,
    copy: `Ai văzut toate cele ${S.u_ioana.stages} scene cel puțin o dată.`,
  },
}
const whenOf = (m: Moment) => `Noaptea ${m.night}, ${m.ts}`
const wrapped = (uid: string) => {
  const p = profiles.find((x) => x.user_id === uid)!
  const s = S[uid]
  const m = userMoment(uid)
  const per = PERSONA[uid]
  const setsInNights = s.nights === 1 ? `${roCount(s.sets, 'un set', 'seturi')} într-o noapte` : `${roCount(s.sets, 'un set', 'seturi')} în ${nopti(s.nights)}`
  const numbers = [
    { value: s.sets, label: s.sets === 1 ? 'set' : 'seturi' },
    { value: s.hours, label: 'ore de muzică' },
    { value: s.stages, label: s.stages === 1 ? 'scenă' : 'scene' },
    { value: s.nights, label: s.nights === 1 ? 'noapte' : 'nopți' },
  ]
  return {
    user_id: uid,
    scope: 'festival',
    locale: 'ro',
    cards: [
      { type: 'intro', duration_ms: 0, palette: 'pink', props: { title: '{festival_name}', subtitle: nopti(FESTIVAL_NIGHTS), name: p.display_name, cta: 'Hai!' } },
      { type: 'big_number', duration_ms: 6000, palette: 'sunset', props: { value: s.hours, unit: 'ore de muzică live', sub: setsInNights } },
      { type: 'moment', duration_ms: Math.min(12000, clipLenMs(m)), props: { moment_id: m.id, count: m.count, artist: artistName(m.artist_id), verb: 'au sărit la', when: whenOf(m), video: `media/clips/${m.id}.mp4`, badge: 'Ai fost acolo.' } },
      { type: 'persona', duration_ms: 7000, palette: 'persona', props: per },
      { type: 'summary', duration_ms: 6000, props: {
        name: p.display_name, persona: per.label, genre: per.genre, numbers, top_artists: topArtists(uid),
        // Minor rule: the share card leaves out set times and stage names.
        moment: { artist: artistName(m.artist_id), when: p.is_minor ? null : whenOf(m) },
      } },
      { type: 'outro', duration_ms: 0, palette: 'pink', props: { title: 'Asta a fost {festival_name}', buttons: ['Vezi highlights', 'Ne vedem data viitoare'] } },
    ],
    share: { summary_png: null },
  }
}

// ---------- write ----------
mkdirSync(join(OUT, 'wrapped'), { recursive: true })
mkdirSync(CLIPS, { recursive: true })
console.log('[fixtures] writing JSON')
writeJson('lineup_n1.json', n1)
writeJson('lineup_n2.json', n2)
writeJson('profiles.json', profiles)
writeJson('favorites.json', favorites)
writeJson('attendance.json', { sets, nights: nightRows })
writeJson('moments.json', moments)
writeJson('footage.json', footage)
writeJson('content.json', content)
for (const u of USERS) writeJson(`wrapped/${u}.json`, wrapped(u))

// Final reference check: every id points at something real.
for (const r of sets) assert(slotById.has(r.slot_id), `attendance slot ${r.slot_id}`)
for (const r of nightRows) for (const sid of r.unplanned_slot_ids) assert(slotById.get(sid)?.night === r.night, `unplanned ${sid}`)
for (const m of moments) {
  const s = slotById.get(m.slot_id)!.slot
  assert(s.artist_id === m.artist_id && s.stage_id === m.poi_id, `moment ${m.id} matches its slot`)
}
for (const f of favorites) for (const a of f.artist_ids) assert(artistById.has(a), `favorite ${a}`)

// ---------- placeholder clips (ffmpeg) ----------
// Abstract stage lights pulsing over a bobbing crowd silhouette, quiet synthetic audio bed. No text, no logos.
type Look = { file: string; seconds: number; bpm: number; c1: [number, number, number]; c2: [number, number, number]; haze: [number, number, number]; hz: number; seed: number }
const looks: Look[] = [
  { file: 'm_n1_0003', seconds: 10, bpm: 96, c1: [1.0, 0.15, 0.75], c2: [1.0, 0.55, 0.1], haze: [0.2, 0.04, 0.16], hz: 220, seed: 11 },
  { file: 'm_n1_0001', seconds: 8, bpm: 110, c1: [1.0, 0.7, 0.15], c2: [0.2, 0.9, 0.45], haze: [0.16, 0.1, 0.04], hz: 196, seed: 12 },
  { file: 'm_n3_0004', seconds: 12, bpm: 100, c1: [0.6, 0.2, 1.0], c2: [0.1, 0.85, 1.0], haze: [0.1, 0.05, 0.22], hz: 247, seed: 13 },
  { file: 'c_n3_reel', seconds: 12, bpm: 120, c1: [1.0, 0.25, 0.55], c2: [0.25, 0.4, 1.0], haze: [0.18, 0.06, 0.2], hz: 262, seed: 14 },
]
for (const m of clipped) assert(looks.some((l) => l.file === m.id && l.seconds === m.clip_end), `clip for ${m.id}`)
function makeClip(l: Look) {
  const beat = l.bpm / 60
  const L1 = `exp(-((X-135-90*sin(T*0.9))^2+(Y-130-30*sin(T*1.7))^2)/1800)`
  const L2 = `exp(-((X-135+90*sin(T*1.1))^2+(Y-175)^2)/2600)`
  const pulse = `(0.55+0.45*pow(sin(PI*T*${beat}),2))`
  const crowd = `if(gt(Y,372-18*sqrt(abs(sin(PI*X/26)))+5*sin(2*PI*T*${beat}+floor(X/26)*1.7)),0.06,1)`
  const ch = (i: number) => `255*min(1,(${l.c1[i]}*${L1}+${l.c2[i]}*${L2})*${pulse}+${l.haze[i]}*(1-Y/480))*${crowd}`
  const v = `[0:v]geq=r='${ch(0)}':g='${ch(1)}':b='${ch(2)}',scale=540:960:flags=bicubic,fade=t=in:d=0.5,fade=t=out:st=${l.seconds - 0.5}:d=0.5,format=yuv420p[v]`
  const a = `[1:a][2:a]amix=inputs=2:normalize=0,lowpass=f=6000,afade=t=in:d=0.5,afade=t=out:st=${l.seconds - 0.7}:d=0.7[a]`
  const kick = `0.22*sin(2*PI*52*t)*exp(-14*mod(t,${(60 / l.bpm).toFixed(4)}))`
  const pad = `0.025*sin(2*PI*${l.hz}*t)*(0.6+0.4*sin(2*PI*0.25*t))+0.02*sin(2*PI*${(l.hz * 1.5).toFixed(1)}*t)`
  const mp4 = join(CLIPS, l.file + '.mp4')
  const bitexact = ['-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact', '-map_metadata', '-1']
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=black:s=270x480:r=24:d=${l.seconds}`,
    '-f', 'lavfi', '-i', `aevalsrc='${kick}+${pad}':s=44100:d=${l.seconds}`,
    '-f', 'lavfi', '-i', `anoisesrc=c=pink:a=0.015:seed=${l.seed}:d=${l.seconds}:r=44100`,
    '-filter_complex', `${v};${a}`, '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '30', '-threads', '1', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
    '-c:a', 'aac', '-b:a', '64k', '-ac', '2', '-movflags', '+faststart', ...bitexact, '-t', String(l.seconds), mp4,
  ], { stdio: 'inherit' })
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(PEAK_S), '-i', mp4, '-frames:v', '1', '-q:v', '4', ...bitexact, join(CLIPS, l.file + '.jpg')], { stdio: 'inherit' })
  const kb = Math.round(statSync(mp4).size / 1024)
  assert(kb < 600, `${l.file}.mp4 under 600 KB (${kb} KB)`)
  console.log(`  wrote schedule/contracts/fixtures/clips/${l.file}.mp4 (${kb} KB) + .jpg`)
}
if (SKIP_CLIPS) console.log('[fixtures] --skip-clips: clips left as they are' + (existsSync(join(CLIPS, 'c_n3_reel.mp4')) ? '' : ' (none built yet)'))
else {
  console.log('[fixtures] rendering clips with ffmpeg (about 30 s each)')
  for (const l of looks) makeClip(l)
}

// ---------- summary ----------
console.log('[fixtures] personas (nights 1–2 confirmed):')
for (const u of USERS) {
  const s = S[u]
  console.log(`  ${u}: ${PERSONA[u].label} | sets ${s.sets}, ${s.hours} h, stages ${s.stages}, top ${s.topGenre} ${s.topN}/${s.sets} (full ${Math.round(s.topFullShare * 100)}%), shared≥2 friends ${s.sharedStrict}/${s.sets}, shared any ${s.sharedAny}/${s.sets}, stayed-after ${s.stayedAfterNights}, chill nights ${s.chillNights} | moment ${userMoment(u).id} | night-3 unlock ${unlock3(u).map((m) => m.id).join(',')}`)
}
console.log('[fixtures] done')
