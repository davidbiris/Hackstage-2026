// Creators tab (spec section 10): organizer screen for one night's moments and content drafts. Full width, not in the phone frame.
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import CreatorSources from '../admin/creators/CreatorSources'
import Recap from '../admin/creators/Recap'
import { api, errMsg } from '../api/client'
import { invalidate, useQuery } from '../api/query'
import type { CaptionKey, Captions, ContentItem, ContentStatus, Moment } from '../api/types'
import { Choice, Pill, StateBox, Toasts } from '../components/ui'
import { count, fillCopy, fmtNum, mediaUrl } from '../lib/ro'
import { byTime, hhmm } from '../lib/time'
import { useApp, useEmbed, useWorld } from '../state/AppContext'
import { FESTIVAL } from '../theme'

const CHANNELS: { key: CaptionKey; label: string }[] = [
  { key: 'tiktok_ro', label: 'TikTok RO' }, { key: 'instagram_ro', label: 'Instagram RO' },
  { key: 'instagram_en', label: 'Instagram EN' }, { key: 'story_ro', label: 'Story RO' },
]
const STATUS: Record<string, { label: string; tone: 'amber' | 'green' | 'red' }> = {
  draft: { label: 'Draft', tone: 'amber' }, approved: { label: 'Aprobat', tone: 'green' }, rejected: { label: 'Respins', tone: 'red' },
}

/** Sections of the dashboard tab (/admin/creators?s=…); the standalone /ops/creators shows only the first. */
const SECTIONS = [
  { id: 'momente', label: 'Momente și drafturi' },
  { id: 'surse', label: 'Surse video' },
  { id: 'cifre', label: 'În cifre' },
] as const
type Section = (typeof SECTIONS)[number]['id']

/** inLayout: rendered as a tab of the organizer dashboard (/admin/creators), which owns the page chrome, scrolling and toasts. */
export default function Creators({ inLayout = false }: { inLayout?: boolean }) {
  const { toasts } = useApp()
  const [params, setParams] = useSearchParams()
  const asked = params.get('s')
  const section: Section = inLayout && SECTIONS.some((x) => x.id === asked) ? (asked as Section) : 'momente'
  const embed = useEmbed()
  const [night, setNight] = useState(FESTIVAL.demoNight)
  const q = useQuery(`creators:${night}`, () => api.creatorsContent(night))
  const items = q.data ?? []
  // Organizer demo switch (Setări și demo): clips without cleared rights can be approved for the app only.
  const testClips = useQuery('demo', api.demo).data?.test_clips === true
  const waiting = items.filter((c) => c.status === 'draft').length
  const nights = FESTIVAL.nightIds

  return (
    <div className={`relative w-full ${inLayout ? '' : 'h-full overflow-y-auto'}`} style={{ background: 'var(--page)' }}>
      {!inLayout && <div className="fixed inset-x-0 top-0 z-50 mx-auto" style={{ maxWidth: 480 }}><div className="relative"><Toasts toasts={toasts} /></div></div>}
      <div className="mx-auto" style={{ maxWidth: 1240, padding: inLayout ? 0 : embed ? '16px 20px 40px' : '40px 32px 64px' }}>
        <div className={`flex flex-wrap items-end justify-between gap-4 ${inLayout ? 'mb-5' : 'mb-8'}`}>
          <div>
            {!inLayout && <div className="sub mb-2">Organizator</div>}
            <h1 className="font-head m-0" style={{ fontSize: inLayout ? 28 : 36, fontWeight: 900 }}>Creators</h1>
          </div>
          {section === 'momente' && nights.length > 1 && <Choice options={nights.map((n) => ({ id: String(n), label: `Noaptea ${n}` }))} value={String(night)} onChange={(v) => setNight(Number(v))} />}
        </div>

        {inLayout && (
          <div role="tablist" aria-label="Secțiuni Creators" className="flex gap-1 mb-6 pb-3" style={{ borderBottom: '1px solid var(--border)' }}>
            {SECTIONS.map((x) => {
              const on = x.id === section
              return (
                <button key={x.id} role="tab" aria-selected={on} onClick={() => setParams(x.id === 'momente' ? {} : { s: x.id }, { replace: true })}
                  className="h-9 px-3 text-[14px] font-semibold whitespace-nowrap"
                  style={{ borderRadius: 10, background: on ? 'var(--surface-2)' : 'transparent', color: on ? 'var(--text)' : 'var(--text-2)' }}>
                  {x.label}
                  {x.id === 'momente' && waiting > 0 && <span className="ml-2 tabular-nums" style={{ color: 'var(--text-2)' }}>{waiting}</span>}
                </button>
              )
            })}
          </div>
        )}

        {section === 'surse' ? <CreatorSources /> : section === 'cifre' ? <Recap /> : !q.data ? <StateBox loading={q.loading} error={q.error} onRetry={q.refetch} /> : (
          <div className="grid gap-8 lg:grid-cols-[300px_1fr]">
            <section>
              <h2 className="font-head text-[18px] m-0 mb-4">Artiști și momente</h2>
              <MomentsByArtist items={items} />
            </section>
            <section className="min-w-0">
              <div className="flex items-baseline justify-between mb-4">
                <h2 className="font-head text-[18px] m-0">Drafturi</h2>
                <span className="text-[14px]" style={{ color: 'var(--text-2)' }}>{waiting === 0 ? 'Nimic de aprobat' : `${count(waiting, 'draft așteaptă', 'drafturi așteaptă')} aprobarea`}</span>
              </div>
              {items.length === 0 && <p className="text-[15px]" style={{ color: 'var(--text-2)' }}>Niciun conținut pentru noaptea asta.</p>}
              <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(440px, 100%), 1fr))' }}>
                {items.map((c) => <Draft key={`${c.id}:${c.status}:${JSON.stringify(c.captions)}`} item={c} night={night} testClips={testClips} />)}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  )
}

