import type { Artist, Poi, Slot, WalkTime, WorldData } from '../api/types'
import { dayKey, makeDay, type Day } from './time'

export interface World {
  raw: WorldData
  pois: Poi[]
  slots: Slot[]
  days: Day[]
  poiById: (id: string) => Poi
  artistById: (id: string) => Artist
  slotById: (id: string) => Slot | undefined
  walk: (from: string, to: string) => WalkTime | null
}

export function buildWorld(raw: WorldData): World {
  const pois = new Map(raw.pois.map((p) => [p.id, p]))
  const artists = new Map(raw.artists.map((a) => [a.id, a]))
  const slots = new Map(raw.slots.map((s) => [s.id, s]))
  const walks = new Map(raw.walk_times.map((w) => [`${w.from_poi}|${w.to_poi}`, w]))
  const keys = [...new Set(raw.slots.map((s) => dayKey(s.start)))].sort()
  return {
    raw, pois: raw.pois, slots: raw.slots, days: keys.map(makeDay),
    poiById: (id) => pois.get(id) ?? { id, type: 'stage', name: id, x: 0, y: 0, capacity: 0 },
    artistById: (id) => artists.get(id) ?? { id, name: id, genre: '', popularity: 50 },
    slotById: (id) => slots.get(id),
    walk: (a, b) => (a === b ? null : walks.get(`${a}|${b}`) ?? null),
  }
}
