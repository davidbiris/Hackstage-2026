// Read-only access to everything the content layer needs: the festival config and every night's lineup
// (David's data through the DataSource), the genre map, and David's real clips mapped in
// schedule/contracts/crowd_analysis_map.json (see crowdAnalysis.ts). Files are re-read when their mtime changes.
// The fixtures in schedule/contracts/fixtures/ (invented nights, moments, attendance) are TEST DATA: they
// are read only when a fixtures folder is given (FIXTURES_DIR, or the constructor argument).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DataSource } from '../data/source.ts'
import { caSignature, EMPTY_CA, loadCrowdAnalysis, parseCounts } from './crowdAnalysis.ts'
import type { CaMap, CaResult, CountPoint, CountSource, Footage } from './crowdAnalysis.ts'

export type Stayed = 'full' | 'part'
export type AttendanceRow = {
  user_id: string; slot_id: string; night: number
  inferred: boolean; confirmed: boolean | null; stayed: Stayed | null; confirmed_at: string | null
}
export type NightRow = {
  user_id: string; night: number
  stayed_after_last_set: boolean | null; between_sets: string | null; unplanned_slot_ids: string[]
}
export type Moment = {
  id: string; night: number; ts: string; poi_id: string; slot_id: string; artist_id: string
  type: string
  /** People at the moment. null = no crowd figure: one of David's clips whose set has neither an official
   *  crowd_size nor a measured count near the moment's time. */
  count: number | null
  energy: number; duration_s: number
  footage_id: string | null; clip_start: number | null; clip_end: number | null; source: string
  /** David's clips that have a `count` only: where it came from (official crowd_size, the measured-counts file). */
  count_source?: CountSource
}
export type Captions = { tiktok_ro: string; instagram_ro: string; instagram_en: string; story_ro: string }
export type ContentStatus = 'draft' | 'approved' | 'published'
export type ContentItem = {
  id: string; night: number; kind: string; moment_ids: string[]
  video_path: string | null; thumbnail_path: string | null; captions: Captions; status: ContentStatus
}
export type Profile = {
  user_id: string; display_name: string; age_band: string; is_minor: boolean
  country: string; county?: string; city?: string
  reasons: string[]; genres: string[]; interests: string[]; group_type: string; push_opt_in?: boolean
}
export type GenreMap = { map: Record<string, string[]>; labels: Record<string, string> }
/** One set of one night, with display names resolved. `billing` 3 = headliner. */
export type NightSlot = {
  slot_id: string; night: number; artist_id: string; artist: string
  stage_id: string; stage_name: string; start: string; end: string; billing: number
}

type RawSlot = { id: string; artist_id: string; stage_id: string; start: string; end: string; billing?: number }

/** Repo root, from schedule/server/src/content/. */
export const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')

/** Festival-clock minutes: hours before 12:00 belong to the night after midnight. */
export const clock = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return (h < 12 ? h + 24 : h) * 60 + m
}
export const slotMinutes = (s: { start: string; end: string }) => Math.max(0, clock(s.end) - clock(s.start))

/** Where David's clipper output is read from. Defaults: schedule/contracts/crowd_analysis_map.json, its data_dir. */
export type CrowdAnalysisOpts = { map?: CaMap; mapFile?: string; dataDir?: string }

export class ContentData {
  readonly ds: DataSource
  readonly root: string
  /** Test fixtures folder, or null: only the teammates' data. */
  readonly fixturesDir: string | null
  private cache = new Map<string, { mtime: number; data: unknown }>()
  private caOpts: CrowdAnalysisOpts
  private caCache: { sig: string; nights: string; res: CaResult } | null = null

  constructor(ds: DataSource, root = DEFAULT_ROOT, fixturesDir: string | null = process.env.FIXTURES_DIR ?? null, crowdAnalysis: CrowdAnalysisOpts = {}) {
    this.ds = ds
    this.root = root
    this.fixturesDir = fixturesDir
    this.caOpts = crowdAnalysis
  }

