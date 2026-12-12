// Seed: the users the DataSource gives (David's simulated attendees, or the test users), with their lineup,
// profile and, for simulated attendees, the night they had in the simulation.
// Runs on a fresh DB, and again (wiping every row) whenever SEED_VERSION is bumped,
// e.g. because the lineup's slot ids changed. The version lives in PRAGMA user_version.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DatabaseSync } from 'node:sqlite'
import type { DataSource, SeedUser } from './data/source.ts'

const SEED_VERSION = 4
const TABLES = ['wrapped_events', 'attendance', 'attendance_nights', 'content_overrides', 'profiles', 'favorites', 'group_members', 'groups', 'friendships', 'friend_requests', 'users']

const here = path.dirname(fileURLToPath(import.meta.url))
const readJson = <T>(file: string, fallback: T): T => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T } catch { return fallback }
}
const readFixture = <T>(dir: string | null, name: string, fallback: T): T => (dir ? readJson(path.join(dir, name), fallback) : fallback)

type Relations = { friends?: [string, string][]; groups?: { id: string; name: string; owner_id: string; member_ids: string[] }[] }

/** Onboarding genres (schedule/contracts/genre_map.json keys) for a simulated taste: the lineup genres the
 *  profile likes most, mapped back to the first onboarding genre that covers each. At most three. */
function genresOf(taste: Record<string, number>, map: Record<string, string[]>): string[] {
  const out: string[] = []
  for (const [genre] of Object.entries(taste).sort((a, b) => b[1] - a[1])) {
    const g = Object.keys(map).find((k) => map[k].includes(genre))
    if (g && !out.includes(g)) out.push(g)
    if (out.length >= 3) break
  }
  return out
}

/** The onboarding profile of a simulated attendee: only what David's profile says. No reasons or interests. */
function simProfile(u: SeedUser, genreMap: Record<string, string[]>) {
  const s = u.sim!
  return {
    user_id: u.id, display_name: u.name, age_band: s.age_band, is_minor: s.age_band === '16-17',
    country: s.origin === 'abroad' ? '' : 'RO',
    ...(s.origin === 'Constanța county' ? { county: 'Constanța' } : s.origin === 'Bucharest' ? { city: 'București' } : {}),
    reasons: [], genres: genresOf(s.taste, genreMap), interests: [],
    group_type: s.group_size <= 1 ? 'singur' : s.group_size === 2 ? 'cuplu' : 'gasca_prieteni',
    push_opt_in: true,
  }
}

/**
 * The simulated attendees' night: the sets they chose are the sets they went to in David's simulation,
 * so they are stored as that night's answered card ("Am fost", whole set). Skips users who already
 * answered the night. Called by the seed and after a demo reset.
 */
export function seedSimAttendance(db: DatabaseSync, ds: DataSource): number {
  const night = ds.getWorld().night
  const slots = new Set(ds.getWorld().slots.map((s) => s.id))
  const answered = db.prepare('SELECT 1 FROM attendance_nights WHERE user_id = ? AND night = ?')
  const exists = db.prepare('SELECT 1 FROM users WHERE id = ?')
  const addSet = db.prepare('INSERT OR IGNORE INTO attendance (user_id, night, slot_id, inferred, confirmed, stayed, confirmed_at) VALUES (?,?,?,1,1,?,?)')
  const addNight = db.prepare('INSERT INTO attendance_nights (user_id, night, stayed_after_last_set, between_sets, unplanned_slot_ids, answered_at) VALUES (?,?,NULL,NULL,?,?)')
  let n = 0
  for (const u of ds.getSeedUsers()) {
    if (!u.sim || !exists.get(u.id) || answered.get(u.id, night)) continue
    for (const id of u.sim.chosen_slots) if (slots.has(id)) addSet.run(u.id, night, id, 'full', 'simulare')
    addNight.run(u.id, night, '[]', new Date().toISOString())
    n++
  }
  return n
}

