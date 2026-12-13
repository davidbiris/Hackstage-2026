// node --test: David's clipper output (crowd-analysis clips.json) mapped into our moment/footage/content
// shapes, on the sample in schedule/contracts/fixtures/crowd-analysis-sample/ (his exact format).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import type { DatabaseSync } from 'node:sqlite'
import { Hono } from 'hono'
import { FestivalDataSource } from '../data/festival.ts'
import { openDb } from '../db.ts'
import { seed } from '../seed.ts'
import { clipSources, setDemo } from '../admin.ts'
import { setSetAttendance } from './attendance.ts'
import { buildFestivalWrapped, buildHighlights } from './build.ts'
import { approvedClipVideo, contentItems, creatorsItem, PatchError, patchContent } from './creators.ts'
import { cleanCaption, clockSeconds, hhmm, measuredCount, momentType, parseCounts } from './crowdAnalysis.ts'
import type { CaSet } from './crowdAnalysis.ts'
import { ContentData, DEFAULT_ROOT } from './data.ts'
import { serveTree } from './media.ts'

// Tests run on the test data in schedule/contracts/fixtures (three nights, four users); the server itself loads none of it.
process.env.FIXTURES_DIR ??= path.join(DEFAULT_ROOT, 'schedule/contracts/fixtures')

const SAMPLE_DIR = path.join(DEFAULT_ROOT, 'schedule/contracts/fixtures/crowd-analysis-sample')
const SET: CaSet = {
  set_dir: 'valea-sunetului-2026/ozuna', night: 3, poi_id: 'stage-A', slot_id: 'slot-05', artist_id: 'artist-ozuna',
  recording_start_ts: '23:20:00', crowd_size: null,
}
const CLIP1 = 'valea-sunetului-2026-main-ozuna-02700' // drop, 2700–2731.5 s → middle 00:05:15
const CLIP2 = 'valea-sunetului-2026-main-ozuna-01210' // cheer, 1210–1255 s → middle 23:40:32, blocked_rights

let ds: FestivalDataSource
let cd: ContentData
const fresh = (): DatabaseSync => {
  const db = openDb(':memory:')
  seed(db, ds)
  return db
}

before(() => {
  ds = new FestivalDataSource(DEFAULT_ROOT, path.join(DEFAULT_ROOT, 'schedule/contracts/fixtures/festival.json'), path.join(DEFAULT_ROOT, 'schedule/contracts/fixtures/users.json'))
  cd = new ContentData(ds, DEFAULT_ROOT, undefined, { map: { sets: [SET] }, dataDir: SAMPLE_DIR })
})
after(() => ds.close())

