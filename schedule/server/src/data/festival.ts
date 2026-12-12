// DataSource over the team's festival data: contracts/festival.json says which files hold the map,
// walk times, artists, crowd forecast and each night's lineup. Only the demo night's slots are served.
// Seed users come from David's simulated attendee profiles (festival.json `users`), or from a users file
// when one is given (tests).
import fs from 'node:fs'
import path from 'node:path'
import type { Artist, CrowdPoint, DataSource, Festival, FestivalConfig, MapGeometry, Poi, SeedUser, Slot, World } from './source.ts'

type RawPoi = { id: string; type: string; name: string; x: number; y: number; capacity?: number | null }
type RawMap = {
  meta: { width_m: number; height_m: number; walk_speed_mps?: number }
  pois: RawPoi[]
  areas?: { kind: string; polygon?: [number, number][]; circle?: { x: number; y: number; r: number } }[]
  graph?: { nodes: { id: string; x: number; y: number }[]; edges: { a: string; b: string }[] }
}
type RawWalk = { ids: string[]; minutes: number[][]; walk_speed_mps?: number }
type RawArtist = { id: string; name: string; genre: string; ro_listeners?: number | null; spotify?: { monthly_listeners?: number | null } | null }
type RawLineup = { slots: (Slot & Record<string, unknown>)[] }
type RawForecast = { crowd_points: CrowdPoint[] }

type Loaded = { world: World; festival: Festival; map: MapGeometry; crowd: CrowdPoint[]; users: SeedUser[] }

/** Area kinds drawn on the in-app map (everything else is outside the grounds). */
const MAP_AREA_KINDS = new Set(['site', 'lawn', 'plaza', 'venue', 'stalls', 'stage', 'audience'])

const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf8')) as T
const round1 = (n: number) => Math.round(n * 10) / 10

/** Romanian listeners (or a share of global listeners) on a log scale to 0–100. */
function popularity(raw: RawArtist[]): Map<string, number> {
  const ro = (a: RawArtist) => a.ro_listeners ?? (a.spotify?.monthly_listeners ? a.spotify.monthly_listeners * 0.006 : 0)
  const max = Math.max(1, ...raw.map(ro))
  return new Map(raw.map((a) => {
    const v = ro(a)
    return [a.id, v > 0 ? Math.max(1, Math.min(100, Math.round((100 * Math.log10(1 + v)) / Math.log10(1 + max)))) : 10]
  }))
}

type SimProfile = {
  profile_id: string; pukkelpop?: { device_id?: string; day?: string }; app_user?: boolean
  chosen_lineup?: string[]; age_band?: string; origin?: string; group_size?: number; taste?: Record<string, number>
}

/** The first `count` app users of the simulated day who chose at least `min_sets` sets, in file order. */
export function simUsers(file: string, slotIds: Set<string>, cfg: NonNullable<FestivalConfig['users']>): SeedUser[] {
  const count = cfg.count ?? 12, minSets = cfg.min_sets ?? 3
  const out: SeedUser[] = []
  let text: string
  try { text = fs.readFileSync(file, 'utf8') } catch (e) {
    console.warn('[data] no simulated profiles:', (e as Error).message)
    return out
  }
  for (const line of text.split('\n')) {
    if (out.length >= count) break
    if (!line.trim()) continue
    let p: SimProfile
    try { p = JSON.parse(line) as SimProfile } catch { continue }
    if (p.app_user !== true || (cfg.pukkelpop_day && p.pukkelpop?.day !== cfg.pukkelpop_day)) continue
    const chosen = (p.chosen_lineup ?? []).filter((s) => slotIds.has(s))
    if (chosen.length < minSets) continue
    out.push({
      id: `u_${p.profile_id.replace(/[^A-Za-z0-9]+/g, '_')}`,
      name: `Participant ${p.pukkelpop?.device_id ?? p.profile_id}`,
      avatar_seed: p.profile_id,
      sim: { profile_id: p.profile_id, chosen_slots: chosen, age_band: p.age_band ?? '', origin: p.origin ?? '', group_size: p.group_size ?? 1, taste: p.taste ?? {} },
    })
  }
  return out
}