  /** JSON file (absolute or repo-relative), cached until its mtime changes. Missing file → fallback. */
  json<T>(file: string, fallback: T): T {
    const abs = path.isAbsolute(file) ? file : path.resolve(this.root, file)
    let mtime: number
    try { mtime = fs.statSync(abs).mtimeMs } catch { return fallback }
    const hit = this.cache.get(abs)
    if (hit && hit.mtime === mtime) return hit.data as T
    const data = JSON.parse(fs.readFileSync(abs, 'utf8')) as T
    this.cache.set(abs, { mtime, data })
    return data
  }
  fixture<T>(name: string, fallback: T): T { return this.fixturesDir ? this.json(path.join(this.fixturesDir, name), fallback) : fallback }

  festival() { return this.ds.getFestival() }
  festivalName() { return this.festival().name }
  nights(): number[] { return this.festival().nights.map((n) => n.night).sort((a, b) => a - b) }
  demoNight() { return this.festival().demo_night }
  nightDate(night: number) { return this.festival().nights.find((n) => n.night === night)?.date ?? null }
  stageName(id: string) { return this.festival().stages.find((s) => s.id === id)?.name ?? id }
  stageIds() { return this.festival().stages.map((s) => s.id) }

  artist(id: string) {
    return this.ds.getWorld().artists.find((a) => a.id === id) ?? { id, name: id, genre: 'unknown', popularity: 10 }
  }

  /** Every slot of a night. The demo night comes from the DataSource (live lineup), billing from its file. */
  slots(night: number): NightSlot[] {
    const n = this.festival().nights.find((x) => x.night === night)
    if (!n) return []
    const raw = this.json<{ slots: RawSlot[] }>(n.lineup, { slots: [] }).slots
    const billing = new Map(raw.map((s) => [s.id, s.billing ?? 1]))
    const src: RawSlot[] = night === this.demoNight() ? this.ds.getWorld().slots : raw
    return src.map((s) => ({
      slot_id: s.id, night, artist_id: s.artist_id, artist: this.artist(s.artist_id).name,
      stage_id: s.stage_id, stage_name: this.stageName(s.stage_id), start: s.start, end: s.end,
      billing: billing.get(s.id) ?? s.billing ?? 1,
    })).sort((a, b) => clock(a.start) - clock(b.start) || a.stage_id.localeCompare(b.stage_id))
  }
  /** slot id → slot, across all nights (slot ids are unique per festival). */
  slotIndex(): Map<string, NightSlot> {
    const out = new Map<string, NightSlot>()
    for (const n of this.nights()) for (const s of this.slots(n)) out.set(s.slot_id, s)
    return out
  }

  genreMap(): GenreMap {
    const g = this.json<Partial<GenreMap>>('schedule/contracts/genre_map.json', {})
    return { map: g.map ?? {}, labels: g.labels ?? {} }
  }
  genreLabel(id: string) { return this.genreMap().labels[id] ?? id }

  /** Place types present on the map. */
  placeTypes(): Set<string> { return new Set(this.ds.getWorld().pois.map((p) => p.type)) }

  // ---------- David's clips (crowd-analysis) ----------

