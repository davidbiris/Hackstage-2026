// The festival clock for the whole app (attendee screens and the organizer dashboard): Marius's
// GET /live/clock, polled every 2 s. When /live is unreachable there is no clock: the app stands at the
// start of the night's first set (from David's lineup) and polls less often. Only HH:MM is used.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import { useQuery } from '../api/query'
import { byTime, DAY_START, hhmm } from '../lib/time'
import { live, type ClockChange, type LiveClock } from '../lib/live'

const POLL_MS = 2000
const OFFLINE_POLL_MS = 10000

export interface LiveClockState {
  /** null until the first answer, and while Live ops is offline */
  clock: LiveClock | null
  /** true until the first poll fails (so the first render does not flash the offline fallback) */
  online: boolean
  /** "HH:MM": the live festival time; offline, the start of the night's first set */
  now: string
  /** POST /live/clock, then refresh. Throws on failure. */
  setClock: (change: ClockChange) => Promise<void>
}

const Ctx = createContext<LiveClockState>({ clock: null, online: false, now: DAY_START, setClock: async () => {} })
export const useLiveClock = () => useContext(Ctx)
/** "HH:MM" festival time now: live when Live ops answers, else the start of the night's first set. */
export const useNow = () => useContext(Ctx).now

export function LiveClockProvider({ children }: { children: ReactNode }) {
  const [clock, setClockState] = useState<LiveClock | null>(null)
  const [online, setOnline] = useState(true)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const alive = useRef(true)

  const poll = useCallback(async () => {
    clearTimeout(timer.current)
    let ok = false
    try {
      const c = await live.clock()
      if (!alive.current) return
      setClockState(c)
      ok = true
    } catch { /* offline */ }
    if (!alive.current) return
    setOnline(ok)
    if (!ok) setClockState(null)
    timer.current = setTimeout(poll, ok ? POLL_MS : OFFLINE_POLL_MS)
  }, [])

  useEffect(() => {
    alive.current = true
    void poll()
    return () => { alive.current = false; clearTimeout(timer.current) }
  }, [poll])

  const setClock = useCallback(async (change: ClockChange) => {
    const c = await live.setClock(change)
    setClockState(c)
    setOnline(true)
    void poll()
  }, [poll])

  // Offline: before the first set of the lineup (same cached query as the app's world).
  const worldQ = useQuery('world', api.world)
  const firstSet = useMemo(() => (worldQ.data?.slots ?? []).map((s) => hhmm(s.start)).sort(byTime)[0] ?? DAY_START, [worldQ.data])
  const value: LiveClockState = { clock, online, now: online && clock ? hhmm(clock.ts) : firstSet, setClock }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
