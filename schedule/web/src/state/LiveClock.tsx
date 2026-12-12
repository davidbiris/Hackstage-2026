// The festival clock for the whole app (attendee screens and the organizer dashboard): Marius's
// GET /live/clock, polled every 2 s. When /live is unreachable it falls back to the fixed FESTIVAL_NOW
// and polls less often. His day is a placeholder date; only the HH:MM part is used.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { FESTIVAL_NOW, hhmm } from '../lib/time'
import { live, type ClockChange, type LiveClock } from '../lib/live'

const POLL_MS = 2000
const OFFLINE_POLL_MS = 10000

export interface LiveClockState {
  /** null until the first answer, and while Live ops is offline */
  clock: LiveClock | null
  /** true until the first poll fails (so the first render does not flash the offline fallback) */
  online: boolean
  /** "HH:MM": the live festival time, or FESTIVAL_NOW when offline */
  now: string
  /** POST /live/clock, then refresh. Throws on failure. */
  setClock: (change: ClockChange) => Promise<void>
}

const Ctx = createContext<LiveClockState>({ clock: null, online: false, now: FESTIVAL_NOW, setClock: async () => {} })
export const useLiveClock = () => useContext(Ctx)
/** "HH:MM" festival time now: live when Live ops answers, else FESTIVAL_NOW. */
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

  const value: LiveClockState = { clock, online, now: online && clock ? hhmm(clock.ts) : FESTIVAL_NOW, setClock }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
