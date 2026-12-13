// Creators, "Momente și drafturi", second level: one set with its figures and moments, then its clips to review.
import { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, Share2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api, errMsg } from '../../api/client'
import { invalidate } from '../../api/query'
import type { CaptionKey, Captions, ContentItem, ContentStatus } from '../../api/types'
import { Pill } from '../../components/ui'
import { count, fillCopy, fmtNum, mediaUrl } from '../../lib/ro'
import { hhmm } from '../../lib/time'
import { useApp, useWorld } from '../../state/AppContext'
import PostPreview, { type PreviewKind } from './PostPreview'
import { REELS, RING, setFigures, type SetGroup } from './SetCards'

/** `where` completes the preview title ("Așa va arăta pe TikTok"); `kind` picks its layout. */
const CHANNELS: { key: CaptionKey; label: string; where: string; kind: PreviewKind }[] = [
  { key: 'tiktok_ro', label: 'TikTok RO', where: 'pe TikTok', kind: 'feed' },
  { key: 'instagram_ro', label: 'Instagram RO', where: 'pe Instagram', kind: 'feed' },
  { key: 'instagram_en', label: 'Instagram EN', where: 'pe Instagram, în engleză', kind: 'feed' },
  { key: 'story_ro', label: 'Story RO', where: 'în Story', kind: 'story' },
]
const STATUS: Record<string, { label: string; tone: 'amber' | 'green' | 'red' }> = {
  draft: { label: 'Draft', tone: 'amber' }, approved: { label: 'În Wrapped', tone: 'green' }, published: { label: 'Publicat', tone: 'green' },
}
const COUNT_SOURCE: Record<string, string> = { measured: 'măsurat', official: 'oficial' }
const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-card)' }

/** How many drafts still wait to be added to the Wrapped, as a sentence. */
export const waitingText = (n: number) => (n === 0 ? 'Niciun draft de adăugat în Wrapped' : `${count(n, 'draft', 'drafturi')} de adăugat în Wrapped`)

export function SetView({ set, night, testClips, backHref }: { set: SetGroup; night: number; testClips: boolean; backHref: string }) {
  const back = useRef<HTMLAnchorElement>(null)
  // The card that opened this view is gone: keyboard focus continues from the way back, which also brings the top into view.
  useEffect(() => { back.current?.focus() }, [set.id])
  const reels = set.id === REELS
  return (
    <div>
      <Link ref={back} to={{ search: backHref }} className={`inline-flex items-center gap-2 h-11 pr-3 text-[15px] font-semibold ${RING}`} style={{ color: 'var(--text-sub)', borderRadius: 10 }}>
        <ArrowLeft size={18} strokeWidth={1.9} aria-hidden />Toate seturile
      </Link>

      <section className="mt-2 mb-8 p-5 grid gap-x-10 gap-y-6 min-[860px]:grid-cols-[1fr_minmax(300px,420px)]" style={card}>
        <div className="min-w-0">
          <h2 className="font-head m-0 text-[22px] leading-tight" style={{ overflowWrap: 'anywhere' }}>{set.title}</h2>
          {set.stage && <div className="mt-1 text-[15px]" style={{ color: 'var(--text-2)' }}>{set.stage}</div>}
          {set.start && <div className="text-[15px] tabular-nums" style={{ color: 'var(--text-2)' }}>{set.start}–{set.end}</div>}
          <dl className="m-0 mt-5 flex flex-wrap gap-x-8 gap-y-3">
            {setFigures(set).map(([label, value]) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="text-[13px]" style={{ color: 'var(--text-2)' }}>{label}</dt>
                <dd className="m-0 text-[20px] font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="min-w-0">
          <h3 className="m-0 mb-1 text-[14px] font-semibold">Momentele setului</h3>
          {set.moments.length === 0 ? <p className="m-0 text-[14px]" style={{ color: 'var(--text-2)' }}>Niciun moment detectat.</p> : set.moments.map(({ m, live, artist }, i) => (
            <div key={m.id} className="flex items-center gap-3 py-2" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
              <span className="tabular-nums text-[14px]" style={{ color: 'var(--text-2)', width: 44 }}>{hhmm(m.ts)}</span>
              {reels
                ? <span className="flex-1 min-w-0 truncate text-[13px]">{artist}</span>
                : <span className="flex-1 min-w-0 truncate text-[13px]" style={{ color: live ? 'var(--accent-text)' : 'var(--text-2)' }}>{live ? 'în Wrapped' : 'draft'}</span>}
              {m.count === null ? <span className="text-[12px]" style={{ color: 'var(--text-2)' }}>fără cifră</span> : (
                <>
                  {m.count_source && <span className="text-[12px]" style={{ color: 'var(--text-2)' }}>{COUNT_SOURCE[m.count_source]}</span>}
                  <span className="tabular-nums text-[14px] font-semibold text-right" style={{ minWidth: 52 }}>{fmtNum(m.count)}</span>
                </>
              )}
            </div>
          ))}
          <p className="m-0 mt-2 text-[13px] leading-snug" style={{ color: 'var(--text-2)' }}>
            Totalul fiecărui moment se ia de la ora lui și ajunge la fel în Highlights și în Wrapped.
          </p>
        </div>
      </section>

      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-4">
        <h2 className="font-head text-[18px] m-0">{reels ? 'Reel-uri' : 'Clipurile setului'}</h2>
        <span className="text-[14px]" style={{ color: 'var(--text-2)' }}>{waitingText(set.drafts)}</span>
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(520px, 100%), 1fr))' }}>
        {set.items.map((c) => <Draft key={`${c.id}:${c.status}:${JSON.stringify(c.captions)}`} item={c} night={night} testClips={testClips} />)}
      </div>
    </div>
  )
}