describe('mapping David\'s clips.json', () => {
  test('one footage row per set, synced to the festival clock', () => {
    const f = cd.footage().filter((x) => x.id.startsWith('f_ca_'))
    assert.deepEqual(f, [{
      id: 'f_ca_ozuna', poi_id: 'stage-A', night: 3, path: 'valea_sunetului_main_ozuna.mp4',
      festival_start_ts: '23:20', offset_s: 0, duration_s: 2731.5, status: 'ready',
    }])
  })

  test('moment ids, times past midnight and types; no crowd figure without an official or measured count', () => {
    const ms = cd.moments().filter((m) => m.source === 'camera')
    const m1 = ms.find((m) => m.id === `m_ca_${CLIP1}`)!
    const m2 = ms.find((m) => m.id === `m_ca_${CLIP2}`)!
    assert.deepEqual(m1, {
      id: `m_ca_${CLIP1}`, night: 3, ts: '00:05', poi_id: 'stage-A', slot_id: 'slot-05', artist_id: 'artist-ozuna',
      type: 'jump', count: null, energy: 3.42, duration_s: 31.5,
      footage_id: 'f_ca_ozuna', clip_start: 2700, clip_end: 2731.5, source: 'camera',
    })
    assert.equal(m2.ts, '23:40')
    assert.equal(m2.type, 'surge')
    assert.deepEqual([m2.count, m2.count_source], [null, undefined])
    assert.equal(m2.duration_s, 45)
  })

  test('an official crowd_size is the count of every clip of the set', () => {
    const cd2 = new ContentData(ds, DEFAULT_ROOT, undefined, { map: { sets: [{ ...SET, crowd_size: 12000 }] }, dataDir: SAMPLE_DIR })
    assert.deepEqual(cd2.moments().filter((m) => m.source === 'camera').map((m) => m.count), [12000, 12000])
    assert.ok(cd2.moments().filter((m) => m.source === 'camera').every((m) => m.count_source === 'official'))
  })

  test('a clip without a crowd figure: its Wrapped card has the clip and no number, after the counted moments', () => {
    const db = fresh()
    setSetAttendance(db, cd, 'u_mihai', 3, 'slot-05', true)
    patchContent(db, cd, `c_ca_${CLIP1}`, { status: 'approved' })
    const cards = buildFestivalWrapped(db, cd, { id: 'u_mihai', name: 'Mihai' }).cards.filter((c) => c.type === 'moment')
    const mine = cards.find((c) => c.props.moment_id === `m_ca_${CLIP1}`)!
    assert.ok(mine, 'the clip has its card')
    assert.deepEqual([mine.props.count, mine.props.count_text], [null, null])
    assert.equal(mine.props.video, 'media/ca/valea-sunetului-2026/ozuna/clips/01_drop_45m00s/clip.mp4')
    assert.ok(cards.indexOf(mine) > 0 && typeof cards[0].props.count === 'number', 'a counted moment stays the first card')
    assert.match(String(cards[0].props.count_text), /oameni$/)
  })
})

