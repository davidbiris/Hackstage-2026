import type { Alert, Artist, CrowdPoint, LineupChange, Level, Poi, Slot, WalkTime } from './types'

export const DAY = { id: 'sat', label: 'SÂM', date: '26 iunie', iso: '2027-06-26', long: 'Sâmbătă, 26 iunie 2027' }
export const DAYS = [
  { id: 'fri', label: 'VIN', date: '25 iunie' },
  { id: 'sat', label: 'SÂM', date: '26 iunie' },
  { id: 'sun', label: 'DUM', date: '27 iunie' },
]
export const NOW = '20:15'
export const LINEUP_VERSION = 3

export const pois: Poi[] = [
  { id: 'p_arena', type: 'stage', name: 'Nibiru Arena', x: 85, y: 95, capacity: 8000 },
  { id: 'p_central', type: 'stage', name: 'Nibiru Central Stage', x: 250, y: 120, capacity: 6000 },
  { id: 'p_beraria', type: 'stage', name: 'Berăria Nibiru', x: 235, y: 300, capacity: 2500 },
  { id: 'p_fool', type: 'stage', name: 'The Fool', x: 70, y: 310, capacity: 1800 },
  { id: 'p_gate_n', type: 'gate', name: 'Acces rapid Nord', x: 170, y: 25, capacity: 1200 },
  { id: 'p_gate_s', type: 'gate', name: 'Acces rapid Sud', x: 170, y: 415, capacity: 1200 },
  { id: 'p_bar_nord', type: 'bar', name: 'Bar Nord', x: 150, y: 70, capacity: 150 },
  { id: 'p_bar_plaja', type: 'bar', name: 'Bar Plajă', x: 190, y: 355, capacity: 150 },
  { id: 'p_bar_central', type: 'bar', name: 'Bar Central', x: 170, y: 205, capacity: 200 },
  { id: 'p_food_court', type: 'food', name: 'Street Food Court', x: 105, y: 210, capacity: 400 },
  { id: 'p_pizza', type: 'food', name: 'Pizza Nebula', x: 275, y: 210, capacity: 120 },
  { id: 'p_langos', type: 'food', name: 'Gogoși & Langoși', x: 40, y: 150, capacity: 100 },
  { id: 'p_wc_1', type: 'toilet', name: 'Toalete Vest', x: 30, y: 230, capacity: 80 },
  { id: 'p_wc_2', type: 'toilet', name: 'Toalete Est', x: 310, y: 190, capacity: 80 },
  { id: 'p_wc_3', type: 'toilet', name: 'Toalete Centru', x: 170, y: 290, capacity: 80 },
]
export const poiById = (id: string) => pois.find((p) => p.id === id)!

// Derived from coordinates: 3 m per map unit, 75 m/min walking speed.
export const walk_times: WalkTime[] = pois.flatMap((a) =>
  pois.filter((b) => b.id !== a.id).map((b) => {
    const meters = Math.round((Math.hypot(a.x - b.x, a.y - b.y) * 3) / 10) * 10
    return { from_poi: a.id, to_poi: b.id, minutes: Math.max(1, Math.round(meters / 75)), meters }
  }),
)
export const walkBetween = (from: string, to: string): WalkTime =>
  walk_times.find((w) => w.from_poi === from && w.to_poi === to) ?? { from_poi: from, to_poi: to, minutes: 0, meters: 0 }

export const artists: Artist[] = [
  { id: 'a1', name: 'Irina Vâlcea', genre: 'Indie pop', popularity: 62 },
  { id: 'a2', name: 'Dorin Ciobanu & Ceata', genre: 'Folk rock', popularity: 55 },
  { id: 'a3', name: 'Mara Lupescu', genre: 'Electronic', popularity: 70 },
  { id: 'a4', name: 'Vlad Zănoagă', genre: 'Hip-hop', popularity: 78 },
  { id: 'a5', name: 'Sorina Bălan', genre: 'Pop', popularity: 85 },
  { id: 'a6', name: 'Tudor Mihăilescu', genre: 'Techno', popularity: 80 },
  { id: 'a7', name: 'Anca Dragomir', genre: 'Alternative', popularity: 66 },
  { id: 'a8', name: 'Cătălin Roșu', genre: 'Rock', popularity: 92 },
  { id: 'a9', name: 'Elena Ștefănescu', genre: 'Jazz fusion', popularity: 40 },
  { id: 'a10', name: 'Radu Pârvu', genre: 'House', popularity: 74 },
  { id: 'a11', name: 'Luna Cernat', genre: 'Dream pop', popularity: 58 },
  { id: 'a12', name: 'Matei Oprea', genre: 'Hip-hop', popularity: 69 },
  { id: 'a13', name: 'Ioana Tătaru', genre: 'Electronic', popularity: 72 },
  { id: 'a14', name: 'Bogdan Ilie Trio', genre: 'Blues', popularity: 35 },
  { id: 'a15', name: 'Alina Cristea', genre: 'Synthwave', popularity: 61 },
  { id: 'a16', name: 'Ștefan Moraru', genre: 'Drum & Bass', popularity: 76 },
]
export const artistById = (id: string) => artists.find((a) => a.id === id)!

