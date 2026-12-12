// Crowd levels. Now: Marius's live counts (GET /live/state) while Live ops answers, else David's crowd
// forecast (shared `crowd_point`, GET /api/crowd) at the festival clock. Per set: always the forecast.
import { api } from '../api/client'
import { useQuery } from '../api/query'
import type { CrowdPoint, Slot } from '../api/types'
import type { LivePoiState } from './live'
import { toMin } from './time'
import { useWorld } from '../state/AppContext'
import { useNow } from '../state/LiveClock'
import { useLiveFeed } from '../state/LiveFeed'

export type Level = 'calm' | 'mid' | 'busy'
export const level = (d: number): Level => (d < 0.4 ? 'calm' : d < 0.7 ? 'mid' : 'busy')
export const levelLabel: Record<Level, string> = { calm: 'Liniștit', mid: 'Moderat', busy: 'Aglomerat' }

export interface PoiCrowd {
  count: number
  level: Level | null
  /** queue wait in minutes, live only (bars, food, toilets, experiences, gates) */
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

/** Crowd at every POI right now: live counts when Live ops answers, else the forecast at the clock. */
export function useCrowdNow() {
  const W = useWorld()
  const now = useNow()
  const { rows } = useLiveFeed()
  const q = useQuery(rows ? null : `crowd:ts:${now}`, () => api.crowd({ ts: now }))
  const by = new Map((q.data?.points ?? []).map((p) => [p.poi_id, p.count]))
  return {
    ready: !!rows || !!q.data,
    live: !!rows,
    at: (poiId: string): PoiCrowd | null => {
      if (rows) {
        const r = rows.get(poiId)
        return r ? liveCrowd(r, W.poiById(poiId).capacity) : null
      }
      if (!q.data) return null
      const count = by.get(poiId) ?? 0
      const cap = W.poiById(poiId).capacity
      return { count, level: cap > 0 ? level(count / cap) : null, queueMin: null }
    },
  }
}

/** Crowd level of a set: the stage's peak forecast count during the slot over the stage capacity. */
export function useSlotCrowd() {
  const W = useWorld()
  const stages = [...new Set(W.slots.map((s) => s.stage_id))].sort()
  const q = useQuery(stages.length ? `crowd:poi:${stages.join(',')}` : null, () => api.crowd({ poi: stages }))
  const series = new Map<string, CrowdPoint[]>()
  for (const p of q.data?.points ?? []) {
    if (!series.has(p.poi_id)) series.set(p.poi_id, [])
    series.get(p.poi_id)!.push(p)
  }
  return (slot: Slot): Level | null => {
    const pts = series.get(slot.stage_id)
    const cap = W.poiById(slot.stage_id).capacity
    if (!pts || cap <= 0) return null
    const a = toMin(slot.start), b = toMin(slot.end)
    const peak = Math.max(0, ...pts.filter((p) => toMin(p.ts) >= a && toMin(p.ts) < b).map((p) => p.count))
    return level(peak / cap)
  }
}
