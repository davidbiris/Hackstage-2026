// Attendance: fixture rows (schedule/contracts/fixtures/attendance.json, never written) merged with the
// night-card answers stored in SQLite. No location of any kind: a set is inferred only from the
// user's schedule, and confirmed only by the user.
import type { DatabaseSync } from 'node:sqlite'
import type { AttendanceRow, ContentData, NightRow, NightSlot, Profile, Stayed } from './data.ts'

type DbAttendance = { user_id: string; night: number; slot_id: string; inferred: number; confirmed: number | null; stayed: string | null; confirmed_at: string | null }
type DbNight = { user_id: string; night: number; stayed_after_last_set: number | null; between_sets: string | null; unplanned_slot_ids: string }

/** Place types the night card may offer for "between sets", in this order. */
export const BETWEEN_SETS_TYPES = ['bar', 'food', 'experience', 'shop', 'stage'] as const

const toBool = (v: number | null) => (v === null ? null : v !== 0)
const fromBool = (v: boolean | null) => (v === null ? null : v ? 1 : 0)

/** The favorited slot ids of a user (our DB, demo night). */
export const dbFavorites = (db: DatabaseSync, userId: string) =>
  (db.prepare('SELECT slot_id FROM favorites WHERE user_id = ?').all(userId) as { slot_id: string }[]).map((r) => r.slot_id)

export const friendIds = (db: DatabaseSync, userId: string) =>
  (db.prepare('SELECT friend_id FROM friendships WHERE user_id = ? ORDER BY friend_id').all(userId) as { friend_id: string }[]).map((r) => r.friend_id)

export const allUserIds = (db: DatabaseSync) =>
  (db.prepare('SELECT id FROM users ORDER BY id').all() as { id: string }[]).map((r) => r.id)

export function getProfile(db: DatabaseSync, userId: string): Profile | null {
  const r = db.prepare('SELECT json FROM profiles WHERE user_id = ?').get(userId) as { json: string } | undefined
  return r ? (JSON.parse(r.json) as Profile) : null
}

/**
 * B2: the sets inferred as attended = the user's schedule for that night. That is the only input.
 * Demo night: the slots of the user's favorited artists in our DB. Other (fixture) nights: the
 * fixture's inferred rows. Returned unanswered (confirmed/stayed null).
 */
export function inferAttendance(db: DatabaseSync, cd: ContentData, userId: string, night: number): AttendanceRow[] {
  const blank = (slot_id: string): AttendanceRow => ({ user_id: userId, slot_id, night, inferred: true, confirmed: null, stayed: null, confirmed_at: null })
  if (night === cd.demoNight()) {
    const slots = cd.slots(night)
    const bySlot = new Map(slots.map((s) => [s.slot_id, s.artist_id]))
    const artists = new Set(dbFavorites(db, userId).map((id) => bySlot.get(id)).filter((a): a is string => !!a))
    return slots.filter((s) => artists.has(s.artist_id)).map((s) => blank(s.slot_id))
  }
  return cd.attendanceFixture().sets.filter((r) => r.user_id === userId && r.night === night && r.inferred).map((r) => blank(r.slot_id))
}

const storedNight = (db: DatabaseSync, userId: string, night: number) =>
  db.prepare('SELECT * FROM attendance_nights WHERE user_id = ? AND night = ?').get(userId, night) as DbNight | undefined

/**
 * Effective attendance for one night. If the user answered that night's card here (SQLite), the
 * answers overlay the inferred schedule; otherwise the fixture rows (or the bare inferred schedule
 * on the demo night) are used.
 */
export function nightAttendance(db: DatabaseSync, cd: ContentData, userId: string, night: number): AttendanceRow[] {
  const inferred = inferAttendance(db, cd, userId, night)
  if (!storedNight(db, userId, night)) {
    if (night === cd.demoNight()) return inferred
    return cd.attendanceFixture().sets.filter((r) => r.user_id === userId && r.night === night)
  }
  const stored = (db.prepare('SELECT * FROM attendance WHERE user_id = ? AND night = ?').all(userId, night) as DbAttendance[])
    .map((r): AttendanceRow => ({
      user_id: r.user_id, slot_id: r.slot_id, night: r.night, inferred: r.inferred !== 0,
      confirmed: toBool(r.confirmed), stayed: (r.stayed as Stayed | null), confirmed_at: r.confirmed_at,
    }))
  const bySlot = new Map(stored.map((r) => [r.slot_id, r]))
  const out = inferred.map((r) => bySlot.get(r.slot_id) ?? r)
  const seen = new Set(out.map((r) => r.slot_id))
  for (const r of stored) if (!seen.has(r.slot_id)) out.push({ ...r, inferred: false })
  return out
}

