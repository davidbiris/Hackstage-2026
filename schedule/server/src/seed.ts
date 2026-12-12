// Demo seed. Replace this file (or its body) to seed different profiles/relations.
// Runs only when the users table is empty (i.e. on a fresh DB).
import type { DatabaseSync } from 'node:sqlite'
import type { DataSource } from './data/source.ts'

export function seedIfEmpty(db: DatabaseSync, ds: DataSource): void {
  const n = (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n
  if (n > 0) return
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
    ['g_nibiru', 'Gașca de la Nibiru', 'u_ana', ['u_mihai', 'u_teo']],
    ['g_colegii', 'Colegii', 'u_ana', ['u_ioana']],
  ]
  for (const [id, name, owner, members] of groups) {
    addGroup.run(id, name, owner, now)
    ;[owner, ...members].forEach((m, i) => addMember.run(id, m, i))
  }

  // Mock favorites were per artist; map them to that artist's slots.
  const favArtists: Record<string, string[]> = {
    u_ana: ['a1', 'a7', 'a4', 'a8', 'a10'],
    u_mihai: ['a2', 'a5', 'a8', 'a6'],
    u_teo: ['a9', 'a4', 'a12', 'a10'],
    u_ioana: ['a14', 'a11', 'a15', 'a16'],
  }
  const addFav = db.prepare('INSERT OR IGNORE INTO favorites (user_id, slot_id) VALUES (?,?)')
  for (const [uid, arts] of Object.entries(favArtists))
    for (const s of world.slots) if (arts.includes(s.artist_id)) addFav.run(uid, s.id)
  console.log('[seed] seeded demo data')
}