const COUNT_SOURCE: Record<string, string> = { measured: 'măsurat', official: 'oficial' }

/** Artists of the night with the moments that go into video: time, crowd total at that moment, where the
 *  number comes from, and whether the clip is in the app. The same totals are shown in Highlights and the Wrapped.
 *  A moment without a total (count: null) shows no number. */
function MomentsByArtist({ items }: { items: ContentItem[] }) {
  const W = useWorld()
  // A moment is "in the app" once a clip of it is approved.
  const all = new Map<string, { m: Moment; live: boolean }>()
  for (const c of items) for (const m of c.moments ?? []) {
    const live = c.kind === 'clip' && c.status === 'approved'
    all.set(m.id, { m, live: live || (all.get(m.id)?.live ?? false) })
  }
  const artists = new Map<string, { m: Moment; live: boolean }[]>()
  for (const x of [...all.values()].sort((a, b) => byTime(a.m.ts, b.m.ts))) artists.set(x.m.artist_id, [...(artists.get(x.m.artist_id) ?? []), x])
  if (!artists.size) return <p className="text-[15px]" style={{ color: 'var(--text-2)' }}>Niciun moment detectat.</p>
  return (
    <div className="flex flex-col gap-5">
      {[...artists.values()].map((rows) => {
        const first = rows[0].m
        const counts = rows.map((x) => x.m.count).filter((n): n is number => n !== null)
        return (
          <div key={first.artist_id}>
            <div className="flex items-baseline justify-between gap-2 mb-2">
              <div className="min-w-0">
                <div className="font-semibold truncate">{first.artist ?? W.artistById(first.artist_id).name}</div>
                <div className="text-[13px] truncate" style={{ color: 'var(--text-2)' }}>{first.stage_name ?? W.poiById(first.poi_id).name}</div>
              </div>
              {counts.length > 0 && <span className="shrink-0 text-[13px] tabular-nums" style={{ color: 'var(--text-2)' }}>vârf {fmtNum(Math.max(...counts))}</span>}
            </div>
            <div style={{ border: '1px solid var(--border)', borderRadius: 14, background: 'var(--surface)' }}>
              {rows.map(({ m, live }, i) => (
                <div key={m.id} className="flex items-center gap-3 px-4 py-2.5" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
                  <span className="tabular-nums text-[14px]" style={{ color: 'var(--text-2)', width: 44 }}>{hhmm(m.ts)}</span>
                  <span className="flex-1 min-w-0 truncate text-[13px]" style={{ color: live ? 'var(--accent-text)' : 'var(--text-2)' }}>{live ? 'în aplicație' : 'draft'}</span>
                  {m.count === null ? <span className="text-[12px]" style={{ color: 'var(--text-2)' }}>fără cifră</span> : (
                    <>
                      {m.count_source && <span className="text-[12px]" style={{ color: 'var(--text-2)' }}>{COUNT_SOURCE[m.count_source]}</span>}
                      <span className="tabular-nums text-[14px] font-semibold text-right" style={{ minWidth: 52 }}>{fmtNum(m.count)}</span>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )
      })}
      <p className="m-0 text-[13px] leading-snug" style={{ color: 'var(--text-2)' }}>
        Totalul fiecărui moment se ia de la ora lui și ajunge la fel în Highlights și în Wrapped.
      </p>
    </div>
  )
}

const small = 'h-10 px-4 text-[14px] font-semibold active:opacity-80 disabled:opacity-40'

function Draft({ item, night, testClips }: { item: ContentItem; night: number; testClips: boolean }) {
  const { toast } = useApp()
  const W = useWorld()
  const [captions, setCaptions] = useState<Captions>(() => fillCopy(item.captions))
  const [busy, setBusy] = useState(false)
  const dirty = CHANNELS.some(({ key }) => captions[key] !== fillCopy(item.captions)[key])
  const st = STATUS[item.status] ?? STATUS.draft
  const src = mediaUrl(item.video_path)
  const artists = [...new Set((item.moments ?? []).map((m) => m.artist ?? W.artistById(m.artist_id).name))]
  // A clip without cleared rights can be approved only while "Clipuri de test în aplicație" is on (Setări și demo).
  const locked = !!item.rights_blocked && !testClips

  const patch = async (p: { captions?: Captions; status?: ContentStatus }, done: string) => {
    setBusy(true)
    try { await api.patchContent(item.id, p); toast(done); invalidate(`creators:${night}`) } catch (e) { toast(errMsg(e), 'error') }
    setBusy(false)
  }

  return (
    <article className="flex gap-4 p-4" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-card)' }}>
      <div className="shrink-0" style={{ width: 150 }}>
        {src
          ? <video src={src} poster={mediaUrl(item.thumbnail_path) ?? undefined} controls playsInline preload="metadata" className="block w-full" style={{ aspectRatio: '9 / 16', objectFit: 'cover', borderRadius: 12, background: 'var(--page)' }} />
          : <div className="grid place-items-center text-[13px] text-center p-3" style={{ aspectRatio: '9 / 16', borderRadius: 12, background: 'var(--surface-2)', color: 'var(--text-2)' }}>Fără clip încă</div>}
      </div>
      <div className="flex-1 min-w-0 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-head text-[16px] leading-tight">{item.kind === 'reel' ? `Reel noaptea ${item.night}` : 'Clip moment'}</div>
            {artists.length > 0 && <div className="text-[13px] mt-0.5 truncate" style={{ color: 'var(--text-2)' }}>{artists.join(', ')}</div>}
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            <Pill tone={st.tone} className="!text-[12px] !py-0.5">{st.label}</Pill>
            {item.rights_blocked && <Pill tone="red" className="!text-[12px] !py-0.5">{testClips ? 'Clip de test, doar în aplicație' : 'Drepturi blocate, doar pentru test'}</Pill>}
          </div>
        </div>
        {CHANNELS.map(({ key, label }) => (
          <label key={key} className="block">
            <span className="block text-[12px] font-semibold mb-1" style={{ color: 'var(--text-2)' }}>{label}</span>
            <textarea value={captions[key] ?? ''} rows={2} onChange={(e) => setCaptions((c) => ({ ...c, [key]: e.target.value }))}
              className="w-full px-3 py-2 text-[14px] leading-snug outline-none resize-y"
              style={{ background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 10 }} />
          </label>
        ))}
        {locked && <div className="text-[13px]" style={{ color: 'var(--text-2)' }}>Nu poate fi aprobat: drepturile nu sunt confirmate. Pentru demo, pornește „Clipuri de test în aplicație” din Setări și demo.</div>}
        <div className="flex flex-wrap gap-2 mt-1">
          <button disabled={busy || item.status === 'approved' || locked} title={locked ? 'Clipul nu are drepturi confirmate. Pornește „Clipuri de test în aplicație” din Setări și demo.' : undefined}
            onClick={() => patch({ status: 'approved', ...(dirty ? { captions } : {}) }, item.rights_blocked ? 'Aprobat ca test. Apare doar în aplicație.' : 'Aprobat. Apare în Highlights.')} className={small}
            style={{ background: 'var(--accent)', color: 'var(--on-accent)', borderRadius: 10 }}>Aprobă</button>
          <button disabled={busy || item.status === 'draft'} onClick={() => patch({ status: 'draft' }, 'Mutat înapoi în drafturi.')} className={small}
            style={{ border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 10 }}>Respinge</button>
          <button disabled={busy || !dirty} onClick={() => patch({ captions }, 'Textele au fost salvate.')} className={`${small} ml-auto`}
            style={{ color: 'var(--accent-text)' }}>Salvează textele</button>
        </div>
      </div>
    </article>
  )
}
