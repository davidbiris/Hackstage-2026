// Data for the Acasă tab. Live ops numbers poll with the clock; the lineup and festival are read once.
// With Live ops offline there are no counts at all.
import { useEffect, useMemo, useRef } from 'react'
import { hhmm, toMin } from '../../lib/time'
import { admin, live, type LiveCrowdPoint } from '../api'
import { useAdminClock } from '../clock'
import { MONITORED_TYPES, usePoll } from './common'

const LIVE_MS = 3000
const SERIES_MS = 15000
const STATS_MS = 15000
/** Observed day series: one point per 10 festival minutes keeps the payload small at the end of the night. */
const SERIES_STEP = 10

export interface DayPoint { min: number; count: number }

/** Sum `count` per timestamp, keyed by festival minute (hours before noon are after midnight). */
function totals(points: LiveCrowdPoint[]): DayPoint[] {
  const m = new Map<number, number>()
  for (const p of points) {
    const k = toMin(hhmm(p.ts))
    m.set(k, (m.get(k) ?? 0) + p.count)
  }
  return [...m.entries()].map(([min, count]) => ({ min, count })).sort((a, b) => a.min - b.min)
}

export function useOverview() {
  const { online, now, clock } = useAdminClock()
  const nowMin = toMin(now)

  const festival = usePoll(admin.festival, 0)
  const world = usePoll(admin.world, 0)
  const stats = usePoll(admin.stats, STATS_MS)

  const livePois = usePoll(() => (online ? live.pois() : Promise.resolve(null)), 0, [online])
  const state = usePoll(() => (online ? live.state() : Promise.resolve(null)), online ? LIVE_MS : 0, [online])
  const alerts = usePoll(() => (online ? live.alerts('active') : Promise.resolve(null)), online ? LIVE_MS : 0, [online])
  const observed = usePoll(() => (online ? live.crowd({ step: SERIES_STEP }) : Promise.resolve(null)), online ? SERIES_MS : 0, [online])

  // The clock was moved back (or far ahead): the observed history changed, fetch it again now.
  const lastMinute = useRef<number | null>(null)
  const reloadObserved = observed.reload
  useEffect(() => {
    const m = clock?.minute
    if (m === undefined) return
    const prev = lastMinute.current
    lastMinute.current = m
    if (prev !== null && (m < prev || m - prev > 30)) void reloadObserved()
  }, [clock?.minute, reloadObserved])

  /** The places Live ops watches, from the shared map. */
  const monitored = useMemo(() => {
    const pois = world.data?.pois
    return pois ? new Set(pois.filter((p) => MONITORED_TYPES.has(p.type)).map((p) => p.id)) : null
  }, [world.data])

  const liveUp = online && !!state.data && !state.error
  const liveTotal = liveUp ? state.data!.pois.reduce((s, p) => s + p.count, 0) : null

  const observedSeries = useMemo(() => (observed.data ? totals(observed.data) : []), [observed.data])

  return {
    online, liveUp, now, nowMin,
    festival, world, stats, livePois, state, alerts, monitored,
    liveTotal, observedSeries,
    observedError: observed.error,
  }
}
export type OverviewData = ReturnType<typeof useOverview>