const simSignature = (users: SeedUser[]) => JSON.stringify(Object.fromEntries(users.filter((u) => u.sim).map((u) => [u.id, [...u.sim!.chosen_slots].sort()])))
const SIM_KEY = 'sim_users'
const storeSignature = (db: DatabaseSync, sig: string) =>
  db.prepare('INSERT INTO admin_settings (key, value) VALUES (?,?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(SIM_KEY, sig)

/** One simulated attendee's rows: the user, their lineup (the chosen sets) and their profile. */
function putSimUser(db: DatabaseSync, u: SeedUser, slotIds: Set<string>, genreMap: Record<string, string[]>, now: string) {
  db.prepare('INSERT OR IGNORE INTO users (id, name, avatar_seed, created_at) VALUES (?,?,?,?)').run(u.id, u.name, u.avatar_seed ?? u.id, now)
  db.prepare('DELETE FROM favorites WHERE user_id = ?').run(u.id)
  const addFav = db.prepare('INSERT OR IGNORE INTO favorites (user_id, slot_id) VALUES (?,?)')
  for (const id of u.sim!.chosen_slots) if (slotIds.has(id)) addFav.run(u.id, id)
  db.prepare('INSERT OR REPLACE INTO profiles (user_id, json) VALUES (?,?)').run(u.id, JSON.stringify(simProfile(u, genreMap)))
}
const readGenreMap = () => readJson<{ map?: Record<string, string[]> }>(path.resolve(here, '../../contracts/genre_map.json'), {}).map ?? {}

/**
 * Keeps the simulated attendees in step with David's profiles, which he rebuilds whenever the lineup
 * changes. Attendees no longer picked are removed, new ones are added, and one whose chosen sets changed
 * gets the new lineup and the new simulated night. Everything else stays: people who made a profile in
 * the app, friendships among the remaining users, Creators approvals. Returns what changed, or null when
 * the DataSource gives no simulated users or nothing changed.
 */
export function syncSimUsers(db: DatabaseSync, ds: DataSource): { added: number; removed: number; updated: number } | null {
  const users = ds.getSeedUsers().filter((u) => u.sim)
  if (!users.length) return null
  const sig = simSignature(users)
  const stored = (db.prepare('SELECT value FROM admin_settings WHERE key = ?').get(SIM_KEY) as { value: string } | undefined)?.value
  if (stored === sig) return null
  // First run on a database seeded before signatures existed: take the lineups stored for those users.
  const before: Record<string, string[]> = stored ? JSON.parse(stored) : Object.fromEntries(
    (db.prepare("SELECT id FROM users WHERE id LIKE 'u_p\\_%' ESCAPE '\\'").all() as { id: string }[])
      .map((r) => [r.id, (db.prepare('SELECT slot_id FROM favorites WHERE user_id = ? ORDER BY slot_id').all(r.id) as { slot_id: string }[]).map((x) => x.slot_id)]))
  const night = ds.getWorld().night
  const slotIds = new Set(ds.getWorld().slots.map((s) => s.id))
  const genreMap = readGenreMap()
  const now = new Date().toISOString()
  const wanted = new Set(users.map((u) => u.id))
  let added = 0, removed = 0, updated = 0
  db.exec('BEGIN')
  try {
    for (const id of Object.keys(before)) {
      if (wanted.has(id)) continue
      removed += Number(db.prepare('DELETE FROM users WHERE id = ?').run(id).changes) // rows of theirs go with them (ON DELETE CASCADE)
    }
    for (const u of users) {
      const had = before[u.id]
      const chosen = [...u.sim!.chosen_slots].sort()
      if (had && JSON.stringify(had) === JSON.stringify(chosen)) continue
      putSimUser(db, u, slotIds, genreMap, now)
      db.prepare('DELETE FROM attendance WHERE user_id = ? AND night = ?').run(u.id, night)
      db.prepare('DELETE FROM attendance_nights WHERE user_id = ? AND night = ?').run(u.id, night)
      if (had) updated++; else added++
    }
    seedSimAttendance(db, ds)
    storeSignature(db, sig)
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  if (added || removed || updated) console.log(`[seed] simulated attendees follow the rebuilt profiles: ${added} added, ${removed} removed, ${updated} with a new lineup`)
  return { added, removed, updated }
}

export function seed(db: DatabaseSync, ds: DataSource, fixturesDir: string | null = process.env.FIXTURES_DIR ?? null): void {
  const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  const n = (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n
  if (version >= SEED_VERSION && n > 0) return
  if (n > 0) {
    console.log(`[seed] seed version ${version} -> ${SEED_VERSION}: wiping demo data`)
    db.exec('PRAGMA secure_delete = ON')
    for (const t of TABLES) db.exec(`DELETE FROM ${t}`)
  }
  const now = new Date().toISOString()
  const world = ds.getWorld()
  const users = ds.getSeedUsers()
  const known = new Set(users.map((u) => u.id))

  const addUser = db.prepare('INSERT INTO users (id, name, avatar_seed, created_at) VALUES (?,?,?,?)')
  for (const u of users) addUser.run(u.id, u.name, u.avatar_seed ?? u.id, now)

  // Friendships and groups exist only in the test fixtures (relations.json): the simulation has none.
  const rel = readFixture<Relations>(fixturesDir, 'relations.json', {})
  const friend = db.prepare('INSERT OR IGNORE INTO friendships (user_id, friend_id) VALUES (?,?)')
  const req = db.prepare('INSERT INTO friend_requests (id, from_user_id, to_user_id, status, created_at) VALUES (?,?,?,?,?)')
  ;(rel.friends ?? []).forEach(([a, b], i) => {
    if (!known.has(a) || !known.has(b)) return
    friend.run(a, b); friend.run(b, a)
    req.run(`fr_seed_${i}`, a, b, 'accepted', now)
  })
  const addGroup = db.prepare('INSERT INTO groups (id, name, owner_id, created_at) VALUES (?,?,?,?)')
  const addMember = db.prepare('INSERT INTO group_members (group_id, user_id, seq) VALUES (?,?,?)')
  for (const g of rel.groups ?? []) {
    if (![g.owner_id, ...g.member_ids].every((id) => known.has(id))) continue
    addGroup.run(g.id, g.name, g.owner_id, now)
    ;[g.owner_id, ...g.member_ids].forEach((m, i) => addMember.run(g.id, m, i))
  }

  const addFav = db.prepare('INSERT OR IGNORE INTO favorites (user_id, slot_id) VALUES (?,?)')
  const addProfile = db.prepare('INSERT OR REPLACE INTO profiles (user_id, json) VALUES (?,?)')

  // Simulated attendees (David's profiles): their lineup is the sets they chose, their profile what he says about them.
  const slotIds = new Set(world.slots.map((s) => s.id))
  const genreMap = readGenreMap()
  for (const u of users) if (u.sim) putSimUser(db, u, slotIds, genreMap, now)
  if (users.some((u) => u.sim)) storeSignature(db, simSignature(users))
  const simNights = seedSimAttendance(db, ds)

  // Test fixtures (only with a fixtures folder): favorites.json lists artist ids (a user's schedule = the demo
  // night's slots of those artists), profiles.json the onboarding profiles.
  const favArtists = readFixture<{ user_id: string; artist_ids: string[] }[]>(fixturesDir, 'favorites.json', [])
  for (const { user_id, artist_ids } of favArtists) {
    if (!known.has(user_id)) continue
    for (const s of world.slots) if (artist_ids.includes(s.artist_id)) addFav.run(user_id, s.id)
  }
  for (const p of readFixture<{ user_id: string }[]>(fixturesDir, 'profiles.json', []))
    if (known.has(p.user_id)) addProfile.run(p.user_id, JSON.stringify(p))

  db.exec(`PRAGMA user_version = ${SEED_VERSION}`)
  if (n > 0) { db.exec('VACUUM'); db.exec('PRAGMA wal_checkpoint(TRUNCATE)') }
  console.log(`[seed] seeded ${users.length} users${simNights ? `, ${simNights} with their simulated night` : ''}`)
}
