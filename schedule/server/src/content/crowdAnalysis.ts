// Adapter for David's concert highlight clipper (crowd-analysis/, read only). For every set mapped in
// schedule/contracts/crowd_analysis_map.json whose <data_dir>/<set_dir>/clips.json exists, it turns his
// clip metadata (the `meta` dict in crowd-analysis/highlights/render.py) into OUR shapes: one `footage`
// row per set, one `moment` and one draft `clip` content item per clip. Nothing is written back.
// Rights: clips with status "blocked_rights" are listed in `rightsBlocked` (not in the content shape);
// Creators shows them but refuses to approve or publish them.
// Crowd number of each moment, first that exists: the set's `crowd_size` in the map (official), the
// measured count at the moment's time from the map's `counts_file` (per artist over time), David's forecast.
import fs from 'node:fs'
import path from 'node:path'
import type { CrowdPoint } from '../data/source.ts'
import type { Captions, ContentItem, Moment } from './data.ts'

export type Footage = {
  id: string; poi_id: string; night: number; path: string
  festival_start_ts: string; offset_s: number; duration_s: number; status: string
}

/** One entry of crowd_analysis_map.json `sets`. */
export type CaSet = {
  set_dir: string; night: number; poi_id: string; slot_id: string; artist_id: string
  recording_start_ts: string; crowd_size: number | null
}
export type CaMap = { data_dir?: string; counts_file?: string; sets?: CaSet[] }

/** Where a moment's crowd number came from. */
export type CountSource = 'official' | 'measured' | 'forecast'
/** One measured crowd number: who (any of the four keys), when (seconds since 00:00) and how many. */
export type CountPoint = { slot_id?: string; artist_id?: string; artist?: string; poi_id?: string; night?: number; sec: number; count: number }

/** One element of David's clips.json (only the fields we read). Times are seconds in the recording. */
export type CaClip = {
  clip_id: string
  rank?: number
  folder?: string
  source: { file: string; in_s: number; out_s: number }
  set?: { festival?: string; stage?: string; artist?: string; song?: string | null }
  category?: string
  scores?: { detector?: number | null; judge?: number | null; final?: number | null }
  captions?: { social_ro?: string | null; ro?: string | null; en?: string | null }
  hashtags?: string[]
  status?: string
  files?: { mp4?: string; thumb?: string }
}

export type CaResult = {
  footage: Footage[]
  moments: Moment[]
  content: ContentItem[]
  /** Content ids whose clip is `blocked_rights` (internal testing only). */
  rightsBlocked: Set<string>
  /** Slots that have at least one real moment: their fixture moments are replaced. */
  slotIds: Set<string>
}

export const EMPTY_CA: CaResult = { footage: [], moments: [], content: [], rightsBlocked: new Set(), slotIds: new Set() }

/** David's categories → our moment types (content plan: jump, singalong, surge, peak_attendance). */
const TYPE_BY_CATEGORY: Record<string, string> = {
  jumping: 'jump', drop: 'jump', crowd_motion: 'jump', pit: 'jump',
  singalong: 'singalong', call_response: 'singalong',
  cheer: 'surge', spectacle: 'surge', flashlights: 'surge',
}
export const momentType = (category: string | undefined) => TYPE_BY_CATEGORY[category ?? ''] ?? 'peak_attendance'

const DAY_S = 86400
const pad = (n: number) => String(n).padStart(2, '0')
const round2 = (x: number) => Math.round(x * 100) / 100