const t = (hhmm: string) => {
  const h = +hhmm.slice(0, 2)
  const d = h < 6 ? '2027-06-27' : DAY.iso
  return `${d}T${hhmm}`
}
const s = (id: string, artist_id: string, stage_id: string, a: string, b: string): Slot =>
  ({ id, artist_id, stage_id, start: t(a), end: t(b), lineup_version: LINEUP_VERSION })

export const slots: Slot[] = [
  s('s1', 'a1', 'p_arena', '17:00', '18:00'),
  s('s2', 'a2', 'p_central', '17:30', '18:30'),
  s('s3', 'a9', 'p_beraria', '17:00', '18:00'),
  s('s4', 'a14', 'p_fool', '18:00', '19:00'),
  s('s5', 'a5', 'p_arena', '19:00', '20:15'),
  s('s6', 'a7', 'p_central', '19:30', '20:30'),
  s('s7', 'a4', 'p_beraria', '19:30', '20:30'),
  s('s8', 'a11', 'p_fool', '20:00', '21:00'),
  s('s9', 'a8', 'p_arena', '21:00', '22:30'),
  s('s10', 'a3', 'p_central', '21:30', '22:30'),
  s('s11', 'a12', 'p_beraria', '21:30', '22:30'),
  s('s12', 'a15', 'p_fool', '22:00', '23:00'),
  s('s13', 'a10', 'p_beraria', '23:00', '00:15'),
  s('s14', 'a6', 'p_arena', '23:00', '00:30'),
  s('s15', 'a13', 'p_central', '23:15', '00:30'),
  s('s16', 'a16', 'p_fool', '23:30', '01:00'),
]
export const slotById = (id: string) => slots.find((x) => x.id === id)!
export const hhmm = (iso: string) => iso.slice(11, 16)
/** minutes since 12:00 so that after-midnight sorts after evening */
export const toMin = (hm: string) => {
  const m = +hm.slice(0, 2) * 60 + +hm.slice(3, 5)
  return m < 360 ? m + 1440 : m
}

export const crowd_points: CrowdPoint[] = [
  ...slots.map((sl, i) => ({ poi_id: sl.stage_id, ts: sl.start, density: [0.3, 0.35, 0.2, 0.3, 0.65, 0.5, 0.45, 0.35, 0.9, 0.6, 0.55, 0.5, 0.75, 0.85, 0.7, 0.6][i], wait_min: 0 })),
  ...pois.filter((p) => p.type !== 'stage').map((p) => ({
    poi_id: p.id, ts: `${DAY.iso}T${NOW}`,
    density: ({ p_bar_nord: 0.92, p_bar_plaja: 0.3, p_bar_central: 0.6, p_food_court: 0.7, p_pizza: 0.45, p_gate_n: 0.2, p_gate_s: 0.15 } as Record<string, number>)[p.id] ?? 0.4,
    wait_min: ({ p_bar_nord: 9, p_bar_plaja: 2, p_bar_central: 5, p_food_court: 6, p_pizza: 4, p_langos: 3, p_gate_n: 1, p_gate_s: 0, p_wc_1: 4, p_wc_2: 2, p_wc_3: 3 } as Record<string, number>)[p.id] ?? 2,
  })),
]
export const slotDensity = (slot_id: string) => {
  const sl = slotById(slot_id)
  return crowd_points.find((c) => c.poi_id === sl.stage_id && c.ts === sl.start)?.density ?? 0.4
}
export const nowCrowd = (poi_id: string): { density: number; wait_min: number } => {
  const c = crowd_points.find((x) => x.poi_id === poi_id && x.ts.endsWith(NOW))
  if (c) return c
  // stages: whatever is on stage now
  const live = slots.find((sl) => sl.stage_id === poi_id && toMin(hhmm(sl.start)) <= toMin(NOW) && toMin(NOW) < toMin(hhmm(sl.end)))
  return { density: live ? slotDensity(live.id) : 0.1, wait_min: 0 }
}
export const level = (d: number): Level => (d < 0.4 ? 'calm' : d < 0.7 ? 'mid' : 'busy')
export const levelLabel: Record<Level, string> = { calm: 'Liniștit', mid: 'Moderat', busy: 'Aglomerat' }

export const alerts: Alert[] = [
  { id: 'al1', type: 'queue', poi_id: 'p_bar_nord', alt_poi_id: 'p_bar_plaja', queue_min: 9, alt_queue_min: 2, ts: `${DAY.iso}T20:20` },
]

export const lineup_changes: LineupChange[] = [
  { slot_id: 's9', text: 'Cătălin Roșu: de la 20:45 la 21:00, Nibiru Arena' },
  { slot_id: 's13', text: 'Radu Pârvu: de la 23:15 la 23:00, Berăria Nibiru' },
]

