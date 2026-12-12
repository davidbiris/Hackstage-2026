// Festival Wrapped story player (spec section 6). Data-driven: renders the payload's cards in order by `type`.
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronLeft, Volume2, VolumeX } from 'lucide-react'
import { api } from '../api/client'
import { useQuery } from '../api/query'
import type { WrappedCard } from '../api/types'
import { StateBox } from '../components/ui'
import { fillCopy, mediaUrl } from '../lib/ro'
import { useApp, useGo } from '../state/AppContext'
import { CARDS } from './cards'

const MAX_VIDEO_S = 12
const FADE_MS = 300
const HOLD_MS = 220
const SOUND_KEY = 'wrapped_sound'

/** One controller for all card media: ramps volume so the old card fades out while the new one fades in. */
function useMediaController() {
  const current = useRef<HTMLVideoElement | null>(null)
  const ramps = useRef(new Map<HTMLVideoElement, number>())
  const fade = useCallback((el: HTMLVideoElement, to: number, done?: () => void) => {
    cancelAnimationFrame(ramps.current.get(el) ?? 0)
    const from = el.volume, t0 = performance.now()
    const step = (t: number) => {
      const k = Math.max(0, Math.min(1, (t - t0) / FADE_MS)) // rAF time can precede t0; volume must stay in [0, 1]
      el.volume = from + (to - from) * k
      if (k < 1) ramps.current.set(el, requestAnimationFrame(step))
      else { ramps.current.delete(el); done?.() }
    }
    ramps.current.set(el, requestAnimationFrame(step))
  }, [])
  /** Make `el` the sounding media (null = silence). Restarts it from the beginning. */
  const activate = useCallback((el: HTMLVideoElement | null, sound: boolean) => {
    const prev = current.current
    if (prev && prev !== el) fade(prev, 0, () => prev.pause())
    current.current = el
    if (!el) return
    el.currentTime = 0
    el.muted = !sound
    el.volume = 0
    el.play().catch(() => { el.muted = true; el.play().catch(() => {}) })
    fade(el, 1)
  }, [fade])
  const setSound = useCallback((on: boolean) => {
    const el = current.current
    if (!el) return
    if (on) { el.volume = 0; el.muted = false; fade(el, 1) } else fade(el, 0, () => { el.muted = true })
  }, [fade])
  /** Fade the sounding clip's audio out (it keeps playing): used just before a long clip is cut at 12 s. */
  const fadeOut = useCallback((el: HTMLVideoElement) => { if (current.current === el) fade(el, 0) }, [fade])
  return { activate, setSound, fadeOut, current }
}

export default function StoryPlayer() {
  const { userId } = useApp()
  const go = useGo()
  const q = useQuery(`wrapped:${userId}`, api.wrapped)
  const cards = useMemo(() => {
    const all = q.data ? fillCopy(q.data.cards) : []
    return all.filter((c) => CARDS[c.type] || void console.warn(`[wrapped] skipping unknown card type "${c.type}"`))
  }, [q.data])

  const close = useCallback(() => go('home'), [go])
  // One "opened" per visit to the player, once there is something to show (organizer stats).
  // The ref survives StrictMode's double effect run in dev.
  const sentOpen = useRef(false)
  useEffect(() => {
    if (!cards.length || sentOpen.current) return
    sentOpen.current = true
    api.wrappedEvent('opened').catch(() => { /* stats only */ })
  }, [cards.length])
  if (!q.data) {
    return (
      <div className="flex-1 flex flex-col" style={{ background: 'var(--page)', padding: '96px var(--page-x)' }}>
        <StateBox loading={q.loading} error={q.error} onRetry={q.refetch} loadingText="Îți pregătim Wrapped-ul…" />
        {q.error && <button onClick={close} className="mt-3 text-[15px]" style={{ color: 'var(--text-2)' }}>Înapoi</button>}
      </div>
    )
  }
  if (!cards.length) return <div className="flex-1 grid place-items-center" style={{ color: 'var(--text-2)' }}>Wrapped-ul tău nu e gata încă.</div>
  return <Player cards={cards} onClose={close} onHighlights={() => go('highlights')} />
}

const videoOf = (c: WrappedCard) => (c.type === 'moment' || c.type === 'cold_open' ? mediaUrl(c.props.video) : null)

