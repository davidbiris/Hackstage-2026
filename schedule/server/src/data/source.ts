// Shared contract shapes (see docs/Hackstage_plan_3_workstreams_and_how_they_link.md). Do not change them.
export type Poi = { id: string; type: string; name: string; x: number; y: number; capacity: number }
export type Artist = { id: string; name: string; genre: string; popularity: number }
export type Slot = { id: string; artist_id: string; stage_id: string; start: string; end: string; lineup_version: number }
export type CrowdPoint = { poi_id: string; ts: string; count: number; inflow: number; outflow: number; kind: string; lineup_version: number }
/** A user the DB is seeded with. The `sim` part is set for users taken from David's simulated attendee
 *  profiles: the sets they chose (and went to, in his simulation) and what the profile says about them. */
export type SeedUser = {
  id: string; name: string; avatar_seed?: string
  sim?: { profile_id: string; chosen_slots: string[]; age_band: string; origin: string; group_size: number; taste: Record<string, number> }
}

/** walk_time as a matrix: minutes[i][j] is from ids[i] to ids[j]. meters = minutes × 60 × walk_speed_mps. */
export type WalkMatrix = { ids: string[]; minutes: number[][]; walk_speed_mps: number }

export type World = {
  lineup_version: number
  /** The demo night from festival.json, which the slots belong to. */
  night: number
  date: string
  pois: Poi[]
  walk: WalkMatrix
  artists: Artist[]
  slots: Slot[]
}

export type FestivalNight = { night: number; date: string; source: string; lineup: string }
export type FestivalConfig = {
  name: string
  hashtag: string
  nights: FestivalNight[]
  demo_night: number
  stages: string[]
  sources: { map: string; walk_times: string; artists: string; crowd_forecast: string }
  /** Seed users from David's simulated attendee profiles (JSON lines): the first `count` app users of the
   *  Pukkelpop day his simulation runs who chose at least `min_sets` sets of the demo night. */
  users?: { source: string; pukkelpop_day?: string; count?: number; min_sets?: number }
  theme: Record<string, unknown>
}
/** festival.json as served by GET /api/festival: stage names resolved from the map, nights flagged when their lineup file exists. */
export type Festival = Omit<FestivalConfig, 'stages' | 'nights'> & {
  stages: { id: string; name: string }[]
  nights: (FestivalNight & { available: boolean })[]
}

/** Map geometry for drawing (not a contract shape): walkway segments and ground shapes, in metres. */
export type MapGeometry = {
  width_m: number
  height_m: number
  roads: [number, number, number, number][]
  /** Each area has a polygon or a circle. */
  areas: { kind: string; polygon?: [number, number][]; circle?: { x: number; y: number; r: number } }[]
}

/** Everything the server needs from the (externally owned) festival dataset. */
export interface DataSource {
  getWorld(): World
  getFestival(): Festival
  getMap(): MapGeometry
  getCrowd(): CrowdPoint[]
  getSeedUsers(): SeedUser[]
  /** Called whenever the dataset changed and was reloaded. Returns an unsubscribe fn. */
  onChange(cb: (world: World) => void): () => void
  close(): void
}
