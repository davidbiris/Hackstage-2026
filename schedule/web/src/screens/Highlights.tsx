// Highlights feed (spec section 8): the organizer's approved clips, full screen, one per swipe.
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, Volume2, VolumeX } from 'lucide-react'
import { api } from '../api/client'
import { useQuery } from '../api/query'
import type { HighlightItem } from '../api/types'
import { Pill, StateBox } from '../components/ui'
import { fillCopy, mediaUrl } from '../lib/ro'
import { useApp, useEmbed, useGo, useWorld } from '../state/AppContext'

export default function Highlights() {
  const { userId } = useApp()
  const q = useQuery(`highlights:${userId}`, api.highlights)
  const go = useGo()
  const embed = useEmbed()
  const [sound, setSound] = useState(false)
  const items = q.data ?? []
  return (
    <div className="relative flex-1 min-h-0" style={{ background: 'var(--page)' }}>
      <div className="h-full overflow-y-auto" style={{ scrollSnapType: 'y mandatory', scrollbarWidth: 'none' }}>
        {items.map((it) => <Item key={it.id} item={it} sound={sound} onToggle={() => setSound((s) => !s)} />)}
        {q.data && items.length === 0 && (
          <div className="h-full flex flex-col justify-center px-8">
            <div className="font-head text-[24px]">Încă nu sunt highlights</div>
            <p className="mt-2 text-[15px]" style={{ color: 'var(--text-2)' }}>Clipurile apar aici după ce le aprobă organizatorul.</p>
          </div>
        )}
        {!q.data && <div className="pt-28 px-5"><StateBox loading={q.loading} error={q.error} onRetry={q.refetch} /></div>}
      </div>
      <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between pointer-events-none" style={{ padding: `${embed ? 8 : 14}px 10px` }}>
        {!embed ? <button aria-label="Înapoi" onClick={() => go('home')} className="pointer-events-auto grid place-items-center" style={{ width: 44, height: 44 }}><ChevronLeft size={28} /></button> : <span />}
        {items.length > 0 && (
          <button aria-label={sound ? 'Oprește sunetul' : 'Pornește sunetul'} onClick={() => setSound((s) => !s)} className="pointer-events-auto grid place-items-center" style={{ width: 44, height: 44 }}>
            {sound ? <Volume2 size={24} /> : <VolumeX size={24} />}
          </button>
        )}
      </div>
    </div>
  )
}

function Item({ item, sound, onToggle }: { item: HighlightItem; sound: boolean; onToggle: () => void }) {
  const W = useWorld()
  const ref = useRef<HTMLVideoElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.intersectionRatio > 0.6), { threshold: [0, 0.6, 1] })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.muted = !sound
    if (visible) el.play().catch(() => { el.muted = true; el.play().catch(() => {}) })
    else el.pause()
  }, [visible, sound])

  const artists = item.artists ?? [...new Set((item.moments ?? []).map((m) => m.artist ?? W.artistById(m.artist_id).name))]
  const caption = fillCopy(item.caption ?? item.captions?.instagram_ro ?? '')
  return (
    <div className="relative h-full" style={{ scrollSnapAlign: 'start', scrollSnapStop: 'always' }} onClick={onToggle}>
      <video ref={ref} src={mediaUrl(item.video ?? item.video_path) ?? undefined} poster={mediaUrl(item.thumbnail_path) ?? undefined} loop playsInline muted preload="metadata"
        className="absolute inset-0 w-full h-full object-cover" />
      <div className="absolute inset-x-0 bottom-0 px-5 pb-8 pt-24" style={{ background: 'linear-gradient(to bottom, transparent, var(--page))' }}>
        <div className="flex flex-wrap gap-2 mb-3 empty:hidden">
          {item.been_here && <Pill tone="accent">Ai fost aici</Pill>}
          {item.test_only && <Pill tone="amber">Clip de test</Pill>}
        </div>
        {artists.length > 0 && <div className="font-head text-[24px] leading-tight">{artists.join(', ')}</div>}
        <p className="m-0 mt-2 text-[15px] leading-snug" style={{ color: 'var(--text-sub)' }}>{caption}</p>
        <div className="mt-2 text-[13px]" style={{ color: 'var(--text-2)' }}>Noaptea {item.night}</div>
      </div>
    </div>
  )
}