const small = `h-11 px-4 text-[14px] font-semibold active:opacity-80 disabled:opacity-40 ${RING}`

function Draft({ item, night, testClips }: { item: ContentItem; night: number; testClips: boolean }) {
  const { toast } = useApp()
  const W = useWorld()
  const uid = useId()
  const [captions, setCaptions] = useState<Captions>(() => fillCopy(item.captions))
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<{ key: CaptionKey; opener: HTMLElement } | null>(null)
  const dirty = CHANNELS.some(({ key }) => captions[key] !== fillCopy(item.captions)[key])
  const st = STATUS[item.status] ?? STATUS.draft
  const src = mediaUrl(item.video_path)
  const reel = item.kind === 'reel'
  const moments = item.moments ?? []
  // A clip is one moment of the set already named above, so its title is its time; a reel names its artists.
  const title = reel ? `Reel noaptea ${item.night}` : moments.length ? `Clip de la ${moments.map((m) => hhmm(m.ts)).join(', ')}` : 'Clip'
  const sub = reel ? [...new Set(moments.map((m) => m.artist ?? W.artistById(m.artist_id).name))].join(', ') : ''
  // A clip without cleared rights can go into the Wrapped only while "Clipuri de test în aplicație" is on (Setări și demo).
  const locked = !!item.rights_blocked && !testClips
  const shown = preview && CHANNELS.find((c) => c.key === preview.key)
  // Approved and published both put the clip in the Wrapped.
  const inWrapped = item.status === 'approved' || item.status === 'published'
  // While a clip without cleared rights is locked out of the app, its button only previews the post.
  const shareWord = locked ? 'Previzualizează' : 'Distribuie'

  const patch = async (p: { captions?: Captions; status?: ContentStatus }, done: string) => {
    setBusy(true)
    try { await api.patchContent(item.id, p); toast(done); invalidate(`creators:${night}`) } catch (e) { toast(errMsg(e), 'error') }
    setBusy(false)
  }

  return (
    <article className="flex flex-col gap-3 p-4" style={card}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-head m-0 text-[16px] leading-tight tabular-nums">{title}</h3>
          {sub && <div className="text-[13px] mt-0.5 truncate" style={{ color: 'var(--text-2)' }}>{sub}</div>}
          {item.rights_blocked && <div className="text-[13px] mt-0.5" style={{ color: 'var(--text-2)' }}>{testClips ? 'Clip de test, doar în aplicație' : 'Drepturi blocate, doar pentru test'}</div>}
        </div>
        <Pill tone={st.tone} className="!text-[12px] !py-0.5 shrink-0">{st.label}</Pill>
      </div>
      <div className="flex flex-wrap gap-4">
        <div className="shrink-0" style={{ width: 220 }}>
          {src
            ? <video src={src} poster={mediaUrl(item.thumbnail_path) ?? undefined} controls playsInline preload="metadata" className="block w-full" style={{ aspectRatio: '9 / 16', objectFit: 'cover', borderRadius: 12, background: 'var(--page)' }} />
            : <div className="grid place-items-center text-[13px] text-center p-3" style={{ aspectRatio: '9 / 16', borderRadius: 12, background: 'var(--surface-2)', color: 'var(--text-2)' }}>Fără clip încă</div>}
        </div>
        {/* Two fields per row once the card is wide enough for them (one clip per row). */}
        <div className="@container flex-1" style={{ minWidth: 240 }}>
          <div className="grid gap-x-4 gap-y-3 @[500px]:grid-cols-2">
            {CHANNELS.map(({ key, label }) => (
              <div key={key}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label htmlFor={`${uid}${key}`} className="text-[13px] font-semibold" style={{ color: 'var(--text-2)' }}>{label}</label>
                  <button type="button" aria-label={`${shareWord}, ${label}`} onClick={(e) => setPreview({ key, opener: e.currentTarget })}
                    className={`inline-flex items-center gap-2 h-11 px-3 text-[14px] font-semibold active:opacity-80 ${RING}`} style={{ color: 'var(--text-sub)', borderRadius: 10 }}>
                    <Share2 size={16} strokeWidth={1.9} aria-hidden />{shareWord}
                  </button>
                </div>
                <textarea id={`${uid}${key}`} value={captions[key] ?? ''} rows={3} onChange={(e) => setCaptions((c) => ({ ...c, [key]: e.target.value }))}
                  className={`block w-full min-h-[76px] px-3 py-2 text-[14px] leading-snug resize-y [field-sizing:content] ${RING}`}
                  style={{ background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 10 }} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-auto flex flex-col gap-3">
        {locked && <div className="text-[13px]" style={{ color: 'var(--text-2)' }}>Nu poate fi adăugat în Wrapped: drepturile nu sunt confirmate. Pentru demo, pornește „Clipuri de test în aplicație” din Setări și demo.</div>}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || inWrapped || locked} title={locked ? 'Clipul nu are drepturi confirmate. Pornește „Clipuri de test în aplicație” din Setări și demo.' : undefined}
            onClick={() => patch({ status: 'approved', ...(dirty ? { captions } : {}) }, item.rights_blocked ? 'Adăugat în Wrapped ca test. Apare doar în aplicație.' : 'Adăugat în Wrapped. Apare și în Highlights.')} className={small}
            style={{ background: 'var(--accent)', color: 'var(--on-accent)', borderRadius: 10 }}>Adaugă în Wrapped</button>
          <button type="button" disabled={busy || !inWrapped} onClick={() => patch({ status: 'draft' }, 'Scos din Wrapped. Este din nou draft.')} className={small}
            style={{ border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 10 }}>Scoate din Wrapped</button>
          <button type="button" disabled={busy || !dirty} onClick={() => patch({ captions }, 'Textele au fost salvate.')} className={`${small} ml-auto`}
            style={{ color: 'var(--accent-text)', borderRadius: 10 }}>Salvează textele</button>
        </div>
      </div>
      {shown && preview && <PostPreview where={shown.where} kind={shown.kind} text={captions[shown.key] ?? ''} item={item} opener={preview.opener} onClose={() => setPreview(null)} />}
    </article>
  )
}
