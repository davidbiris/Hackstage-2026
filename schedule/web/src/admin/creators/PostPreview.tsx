// Creators: how a caption will look as a finished post on one channel. A look only: nothing here posts,
// uploads, downloads or opens the system share sheet. The layouts are generic (no platform marks or figures).
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { Bookmark, Heart, MessageCircle, Pause, Play, Send, Volume2, VolumeX, X } from 'lucide-react'
import type { ContentItem } from '../../api/types'
import { mediaUrl } from '../../lib/ro'
import { useApp } from '../../state/AppContext'
import { FESTIVAL } from '../../theme'
import { Notice } from '../overview/common'
import { RING } from './SetCards'

export type PreviewKind = 'feed' | 'story'
interface Props {
  /** "pe TikTok", "în Story": completes the title. */
  where: string
  kind: PreviewKind
  /** The field's text as it is now, saved or not. */
  text: string
  item: ContentItem
  /** The button that opened the preview: focus goes back to it on close. */
  opener: HTMLElement | null
  onClose: () => void
}

const iconBtn: CSSProperties = { width: 44, height: 44, borderRadius: 12, border: '1px solid var(--border)', color: 'var(--text)' }
// Text over the clip always sits on the page colour, so it stays readable on any frame of the video.
const scrim = (to: 'top' | 'bottom') => `linear-gradient(to ${to}, color-mix(in srgb, var(--page) 92%, transparent), color-mix(in srgb, var(--page) 62%, transparent) 55%, transparent)`

