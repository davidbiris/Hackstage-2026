// node --test: persona scoring (B4) on the demo fixtures, plus edge cases on the pure scorer.
import assert from 'node:assert/strict'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import type { DatabaseSync } from 'node:sqlite'
import { FestivalDataSource } from '../data/festival.ts'
import { openDb } from '../db.ts'
import { seed } from '../seed.ts'
import { confirmAttendance, confirmedSets, inferAttendance, nightAnswers, setSetAttendance } from './attendance.ts'
import { buildFestivalWrapped, personaFor, personaInputFor } from './build.ts'
import { festivalFacts, fillTemplate, generateReveals, nopti, oameni, ore, personalFacts, placeholders, REVEAL_TEMPLATES, revealTokens, roCountN, roNum, seturi, stableHash } from './copy.ts'
import type { RevealInput } from './copy.ts'
import { patchContent } from './creators.ts'
import { ContentData, DEFAULT_ROOT } from './data.ts'
import { computePersona, topGenre } from './persona.ts'
import type { PersonaInput, PersonaSet } from './persona.ts'

// Tests run on the test data in schedule/contracts/fixtures (three nights, four users); the server itself loads none of it.
process.env.FIXTURES_DIR ??= path.join(DEFAULT_ROOT, 'schedule/contracts/fixtures')

let ds: FestivalDataSource
let cd: ContentData

const fresh = (): DatabaseSync => {
  const db = openDb(':memory:')
  seed(db, ds)
  return db
}
const confirmDefaults = (db: DatabaseSync, userId: string, night: number, extra: { between_sets?: string | null; stayed_after_last_set?: boolean | null } = {}) =>
  confirmAttendance(db, cd, userId, {
    night,
    sets: inferAttendance(db, cd, userId, night).map((r) => ({ slot_id: r.slot_id, confirmed: true, stayed: 'full' as const })),
    stayed_after_last_set: extra.stayed_after_last_set ?? null,
    between_sets: extra.between_sets ?? null,
    unplanned_slot_ids: [],
  })

before(() => {
  ds = new FestivalDataSource(DEFAULT_ROOT, path.join(DEFAULT_ROOT, 'schedule/contracts/fixtures/festival.json'), path.join(DEFAULT_ROOT, 'schedule/contracts/fixtures/users.json'))
  cd = new ContentData(ds)
})
after(() => ds.close())

describe('demo users (schedule/contracts/fixtures/README.md)', () => {
  test('each demo user gets the expected label', () => {
    const db = fresh()
    const expected: Record<string, string> = { u_mihai: 'front_row_fan', u_ana: 'gasca_leader', u_teo: 'chill_mode', u_ioana: 'explorer' }
    for (const [uid, label] of Object.entries(expected)) assert.equal(personaFor(db, cd, uid).label, label, uid)
  })

  test('u_mihai declares partymaker and has the twist (Latin, not hip-hop)', () => {
    const db = fresh()
    const p = personaFor(db, cd, 'u_mihai')
    assert.equal(p.declared, 'partymaker')
    assert.equal(p.revealed, 'front_row_fan')
    assert.equal(p.twist, true)
    const tg = topGenre(personaInputFor(db, cd, 'u_mihai').sets, cd.genreMap().labels)
    assert.deepEqual(tg && { id: tg.id, label: tg.label }, { id: 'latin_global_pop', label: 'Latin' })
  })

  test('no twist for the other demo users', () => {
    const db = fresh()
    for (const uid of ['u_ana', 'u_teo', 'u_ioana']) assert.equal(personaFor(db, cd, uid).twist, false, uid)
  })

  test('Teo falls back to the declared label below 3 confirmed sets', () => {
    const db = fresh()
    assert.equal(confirmedSets(db, cd, 'u_teo').length, 2)
    const p = personaFor(db, cd, 'u_teo')
    assert.equal(p.label, p.declared)
    assert.equal(p.declared, 'chill_mode')
    assert.equal(p.twist, false)
  })

  test('night-3 confirmation for Teo yields revealed chill_mode', () => {
    const db = fresh()
    confirmDefaults(db, 'u_teo', 3, { between_sets: 'bar', stayed_after_last_set: false })
    assert.equal(confirmedSets(db, cd, 'u_teo').length, 3)
    const p = personaFor(db, cd, 'u_teo')
    assert.equal(p.revealed, 'chill_mode')
    assert.equal(p.label, 'chill_mode')
  })

  test('labels still hold after every demo user confirms night 3 with the defaults', () => {
    const db = fresh()
    for (const uid of ['u_ana', 'u_mihai', 'u_teo', 'u_ioana']) confirmDefaults(db, uid, 3)
    // Mihai: since David's lineup v3 his night-3 default sets (slot-01, 02, 05, 06) are on stages B, C and D
    // instead of all on A, so with his other nights he has seen every stage and the data makes him an explorer.
    const expected: Record<string, string> = { u_mihai: 'explorer', u_ana: 'gasca_leader', u_teo: 'chill_mode', u_ioana: 'explorer' }
    for (const [uid, label] of Object.entries(expected)) assert.equal(personaFor(db, cd, uid).label, label, uid)
  })

  test('seeded DB favorites equal the fixture night-3 schedule', () => {
    const db = fresh()
    for (const uid of ['u_ana', 'u_mihai', 'u_teo', 'u_ioana']) {
      const fromDb = inferAttendance(db, cd, uid, 3).map((r) => r.slot_id).sort()
      const fixture = cd.attendanceFixture().sets.filter((r) => r.user_id === uid && r.night === 3).map((r) => r.slot_id).sort()
      assert.deepEqual(fromDb, fixture, uid)
    }
  })
})

