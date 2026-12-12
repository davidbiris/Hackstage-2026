// Live ops for the attendee screens: per-place counts and queues (GET /live/state) and the alerts that
// become nudges (GET /live/alerts?status=active), each polled every 5 s while the festival clock answers.
// Offline: no live rows (crowd falls back to David's forecast) and the mocked alert from mock/data.ts.
// The organizer dashboard polls its own data, so nothing is fetched here on /admin or /ops pages.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { live, type LiveAlert, type LivePoiState } from '../lib/live'
import { attendeeAlerts, liveNudge, mockNudge, type Nudge } from '../lib/nudge'
// MOCK: the queue alert, shown only while Live ops is offline.
import { alerts as mockAlerts } from '../mock/data'
import { useApp, useWorld } from './AppContext'
import { useLiveClock } from './LiveClock'

const POLL_MS = 5000
const KEEP = 50

interface LiveFeed {
  /** Live ops answers (clock known): live data is the truth, no mock */
  live: boolean
  /** latest row per place from /live/state; null offline or not loaded yet */
  rows: Map<string, LivePoiState> | null
  /** the top nudge: a live alert, or the mocked one while offline */
  nudge: Nudge | null
  dismissed: (key: string) => boolean
  /** the attendee acted on it: hide the Home card for this alert */
  dismiss: (key: string) => void
}

const Ctx = createContext<LiveFeed>({ live: false, rows: null, nudge: null, dismissed: () => false, dismiss: () => {} })
export const useLiveFeed = () => useContext(Ctx)

const load = (k: string) => { try { return new Set<string>(JSON.parse(localStorage.getItem(k) ?? '[]')) } catch { return new Set<string>() } }
const save = (k: string, s: Set<string>) => { try { localStorage.setItem(k, JSON.stringify([...s].slice(-KEEP))) } catch { /* private mode */ } }

export function LiveFeedProvider({ children }: { children: ReactNode }) {
  const W = useWorld()
  const { userId, setNudgeOpen } = useApp()
  const { online, clock } = useLiveClock()
  const { pathname } = useLocation()
  const attendee = !/^\/(embed\/)?(admin|ops)(\/|$)/.test(pathname)
  const liveOn = online && !!clock
  const pending = online && !clock

  const [rows, setRows] = useState<Map<string, LivePoiState> | null>(null)
  const [alerts, setAlerts] = useState<LiveAlert[] | null>(null)

  useEffect(() => {
    if (!liveOn || !attendee) { setRows(null); setAlerts(null); return }
    let alive = true
    const run = async () => {
      const [s, a] = await Promise.allSettled([live.state(), live.alerts('active')])
      if (!alive) return
      setRows(s.status === 'fulfilled' ? new Map(s.value.pois.map((p) => [p.poi_id, p])) : null)
      setAlerts(a.status === 'fulfilled' ? a.value : null)
    }
    void run()
    const t = setInterval(() => void run(), POLL_MS)
    return () => { alive = false; clearInterval(t) }
  }, [liveOn, attendee])

  const nudge = useMemo<Nudge | null>(() => {
    if (liveOn) {
      const top = alerts ? attendeeAlerts(alerts, W)[0] : undefined
      return top ? liveNudge(top, rows) : null
    }
    if (pending) return null
    return mockAlerts[0] ? mockNudge(mockAlerts[0]) : null
  }, [liveOn, pending, alerts, rows, W])

  // Seen: a new live alert opens the nudge sheet once. Done: acted on, the Home card hides it.
  const seenKey = `ps_nudges_seen:${userId}`, doneKey = `ps_nudges_done:${userId}`
  const seen = useRef<Set<string> | null>(null)
  const [done, setDone] = useState(() => load(doneKey))

  useEffect(() => {
    if (!nudge?.live || !attendee) return
    seen.current ??= load(seenKey)
    if (seen.current.has(nudge.key)) return
    seen.current.add(nudge.key)
    save(seenKey, seen.current)
    setNudgeOpen(true)
  }, [nudge?.key, nudge?.live, attendee, seenKey, setNudgeOpen])

  const dismiss = useCallback((key: string) => {
    setDone((d) => {
      const n = new Set(d).add(key)
      // The mock stays dismissed for this visit only, like before.
      save(doneKey, new Set([...n].filter((k) => !k.startsWith('mock:'))))
      return n
    })
  }, [doneKey])
  const dismissed = useCallback((key: string) => done.has(key), [done])

  const value = useMemo<LiveFeed>(() => ({ live: liveOn, rows, nudge, dismissed, dismiss }), [liveOn, rows, nudge, dismissed, dismiss])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
