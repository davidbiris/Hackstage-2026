// Crowd levels right now, from Marius's live counts (GET /live/state) only. While Live ops does not
// answer there is no crowd data at all: the attendee app shows what is counted now and nothing else.
import type { LivePoiState } from './live'
import { useWorld } from '../state/AppContext'
import { useLiveFeed } from '../state/LiveFeed'

export type Level = 'calm' | 'mid' | 'busy'
export const level = (d: number): Level => (d < 0.4 ? 'calm' : d < 0.7 ? 'mid' : 'busy')
export const levelLabel: Record<Level, string> = { calm: 'Liniștit', mid: 'Moderat', busy: 'Aglomerat' }

export interface PoiCrowd {
  count: number
  level: Level | null
  /** queue wait in minutes (bars, food, toilets, experiences, gates); null where Live ops reports none */
  queueMin: number | null
}

/** Queue wait in minutes to a level: under 2 calm, under 6 moderate, else busy. */
export const queueLevel = (min: number): Level => (min < 2 ? 'calm' : min < 6 ? 'mid' : 'busy')

/** One live row. Stages: observed count over our capacity. Places with a queue (bars, food, toilets,
 *  gates): the wait says how busy it is, since their live counts run well past the map capacity
 *  (toilets hold 30 on the map and count 60 to 140 live with no queue); a warning or critical incident
 *  there (slow service, clogged toilets, gate rush) always reads as busy. */
export function liveCrowd(row: LivePoiState, capacity: number): PoiCrowd {
  const queueMin = row.queue_wait_min ?? null
  const byCount = capacity > 0 ? level(row.count / capacity) : null
  const l = row.type === 'stage' ? byCount : row.level >= 2 ? 'busy' : queueMin !== null ? queueLevel(queueMin) : byCount
  return { count: row.count, level: l, queueMin }
}

/** Crowd at every POI right now, from the live rows. With no live rows `at()` returns null for every place. */
export function useCrowdNow() {
  const W = useWorld()
  const { rows } = useLiveFeed()
  return {
    live: !!rows,
    at: (poiId: string): PoiCrowd | null => {
      const r = rows?.get(poiId)
      return r ? liveCrowd(r, W.poiById(poiId).capacity) : null
    },
  }
}