describe('Wrapped builder', () => {
  test("u_mihai's Wrapped: persona twist and the Nicky Jam moment, no placeholders left", () => {
    const db = fresh()
    const w = buildFestivalWrapped(db, cd, { id: 'u_mihai', name: 'Mihai Dumitru' })
    assert.deepEqual(w.cards.map((c) => c.type).filter((t) => t !== 'reveal'), ['intro', 'big_number', 'moment', 'persona', 'summary', 'outro'])
    const persona = w.cards.find((c) => c.type === 'persona')!
    assert.equal(persona.props.twist, true)
    assert.equal(persona.palette, 'persona:front_row_fan')
    assert.equal(persona.props.copy, 'Ai zis că asculți hip-hop. Ai fost la 4 seturi de Latin. Bine ai venit, Front-Row Fan · Latin.')
    const big = w.cards.find((c) => c.type === 'big_number')!
    assert.deepEqual(big.props, { value: 6, unit: 'ore de muzică live', sub: '5 seturi în 2 nopți' })
    const moment = w.cards.find((c) => c.type === 'moment')!
    assert.equal(moment.props.moment_id, 'm_n1_0003')
    assert.equal(moment.props.video, null)
    assert.ok(!JSON.stringify(w).includes('{festival'))
  })

  test('night-3 confirmation unlocks m_n3_0004, and approving its clip puts the video in the Wrapped', () => {
    const db = fresh()
    confirmDefaults(db, 'u_ana', 3)
    let w = buildFestivalWrapped(db, cd, { id: 'u_ana', name: 'Ana Popescu' })
    let moment = w.cards.find((c) => c.type === 'moment')!
    assert.equal(moment.props.moment_id, 'm_n3_0004')
    assert.equal(moment.props.video, null)
    patchContent(db, cd, 'c_m_n3_0004', { status: 'approved' })
    w = buildFestivalWrapped(db, cd, { id: 'u_ana', name: 'Ana Popescu' })
    moment = w.cards.find((c) => c.type === 'moment')!
    assert.equal(moment.props.video, 'media/clips/m_n3_0004.mp4')
    assert.equal(moment.duration_ms, 12000)
  })

  test('an approved clip from another confirmed set follows the main moment (at most two more)', () => {
    const db = fresh()
    confirmDefaults(db, 'u_ana', 3)
    patchContent(db, cd, 'c_m_n3_0004', { status: 'approved' })
    const moments = () => buildFestivalWrapped(db, cd, { id: 'u_ana', name: 'Ana Popescu' }).cards.filter((c) => c.type === 'moment')
    // Her night-1 and night-2 moments have no approved clip: only the main moment.
    assert.deepEqual(moments().map((c) => c.props.moment_id), ['m_n3_0004'])
    patchContent(db, cd, 'c_m_n1_0003', { status: 'approved' })
    const two = moments()
    assert.deepEqual(two.map((c) => c.props.moment_id), ['m_n3_0004', 'm_n1_0003'])
    assert.equal(two[1].props.video, 'media/clips/m_n1_0003.mp4')
    assert.equal(two[1].props.artist, 'Nicky Jam')
    // Back to draft: the extra card goes away, the main moment stays.
    patchContent(db, cd, 'c_m_n1_0003', { status: 'draft' })
    assert.deepEqual(moments().map((c) => c.props.moment_id), ['m_n3_0004'])
  })

  test('minor: the summary card has no set times', () => {
    const db = fresh()
    const w = buildFestivalWrapped(db, cd, { id: 'u_ioana', name: 'Ioana Barbu' })
    const summary = w.cards.find((c) => c.type === 'summary')!
    assert.deepEqual(summary.props.moment, { artist: 'Nicky Jam', when: null })
  })

  test('a user with no profile and no attendance gets only intro and outro', () => {
    const db = fresh()
    db.prepare('INSERT INTO users (id, name, avatar_seed, created_at) VALUES (?,?,?,?)').run('u_new', 'Nou', 'u_new', '')
    const w = buildFestivalWrapped(db, cd, { id: 'u_new', name: 'Nou' })
    assert.deepEqual(w.cards.map((c) => c.type), ['intro', 'outro'])
    assert.equal(personaFor(db, cd, 'u_new').label, null)
  })
})