  caMapFile(): string | null {
    return this.caOpts.map ? null : (this.caOpts.mapFile ?? process.env.CROWD_ANALYSIS_MAP ?? path.join(this.root, 'schedule', 'contracts', 'crowd_analysis_map.json'))
  }
  caMap(): CaMap {
    if (this.caOpts.map) return this.caOpts.map
    try { return this.json<CaMap>(this.caMapFile()!, {}) } catch (e) {
      console.warn('[crowd-analysis] crowd_analysis_map.json unreadable:', (e as Error).message)
      return {}
    }
  }
  /** David's data/ folder (read only; served at /media/ca/). */
  caDataDir(): string {
    return this.caOpts.dataDir ?? process.env.CROWD_ANALYSIS_DIR ?? path.resolve(this.root, this.caMap().data_dir ?? 'crowd-analysis/data')
  }
  /** The measured crowd numbers per artist over time (the map's `counts_file`, repo-relative), or null when the map names none. */
  caCountsFile(): string | null {
    const f = this.caMap().counts_file
    return typeof f === 'string' && f ? path.resolve(this.root, f) : null
  }
  /** Its points; [] while the file does not exist yet or cannot be read (moments without an official figure then have none). */
  caCounts(): CountPoint[] {
    const f = this.caCountsFile()
    if (!f) return []
    try { return parseCounts(this.json<unknown>(f, null)) } catch (e) {
      console.warn('[crowd-analysis] counts file unreadable:', (e as Error).message)
      return []
    }
  }
  /** Changes whenever the map, the counts file or a mapped clips.json changes (polled by routes.ts for the SSE). */
  caSignature(): string {
    const sets = Array.isArray(this.caMap().sets) ? this.caMap().sets! : []
    return caSignature(this.caMapFile(), this.caDataDir(), sets, this.caCountsFile())
  }
  /** Real footage, moments and content from the mapped clips.json files, re-mapped when one changes. */
  crowdAnalysis(): CaResult {
    const sets = Array.isArray(this.caMap().sets) ? this.caMap().sets! : []
    if (!sets.length) return EMPTY_CA
    const sig = this.caSignature()
    const nights = this.nights().join(',')
    const hit = this.caCache
    if (hit && hit.sig === sig && hit.nights === nights) return hit.res
    const res = loadCrowdAnalysis(sets, this.caDataDir(), (f, fb) => this.json(f, fb), this.nights(), this.caCounts(), (id) => this.artist(id).name)
    this.caCache = { sig, nights, res }
    if (res.moments.length) console.log(`[crowd-analysis] ${res.moments.length} clips from ${res.footage.length} set(s), ${res.rightsBlocked.size} rights-blocked, ${res.moments.filter((m) => m.count_source === 'measured').length} with a measured count`)
    return res
  }
  /** True when the content item is one of David's clips marked blocked_rights (internal testing only). */
  rightsBlocked(contentId: string) { return this.crowdAnalysis().rightsBlocked.has(contentId) }

  /** The stages whose crowd is counted: where the clip map's sets were filmed (Nibiru Arena, Live ops' camera stage). Empty without a map. */
  countedStages(): Set<string> {
    const sets = Array.isArray(this.caMap().sets) ? this.caMap().sets! : []
    return new Set(sets.map((s) => s.poi_id).filter(Boolean))
  }
  /** Fixture moments, except those of slots that have real moments, plus the real ones. */
  moments(): Moment[] {
    const ca = this.crowdAnalysis()
    const fixture = this.fixture<Moment[]>('moments.json', [])
    if (!ca.slotIds.size) return fixture
    return [...fixture.filter((m) => !ca.slotIds.has(m.slot_id)), ...ca.moments]
  }
  /** Fixture content, minus any item that uses a replaced fixture moment, plus the real clips. */
  contentBase(): ContentItem[] {
    const ca = this.crowdAnalysis()
    const fixture = this.fixture<ContentItem[]>('content.json', [])
    if (!ca.slotIds.size) return fixture
    const replaced = new Set(this.fixture<Moment[]>('moments.json', []).filter((m) => ca.slotIds.has(m.slot_id)).map((m) => m.id))
    return [...fixture.filter((c) => !c.moment_ids.some((id) => replaced.has(id))), ...ca.content]
  }
  /** Fixture footage plus one row per mapped set. */
  footage(): Footage[] { return [...this.fixture<Footage[]>('footage.json', []), ...this.crowdAnalysis().footage] }
  attendanceFixture(): { sets: AttendanceRow[]; nights: NightRow[] } {
    const a = this.fixture<{ sets?: AttendanceRow[]; nights?: NightRow[] }>('attendance.json', {})
    return { sets: a.sets ?? [], nights: a.nights ?? [] }
  }
  favoritesFixture(): { user_id: string; artist_ids: string[] }[] { return this.fixture('favorites.json', []) }
  profilesFixture(): Profile[] { return this.fixture('profiles.json', []) }
}