function load(root: string, festivalFile: string, usersFile: string | null): Loaded {
  const cfg = readJson<FestivalConfig>(festivalFile)
  const at = (p: string) => path.resolve(root, p)
  const map = readJson<RawMap>(at(cfg.sources.map))
  const walk = readJson<RawWalk>(at(cfg.sources.walk_times))
  const rawArtists = readJson<RawArtist[]>(at(cfg.sources.artists))
  const demo = cfg.nights.find((n) => n.night === cfg.demo_night) ?? cfg.nights[cfg.nights.length - 1]
  if (!demo) throw new Error('festival.json has no nights')
  const lineup = readJson<RawLineup>(at(demo.lineup))
  let crowd: CrowdPoint[] = []
  try { crowd = readJson<RawForecast>(at(cfg.sources.crowd_forecast)).crowd_points } catch (e) {
    console.warn('[data] no crowd forecast:', (e as Error).message)
  }

  const pois: Poi[] = map.pois.map((p) => ({ id: p.id, type: p.type, name: p.name, x: p.x, y: p.y, capacity: p.capacity ?? 0 }))
  const poiName = new Map(pois.map((p) => [p.id, p.name]))
  const pop = popularity(rawArtists)
  const artists: Artist[] = rawArtists.map((a) => ({ id: a.id, name: a.name, genre: a.genre, popularity: pop.get(a.id) ?? 10 }))
  const slots: Slot[] = lineup.slots.map((s) => ({ id: s.id, artist_id: s.artist_id, stage_id: s.stage_id, start: s.start, end: s.end, lineup_version: s.lineup_version ?? 1 }))
  const speed = walk.walk_speed_mps ?? map.meta.walk_speed_mps ?? 1.2

  const nodes = new Map((map.graph?.nodes ?? []).map((n) => [n.id, n]))
  const roads = (map.graph?.edges ?? []).flatMap((e): [number, number, number, number][] => {
    const a = nodes.get(e.a), b = nodes.get(e.b)
    return a && b ? [[a.x, a.y, b.x, b.y]] : []
  })

  return {
    world: {
      lineup_version: Math.max(1, ...slots.map((s) => s.lineup_version)),
      night: demo.night,
      date: demo.date,
      pois,
      walk: { ids: walk.ids, minutes: walk.minutes.map((r) => r.map(round1)), walk_speed_mps: speed },
      artists,
      slots,
    },
    festival: {
      ...cfg,
      stages: cfg.stages.map((id) => ({ id, name: poiName.get(id) ?? id })),
      nights: cfg.nights.map((n) => ({ ...n, available: fs.existsSync(at(n.lineup)) })),
    },
    map: {
      width_m: map.meta.width_m,
      height_m: map.meta.height_m,
      roads,
      areas: (map.areas ?? []).filter((a) => MAP_AREA_KINDS.has(a.kind)).map((a) => ({ kind: a.kind, polygon: a.polygon, circle: a.circle })),
    },
    crowd,
    users: usersFile ? readJson<SeedUser[]>(usersFile) : cfg.users ? simUsers(at(cfg.users.source), new Set(slots.map((s) => s.id)), cfg.users) : [],
  }
}

export class FestivalDataSource implements DataSource {
  private root: string
  private festivalFile: string
  private usersFile: string | null
  private cur: Loaded
  private listeners = new Set<(w: World) => void>()
  private watchers: fs.FSWatcher[] = []
  private timer: NodeJS.Timeout | undefined

  /** root: repo root (paths in festival.json are relative to it). usersFile: a JSON list of seed users
   *  (tests); null = the simulated profiles named by festival.json `users`. */
  constructor(root: string, festivalFile: string, usersFile: string | null = null) {
    this.root = root
    this.festivalFile = festivalFile
    this.usersFile = usersFile
    this.cur = load(root, festivalFile, usersFile)
    this.watch()
  }

  /** Watch the directories of every file we read (dirs survive editors that replace files). */
  private watch() {
    for (const w of this.watchers) w.close()
    const cfg = readJson<FestivalConfig>(this.festivalFile)
    const files = [this.festivalFile, this.usersFile, ...Object.values(cfg.sources), ...cfg.nights.map((n) => n.lineup)]
      .filter((f): f is string => !!f).map((f) => path.resolve(this.root, f))
    const byDir = new Map<string, Set<string>>()
    for (const f of files) {
      const d = path.dirname(f)
      if (!byDir.has(d)) byDir.set(d, new Set())
      byDir.get(d)!.add(path.basename(f))
    }
    this.watchers = []
    for (const [dir, names] of byDir) {
      if (!fs.existsSync(dir)) continue
      try {
        this.watchers.push(fs.watch(dir, (_ev, name) => {
          if (name && !names.has(String(name))) return
          clearTimeout(this.timer)
          this.timer = setTimeout(() => this.reload(), 250)
        }))
      } catch (e) { console.warn(`[data] cannot watch ${dir}:`, (e as Error).message) }
    }
  }

  private reload() {
    try {
      this.cur = load(this.root, this.festivalFile, this.usersFile)
      this.watch()
    } catch (e) {
      console.warn('[data] reload failed, keeping previous data:', (e as Error).message)
      return
    }
    console.log(`[data] reloaded, lineup_version=${this.cur.world.lineup_version}`)
    for (const cb of this.listeners) cb(this.cur.world)
  }

  getWorld() { return this.cur.world }
  getFestival() { return this.cur.festival }
  getMap() { return this.cur.map }
  getCrowd() { return this.cur.crowd }
  getSeedUsers() { return this.cur.users }
  onChange(cb: (w: World) => void) {
    this.listeners.add(cb)
    return () => { this.listeners.delete(cb) }
  }
  close() { clearTimeout(this.timer); for (const w of this.watchers) w.close() }
}