describe('pure scorer edge cases', () => {
  const set = (o: Partial<PersonaSet> = {}): PersonaSet => ({
    slot_id: 's', night: 1, genre: 'ro_pop', stage_id: 'stage-A', headliner: false, minutes: 60, stayed: 'full', friends_confirmed: 0, ...o,
  })
  const base = (o: Partial<PersonaInput> = {}): PersonaInput => ({
    user_id: 'u_x', profile: { reasons: ['petrec'], genres: ['pop'], interests: [], group_type: 'solo' }, favorites_count: 8,
    sets: [], nights: [], max_sets: 10, festival_nights: 3, stages_total: 4, genre_map: { pop: ['ro_pop'], latin: ['latin_global_pop'] }, ...o,
  })

  test('exactly 3 confirmed sets switch to the revealed label', () => {
    const sets = [1, 2, 3].map((i) => set({ slot_id: `s${i}`, night: i, headliner: true, genre: ['ro_pop', 'kpop', 'comedy'][i - 1] }))
    const two = computePersona(base({ sets: sets.slice(0, 2) }))
    assert.equal(two.label, 'partymaker')
    const three = computePersona(base({ sets }))
    assert.equal(three.revealed, 'headliner_hunter')
    assert.equal(three.label, 'headliner_hunter')
  })

  test('partymaker on a one-night festival needs to stay after the last set on that one night', () => {
    const sets = [1, 2, 3].map((i) => set({ slot_id: `s${i}`, genre: ['ro_pop', 'kpop', 'comedy'][i - 1], stage_id: `stage-${'ABC'[i - 1]}` }))
    const p = computePersona(base({ sets, max_sets: 3, festival_nights: 1, nights: [{ night: 1, stayed_after_last_set: true, between_sets: 'stage' }] }))
    assert.equal(p.label, 'partymaker')
    const notStayed = computePersona(base({ sets, max_sets: 3, festival_nights: 1, nights: [{ night: 1, stayed_after_last_set: false, between_sets: 'stage' }] }))
    assert.notEqual(notStayed.revealed, 'partymaker')
  })

  test('front_row_fan needs stayed full on ≥ 80% of the top-genre sets', () => {
    const sets = [1, 2, 3, 4].map((i) => set({ slot_id: `s${i}`, genre: 'latin_global_pop', stayed: i <= 2 ? 'part' : 'full' }))
    const p = computePersona(base({ sets }))
    assert.ok(p.scores.front_row_fan! < 0.6, 'rule not met scores below 0.6')
    const full = computePersona(base({ sets: sets.map((s) => ({ ...s, stayed: 'full' as const })) }))
    assert.equal(full.revealed, 'front_row_fan')
    assert.equal(full.twist, true)
  })

  test('no twist when the top genre maps from an onboarding pick, or when no genre was picked', () => {
    const sets = [1, 2, 3].map((i) => set({ slot_id: `s${i}`, genre: 'ro_pop' }))
    assert.equal(computePersona(base({ sets })).twist, false)
    const noGenres = computePersona(base({ sets: sets.map((s) => ({ ...s, genre: 'kpop' })), profile: { reasons: [], genres: [], interests: [], group_type: 'solo' } }))
    assert.equal(noGenres.twist, false)
  })

  test('scores never read age, minor flag or origin', () => {
    const sets = [1, 2, 3].map((i) => set({ slot_id: `s${i}` }))
    const p = { reasons: ['explorez'], genres: ['pop'], interests: [], group_type: 'familie' }
    const a = computePersona(base({ sets, profile: { ...p, age_band: '14-17', is_minor: true, country: 'RO', city: 'Brașov' } as PersonaInput['profile'] }))
    const b = computePersona(base({ sets, profile: { ...p, age_band: '35-44', is_minor: false, country: 'DE', city: 'Berlin' } as PersonaInput['profile'] }))
    assert.deepEqual(a, b)
  })
})