describe('measured counts per artist over time (counts_file)', () => {
  const at = (ts: string) => clockSeconds(ts)!

  test('parseCounts reads the three layouts and drops unusable rows', () => {
    const flat = parseCounts([{ artist_id: 'artist-ozuna', ts: '23:40', count: 9000 }, { artist_id: 'artist-ozuna', ts: 'soon', count: 1 }, { ts: '23:40', count: 5 }, { poi_id: 'stage-A', ts: '23:40' }])
    assert.deepEqual(flat, [{ slot_id: undefined, artist_id: 'artist-ozuna', artist: undefined, poi_id: undefined, sec: at('23:40'), count: 9000 }])
    const wrapped = parseCounts({ night: 3, crowd_points: [{ poi_id: 'stage-A', ts: '2026-07-19T00:05:00', count: 10500, kind: 'observed' }] })
    assert.deepEqual(wrapped.map((p) => [p.poi_id, p.night, p.sec, p.count]), [['stage-A', 3, at('00:05'), 10500]])
    const nested = parseCounts({ artists: [{ artist: 'Ozuna', points: [{ ts: '23:30', total: 8000 }, { ts: '23:45', count: 9500 }] }, { slot_id: 'slot-05', night: 3, points: [{ ts: '00:00', count: 11000 }] }] })
    assert.deepEqual(nested.map((p) => [p.artist ?? p.slot_id, p.night, p.sec, p.count]), [['Ozuna', undefined, at('23:30'), 8000], ['Ozuna', undefined, at('23:45'), 9500], ['slot-05', 3, at('00:00'), 11000]])
    assert.deepEqual(parseCounts(null), [])
    assert.deepEqual(parseCounts({ points: 'x' }), [])
  })

  test("Marius's per-set audience layout: one point per minute, a straight line from at_start to at_end", () => {
    const pts = parseCounts({ night: 3, sets: [
      { zone_id: 'main-stage', place: 'stage-B', artist: 'Ozuna', artist_id: 'artist-ozuna', start: '23:30', end: '00:30', people: 9000, at_start: 6000, at_end: 9000 },
      { artist: 'INNA', artist_id: 'artist-inna', start: '22:00', end: '22:10', people: 5000 },
      { artist: 'Nobody', start: '21:00', end: '21:10', people: null, at_start: null },
    ] })
    const ozuna = pts.filter((p) => p.artist_id === 'artist-ozuna')
    assert.equal(ozuna.length, 61)
    assert.deepEqual([ozuna[0].sec, ozuna[0].count, ozuna[60].sec, ozuna[60].count, ozuna[0].night], [at('23:30'), 6000, at('00:30'), 9000, 3])
    assert.ok(ozuna.every((p) => p.poi_id === undefined), 'his `place` is not a key')
    // The set is found by artist even though his place (stage-B) is not our stage (stage-A).
    assert.equal(measuredCount(pts, SET, 'Ozuna', at('00:00')), 7500)
    assert.equal(measuredCount(pts, SET, 'Ozuna', at('23:45:20')), 6750)
    assert.equal(measuredCount(pts, SET, 'Ozuna', at('00:38')), 9000, 'just after the set: its last number')
    assert.equal(measuredCount(pts, SET, 'Ozuna', at('00:45')), null)
    assert.deepEqual([...new Set(pts.filter((p) => p.artist_id === 'artist-inna').map((p) => p.count))], [5000], 'no at_start/at_end: the peak for the whole set')
    assert.equal(pts.some((p) => p.artist === 'Nobody'), false)
  })

  test("the repo's map reads Live ops' Nibiru Arena counts (arena_audience.json); clips the cameras did not see have no crowd figure", () => {
    const real = new ContentData(ds)
    const file = real.caCountsFile()
    assert.ok(file && fs.existsSync(file), 'counts_file exists')
    type Row = { artist_id: string; start: string; end: string; people: number | null; at_start: number | null; at_end: number | null }
    const audience = JSON.parse(fs.readFileSync(file!, 'utf8')) as { sets: Row[] }
    const camera = real.moments().filter((m) => m.source === 'camera')
    assert.ok(camera.length > 0)
    assert.ok(camera.some((m) => audience.sets.some((x) => x.artist_id === m.artist_id && x.people !== null)), 'at least one counted set has clips')
    // Measured window in festival minutes: a clip more than MAX_COUNT_GAP_MIN outside it has no figure.
    const fm = (ts: string) => { const [h, mi] = ts.split(':').map(Number); const x = h * 60 + mi; return x < 12 * 60 ? x + 1440 : x }
    for (const m of camera) {
      const s = audience.sets.find((x) => x.artist_id === m.artist_id && x.people !== null)
      const outside = s && (fm(m.ts) < fm(s.start) - 10 || fm(m.ts) > fm(s.end) + 10)
      if (!s || outside) { assert.deepEqual([m.count, m.count_source], [null, undefined], `${m.id}: not counted by the cameras`); continue }
      assert.equal(m.count_source, 'measured')
      assert.ok(m.count !== null && m.count >= Math.min(s.at_start!, s.at_end!) && m.count <= Math.max(s.at_start!, s.at_end!), `${m.id}: ${m.count}`)
    }
  })

  test('measuredCount: nearest point across midnight, most specific key, none past 10 minutes or on another night', () => {
    const pts = parseCounts({ artists: [
      { artist: 'OZUNA!', points: [{ ts: '23:40', count: 9000 }, { ts: '23:55', count: 10000 }, { ts: '00:05', count: 10800 }] },
      { poi_id: 'stage-A', points: [{ ts: '23:40', count: 1 }] },
    ] })
    assert.equal(measuredCount(pts, SET, 'Ozuna', at('23:46')), 9000)
    assert.equal(measuredCount(pts, SET, 'Ozuna', at('23:58:30')), 10000)
    assert.equal(measuredCount(pts, SET, 'Ozuna', at('00:05:15')), 10800)
    assert.equal(measuredCount(pts, SET, 'Ozuna', at('00:20')), null, 'nothing within 10 minutes')
    assert.equal(measuredCount(pts, SET, 'INNA', at('23:41')), 1, 'no rows for the artist: the stage rows')
    assert.equal(measuredCount(pts, { ...SET, poi_id: 'stage-B' }, 'INNA', at('23:41')), null)
    const slot = parseCounts([{ slot_id: 'slot-05', ts: '23:40', count: 7777 }, { artist_id: 'artist-ozuna', ts: '23:40', count: 1 }])
    assert.equal(measuredCount(slot, SET, 'Ozuna', at('23:40')), 7777, 'slot rows win over artist rows')
    assert.equal(measuredCount(parseCounts({ night: 2, points: [{ artist_id: 'artist-ozuna', ts: '23:40', count: 5 }] }), SET, 'Ozuna', at('23:40')), null)
  })

  test('a counts file links itself: each clip takes the count at its own time, the rest have no figure', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-counts-'))
    const file = path.join(dir, 'artist_crowd.json')
    try {
      const cd3 = new ContentData(ds, DEFAULT_ROOT, undefined, { map: { sets: [SET], counts_file: file }, dataDir: SAMPLE_DIR })
      const camera = () => new Map(cd3.moments().filter((m) => m.source === 'camera').map((m) => [m.id, m]))
      // No file yet: no figure.
      const sig0 = cd3.caSignature()
      assert.equal(camera().get(`m_ca_${CLIP1}`)!.count, null)
      // The file appears: CLIP2 (23:40) has a point 2 minutes away, CLIP1 (00:05) has none within 10.
      fs.writeFileSync(file, JSON.stringify({ artists: [{ artist: 'Ozuna', points: [{ ts: '23:30', count: 8100 }, { ts: '23:42', count: 9350 }] }] }))
      assert.notEqual(cd3.caSignature(), sig0, 'the change detector sees the new file')
      const m = camera()
      assert.deepEqual([m.get(`m_ca_${CLIP2}`)!.count, m.get(`m_ca_${CLIP2}`)!.count_source], [9350, 'measured'])
      assert.deepEqual([m.get(`m_ca_${CLIP1}`)!.count, m.get(`m_ca_${CLIP1}`)!.count_source], [null, undefined])
      // The sources list reports how many clips of the set have a measured number.
      assert.equal(clipSources(cd3)[0].measured, 1)
      // An official crowd_size still wins.
      const cd4 = new ContentData(ds, DEFAULT_ROOT, undefined, { map: { sets: [{ ...SET, crowd_size: 12000 }], counts_file: file }, dataDir: SAMPLE_DIR })
      assert.ok(cd4.moments().filter((x) => x.source === 'camera').every((x) => x.count === 12000 && x.count_source === 'official'))
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })

  test('category → type, clock helpers', () => {
    const expect: Record<string, string> = {
      jumping: 'jump', drop: 'jump', crowd_motion: 'jump', pit: 'jump', singalong: 'singalong', call_response: 'singalong',
      cheer: 'surge', spectacle: 'surge', flashlights: 'surge', speech: 'peak_attendance', boo: 'peak_attendance',
      rewind: 'peak_attendance', other: 'peak_attendance',
    }
    for (const [cat, type] of Object.entries(expect)) assert.equal(momentType(cat), type, cat)
    assert.equal(hhmm(23 * 3600 + 50 * 60 + 3000), '00:40')
  })

  test('captions: his hashtags and festival name out, our hashtag in', () => {
    const db = fresh()
    const f = cd.festival()
    const items = contentItems(db, cd).filter((c) => c.id.startsWith('c_ca_'))
    assert.deepEqual(items.map((c) => c.id).sort(), [`c_ca_${CLIP2}`, `c_ca_${CLIP1}`].sort())
    const c1 = items.find((c) => c.id === `c_ca_${CLIP1}`)!
    assert.equal(c1.kind, 'clip')
    assert.equal(c1.status, 'draft')
    assert.deepEqual(c1.moment_ids, [`m_ca_${CLIP1}`])
    assert.equal(c1.video_path, 'media/ca/valea-sunetului-2026/ozuna/clips/01_drop_45m00s/clip.mp4')
    assert.equal(c1.thumbnail_path, 'media/ca/valea-sunetului-2026/ozuna/clips/01_drop_45m00s/thumbnail.jpg')
    assert.equal(c1.captions.tiktok_ro, `Când pică drop-ul la Ozuna și mulțimea explodează! 🔥 #${f.hashtag}`)
    assert.equal(c1.captions.story_ro, c1.captions.tiktok_ro)
    assert.equal(c1.captions.instagram_ro, `Drop-ul lovește la ${f.name} și toată lumea sare #${f.hashtag}`)
    assert.equal(c1.captions.instagram_en, `The drop hits at ${f.name} and everyone jumps #${f.hashtag}`)
    for (const c of items) {
      for (const text of Object.values(c.captions)) {
        assert.equal(text.match(/#[\p{L}\p{N}_]+/gu)?.join(' '), `#${f.hashtag}`, text)
        assert.doesNotMatch(text, /valea|sunetului|reggaeton/i)
      }
    }
    assert.equal(cleanCaption('Lanternele sus la Beach, Please! 2026 🔦 #beachplease', ['Beach, Please! 2026']), 'Lanternele sus la {festival_name} 🔦 #{festival_hashtag}')
  })
})

describe('real moments replace fixture moments of the same slot', () => {
  test('slot-05 fixture moment and its content are gone, other slots keep their fixtures', () => {
    const plain = new ContentData(ds)
    assert.ok(plain.moments().some((m) => m.id === 'm_n3_0004' && m.slot_id === 'slot-05'), 'fixture has a slot-05 moment')
    const ids = new Set(cd.moments().map((m) => m.id))
    assert.ok(!ids.has('m_n3_0004'))
    assert.ok(ids.has('m_n3_0001') && ids.has('m_n1_0001'))
    assert.ok(cd.moments().filter((m) => m.slot_id === 'slot-05').every((m) => m.source === 'camera'))
    const content = new Set(cd.contentBase().map((c) => c.id))
    assert.ok(!content.has('c_m_n3_0004') && !content.has('c_n3_reel'), 'fixture clip and reel of the replaced moment dropped')
    assert.ok(content.has('c_m_n1_0001') && content.has('c_m_n1_0003'))
  })

  test('an empty map changes nothing', () => {
    const empty = new ContentData(ds, DEFAULT_ROOT, undefined, { map: { sets: [] }, dataDir: SAMPLE_DIR })
    // Fixtures only. Not `new ContentData(ds)`: the repo's own map now has David's exported sets.
    assert.deepEqual(empty.moments(), empty.fixture('moments.json', []))
    const missing = new ContentData(ds, DEFAULT_ROOT, undefined, { map: { sets: [{ ...SET, set_dir: 'nope/nope' }] }, dataDir: SAMPLE_DIR })
    assert.deepEqual(missing.contentBase().map((c) => c.id), empty.contentBase().map((c) => c.id))
  })
})

describe('rights', () => {
  test('approving a blocked_rights clip is refused with 409; the other one approves', () => {
    const db = fresh()
    const blocked = `c_ca_${CLIP2}`
    assert.equal(creatorsItem(cd, contentItems(db, cd).find((c) => c.id === blocked)!).rights_blocked, true)
    assert.equal(creatorsItem(cd, contentItems(db, cd).find((c) => c.id === `c_ca_${CLIP1}`)!).rights_blocked, false)
    for (const status of ['approved', 'published']) {
      assert.throws(() => patchContent(db, cd, blocked, { status }), (e: unknown) => e instanceof PatchError && e.status === 409 && /drepturile/i.test(e.message))
    }
    // Captions can still be edited, and it never becomes live.
    assert.equal(patchContent(db, cd, blocked, { captions: { tiktok_ro: 'test intern' } }).status, 'draft')
    assert.equal(approvedClipVideo(contentItems(db, cd), `m_ca_${CLIP2}`), null)

    patchContent(db, cd, `c_ca_${CLIP1}`, { status: 'approved' })
    assert.equal(approvedClipVideo(contentItems(db, cd), `m_ca_${CLIP1}`), 'media/ca/valea-sunetului-2026/ozuna/clips/01_drop_45m00s/clip.mp4')
    assert.ok(buildHighlights(db, cd, 'u_mihai').items.some((i) => i.id === `c_ca_${CLIP1}`))
    assert.ok(!buildHighlights(db, cd, 'u_mihai').items.some((i) => i.id === blocked))
  })

  test('the "test clips" demo switch lets a blocked clip into the app, never published', () => {
    const db = fresh()
    const blocked = `c_ca_${CLIP2}`
    setDemo(db, { test_clips: true })
    assert.throws(() => patchContent(db, cd, blocked, { status: 'published' }), (e: unknown) => e instanceof PatchError && e.status === 409 && /publicat/.test(e.message))
    assert.equal(patchContent(db, cd, blocked, { status: 'approved' }).status, 'approved')
    assert.ok(approvedClipVideo(contentItems(db, cd), `m_ca_${CLIP2}`))
    const hl = buildHighlights(db, cd, 'u_mihai').items
    assert.equal(hl.find((i) => i.id === blocked)?.test_only, true)
    assert.ok(hl.filter((i) => i.id !== blocked).every((i) => i.test_only === false))
    // Switch off: served as a draft again and gone from the app, without touching what was stored.
    setDemo(db, { test_clips: false })
    assert.equal(contentItems(db, cd).find((c) => c.id === blocked)!.status, 'draft')
    assert.equal(approvedClipVideo(contentItems(db, cd), `m_ca_${CLIP2}`), null)
    assert.ok(!buildHighlights(db, cd, 'u_mihai').items.some((i) => i.id === blocked))
    setDemo(db, { test_clips: true })
    assert.equal(contentItems(db, cd).find((c) => c.id === blocked)!.status, 'approved')
  })
})

describe('/media/ca/*', () => {
  const app = new Hono().get('/media/ca/*', serveTree(SAMPLE_DIR, '/media/ca/'))
  const get = (p: string, headers: Record<string, string> = {}) => app.request(p, { headers })

  test('serves a clip with Range support', async () => {
    const r = await get('/media/ca/valea-sunetului-2026/ozuna/clips/01_drop_45m00s/clip.mp4', { Range: 'bytes=0-99' })
    assert.equal(r.status, 206)
    assert.equal(r.headers.get('Content-Type'), 'video/mp4')
    assert.equal((await r.arrayBuffer()).byteLength, 100)
    assert.equal((await get('/media/ca/valea-sunetului-2026/ozuna/clips/01_drop_45m00s/thumbnail.jpg')).status, 200)
  })

  test('refuses traversal and non-media files', async () => {
    for (const p of [
      '/media/ca/..%2F..%2Fcrowd-analysis-sample%2Fvalea-sunetului-2026%2Fozuna%2Fclips%2F01_drop_45m00s%2Fclip.mp4',
      '/media/ca/valea-sunetului-2026/../../clips/m_n1_0001.mp4',
      '/media/ca/valea-sunetului-2026/ozuna/..%5C..%5C..%5Cclips%5Cm_n1_0001.mp4',
      '/media/ca/valea-sunetului-2026/ozuna/clips.json',
      '/media/ca/C:%2FWindows%2Fwin.ini',
      '/media/ca/',
    ]) assert.equal((await get(p)).status, 404, p)
  })
})
