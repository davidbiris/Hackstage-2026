// Crowd levels from the crowd forecast (shared `crowd_point`), served by GET /api/crowd.
import { api } from '../api/client'
import { useQuery } from '../api/query'
import type { CrowdPoint, Slot } from '../api/types'
import { FESTIVAL_NOW, toMin } from './time'
import { useWorld } from '../state/AppContext'

export type Level = 'calm' | 'mid' | 'busy'
export const level = (d: number): Level => (d < 0.4 ? 'calm' : d < 0.7 ? 'mid' : 'busy')
export const levelLabel: Record<Level, string> = { calm: 'Liniștit', mid: 'Moderat', busy: 'Aglomerat' }

export interface PoiCrowd { count: number; level: Level | null }

/** Crowd at every POI at one festival time (default: the demo clock). */
export function useCrowdAt(ts = FESTIVAL_NOW) {
  const W = useWorld()
  const q = useQuery(`crowd:ts:${ts}`, () => api.crowd({ ts }))
  const by = new Map((q.data?.points ?? []).map((p) => [p.poi_id, p.count]))
  return {
    ready: !!q.data,
    at: (poiId: string): PoiCrowd | null => {
      if (!q.data) return null
      const count = by.get(poiId) ?? 0
      const cap = W.poiById(poiId).capacity
      return { count, level: cap > 0 ? level(count / cap) : null }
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