describe('Romanian plurals', () => {
  test('nopți, seturi, ore, oameni', () => {
    assert.equal(nopti(1), 'o noapte')
    assert.equal(nopti(2), '2 nopți')
    assert.equal(nopti(19), '19 nopți')
    assert.equal(nopti(20), '20 de nopți')
    assert.equal(seturi(1), 'un set')
    assert.equal(seturi(9), '9 seturi')
    assert.equal(seturi(21), '21 de seturi')
    assert.equal(ore(1), 'o oră')
    assert.equal(ore(6.5), '6,5 ore')
    assert.equal(oameni(10400), '10.400 de oameni')
    assert.equal(oameni(101), '101 oameni')
    assert.equal(roNum(1234567), '1.234.567')
  })
})

describe('one set answered on its own (Lineup-ul meu)', () => {
  const slots = (db: DatabaseSync, user: string, night: number) => confirmedSets(db, cd, user).filter((r) => r.night === night).map((r) => r.slot_id).sort()

  test('demo night: tick and untick a planned set, add and remove one that is not planned', () => {
    const db = fresh()
    const planned = inferAttendance(db, cd, 'u_ana', 3).map((r) => r.slot_id)
    assert.ok(planned.length >= 2)
    const other = cd.slots(3).find((s) => !planned.includes(s.slot_id))!.slot_id
    assert.deepEqual(slots(db, 'u_ana', 3), [])
    setSetAttendance(db, cd, 'u_ana', 3, planned[0], true)
    assert.deepEqual(slots(db, 'u_ana', 3), [planned[0]])
    // The other planned sets stay unanswered, and the set counts as the whole set.
    const rows = setSetAttendance(db, cd, 'u_ana', 3, other, true)
    assert.equal(rows.find((r) => r.slot_id === planned[1])!.confirmed, null)
    assert.deepEqual([rows.find((r) => r.slot_id === other)!.inferred, rows.find((r) => r.slot_id === other)!.stayed], [false, 'full'])
    assert.deepEqual(nightAnswers(db, cd, 'u_ana').find((n) => n.night === 3)!.unplanned_slot_ids, [other])
    // "N-am fost": a planned set stays on the card as not attended, an unplanned one leaves it.
    setSetAttendance(db, cd, 'u_ana', 3, planned[0], false)
    const after = setSetAttendance(db, cd, 'u_ana', 3, other, false)
    assert.equal(after.find((r) => r.slot_id === planned[0])!.confirmed, false)
    assert.equal(after.some((r) => r.slot_id === other), false)
    assert.deepEqual(slots(db, 'u_ana', 3), [])
    assert.deepEqual(nightAnswers(db, cd, 'u_ana').find((n) => n.night === 3)!.unplanned_slot_ids, [])
  })

  test('it keeps the rest of an answered card and the fixture answers of a fixture night', () => {
    const db = fresh()
    confirmDefaults(db, 'u_ana', 3, { between_sets: 'bar', stayed_after_last_set: true })
    const before = slots(db, 'u_ana', 3)
    setSetAttendance(db, cd, 'u_ana', 3, before[0], false)
    assert.deepEqual(slots(db, 'u_ana', 3), before.slice(1))
    const n3 = nightAnswers(db, cd, 'u_ana').find((n) => n.night === 3)!
    assert.deepEqual([n3.between_sets, n3.stayed_after_last_set], ['bar', true])
    // Night 1 comes from the fixture: unticking one set leaves the others and the night answers.
    const n1 = slots(db, 'u_ana', 1), ans1 = nightAnswers(db, cd, 'u_ana').find((n) => n.night === 1)
    assert.ok(n1.length >= 2)
    setSetAttendance(db, cd, 'u_ana', 1, n1[0], false)
    assert.deepEqual(slots(db, 'u_ana', 1), n1.slice(1))
    const now1 = nightAnswers(db, cd, 'u_ana').find((n) => n.night === 1)
    assert.deepEqual([now1?.between_sets, now1?.stayed_after_last_set], [ans1?.between_sets ?? null, ans1?.stayed_after_last_set ?? null])
    assert.throws(() => setSetAttendance(db, cd, 'u_ana', 3, 'nope', true), /nu este în noaptea/)
    assert.throws(() => setSetAttendance(db, cd, 'u_ana', 9, before[0], true), /Noaptea nu există/)
  })
})

