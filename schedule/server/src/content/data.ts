// Read-only access to everything the content layer needs: the festival config and every night's lineup
// (David's data through the DataSource, fixture nights from their files), the genre map, and the
// Wrapped fixtures in schedule/contracts/fixtures/. Files are re-read when their mtime changes.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DataSource } from '../data/source.ts'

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
  type: string; count: number; energy: number; duration_s: number
  footage_id: string | null; clip_start: number | null; clip_end: number | null; source: string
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

export class ContentData {
  readonly ds: DataSource
  readonly root: string
  readonly fixturesDir: string
  private cache = new Map<string, { mtime: number; data: unknown }>()

  constructor(ds: DataSource, root = DEFAULT_ROOT, fixturesDir = process.env.FIXTURES_DIR ?? path.join(root, 'schedule', 'contracts', 'fixtures')) {
    this.ds = ds
    this.root = root
    this.fixturesDir = fixturesDir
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
  fixture<T>(name: string, fallback: T): T { return this.json(path.join(this.fixturesDir, name), fallback) }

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

  moments(): Moment[] { return this.fixture<Moment[]>('moments.json', []) }
  contentBase(): ContentItem[] { return this.fixture<ContentItem[]>('content.json', []) }
  attendanceFixture(): { sets: AttendanceRow[]; nights: NightRow[] } {
    const a = this.fixture<{ sets?: AttendanceRow[]; nights?: NightRow[] }>('attendance.json', {})
    return { sets: a.sets ?? [], nights: a.nights ?? [] }
  }
  favoritesFixture(): { user_id: string; artist_ids: string[] }[] { return this.fixture('favorites.json', []) }
  profilesFixture(): Profile[] { return this.fixture('profiles.json', []) }
}