export const allAttendance = (db: DatabaseSync, cd: ContentData, userId: string) =>
  cd.nights().flatMap((n) => nightAttendance(db, cd, userId, n))

/** Confirmed sets of a user, all nights. */
export const confirmedSets = (db: DatabaseSync, cd: ContentData, userId: string) =>
  allAttendance(db, cd, userId).filter((r) => r.confirmed === true)

/** Night-level answers: stored answers override the fixture's. */
export function nightAnswers(db: DatabaseSync, cd: ContentData, userId: string): NightRow[] {
  const out: NightRow[] = []
  for (const night of cd.nights()) {
    const s = storedNight(db, userId, night)
    if (s) {
      out.push({ user_id: userId, night, stayed_after_last_set: toBool(s.stayed_after_last_set), between_sets: s.between_sets, unplanned_slot_ids: JSON.parse(s.unplanned_slot_ids) as string[] })
      continue
    }
    const f = cd.attendanceFixture().nights.find((r) => r.user_id === userId && r.night === night)
    if (f) out.push(f)
  }
  return out
}
export const nightAnswered = (db: DatabaseSync, cd: ContentData, userId: string, night: number) =>
  nightAnswers(db, cd, userId).some((r) => r.night === night)

/** "Between sets" options for the night card: map place types present on the map, in a fixed order. */
export const betweenSetsTypes = (cd: ContentData) => {
  const present = cd.placeTypes()
  return BETWEEN_SETS_TYPES.filter((t) => present.has(t))
}

export type ConfirmBody = {
  night: number
  sets: { slot_id: string; confirmed: boolean | null; stayed: Stayed | null }[]
  stayed_after_last_set: boolean | null
  between_sets: string | null
  unplanned_slot_ids: string[]
}

export class ConfirmError extends Error {}

/** Validates a raw POST /api/me/attendance/confirm body. Throws ConfirmError (message in Romanian). */
export function parseConfirmBody(cd: ContentData, b: Record<string, unknown>): ConfirmBody {
  const bad = (m: string): never => { throw new ConfirmError(m) }
  const night = typeof b.night === 'number' ? b.night : Number(b.night)
  if (!cd.nights().includes(night)) bad('Noaptea nu există')
  const lineup = new Set(cd.slots(night).map((s) => s.slot_id))
  if (!Array.isArray(b.sets)) bad('sets trebuie să fie o listă')
  const sets = (b.sets as unknown[]).map((x) => {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
    const slot_id = typeof o.slot_id === 'string' ? o.slot_id : bad('Fiecare set are nevoie de slot_id')
    if (!lineup.has(slot_id)) bad(`Setul ${slot_id} nu este în noaptea ${night}`)
    const confirmed = o.confirmed === undefined || o.confirmed === null ? null : typeof o.confirmed === 'boolean' ? o.confirmed : bad('confirmed trebuie să fie true, false sau null')
    const stayed: Stayed | null = o.stayed === undefined || o.stayed === null ? null : o.stayed === 'full' || o.stayed === 'part' ? o.stayed : bad('stayed trebuie să fie "full", "part" sau null')
    return { slot_id, confirmed, stayed }
  })
  const sal = b.stayed_after_last_set
  const stayed_after_last_set = sal === undefined || sal === null ? null : typeof sal === 'boolean' ? sal : bad('stayed_after_last_set trebuie să fie true, false sau null')
  const bs = b.between_sets
  const between_sets = bs === undefined || bs === null || bs === '' ? null
    : typeof bs === 'string' && (betweenSetsTypes(cd) as string[]).includes(bs) ? bs : bad('between_sets nu este un tip de loc de pe hartă')
  const un = b.unplanned_slot_ids ?? []
  if (!Array.isArray(un)) bad('unplanned_slot_ids trebuie să fie o listă')
  const unplanned_slot_ids = [...new Set((un as unknown[]).map((x) => (typeof x === 'string' && lineup.has(x) ? x : bad(`Setul ${String(x)} nu este în noaptea ${night}`))))]
  return { night, sets, stayed_after_last_set, between_sets, unplanned_slot_ids }
}

