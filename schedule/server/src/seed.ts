// Demo seed. Replace this file (or its body) to seed different profiles/relations.
// Runs on a fresh DB, and again (wiping every row) whenever SEED_VERSION is bumped,
// e.g. because the lineup's slot ids changed. The version lives in PRAGMA user_version.
import type { DatabaseSync } from 'node:sqlite'
import type { DataSource } from './data/source.ts'

const SEED_VERSION = 2
const TABLES = ['favorites', 'group_members', 'groups', 'friendships', 'friend_requests', 'users']

export function seed(db: DatabaseSync, ds: DataSource): void {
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

  const addUser = db.prepare('INSERT INTO users (id, name, avatar_seed, created_at) VALUES (?,?,?,?)')
  for (const u of ds.getSeedUsers()) addUser.run(u.id, u.name, u.avatar_seed ?? u.id, now)

  const friend = db.prepare('INSERT OR IGNORE INTO friendships (user_id, friend_id) VALUES (?,?)')
  const req = db.prepare('INSERT INTO friend_requests (id, from_user_id, to_user_id, status, created_at) VALUES (?,?,?,?,?)')
  const pairs: [string, string][] = [
    ['u_ana', 'u_mihai'], ['u_ana', 'u_teo'], ['u_ana', 'u_ioana'], ['u_mihai', 'u_teo'],
  ]
  pairs.forEach(([a, b], i) => {
    friend.run(a, b); friend.run(b, a)
    req.run(`fr_seed_${i}`, a, b, 'accepted', now)
  })

  const addGroup = db.prepare('INSERT INTO groups (id, name, owner_id, created_at) VALUES (?,?,?,?)')
  const addMember = db.prepare('INSERT INTO group_members (group_id, user_id, seq) VALUES (?,?,?)')
  const groups: [string, string, string, string[]][] = [
    ['g_gasca', 'Gașca', 'u_ana', ['u_mihai', 'u_teo']],
    ['g_colegii', 'Colegii', 'u_ana', ['u_ioana']],
  ]
  for (const [id, name, owner, members] of groups) {
    addGroup.run(id, name, owner, now)
    ;[owner, ...members].forEach((m, i) => addMember.run(id, m, i))
  }

  // Favorites per artist (ids from the lineup data), mapped to that artist's slots on the demo night.
  const favArtists: Record<string, string[]> = {
    u_ana: ['artist-clean-bandit', 'artist-theo-rose', 'artist-inna', 'artist-ozuna', 'artist-hugel'],
    u_mihai: ['artist-theo-rose', 'artist-carla-s-dreams', 'artist-ozuna', 'artist-puya'],
    u_teo: ['artist-jador', 'artist-carla-s-dreams', 'artist-ozuna', 'artist-luis-gabriel'],
    u_ioana: ['artist-micutu', 'artist-bordea', 'artist-tzanca-uraganu', 'artist-hugel'],
  }
  const addFav = db.prepare('INSERT OR IGNORE INTO favorites (user_id, slot_id) VALUES (?,?)')
  for (const [uid, arts] of Object.entries(favArtists))
    for (const s of world.slots) if (arts.includes(s.artist_id)) addFav.run(uid, s.id)

  db.exec(`PRAGMA user_version = ${SEED_VERSION}`)
  if (n > 0) { db.exec('VACUUM'); db.exec('PRAGMA wal_checkpoint(TRUNCATE)') }
  console.log('[seed] seeded demo data')
}
