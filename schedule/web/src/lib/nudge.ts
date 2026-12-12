// Attendee nudges from Live ops alerts: which alerts an attendee sees and how they are worded.
// Pure functions; names always come from our world, never from Marius's English operator text.
import type { PoiType } from '../api/types'
import type { LiveAlert, LivePoiState } from './live'
import type { QueueAlert } from '../mock/data'
import type { World } from './world'

/** Places where an attendee can act on "go to the other one instead". */
const NUDGE_TYPES: PoiType[] = ['bar', 'food', 'toilet', 'gate']

export interface Nudge {
  /** Unique per incident: the alert id plus its start time (his ids restart after a reset). */
  key: string
  poi_id: string
  redirect_poi_id: string
  /** walking minutes to the alternative, from the alert; null = use our walk table */
  walk_min: number | null
  /** queue wait at the busy place and at the alternative, when known */
  queue_min: number | null
  alt_queue_min: number | null
  /** false for the mocked alert used while Live ops is offline */
  live: boolean
}

/** Active Live ops alerts that send attendees somewhere else, most urgent first, then newest. */
export function attendeeAlerts(alerts: LiveAlert[], W: World): LiveAlert[] {
  const known = new Set(W.pois.map((p) => p.id))
  return alerts
    .filter((a) => a.status === 'active' && !!a.redirect_poi_id && known.has(a.poi_id) && known.has(a.redirect_poi_id)
      && NUDGE_TYPES.includes(W.poiById(a.poi_id).type))
    .sort((a, b) => b.level - a.level || b.ts.localeCompare(a.ts))
}

const wait = (rows: Map<string, LivePoiState> | null, id: string) => rows?.get(id)?.queue_wait_min ?? null

export function liveNudge(a: LiveAlert, rows: Map<string, LivePoiState> | null): Nudge {
  return {
    key: `${a.id}@${a.ts}`, poi_id: a.poi_id, redirect_poi_id: a.redirect_poi_id!,
    walk_min: a.redirect_walk_min ?? null,
    // The alert's own waits when it carries them (newer Live ops), else the places' rows from /live/state.
    queue_min: a.queue_wait_min ?? wait(rows, a.poi_id), alt_queue_min: a.redirect_queue_wait_min ?? wait(rows, a.redirect_poi_id!),
    live: true,
  }
}

/** MOCK: the demo alert, used only while Live ops is offline. */
export function mockNudge(a: QueueAlert): Nudge {
  return { key: `mock:${a.id}`, poi_id: a.poi_id, redirect_poi_id: a.redirect_poi_id, walk_min: null, queue_min: a.queue_min, alt_queue_min: a.alt_queue_min, live: false }
}

/** Romanian copy: a title, a short line (Home card) and a long one (the nudge sheet). */
export function nudgeText(n: Nudge, W: World) {
  const busy = W.poiById(n.poi_id), alt = W.poiById(n.redirect_poi_id)
  const w = W.walk(n.poi_id, n.redirect_poi_id)
  const min = n.walk_min !== null ? Math.max(1, Math.round(n.walk_min)) : w?.minutes ?? null
  const title = busy.type === 'bar' || busy.type === 'food' ? `${busy.name} e aglomerat` : `Coadă mare la ${busy.name}`
  const altQ = n.alt_queue_min === null ? '' : n.alt_queue_min >= 1 ? `, coadă ${Math.round(n.alt_queue_min)} min` : ', fără coadă'
  const short = `${alt.name} e ${min !== null ? `la ${min} min` : 'aproape'}${altQ}.`
  const long = `${alt.name} e ${min !== null ? `la ${min} min${w ? ` (${w.meters} m)` : ''}` : 'aproape'}${altQ}.`
    + (n.queue_min !== null && n.queue_min >= 1 ? ` La ${busy.name} stai ~${Math.round(n.queue_min)} min.` : '')
  return { title, short, long }
}