const nowHHMM = () => {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/**
 * Stores one night's card (replaces any earlier answer for that night). Sets not mentioned stay
 * unanswered. An unplanned slot without an entry in `sets` counts as confirmed, whole set.
 * A confirmed set without `stayed` counts as `full` (the card's default).
 */
export function confirmAttendance(db: DatabaseSync, cd: ContentData, userId: string, body: ConfirmBody): AttendanceRow[] {
  const inferred = new Set(inferAttendance(db, cd, userId, body.night).map((r) => r.slot_id))
  const at = nowHHMM()
  const rows = new Map<string, { confirmed: boolean | null; stayed: Stayed | null }>()
  for (const s of body.sets) rows.set(s.slot_id, s)
  for (const id of body.unplanned_slot_ids) if (!rows.has(id)) rows.set(id, { confirmed: true, stayed: 'full' })
  db.exec('BEGIN')
  try {
    db.prepare('DELETE FROM attendance WHERE user_id = ? AND night = ?').run(userId, body.night)
    const ins = db.prepare('INSERT INTO attendance (user_id, night, slot_id, inferred, confirmed, stayed, confirmed_at) VALUES (?,?,?,?,?,?,?)')
    for (const [slotId, r] of rows) {
      const stayed = r.confirmed === true ? (r.stayed ?? 'full') : null
      ins.run(userId, body.night, slotId, inferred.has(slotId) ? 1 : 0, fromBool(r.confirmed), stayed, r.confirmed === null ? null : at)
    }
    db.prepare(`INSERT INTO attendance_nights (user_id, night, stayed_after_last_set, between_sets, unplanned_slot_ids, answered_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT (user_id, night) DO UPDATE SET stayed_after_last_set = excluded.stayed_after_last_set, between_sets = excluded.between_sets,
      unplanned_slot_ids = excluded.unplanned_slot_ids, answered_at = excluded.answered_at`)
      .run(userId, body.night, fromBool(body.stayed_after_last_set), body.between_sets, JSON.stringify(body.unplanned_slot_ids), new Date().toISOString())
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return nightAttendance(db, cd, userId, body.night)
}

/**
 * One set of one night, answered on its own ("Am fost" / "N-am fost" in Lineup-ul meu). The rest of the
 * night's card stays as it is. The first answer for a night keeps what was in effect until then (the
 * fixture answers on the fixture nights). "N-am fost" on a set that is not in the user's schedule
 * removes it from the night; "Am fost" on such a set adds it as an unplanned set.
 */
export function setSetAttendance(db: DatabaseSync, cd: ContentData, userId: string, night: number, slotId: string, confirmed: boolean, stayed: Stayed | null = null): AttendanceRow[] {
  if (!cd.nights().includes(night)) throw new ConfirmError('Noaptea nu există')
  if (!cd.slots(night).some((s) => s.slot_id === slotId)) throw new ConfirmError(`Setul ${slotId} nu este în noaptea ${night}`)
  const planned = inferAttendance(db, cd, userId, night).some((r) => r.slot_id === slotId)
  const ins = () => db.prepare(`INSERT INTO attendance (user_id, night, slot_id, inferred, confirmed, stayed, confirmed_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT (user_id, night, slot_id) DO UPDATE SET inferred = excluded.inferred, confirmed = excluded.confirmed, stayed = excluded.stayed, confirmed_at = excluded.confirmed_at`)
  db.exec('BEGIN')
  try {
    if (!storedNight(db, userId, night)) {
      for (const r of nightAttendance(db, cd, userId, night)) {
        if (r.confirmed !== null) ins().run(userId, night, r.slot_id, r.inferred ? 1 : 0, fromBool(r.confirmed), r.stayed, r.confirmed_at)
      }
      const n = nightAnswers(db, cd, userId).find((x) => x.night === night)
      db.prepare('INSERT INTO attendance_nights (user_id, night, stayed_after_last_set, between_sets, unplanned_slot_ids, answered_at) VALUES (?,?,?,?,?,?)')
        .run(userId, night, fromBool(n?.stayed_after_last_set ?? null), n?.between_sets ?? null, JSON.stringify(n?.unplanned_slot_ids ?? []), new Date().toISOString())
    }
    if (!confirmed && !planned) db.prepare('DELETE FROM attendance WHERE user_id = ? AND night = ? AND slot_id = ?').run(userId, night, slotId)
    else ins().run(userId, night, slotId, planned ? 1 : 0, fromBool(confirmed), confirmed ? (stayed ?? 'full') : null, nowHHMM())
    if (!planned) {
      const cur = JSON.parse(storedNight(db, userId, night)!.unplanned_slot_ids) as string[]
      const next = confirmed ? [...new Set([...cur, slotId])] : cur.filter((id) => id !== slotId)
      db.prepare('UPDATE attendance_nights SET unplanned_slot_ids = ? WHERE user_id = ? AND night = ?').run(JSON.stringify(next), userId, night)
    }
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return nightAttendance(db, cd, userId, night)
}

/** Slot display fields for the night card. */
export const slotFields = (s: NightSlot) => ({
  slot_id: s.slot_id, artist_id: s.artist_id, artist: s.artist, stage_id: s.stage_id, stage_name: s.stage_name, start: s.start, end: s.end,
})