/** "HH:MM" or "HH:MM:SS" → seconds since 00:00, or null. */
export function clockSeconds(s: unknown): number | null {
  const m = typeof s === 'string' ? /^(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?$/.exec(s.trim()) : null
  if (!m) return null
  const h = Number(m[1]), min = Number(m[2]), sec = m[3] ? Number(m[3]) : 0
  if (h > 23 || min > 59 || sec >= 60) return null
  return h * 3600 + min * 60 + sec
}
/** Seconds since 00:00 (any value, wraps past midnight) → "HH:MM", floored to the minute. */
export const hhmm = (sec: number) => {
  const s = ((Math.floor(sec) % DAY_S) + DAY_S) % DAY_S
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}`
}
/** Festival-clock minutes (hours before 12:00 belong to the night after midnight), as `clock()` in data.ts. */
const festMinutes = (secOfDay: number) => {
  const m = ((secOfDay % DAY_S) + DAY_S) % DAY_S / 60
  return m < 12 * 60 ? m + 24 * 60 : m
}

/** Forecast count for a POI at the step nearest to `secOfDay` (5-minute bins), or null when the POI has none. */
export function forecastCount(crowd: CrowdPoint[], poiId: string, secOfDay: number): number | null {
  const target = festMinutes(secOfDay)
  let best: CrowdPoint | null = null, bestD = Infinity
  for (const p of crowd) {
    if (p.poi_id !== poiId) continue
    const s = clockSeconds(p.ts)
    if (s === null) continue
    const d = Math.abs(festMinutes(s) - target)
    if (d < bestD) { best = p; bestD = d }
  }
  return best ? best.count : null
}

const str = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : undefined)
/** "HH:MM", "HH:MM:SS" or an ISO date-time ("2026-07-18T23:30") → seconds since 00:00, or null. */
const timeOfDay = (x: unknown) => (typeof x === 'string' ? clockSeconds(x.includes('T') ? x.split('T')[1].replace(/(Z|[+-]\d{2}:?\d{2})$/, '') : x) : null)

/**
 * The measured-counts file (the map's `counts_file`), in any of these layouts:
 *   [ point, … ]   or   { night?, points | crowd_points | counts: [ point, … ] }
 *   { night?, artists: [ { artist_id | artist | slot_id | poi_id, points: [ { ts, count }, … ] }, … ] }
 *   { night?, sets: [ { artist_id | artist | slot_id, start, end, at_start?, at_end?, people? }, … ] }
 * point = { artist_id | artist | slot_id | poi_id, ts, count (or total), night? }. Rows without a usable
 * key, time or number are dropped.
 * The `sets` layout is Marius's anomaly-detection/wrapped/main_stage_audience.json (people the cameras
 * counted at a stage during each set). It becomes one point per minute of the set: a straight line from
 * `at_start` to `at_end`, or `people` (the most at one time) for the whole set when those are missing.
 * Its `place` is not read as a key: the set is found by artist, wherever our lineup puts it.
 */
export function parseCounts(raw: unknown): CountPoint[] {
  const out: CountPoint[] = []
  const add = (o: Record<string, unknown>, base: Record<string, unknown>, night: unknown) => {
    const sec = timeOfDay(o.ts ?? o.time)
    const count = [o.count, o.total].find((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0) as number | undefined
    const key = { slot_id: str(o.slot_id ?? base.slot_id), artist_id: str(o.artist_id ?? base.artist_id), artist: str(o.artist ?? base.artist), poi_id: str(o.poi_id ?? base.poi_id) }
    if (sec === null || count === undefined || !(key.slot_id || key.artist_id || key.artist || key.poi_id)) return
    const n = o.night ?? base.night ?? night
    out.push({ ...key, ...(Number.isInteger(n) ? { night: n as number } : {}), sec, count })
  }
  const obj = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null)
  const top = obj(raw)
  const flat = Array.isArray(raw) ? raw : [top?.points, top?.crowd_points, top?.counts].find(Array.isArray)
  for (const p of (flat as unknown[] | undefined) ?? []) { const o = obj(p); if (o) add(o, {}, top?.night) }
  for (const a of Array.isArray(top?.artists) ? (top!.artists as unknown[]) : []) {
    const base = obj(a)
    for (const p of Array.isArray(base?.points) ? (base!.points as unknown[]) : []) { const o = obj(p); if (o) add(o, base!, top?.night) }
  }
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
  for (const x of Array.isArray(top?.sets) ? (top!.sets as unknown[]) : []) {
    const s = obj(x)
    const start = timeOfDay(s?.start), end = timeOfDay(s?.end)
    if (!s || start === null || end === null) continue
    const a = num(s.at_start), b = num(s.at_end), flat = num(s.people) ?? num(s.average) ?? a ?? b
    if (flat === null) continue
    const minutes = Math.max(0, Math.round(festMinutes(end) - festMinutes(start)))
    const who = { slot_id: s.slot_id, artist_id: s.artist_id, artist: s.artist, night: s.night }
    for (let i = 0; i <= minutes; i++) {
      const count = a !== null && b !== null ? Math.round(a + (b - a) * (minutes ? i / minutes : 0)) : flat
      add({ ts: hhmm(start + i * 60), count }, who, top?.night)
    }
  }
  return out
}

/** A measured point further than this from the moment is not used (the forecast is, instead). */
export const MAX_COUNT_GAP_MIN = 10
const bare = (s: string | undefined) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/**
 * Measured count for a set at `secOfDay`: the nearest point in time among the most specific rows that
 * exist for it (its slot, else its artist id, else its artist name, else its stage), or null when
 * there are none within MAX_COUNT_GAP_MIN minutes.
 */
export function measuredCount(points: CountPoint[], set: CaSet, artistName: string, secOfDay: number): number | null {
  const mine = points.filter((p) => p.night === undefined || p.night === set.night)
  const groups = [
    mine.filter((p) => p.slot_id === set.slot_id),
    mine.filter((p) => p.artist_id === set.artist_id),
    mine.filter((p) => !!p.artist && !!artistName && bare(p.artist) === bare(artistName)),
    mine.filter((p) => !p.slot_id && !p.artist_id && !p.artist && p.poi_id === set.poi_id),
  ]
  const rows = groups.find((g) => g.length) ?? []
  const target = festMinutes(secOfDay)
  let best: CountPoint | null = null, bestD = Infinity
  for (const p of rows) {
    const d = Math.abs(festMinutes(p.sec) - target)
    if (d < bestD) { best = p; bestD = d }
  }
  return best && bestD <= MAX_COUNT_GAP_MIN ? best.count : null
}

const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const NOT_WORD = '[^\\p{L}\\p{N}]'
/** Regexes for a festival name: as written, any punctuation/spacing between its words, and without the year. */
function nameMatchers(name: string): RegExp[] {
  const words = name.split(new RegExp(`${NOT_WORD}+`, 'u')).filter(Boolean)
  const noYear = words.filter((w) => !/^(19|20)\d{2}$/.test(w))
  const variants = [words, noYear].filter((w) => w.length > 0 && w.join('').length >= 3)
  return variants.map((w) => new RegExp(`(?<![\\p{L}\\p{N}])${w.map(reEscape).join(`${NOT_WORD}*`)}(?![\\p{L}\\p{N}])`, 'giu'))
}

/**
 * David's caption in our voice: his hashtags (and every other hashtag) removed, his festival's name
 * replaced by `{festival_name}`, and our `#{festival_hashtag}` appended. Placeholders are filled from
 * festival.json when the content is served, like the fixtures.
 */
export function cleanCaption(text: string | null | undefined, festivalNames: string[]): string {
  let t = String(text ?? '')
  t = t.replace(/#[\p{L}\p{N}_]+/gu, ' ')
  for (const name of festivalNames) for (const re of nameMatchers(name)) t = t.replace(re, '{festival_name}')
  t = t.replace(/\s+([,.!?;:])/g, '$1').replace(/\s{2,}/g, ' ').trim()
  return t ? `${t} #{festival_hashtag}` : '#{festival_hashtag}'
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0

/** Checks a map entry; returns an error message or null. */
export function invalidSet(s: Partial<CaSet>): string | null {
  if (!isStr(s.set_dir) || s.set_dir.split(/[\\/]/).some((p) => p === '..' || p === '')) return 'set_dir lipsă sau invalid'
  if (!Number.isInteger(s.night)) return 'night lipsă'
  for (const k of ['poi_id', 'slot_id', 'artist_id'] as const) if (!isStr(s[k])) return `${k} lipsă`
  if (clockSeconds(s.recording_start_ts) === null) return 'recording_start_ts trebuie să fie HH:MM:SS'
  if (s.crowd_size !== undefined && s.crowd_size !== null && !isNum(s.crowd_size)) return 'crowd_size trebuie să fie un număr sau null'
  return null
}

const validClip = (c: Partial<CaClip>): c is CaClip =>
  isStr(c?.clip_id) && !!c.source && isNum(c.source.in_s) && isNum(c.source.out_s) && c.source.out_s > c.source.in_s

/** One mapped set's clips → our footage, moments and content. Pure: the test calls it directly. */
export function mapSet(set: CaSet, clips: CaClip[], crowd: CrowdPoint[], counts: CountPoint[] = [], artistName = ''): CaResult {
  const out: CaResult = { footage: [], moments: [], content: [], rightsBlocked: new Set(), slotIds: new Set() }
  const start = clockSeconds(set.recording_start_ts)!
  const good = clips.filter(validClip)
  if (!good.length) return out
  const setId = path.basename(set.set_dir.replace(/[\\/]+$/, ''))
  const footageId = `f_ca_${setId}`
  const startSec = start % 60
  out.footage.push({
    id: footageId, poi_id: set.poi_id, night: set.night, path: good[0].source.file ?? '',
    // video_s = (moment_time - festival_start_ts) + offset_s, so the seconds past the minute go in negative.
    festival_start_ts: hhmm(start), offset_s: startSec ? -round2(startSec) : 0,
    duration_s: round2(Math.max(...good.map((c) => c.source.out_s))), status: 'ready',
  })
  const media = (f: string | undefined) => (isStr(f) ? `media/ca/${set.set_dir.replace(/\\/g, '/')}/clips/${f}` : null)
  for (const c of good) {
    const { in_s, out_s } = c.source
    const mid = start + (in_s + out_s) / 2
    const mId = `m_ca_${c.clip_id}`
    const cId = `c_ca_${c.clip_id}`
    const measured = set.crowd_size === null ? measuredCount(counts, set, artistName, mid) : null
    const count_source: CountSource = set.crowd_size !== null ? 'official' : measured !== null ? 'measured' : 'forecast'
    out.moments.push({
      id: mId, night: set.night, ts: hhmm(mid), poi_id: set.poi_id, slot_id: set.slot_id, artist_id: set.artist_id,
      type: momentType(c.category),
      count: Math.round(set.crowd_size ?? measured ?? forecastCount(crowd, set.poi_id, mid) ?? 0), count_source,
      energy: round2(c.scores?.final ?? 0),
      duration_s: round2(out_s - in_s),
      footage_id: footageId, clip_start: in_s, clip_end: out_s, source: 'camera',
    })
    const names = [c.set?.festival].filter(isStr)
    const caps = c.captions ?? {}
    const social = caps.social_ro || caps.ro || ''
    const captions: Captions = {
      tiktok_ro: cleanCaption(social, names),
      instagram_ro: cleanCaption(caps.ro || social, names),
      instagram_en: cleanCaption(caps.en || '', names),
      story_ro: cleanCaption(social, names),
    }
    out.content.push({
      id: cId, night: set.night, kind: 'clip', moment_ids: [mId],
      video_path: media(c.files?.mp4), thumbnail_path: media(c.files?.thumb), captions, status: 'draft',
    })
    if (c.status === 'blocked_rights') out.rightsBlocked.add(cId)
    out.slotIds.add(set.slot_id)
  }
  return out
}

export const clipsFile = (dataDir: string, set: CaSet) => path.join(dataDir, ...set.set_dir.split(/[\\/]/), 'clips.json')

/** Change detector for the re-read: the map file, the measured-counts file and every mapped clips.json, by mtime. */
export function caSignature(mapFile: string | null, dataDir: string, sets: CaSet[], countsFile: string | null = null): string {
  const mt = (f: string) => { try { return String(fs.statSync(f).mtimeMs) } catch { return '-' } }
  return [mapFile ? mt(mapFile) : 'inline', countsFile ? `counts@${mt(countsFile)}` : 'no-counts', dataDir, ...sets.map((s) => `${s.set_dir}@${isStr(s.set_dir) ? mt(clipsFile(dataDir, s)) : '-'}`)].join('|')
}

/** Every mapped set that has a clips.json, merged. `readJson` returns the fallback for a missing file. */
export function loadCrowdAnalysis(
  sets: Partial<CaSet>[], dataDir: string, crowd: CrowdPoint[],
  readJson: <T>(file: string, fallback: T) => T, nights?: number[],
  counts: CountPoint[] = [], artistName: (artistId: string) => string = () => '',
): CaResult {
  const out: CaResult = { footage: [], moments: [], content: [], rightsBlocked: new Set(), slotIds: new Set() }
  const seen = new Set<string>()
  for (const raw of sets) {
    const err = invalidSet(raw) ?? (nights && !nights.includes(raw.night!) ? `noaptea ${raw.night} nu există în festival.json` : null)
    if (err) { console.warn(`[crowd-analysis] skipping ${raw.set_dir ?? '?'}: ${err}`); continue }
    const set = { ...raw, crowd_size: raw.crowd_size ?? null } as CaSet
    let clips: unknown
    try { clips = readJson<unknown>(clipsFile(dataDir, set), null) } catch (e) {
      console.warn(`[crowd-analysis] ${set.set_dir}/clips.json unreadable:`, (e as Error).message)
      continue
    }
    if (clips === null) continue
    if (!Array.isArray(clips)) { console.warn(`[crowd-analysis] ${set.set_dir}/clips.json is not a list`); continue }
    const r = mapSet(set, (clips as CaClip[]).filter((c) => !seen.has(c?.clip_id)), crowd, counts, artistName(set.artist_id))
    for (const c of clips as CaClip[]) if (c?.clip_id) seen.add(c.clip_id)
    out.footage.push(...r.footage)
    out.moments.push(...r.moments)
    out.content.push(...r.content)
    for (const id of r.rightsBlocked) out.rightsBlocked.add(id)
    for (const id of r.slotIds) out.slotIds.add(id)
  }
  return out
}