export default function PostPreview({ where, kind, text, item, opener, onClose }: Props) {
  const { toast } = useApp()
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const [copied, setCopied] = useState(false)
  const close = useRef(onClose)
  close.current = onClose
  // A text selection dragged out of the panel must not count as a click on the backdrop.
  const downOnBackdrop = useRef(false)
  const copiedTimer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(copiedTimer.current), [])

  useEffect(() => {
    closeBtn.current?.focus()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { close.current(); return }
      if (e.key !== 'Tab') return
      // Keep Tab inside the dialog while it is open.
      const f = [...(panel.current?.querySelectorAll<HTMLElement>('button:not([disabled]), textarea') ?? [])]
      if (!f.length) return
      const first = f[0], last = f[f.length - 1], at = document.activeElement
      // Focus on a non-focusable part of the panel (after a click on the title or the frame) also wraps.
      const outside = !panel.current?.contains(at) || !f.includes(at as HTMLElement)
      if (outside || (e.shiftKey ? at === first : at === last)) { e.preventDefault(); (e.shiftKey ? last : first).focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; opener?.focus() }
  }, [opener])

  const copy = async () => {
    let ok = false
    try { await navigator.clipboard.writeText(text); ok = true } catch {
      // Clipboard API refused (no focus or not a secure context): copy from the selected textarea instead.
      area.current?.select()
      try { ok = document.execCommand('copy') } catch { ok = false }
    }
    if (ok) { setCopied(true); window.clearTimeout(copiedTimer.current); copiedTimer.current = window.setTimeout(() => setCopied(false), 2000); toast('Textul a fost copiat.') }
    else toast('Nu am putut copia. Textul e selectat: copiază-l cu Ctrl+C.', 'error')
  }

  // In a portal on the body: the dashboard scrolls inside <main>, which then is not an ancestor and stays still.
  return createPortal(
    <div className="fixed inset-0 z-40 grid place-items-center p-4 motion-safe:animate-[fade_.2s]"
      style={{ background: 'color-mix(in srgb, var(--page) 82%, transparent)', overscrollBehavior: 'contain' }}
      onMouseDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget }}
      onClick={(e) => { if (downOnBackdrop.current && e.target === e.currentTarget) onClose() }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full overflow-y-auto p-5"
        style={{ maxWidth: 720, maxHeight: 'calc(100dvh - 32px)', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-card)', color: 'var(--text)' }}>
        <div className="flex items-start gap-3 mb-4">
          <div className="flex-1 min-w-0">
            <h2 id={titleId} className="m-0 text-[20px] font-semibold leading-tight">Așa va arăta {where}</h2>
            <p className="m-0 mt-1 text-[14px]" style={{ color: 'var(--text-2)' }}>Doar previzualizare. De aici nu se publică nimic.</p>
          </div>
          <button ref={closeBtn} type="button" aria-label="Închide previzualizarea" onClick={onClose} className={`grid place-items-center shrink-0 ${RING}`} style={iconBtn}>
            <X size={20} strokeWidth={1.9} aria-hidden />
          </button>
        </div>
        <div className="flex flex-wrap justify-center gap-6">
          <Frame kind={kind} text={text} item={item} />
          <div className="flex-1 flex flex-col gap-3" style={{ minWidth: 240 }}>
            {item.rights_blocked && <Notice>Clip de test: nu poate fi publicat online.</Notice>}
            <textarea ref={area} readOnly value={text} rows={5} aria-label="Textul postării" placeholder="Câmpul nu are text."
              className={`w-full min-h-[96px] max-h-[260px] px-3 py-2 text-[15px] leading-snug resize-none [field-sizing:content] ${RING}`}
              style={{ background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 10 }} />
            <button type="button" disabled={!text} onClick={() => void copy()} className={`self-start h-11 px-4 text-[14px] font-semibold disabled:opacity-40 ${RING}`}
              style={{ border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 10 }}>{copied ? 'Copiat' : 'Copiază textul'}</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** The 9:16 phone screen: the clip (or the "no clip yet" surface) with the caption laid out as on a vertical video post or a story. */
function Frame({ kind, text, item }: { kind: PreviewKind; text: string; item: ContentItem }) {
  const src = mediaUrl(item.video_path)
  const video = useRef<HTMLVideoElement>(null)
  const [muted, setMuted] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    // prefers-reduced-motion: the clip waits for the play button.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    video.current?.play().catch(() => {})
  }, [])
  const toggle = () => { const el = video.current; if (el) { if (el.paused) el.play().catch(() => {}); else el.pause() } }

  return (
    <div className="shrink-0 flex flex-col items-center gap-3">
      <div style={{ padding: 6, borderRadius: 30, background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
        <div className="relative overflow-hidden" style={{ height: 'max(280px, min(500px, calc(100dvh - 230px)))', aspectRatio: '9 / 16', borderRadius: 24, background: 'var(--page)', color: 'var(--text)' }}>
          {src
            ? <video ref={video} src={src} poster={mediaUrl(item.thumbnail_path) ?? undefined} muted={muted} loop playsInline preload="metadata"
                onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
                onTimeUpdate={(e) => setProgress(e.currentTarget.duration ? e.currentTarget.currentTime / e.currentTarget.duration : 0)}
                className="absolute inset-0 w-full h-full" style={{ objectFit: 'cover' }} />
            : <div className="absolute inset-0 grid place-items-center p-3 text-[13px] text-center" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>Fără clip încă</div>}
          {kind === 'story' ? (
            <>
              <div className="absolute inset-x-0 top-0 px-3 pt-3 pb-12" style={{ background: scrim('bottom') }}>
                {/* The bar follows the clip's own playback position. */}
                <div aria-hidden className="overflow-hidden" style={{ height: 3, borderRadius: 2, background: 'color-mix(in srgb, var(--text) 35%, transparent)' }}>
                  <div className="h-full" style={{ width: `${progress * 100}%`, background: 'var(--text)' }} />
                </div>
                <div className="mt-2.5 text-[14px] font-semibold truncate">{FESTIVAL.name}</div>
              </div>
              {text && (
                <div className="absolute inset-x-4 flex justify-center" style={{ top: '56%' }}>
                  <p className="m-0 px-3 py-2 text-[15px] font-semibold leading-snug text-center overflow-hidden"
                    style={{ background: 'color-mix(in srgb, var(--page) 78%, transparent)', borderRadius: 10, whiteSpace: 'pre-line', overflowWrap: 'anywhere', display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 6 }}>{text}</p>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="absolute inset-x-0 bottom-0 flex flex-col justify-end pl-4 pr-14 pb-4" style={{ minHeight: '60%', background: scrim('top') }}>
                <div className="text-[14px] font-semibold truncate">{FESTIVAL.name}</div>
                {text && <p className="m-0 mt-1 text-[13px] leading-snug overflow-hidden"
                  style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere', display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 6 }}>{text}</p>}
              </div>
              {/* Generic post actions, shown for the layout only: no figures, not clickable. */}
              <div aria-hidden className="absolute right-3 bottom-4 flex flex-col gap-5" style={{ filter: 'drop-shadow(0 1px 2px var(--shadow))' }}>
                <Heart size={24} strokeWidth={1.9} /><MessageCircle size={24} strokeWidth={1.9} /><Send size={24} strokeWidth={1.9} /><Bookmark size={24} strokeWidth={1.9} />
              </div>
            </>
          )}
        </div>
      </div>
      {src && (
        <div className="flex gap-2">
          <button type="button" onClick={toggle} aria-label={playing ? 'Oprește clipul' : 'Redă clipul'} className={`grid place-items-center ${RING}`} style={iconBtn}>
            {playing ? <Pause size={20} strokeWidth={1.9} aria-hidden /> : <Play size={20} strokeWidth={1.9} aria-hidden />}
          </button>
          <button type="button" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Pornește sunetul' : 'Oprește sunetul'} className={`grid place-items-center ${RING}`} style={iconBtn}>
            {muted ? <VolumeX size={20} strokeWidth={1.9} aria-hidden /> : <Volume2 size={20} strokeWidth={1.9} aria-hidden />}
          </button>
        </div>
      )}
    </div>
  )
}
