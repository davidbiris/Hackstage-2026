import { useEffect, useRef } from 'react'

const TYPES = ['friend_request', 'friend_request_updated', 'friend_removed', 'group_updated', 'group_deleted', 'favorites_updated', 'lineup_changed', 'wrapped_updated', 'content_updated', 'demo_updated']
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type EventData = any

/** SSE with auto-reconnect. onReconnect fires after a dropped connection comes back (events may have been missed). */
export function useEvents(userId: string | null, onEvent: (type: string, data: EventData) => void, onReconnect: () => void) {
  const h = useRef(onEvent); h.current = onEvent
  const r = useRef(onReconnect); r.current = onReconnect
  useEffect(() => {
    if (!userId) return
    let es: EventSource | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let dropped = false
    let delay = 1000
    let stopped = false
    const open = () => {
      if (stopped) return
      const src = new EventSource(`/api/events?user=${encodeURIComponent(userId)}`)
      es = src
      src.onopen = () => { delay = 1000; if (dropped) { dropped = false; r.current() } }
      src.onerror = () => {
        dropped = true
        if (src.readyState === EventSource.CLOSED) { src.close(); timer = setTimeout(open, delay); delay = Math.min(delay * 2, 15000) }
      }
      for (const t of TYPES) {
        src.addEventListener(t, (ev) => {
          let d: EventData = {}
          try { d = JSON.parse((ev as MessageEvent).data) } catch { /* empty payload */ }
          h.current(t, d)
        })
      }
    }
    open()
    return () => { stopped = true; clearTimeout(timer); es?.close() }
  }, [userId])
}
