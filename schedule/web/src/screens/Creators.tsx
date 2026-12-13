// Creators tab (spec section 10): organizer screen for one night's moments and content drafts. Full width, not in the phone frame.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import CreatorSources from '../admin/creators/CreatorSources'
import Recap from '../admin/creators/Recap'
import { groupSets, SetCards } from '../admin/creators/SetCards'
import { SetView, waitingText } from '../admin/creators/SetView'
import { api } from '../api/client'
import { useQuery } from '../api/query'
import { Choice, StateBox, Toasts } from '../components/ui'
import { useApp, useEmbed, useWorld } from '../state/AppContext'
import { FESTIVAL } from '../theme'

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
  // Organizer demo switch (Setări și demo): clips without cleared rights can go into the Wrapped, in the app only.
  const testClips = useQuery('demo', api.demo).data?.test_clips === true
  const waiting = items.filter((c) => c.status === 'draft').length
  const nights = FESTIVAL.nightIds
  const W = useWorld()
  const sets = useMemo(() => groupSets(q.data ?? [], W), [q.data, W])
  // The open set lives in the URL (?set=<slot_id>), so the browser's back button and a reload keep it; an unknown id shows the cards.
  const open = section === 'momente' ? sets.find((g) => g.id === params.get('set')) : undefined
  // The last set opened, so its card gets the focus back on the way out of it.
  const lastOpen = useRef<string | null>(null)
  if (open) lastOpen.current = open.id
  // Used once: the cards' own effect has focused it by now, and a later tab switch must not move the focus.
  useEffect(() => { if (!open) lastOpen.current = null }, [open])
  const hrefFor = (id: string | null) => {
    const p = new URLSearchParams(params)
    if (id) p.set('set', id); else p.delete('set')
    return p.toString()
  }
  // A set belongs to one night: changing the night goes back to the cards.
  const pickNight = (v: string) => { setNight(Number(v)); setParams(hrefFor(null), { replace: true }) }

  return (
    <div className={`relative w-full ${inLayout ? '' : 'h-full overflow-y-auto'}`} style={{ background: 'var(--page)' }}>
      {!inLayout && <div className="fixed inset-x-0 top-0 z-50 mx-auto" style={{ maxWidth: 480 }}><div className="relative"><Toasts toasts={toasts} /></div></div>}
      <div className="mx-auto" style={{ maxWidth: 1240, padding: inLayout ? 0 : embed ? '16px 20px 40px' : '40px 32px 64px' }}>
        <div className={`flex flex-wrap items-end justify-between gap-4 ${inLayout ? 'mb-5' : 'mb-8'}`}>
          <div>
            {!inLayout && <div className="sub mb-2">Organizator</div>}
            <h1 className="font-head m-0" style={{ fontSize: inLayout ? 28 : 36, fontWeight: 900 }}>Creators</h1>
          </div>
          {section === 'momente' && nights.length > 1 && <Choice options={nights.map((n) => ({ id: String(n), label: `Noaptea ${n}` }))} value={String(night)} onChange={pickNight} />}
        </div>

        {inLayout && (
          <div role="tablist" aria-label="Secțiuni Creators" className="flex gap-1 mb-6 pb-3" style={{ borderBottom: '1px solid var(--border)' }}>
            {SECTIONS.map((x) => {
              const on = x.id === section
              return (
                <button key={x.id} role="tab" aria-selected={on} onClick={() => setParams(x.id === 'momente' ? {} : { s: x.id }, { replace: true })}
                  className="h-11 px-3 text-[14px] font-semibold whitespace-nowrap"
                  style={{ borderRadius: 10, background: on ? 'var(--surface-2)' : 'transparent', color: on ? 'var(--text)' : 'var(--text-2)' }}>
                  {x.label}
                  {x.id === 'momente' && waiting > 0 && <span className="ml-2 tabular-nums" style={{ color: 'var(--text-2)' }}>{waiting}</span>}
                </button>
              )
            })}
          </div>
        )}

        {section === 'surse' ? <CreatorSources /> : section === 'cifre' ? <Recap /> : !q.data ? <StateBox loading={q.loading} error={q.error} onRetry={q.refetch} /> : open ? (
          <SetView set={open} night={night} testClips={testClips} backHref={hrefFor(null)} />
        ) : (
          <section>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-4">
              <h2 className="font-head text-[18px] m-0">Seturile nopții</h2>
              {sets.length > 0 && <span className="text-[14px]" style={{ color: 'var(--text-2)' }}>{waitingText(waiting)}</span>}
            </div>
            <SetCards sets={sets} hrefFor={hrefFor} returnTo={lastOpen.current} />
          </section>
        )}
      </div>
    </div>
  )
}
