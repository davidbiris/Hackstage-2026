// The server's own configuration: only the teammates' data. One night (David's), users from his simulated
// attendee profiles, moments only from his clips with Marius's counts, and none of the test fixtures.
import assert from 'node:assert/strict'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import type { DatabaseSync } from 'node:sqlite'
import { resetDemo } from '../admin.ts'
import { confirmedSets, nightAnswered } from '../content/attendance.ts'
import { buildFestivalWrapped, buildTonight } from '../content/build.ts'
import { ContentData, DEFAULT_ROOT } from '../content/data.ts'
import { openDb } from '../db.ts'
import { seed, seedSimAttendance } from '../seed.ts'
import { FestivalDataSource } from './festival.ts'

let ds: FestivalDataSource
let db: DatabaseSync
let cd: ContentData

before(() => {
  ds = new FestivalDataSource(DEFAULT_ROOT, path.join(DEFAULT_ROOT, 'schedule/contracts/festival.json'))
  db = openDb(':memory:')
  seed(db, ds, null)
  cd = new ContentData(ds, DEFAULT_ROOT, null)
})
after(() => ds.close())

describe('runtime data: simulations only', () => {
  test('one night, and the users are simulated attendees of that night', () => {
    assert.deepEqual(cd.nights(), [ds.getWorld().night])
    const users = ds.getSeedUsers()
    assert.equal(users.length, 12)
    assert.equal(new Set(users.map((u) => u.id)).size, 12)
    const slots = new Set(ds.getWorld().slots.map((s) => s.id))
    for (const u of users) {
      assert.ok(u.sim, `${u.id} comes from the simulation`)
      assert.match(u.id, /^u_p_day2_\d+$/)
      assert.match(u.name, /^Participant \d+$/)
      assert.ok(u.sim!.chosen_slots.length >= 3 && u.sim!.chosen_slots.every((s) => slots.has(s)))
    }
  })

  test('seed: their lineup, profile and simulated night; no friends or groups', () => {
    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n
    assert.equal(count('SELECT COUNT(*) AS n FROM users'), 12)
    assert.equal(count('SELECT COUNT(*) AS n FROM friendships') + count('SELECT COUNT(*) AS n FROM groups'), 0)
    for (const u of ds.getSeedUsers()) {
      const favs = (db.prepare('SELECT slot_id FROM favorites WHERE user_id = ?').all(u.id) as { slot_id: string }[]).map((r) => r.slot_id).sort()
      assert.deepEqual(favs, [...u.sim!.chosen_slots].sort())
      assert.deepEqual(confirmedSets(db, cd, u.id).map((r) => r.slot_id).sort(), favs)
      assert.equal(nightAnswered(db, cd, u.id, ds.getWorld().night), true)
      const p = JSON.parse((db.prepare('SELECT json FROM profiles WHERE user_id = ?').get(u.id) as { json: string }).json)
      assert.deepEqual([p.age_band, p.is_minor, p.reasons, p.interests], [u.sim!.age_band, u.sim!.age_band === '16-17', [], []])
    }
  })

  test('no invented moments or content: only clips, each with a measured count', () => {
    const moments = cd.moments()
    assert.ok(moments.length > 0)
    assert.ok(moments.every((m) => m.source === 'camera' && m.count_source === 'measured'), 'every moment comes from a clip and a counted set')
    assert.ok(cd.contentBase().every((c) => c.id.startsWith('c_ca_')))
    assert.deepEqual(cd.footage().filter((f) => !f.id.startsWith('f_ca_')), [])
  })

  test('the Wrapped and the night card work for a simulated attendee', () => {
    const filmed = new Set(cd.moments().map((m) => m.slot_id))
    const u = ds.getSeedUsers().find((x) => x.sim!.chosen_slots.some((s) => filmed.has(s)))!
    assert.ok(u, 'someone chose a filmed set')
    const w = buildFestivalWrapped(db, cd, { id: u.id, name: u.name })
    assert.deepEqual(w.cards.map((c) => c.type).filter((t) => t !== 'persona'), ['intro', 'big_number', 'moment', 'summary', 'outro'])
    assert.equal(w.cards[0].props.subtitle, 'o noapte')
    assert.ok(!JSON.stringify(w).includes('Noaptea'), 'a one-night festival does not name the night')
    const t = buildTonight(db, cd, u.id, ds.getWorld().night)
    assert.ok(t.answered && t.sets.every((s) => s.confirmed === true))
  })

  test('a demo reset brings the simulated night back', () => {
    const u = ds.getSeedUsers()[0]
    resetDemo(db)
    assert.deepEqual(confirmedSets(db, cd, u.id), [])
    assert.equal(seedSimAttendance(db, ds), 12)
    assert.equal(confirmedSets(db, cd, u.id).length, u.sim!.chosen_slots.length)
    assert.equal(seedSimAttendance(db, ds), 0, 'answered nights are left alone')
  })
})