describe('Wrapped reveal messages', () => {
  const full = (o: Partial<RevealInput> = {}): RevealInput => ({
    user_id: 'u_x', festival_name: 'Hackstage Fest 2026', nights: 3, is_minor: false, persona_label: 'partymaker',
    sets: 5, hours: 6, stages_seen: 3, stages_total: 4, artists: 5,
    top_artist: 'Nicky Jam', first_artist: 'INNA', last_artist: 'Delia',
    top_stage: { name: 'Nibiru Arena', sets: 3 }, top_genre: { label: 'Latin', sets: 4 },
    moments_total: 16, moments_mine: 3,
    biggest: { artist: 'Playboi Carti', count: 28481, mine: true },
    type_moment: { type: 'singalong', artist: 'Theo Rose' },
    ...o,
  })
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length
  const ids = REVEAL_TEMPLATES.map((t) => t.id)

  test('catalog: about 30 templates, unique ids, the strongest with three variants', () => {
    assert.ok(ids.length >= 28 && ids.length <= 40, `${ids.length} templates`)
    assert.equal(new Set(ids).size, ids.length)
    for (const kind of ['general', 'personal', 'festival', 'closing']) assert.ok(REVEAL_TEMPLATES.some((t) => t.kind === kind), kind)
    for (const f of ['a_tally', 'b_top_stage', 'b_top_artist', 'b_stages', 'c_overview', 'c_biggest', 'd_numbers']) {
      assert.equal(REVEAL_TEMPLATES.filter((t) => t.fact === f).length, 3, f)
    }
  })

  test('every template, filled at 1, 2 and 20: 5 to 18 words, nothing left unfilled, house rules', () => {
    for (const n of [1, 2, 20]) {
      const tokens = revealTokens(full({ sets: n, hours: n, stages_total: n, artists: n, moments_total: n, nights: n, top_stage: { name: 'Nibiru Central Stage', sets: n }, top_genre: { label: 'Hip-hop & R&B', sets: n } }))
      for (const t of REVEAL_TEMPLATES) {
        const text = fillTemplate(t.lines, tokens).join(' ')
        assert.ok(!/[{}]/.test(text), `${t.id}: ${text}`)
        assert.ok(words(text) >= 5 && words(text) <= 18, `${t.id} has ${words(text)} words: ${text}`)
        assert.ok(!/\p{Extended_Pictographic}/u.test(text), `${t.id}: emoji`)
        assert.ok(!/[—–→]/.test(text), `${t.id}: dash or arrow`)
        assert.ok(!/\bai sărit\b/i.test(text), `${t.id}: says the person jumped`)
        assert.ok(t.lines.length >= 1 && t.lines.length <= 2, t.id)
      }
    }
  })

  test('a missing value throws instead of leaving a placeholder', () => {
    assert.throws(() => fillTemplate(['Scena ta a fost {stage}.'], {}), /\{stage\}/)
    assert.deepEqual(placeholders('{sets} și {hours} de muzică.'), ['sets', 'hours'])
  })

  test('Romanian grammar for 1, 2 and 20', () => {
    const at = (n: number) => revealTokens(full({ sets: n, hours: n, stages_total: n, artists: n, moments_total: n, nights: n }))
    assert.deepEqual([at(1).sets, at(2).sets, at(20).sets], ['1 set', '2 seturi', '20 de seturi'])
    assert.deepEqual([at(1).hours, at(2).hours, at(20).hours], ['1 oră', '2 ore', '20 de ore'])
    assert.deepEqual([at(1).stages_total, at(2).stages_total, at(20).stages_total], ['1 scenă', '2 scene', '20 de scene'])
    assert.deepEqual([at(1).artists_diff, at(2).artists_diff, at(20).artists_diff], ['1 artist diferit', '2 artiști diferiți', '20 de artiști diferiți'])
    assert.deepEqual([at(1).moments_total, at(2).moments_total, at(20).moments_total], ['1 moment', '2 momente', '20 de momente'])
    assert.deepEqual([at(1).span, at(2).span, at(20).span], ['în toată noaptea', 'în cele 2 nopți', 'în cele 20 de nopți'])
    assert.equal(revealTokens(full({ hours: 5.5 })).hours, '5,5 ore')
    assert.equal(revealTokens(full({ sets: 5, top_stage: { name: 'X', sets: 3 } })).stage_share, '3 din cele 5 seturi')
    assert.equal(revealTokens(full({ sets: 2, top_stage: { name: 'X', sets: 2 } })).stage_share, 'ambele seturi')
    assert.equal(revealTokens(full({ sets: 20, top_stage: { name: 'X', sets: 20 } })).stage_share, 'toate cele 20 de seturi')
    assert.equal(revealTokens(full({ top_stage: { name: 'X', sets: 20 } })).stage_times, '20 de ori')
    assert.equal(fillTemplate(['{sets} și {hours} de muzică.'], revealTokens(full({ sets: 20, hours: 1 })))[0], '20 de seturi și 1 oră de muzică.')
  })

  test('stable pick: same person, same lines; the hash is not random', () => {
    assert.equal(stableHash('u_mihai:intro'), stableHash('u_mihai:intro'))
    assert.notEqual(stableHash('u_mihai:intro'), stableHash('u_ana:intro'))
    assert.deepEqual(generateReveals(full({ user_id: 'u_mihai' })), generateReveals(full({ user_id: 'u_mihai' })))
  })

  test('every template can appear for some person', () => {
    const seen = new Set<string>()
    const scenarios: Partial<RevealInput>[] = [
      {},
      { biggest: { artist: 'A', count: 100, mine: false } },
      { biggest: null, type_moment: { type: 'surge', artist: 'B' } },
      { biggest: null, type_moment: { type: 'jump', artist: 'C' } },
      { stages_seen: 4, top_stage: null },
      { is_minor: true, persona_label: 'front_row_fan' },
      { sets: 0, hours: 0, stages_seen: 0, artists: 0, top_artist: null, first_artist: null, last_artist: null, top_stage: null, top_genre: null, moments_mine: 0 },
    ]
    for (let k = 0; k < 200; k++) {
      for (const sc of scenarios) {
        const r = generateReveals(full({ user_id: `u_${k}`, ...sc }))
        for (const l of [r.intro, ...r.personal, ...r.festival, r.closing]) if (l) seen.add(l.template_id)
      }
    }
    assert.deepEqual(ids.filter((id) => !seen.has(id)), [])
  })

  test('limits: two personal, two festival; none festival-wide without a moment of theirs', () => {
    assert.ok(personalFacts(full()).length <= 2)
    assert.ok(festivalFacts(full()).length <= 2)
    assert.deepEqual(festivalFacts(full({ moments_mine: 0 })), [])
    assert.deepEqual(personalFacts(full({ sets: 0 })), [])
    // A minor's lines name no stage.
    for (let k = 0; k < 50; k++) assert.ok(!personalFacts(full({ user_id: `u_${k}`, is_minor: true })).includes('b_top_stage'))
  })

  test('in the Wrapped: lines filled, at most two of each, numbers equal the data', () => {
    const db = fresh()
    for (const uid of ['u_mihai', 'u_ana', 'u_teo', 'u_ioana']) {
      const w = buildFestivalWrapped(db, cd, { id: uid, name: uid })
      const json = JSON.stringify(w)
      assert.ok(!/\{\w+\}/.test(json), `${uid}: placeholder left`)
      const reveals = w.cards.filter((c) => c.type === 'reveal')
      assert.ok(reveals.filter((c) => c.props.category === 'personal').length <= 2, uid)
      assert.ok(reveals.filter((c) => c.props.category === 'festival').length <= 2, uid)
      assert.equal(typeof w.cards[0].props.line, 'string')
      assert.equal(typeof w.cards.at(-1)!.props.line, 'string')
      assert.deepEqual(w.cards.at(-1)!.props.buttons, ['Vezi highlights', 'Ne vedem data viitoare'])

      // Numbers recomputed here from the confirmed sets and the moments.
      const mine = confirmedSets(db, cd, uid)
      const slots = cd.slotIndex()
      const stages = new Set(mine.map((r) => slots.get(r.slot_id)!.stage_id)).size
      const mySlots = new Set(mine.map((r) => r.slot_id))
      // The Wrapped counts only the moments at the counted stage (Nibiru Arena).
      const arena = cd.moments().filter((m) => cd.countedStages().has(m.poi_id))
      const momentsMine = arena.filter((m) => mySlots.has(m.slot_id)).length
      for (const c of reveals) {
        const text = (c.props.lines as string[]).join(' ')
        const id = c.props.template_id as string
        if (id.startsWith('b_stages')) assert.ok(text.includes(`${stages} din ${cd.stageIds().length} scene`), `${uid} ${id}: ${text}`)
        const total = roCountN(arena.length, 'moment', 'momente')
        if (id === 'c_overview_1' || id === 'c_overview_2') assert.ok(text.startsWith(total) || text.includes(`a avut ${total}`), `${uid} ${id}: ${text}`)
        if (id.startsWith('c_overview_')) assert.ok(text.includes(total) && new RegExp(`la ${momentsMine}( dintre ele)?\\.$`).test(text), `${uid} ${id}: ${text}`)
        for (const num of text.match(/\d+(?:[.,]\d+)*/g) ?? []) {
          const allowed = [mine.length, stages, cd.stageIds().length, momentsMine, arena.length, ...arena.map((m) => m.count ?? -1), 2026]
          const val = Number(num.replace(/\./g, '').replace(',', '.'))
          const hours = w.cards.find((x) => x.type === 'big_number')?.props.value as number | undefined
          assert.ok(allowed.includes(val) || val === hours || mine.length >= val, `${uid} ${id}: ${num} not from the data (${text})`)
        }
      }
    }
  })

  test('no festival-wide card when the person was at none of the moments', () => {
    const db = fresh()
    db.prepare('INSERT INTO users (id, name, avatar_seed, created_at) VALUES (?,?,?,?)').run('u_quiet', 'Liniștit', 'u_quiet', '')
    const withMoment = new Set(cd.moments().map((m) => m.slot_id))
    const night = cd.demoNight()
    const quiet = cd.slots(night).filter((s) => !withMoment.has(s.slot_id)).slice(0, 3)
    assert.ok(quiet.length >= 1)
    for (const s of quiet) setSetAttendance(db, cd, 'u_quiet', night, s.slot_id, true)
    const w = buildFestivalWrapped(db, cd, { id: 'u_quiet', name: 'Liniștit' })
    assert.ok(w.cards.some((c) => c.type === 'big_number'))
    assert.deepEqual(w.cards.filter((c) => c.type === 'reveal' && c.props.category === 'festival'), [])
  })

  test("minor: no stage name and no set time anywhere in the summary or the reveal lines", () => {
    const db = fresh()
    const w = buildFestivalWrapped(db, cd, { id: 'u_ioana', name: 'Ioana Barbu' })
    const names = cd.festival().stages.map((s) => s.name)
    for (const c of w.cards.filter((x) => x.type === 'summary' || x.type === 'reveal')) {
      const json = JSON.stringify(c.props)
      for (const n of names) assert.ok(!json.includes(`"${n}"`) && !json.includes(` ${n}`), `${c.type}: ${n}`)
      assert.ok(!/\b\d{2}:\d{2}\b/.test(json), `${c.type}: time`)
    }
  })

  test('the same person gets the same Wrapped twice', () => {
    const db = fresh()
    assert.deepEqual(buildFestivalWrapped(db, cd, { id: 'u_ana', name: 'Ana' }), buildFestivalWrapped(db, cd, { id: 'u_ana', name: 'Ana' }))
  })
})
