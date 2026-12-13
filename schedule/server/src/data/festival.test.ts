// The server's own configuration: only the teammates' data. One night (David's), users from his simulated
// attendee profiles, moments only from his clips with Marius's counts, and none of the test fixtures.
import assert from 'node:assert/strict'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import type { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import { attendanceWrap, resetDemo } from '../admin.ts'
import { confirmedSets, nightAnswered, setSetAttendance } from '../content/attendance.ts'
import { buildFestivalWrapped, buildTonight } from '../content/build.ts'
import { ContentData, DEFAULT_ROOT } from '../content/data.ts'
import { openDb } from '../db.ts'
import { seed, seedSimAttendance, syncSimUsers } from '../seed.ts'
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

  test("no invented moments or content: only clips, counted by Marius's cameras or without a crowd figure", () => {
    const moments = cd.moments()
    assert.ok(moments.length > 0)
    assert.ok(moments.every((m) => m.source === 'camera' && (m.count_source === 'measured' ? m.count !== null : m.count === null && m.count_source === undefined)), 'every moment comes from a clip; a count is always a measured one')
    assert.ok(moments.some((m) => m.count_source === 'measured'))
    assert.ok(cd.contentBase().every((c) => c.id.startsWith('c_ca_')))
    assert.deepEqual(cd.footage().filter((f) => !f.id.startsWith('f_ca_')), [])
  })

  test('the Wrapped and the night card work for a simulated attendee', () => {
    // No clip is approved in a fresh database, so a moment card needs a crowd figure to have something to show.
    const counted = new Set(cd.moments().filter((m) => m.count !== null).map((m) => m.slot_id))
    const types = (x: { id: string; name: string }) => buildFestivalWrapped(db, cd, x).cards.map((c) => c.type).filter((t) => t !== 'persona' && t !== 'reveal')
    const u = ds.getSeedUsers().find((x) => x.sim!.chosen_slots.some((s) => counted.has(s)))!
    assert.ok(u, 'someone chose a set the cameras counted')
    const w = buildFestivalWrapped(db, cd, { id: u.id, name: u.name })
    assert.deepEqual(types(u), ['intro', 'big_number', 'moment', 'summary', 'outro'])
    const uncounted = ds.getSeedUsers().find((x) => !x.sim!.chosen_slots.some((s) => counted.has(s)))
    if (uncounted) assert.ok(!types(uncounted).includes('moment'), 'no figure and no clip: no moment card')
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

  test("attendance wrap: the night's totals from David's forecast, Marius's camera sets apart", () => {
    const a = attendanceWrap(cd)
    const forecast = JSON.parse(fs.readFileSync(path.join(DEFAULT_ROOT, 'forecast/model/crowd_forecast.json'), 'utf8')) as {
      people_through_gates: number; totals: { ts: string[]; on_site: number[] }; crowd_points: { poi_id: string; ts: string; count: number; inflow: number }[]
    }
    assert.equal(a.night, ds.getWorld().night)
    assert.equal(a.day.people_through_gates, forecast.people_through_gates)
    const max = Math.max(...forecast.totals.on_site)
    assert.deepEqual(a.day.peak_on_site, { ts: forecast.totals.ts[forecast.totals.on_site.indexOf(max)], count: max })

    // Sets: biggest audience first, each peak is a forecast count at that set's stage inside its hours.
    assert.ok(a.sets.length > 0)
    assert.deepEqual(a.sets.map((s) => s.peak), [...a.sets.map((s) => s.peak)].sort((x, y) => y! - x!))
    const best = a.sets[0]
    assert.ok(forecast.crowd_points.some((p) => p.poi_id === best.stage_id && p.ts === best.peak_ts && p.count === best.peak))
    assert.ok(best.average! <= best.peak!)

    // Stages: one row each; the peak is the stage's biggest forecast count of the night.
    assert.deepEqual(a.stages.map((s) => s.stage_id), cd.stageIds())
    for (const s of a.stages) {
      assert.equal(s.peak, Math.max(...forecast.crowd_points.filter((p) => p.poi_id === s.stage_id).map((p) => p.count)))
    }

    // Visits: arrivals summed over the day per kind of place.
    const type = new Map(ds.getWorld().pois.map((p) => [p.id, p.type]))
    for (const p of a.places) {
      assert.equal(p.visits, forecast.crowd_points.filter((x) => type.get(x.poi_id) === p.type).reduce((t, x) => t + x.inflow, 0))
      assert.equal(type.get(p.busiest!.poi_id), p.type)
    }
    assert.deepEqual(a.places.map((p) => p.type), ['bar', 'food', 'toilet', 'experience'])

    // Camera sets: Marius's file as it is, with the size of his day.
    const audience = JSON.parse(fs.readFileSync(cd.caCountsFile()!, 'utf8')) as { sets: { artist: string; people: number }[] }
    assert.deepEqual(a.camera!.sets.map((s) => [s.artist, s.people]), audience.sets.map((s) => [s.artist, s.people]))
    assert.ok(a.camera!.attendees! > 0)

    // The post: the forecast day only, Romanian numbers, hashtag last.
    const f = cd.festival()
    assert.ok(a.post_ro.startsWith(`${f.name}, seara în cifre.`) && a.post_ro.endsWith(`#${f.hashtag}`))
    assert.ok(a.post_ro.includes(best.artist) && !/\d,\d{3}/.test(a.post_ro))
    assert.ok(a.camera!.sets.every((s) => !a.post_ro.includes(s.artist) || a.sets.slice(0, 1).some((x) => x.artist === s.artist)), 'camera numbers stay out of the post')
  })

  test('rebuilt profiles: simulated attendees follow, everything else stays', () => {
    assert.equal(syncSimUsers(db, ds), null, 'nothing changed since the seed')
    const [gone, changed, same, ...rest] = ds.getSeedUsers()
    const night = ds.getWorld().night
    // Things that must survive: an app-made profile, a Creators approval, an answer of an attendee whose simulation did not change.
    db.prepare('INSERT INTO users (id, name, avatar_seed, created_at) VALUES (?,?,?,?)').run('u_app', 'Om Nou', 'u_app', new Date().toISOString())
    db.prepare('INSERT INTO content_overrides (content_id, captions, status, updated_at) VALUES (?,?,?,?)').run('c_test', null, 'approved', new Date().toISOString())
    setSetAttendance(db, cd, same.id, night, same.sim!.chosen_slots[0], false)

    const fresh = { id: 'u_p_day2_999999', name: 'Participant 999999', avatar_seed: 'p-day2-999999', sim: { ...gone.sim!, profile_id: 'p-day2-999999' } }
    const shorter = { ...changed, sim: { ...changed.sim!, chosen_slots: changed.sim!.chosen_slots.slice(0, -1) } }
    const rebuilt = Object.assign(Object.create(ds), { getSeedUsers: () => [shorter, same, ...rest, fresh] }) as FestivalDataSource

    assert.deepEqual(syncSimUsers(db, rebuilt), { added: 1, removed: 1, updated: 1 })
    const has = (id: string) => !!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)
    assert.deepEqual([has(gone.id), has(fresh.id), has('u_app')], [false, true, true])
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?').get(gone.id) as { n: number }).n, 0, 'their rows went with them')
    assert.deepEqual(confirmedSets(db, cd, changed.id).map((r) => r.slot_id).sort(), [...shorter.sim.chosen_slots].sort())
    assert.deepEqual(confirmedSets(db, cd, fresh.id).map((r) => r.slot_id).sort(), [...fresh.sim.chosen_slots].sort())
    assert.equal(confirmedSets(db, cd, same.id).some((r) => r.slot_id === same.sim!.chosen_slots[0]), false, 'an unchanged attendee keeps their own answers')
    assert.equal((db.prepare("SELECT status FROM content_overrides WHERE content_id = 'c_test'").get() as { status: string }).status, 'approved')
    assert.equal(syncSimUsers(db, rebuilt), null, 'in step now')
  })
})