function Player({ cards, onClose, onHighlights }: { cards: WrappedCard[]; onClose: () => void; onHighlights: () => void }) {
  const [i, setI] = useState(0)
  const [started, setStarted] = useState(false)
  const [held, setHeld] = useState(false)
  const [sound, setSoundState] = useState(() => localStorage.getItem(SOUND_KEY) !== '0')
  const [failed, setFailed] = useState<Record<number, boolean>>({})
  const videos = useRef<Record<number, HTMLVideoElement | null>>({})
  const fills = useRef<(HTMLDivElement | null)[]>([])
  const media = useMediaController()
  const { fadeOut } = media
  const card = cards[i]
  const last = cards.length - 1

  const next = useCallback(() => setI((x) => Math.min(x + 1, last)), [last])
  const prev = useCallback(() => setI((x) => Math.max(x - 1, 0)), [])

  // "Hai!" is the user gesture that unlocks audio: prime every clip inside it, then move on.
  const start = useCallback(() => {
    for (const v of Object.values(videos.current)) {
      if (!v) continue
      v.muted = false
      v.play().then(() => v.pause()).catch(() => {})
    }
    setStarted(true)
    setI((x) => Math.min(x + 1, last))
  }, [last])

  // Sound: the active card's clip fades in, the previous one fades out.
  useEffect(() => {
    const v = started && videoOf(card) && !failed[i] ? videos.current[i] ?? null : null
    media.activate(v, sound)
  }, [i, started]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { media.setSound(sound); localStorage.setItem(SOUND_KEY, sound ? '1' : '0') }, [sound]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => media.activate(null, false), []) // eslint-disable-line react-hooks/exhaustive-deps

  // Press and hold pauses the clip too.
  useEffect(() => {
    const v = media.current.current
    if (!v) return
    if (held) v.pause()
    else v.play().catch(() => {})
  }, [held, media])

  // Progress and auto-advance: timed cards by duration_ms, video cards by the clip (max 12 s).
  // Clips longer than 12 s (crowd-analysis clips run 15–60 s) are cut there, with the audio faded out first.
  useEffect(() => {
    let raf = 0, elapsed = 0, t = performance.now(), done = false, faded = false
    fills.current.forEach((f, k) => { if (f) f.style.width = k < i ? '100%' : '0%' })
    const tick = (now: number) => {
      const dt = Math.min(now - t, 100); t = now // clamp: a throttled background tab must not skip cards
      const v = videoOf(card) && !failed[i] ? videos.current[i] : null
      let p = 0
      if (v) {
        const len = Math.min(Number.isFinite(v.duration) && v.duration > 0 ? v.duration : MAX_VIDEO_S, MAX_VIDEO_S)
        p = v.currentTime / len
        const cut = !(Number.isFinite(v.duration) && v.duration > 0 && v.duration <= MAX_VIDEO_S)
        if (cut && started && !faded && v.currentTime >= MAX_VIDEO_S - FADE_MS / 1000) { faded = true; fadeOut(v) }
      } else if (card.duration_ms > 0 && started && !held && !document.hidden) {
        elapsed += dt
        p = elapsed / card.duration_ms
      }
      const f = fills.current[i]
      if (f) f.style.width = `${Math.min(1, p) * 100}%`
      if (p >= 1 && !done && started) { done = true; next() }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [i, card, started, held, failed, next, fadeOut])

  // Gestures: tap left/right half, press and hold to pause, swipe down to close.
  const press = useRef<{ x: number; y: number; timer: number; holding: boolean } | null>(null)
  const onDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, a, input, video[controls]')) return
    const p = { x: e.clientX, y: e.clientY, holding: false, timer: 0 }
    p.timer = window.setTimeout(() => { p.holding = true; setHeld(true) }, HOLD_MS)
    press.current = p
  }
  const onUp = (e: PointerEvent) => {
    const p = press.current
    press.current = null
    if (!p) return
    clearTimeout(p.timer)
    setHeld(false)
    const dx = e.clientX - p.x, dy = e.clientY - p.y
    if (dy > 90 && dy > Math.abs(dx)) { onClose(); return }
    if (p.holding || Math.abs(dx) > 30 || Math.abs(dy) > 30) return
    if (!started) { start(); return }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    if (e.clientX - r.left < r.width / 2) prev()
    else next()
  }
  const onCancel = () => { if (press.current) clearTimeout(press.current.timer); press.current = null; setHeld(false) }

  const Card = CARDS[card.type]
  return (
    <div className="relative flex-1 overflow-hidden select-none" style={{ background: 'var(--page)', touchAction: 'none' }}
      onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={onCancel} onContextMenu={(e) => e.preventDefault()}>
      {/* Clips: one element per video card, mounted up front so "Hai!" can unlock them; the current and next preload fully. */}
      {cards.map((c, k) => {
        const src = videoOf(c)
        if (!src) return null
        return (
          <video key={k} ref={(el) => { videos.current[k] = el }} src={src} playsInline
            preload={k === i || k === i + 1 ? 'auto' : 'metadata'}
            onEnded={() => { if (k === i) next() }}
            onTimeUpdate={(e) => { if (k === i && e.currentTarget.currentTime >= MAX_VIDEO_S) next() }}
            onError={() => setFailed((f) => ({ ...f, [k]: true }))}
            className="absolute inset-0 w-full h-full object-cover"
            style={{ opacity: k === i && !failed[k] ? 1 : 0, transition: `opacity ${FADE_MS}ms` }} />
        )
      })}

      <AnimatePresence initial={false}>
        <motion.div key={i} className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
          <Card card={card} hasVideo={!!videoOf(card) && !failed[i]} onStart={start} onHighlights={onHighlights} onClose={onClose} />
        </motion.div>
      </AnimatePresence>

      {/* Top bar: progress segments, back on the left, sound on the right, nothing in the middle. */}
      <div className="absolute inset-x-0 top-0 z-20" style={{ padding: '14px 14px 0', background: 'linear-gradient(to bottom, color-mix(in srgb, var(--page) 55%, transparent), transparent)' }}>
        <div className="flex gap-1">
          {cards.map((_, k) => (
            <div key={k} className="flex-1 overflow-hidden" style={{ height: 3, borderRadius: 3, background: 'color-mix(in srgb, var(--text) 28%, transparent)' }}>
              <div ref={(el) => { fills.current[k] = el }} style={{ height: '100%', width: k < i ? '100%' : '0%', background: 'var(--text)' }} />
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between mt-2">
          <button aria-label="Înapoi" onClick={onClose} className="grid place-items-center" style={{ width: 44, height: 44 }}><ChevronLeft size={28} /></button>
          <button aria-label={sound ? 'Oprește sunetul' : 'Pornește sunetul'} onClick={() => setSoundState((s) => !s)} className="grid place-items-center" style={{ width: 44, height: 44 }}>
            {sound ? <Volume2 size={24} /> : <VolumeX size={24} />}
          </button>
        </div>
      </div>
      {held && <div className="absolute inset-x-0 bottom-6 z-20 text-center sub" style={{ color: 'var(--text-sub)' }}>Pauză</div>}
    </div>
  )
}
