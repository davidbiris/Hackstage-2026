// MOCK: the queue alert is the offline fallback (live alerts come from Live ops, state/LiveFeed.tsx);
// the lineup changes are still demo content (a separate task).
// They only hold ids from the team's map and lineup data; names are resolved from the world at render time.
import type { Alert } from '../api/types'

/** A queue alert in the shared `alert` shape, plus mock queue minutes the UI shows. */
export type QueueAlert = Alert & { queue_min: number; alt_queue_min: number }

// MOCK, shown only while Live ops is offline: a busy bar by stage D, with a calmer bar nearby.
export const alerts: QueueAlert[] = [
  { id: 'al1', ts: '20:55', poi_id: 'bar-19', type: 'queue', severity: 'warning', message: 'Coadă lungă', action: 'Mută pauza', redirect_poi_id: 'bar-20', queue_min: 9, alt_queue_min: 2 },
]

/** A set that moved: `was_start` is the old start; the new time and stage come from the slot. */
export interface LineupChange { slot_id: string; was_start: string }

// MOCK until live ops: two sets that moved.
export const lineup_changes: LineupChange[] = [
  { slot_id: 'slot-05', was_start: '23:00' },
  { slot_id: 'slot-14', was_start: '22:15' },
]
