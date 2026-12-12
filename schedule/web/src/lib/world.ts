import type { Artist, Poi, Slot, WalkTime, WorldData } from '../api/types'
import { makeDay, type Day } from './time'

export interface World {
  raw: WorldData
  pois: Poi[]
  slots: Slot[]
  /** The night the slots belong to (festival.json demo night). */
  date: string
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
  const idx = new Map(raw.walk.ids.map((id, i) => [id, i]))
  const speed = raw.walk.walk_speed_mps || 1.2
  return {
    raw, pois: raw.pois, slots: raw.slots, date: raw.date, days: [makeDay(raw.date)],
    poiById: (id) => pois.get(id) ?? { id, type: 'stage', name: id, x: 0, y: 0, capacity: 0 },
    artistById: (id) => artists.get(id) ?? { id, name: id, genre: '', popularity: 50 },
    slotById: (id) => slots.get(id),
    walk: (a, b) => {
      if (a === b) return null
      const i = idx.get(a), j = idx.get(b)
      const m = i === undefined || j === undefined ? undefined : raw.walk.minutes[i]?.[j]
      if (m === undefined || m === null) return null
      return { from_poi: a, to_poi: b, minutes: Math.max(1, Math.round(m)), meters: Math.round((m * 60 * speed) / 10) * 10 }
    },
  }
}
