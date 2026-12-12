// "Lineup și prognoză" tab of the organizer dashboard: the running order of a night, David's crowd forecast per
// stage, the demand from favorites with the fan clashes, and David's simulation page. Sections are sub-tabs
// kept in the URL (?sectiune=, ?noapte=) so each one can be linked.
import { useSearchParams } from 'react-router-dom'
import { admin } from '../api'
import { useAdminClock } from '../clock'
import { StateBox } from '../../components/ui'
import { makeDay } from '../../lib/time'
import LineupGrid from '../lineup/LineupGrid'
import Forecast from '../lineup/Forecast'
import { Clashes, SwapPlaceholder, TopArtists } from '../lineup/Demand'
import SimEmbed from '../lineup/SimEmbed'
import { CHART_VARS, useLoad, type NightSlot } from '../lineup/shared'

const SECTIONS = [
  { id: 'lineup', label: 'Lineup' },
  { id: 'prognoza', label: 'Prognoză pe scene' },
  { id: 'cerere', label: 'Cerere și conflicte' },
  { id: 'simulare', label: 'Simulare' },
] as const
type Section = (typeof SECTIONS)[number]['id']

export default function Lineup() {
  const [params, setParams] = useSearchParams()
  const { now, online } = useAdminClock()
  const base = useLoad(() => Promise.all([admin.world(), admin.festival(), admin.favoritesAggregate()]))
  const section: Section = SECTIONS.some((s) => s.id === params.get('sectiune')) ? (params.get('sectiune') as Section) : 'lineup'
  const [world, festival, agg] = base.data ?? []
  const demoNight = festival?.demo_night ?? world?.night ?? 3
  const nights = festival?.nights ?? []
  const asked = Number(params.get('noapte'))
  const night = nights.some((n) => n.night === asked && n.available) ? asked : demoNight
  const isDemo = night === demoNight

  // Fixture nights come from the night card's lineup (see admin.nightLineup); the demo night from /api/world.
  const other = useLoad(() => (isDemo ? Promise.resolve(null) : admin.nightLineup(night)), night)

  const set = (k: string, v: string) => setParams((p) => { const n = new URLSearchParams(p); n.set(k, v); return n }, { replace: true })

  const header = (
    <div className="mb-6">
      <h1 className="font-head m-0 mb-2" style={{ fontSize: 28, fontWeight: 900 }}>Lineup și prognoză</h1>
      <p className="m-0 text-[15px]" style={{ color: 'var(--text-2)' }}>
        Ordinea seturilor, cât de pline vor fi scenele după prognoza lui David și unde se ciocnesc favoritele fanilor.
      </p>
    </div>
  )
  if (!world || !festival || !agg) return <section>{header}<StateBox loading={base.loading} error={base.error} onRetry={base.reload} /></section>

  const capacity = new Map(world.pois.map((p) => [p.id, p.capacity]))
  const stages = festival.stages.map((s) => ({ ...s, capacity: capacity.get(s.id) ?? 0 }))
  const stageName = (id: string) => festival.stages.find((s) => s.id === id)?.name ?? id
  const artistName = new Map(world.artists.map((a) => [a.id, a.name]))
  const genres = Object.fromEntries(world.artists.map((a) => [a.id, a.genre]))
  const demoSlots: NightSlot[] = world.slots.map((s) => ({ ...s, artist: artistName.get(s.artist_id) ?? s.artist_id }))
  const nightSlots: NightSlot[] | undefined = isDemo
    ? demoSlots
    : other.data?.lineup.map((s) => ({ id: s.slot_id, artist_id: s.artist_id, artist: s.artist, stage_id: s.stage_id, start: s.start, end: s.end }))
  const favs = Object.fromEntries(agg.map((r) => [r.artist_id, r.count]))
  const info = nights.find((n) => n.night === night)
  const day = info ? makeDay(info.date) : null
  const nowForNight = isDemo && online ? now : null
  const usesNight = section === 'lineup' || section === 'cerere'

  return (
    <section style={CHART_VARS}>
      {header}
      <div className="flex items-center gap-4 flex-wrap mb-6">
        <div role="tablist" aria-label="Secțiuni" className="flex gap-1 p-1" style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 12 }}>
          {SECTIONS.map((s) => {
            const on = s.id === section
            return (
              <button key={s.id} role="tab" aria-selected={on} onClick={() => set('sectiune', s.id)}
                className="h-9 px-4 text-[14px] font-semibold whitespace-nowrap"
                style={{ borderRadius: 9, background: on ? 'var(--surface-2)' : 'transparent', color: on ? 'var(--text)' : 'var(--text-2)' }}>
                {s.label}
              </button>
            )
          })}
        </div>
        {usesNight && (
          <div className="flex items-center gap-2 ml-auto">
            <span className="text-[13px]" style={{ color: 'var(--text-2)' }}>Noaptea</span>
            <div role="group" aria-label="Noaptea" className="flex" style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
              {nights.map((n) => {
                const on = n.night === night
                return (
                  <button key={n.night} disabled={!n.available} onClick={() => set('noapte', String(n.night))} aria-pressed={on}
                    title={n.available ? makeDay(n.date).long : 'Lineup-ul acestei nopți lipsește'}
                    className="h-9 px-3.5 text-[14px] font-semibold tabular-nums disabled:opacity-40"
                    style={{ background: on ? 'var(--surface-2)' : 'transparent', color: on ? 'var(--text)' : 'var(--text-2)' }}>
                    {n.night}
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {section === 'lineup' && (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-[14px]" style={{ color: 'var(--text-2)' }}>
            {day ? `${day.long}. ` : ''}
            {isDemo
              ? 'Lineup-ul lui David pentru noaptea demo; orele seturilor sunt inventate. Inima arată câți utilizatori au artistul la favorite.'
              : 'Noapte de test: artiști și scene reale, ordinea seturilor e inventată. Favoritele există doar pentru noaptea demo, așa că aici nu apar.'}
          </p>
          {!nightSlots
            ? <StateBox loading={other.loading} error={other.error} onRetry={other.reload} loadingText="Se încarcă lineup-ul…" />
            : <div style={{ opacity: other.loading && !isDemo ? 0.6 : 1 }}>
                <LineupGrid stages={stages} slots={nightSlots} genres={genres} favs={isDemo ? favs : null} now={nowForNight} />
              </div>}
        </div>
      )}

      {section === 'prognoza' && (
        <Forecast world={world} stages={stages} slots={demoSlots} now={online ? now : null} />
      )}

      {section === 'cerere' && (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 grid-cols-[minmax(0,4fr)_minmax(0,7fr)] max-[1180px]:grid-cols-1 items-start">
            <TopArtists world={world} agg={agg} slots={demoSlots} stageName={stageName} />
            {!nightSlots
              ? <StateBox loading={other.loading} error={other.error} onRetry={other.reload} />
              : <Clashes night={night} slots={nightSlots} world={world} stageName={stageName} />}
          </div>
          <SwapPlaceholder />
        </div>
      )}

      {section === 'simulare' && <SimEmbed />}
    </section>
  )
}
