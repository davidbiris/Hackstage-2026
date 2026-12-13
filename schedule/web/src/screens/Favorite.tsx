import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Calendar, Clock, MapPin } from 'lucide-react'
import { ArtistImage, Card, Chip, Heading, Screen, SearchField, Segmented } from '../components/ui'
import { byTime, hhmm } from '../lib/time'
import MyLineup from './Day'
import { GroupPlanTab } from './Friends'
import { useApp, useEmbed, useGo, useWorld } from '../state/AppContext'

type Tab = 'all' | 'mine' | 'group'
const TABS: { id: Tab; label: string }[] = [{ id: 'all', label: 'Toți artiștii' }, { id: 'mine', label: 'Lineup-ul meu' }, { id: 'group', label: 'Lineup grup' }]

export default function Favorite() {
  const embed = useEmbed()
  const [q, setQ] = useSearchParams()
  const t = q.get('tab')
  const tab: Tab = t === 'mine' || t === 'group' ? t : 'all'
  const setTab = (v: Tab) => setQ((p) => { const n = new URLSearchParams(p); n.set('tab', v); return n }, { replace: true })
  return (
    <Screen title="Favorite" embed={embed}>
      <Segmented options={TABS} value={tab} onChange={setTab} />
      {tab === 'all' ? <AllArtists /> : tab === 'mine' ? <MyLineup /> : <GroupPlanTab />}
    </Screen>
  )
}

function AllArtists() {
  const go = useGo()
  const W = useWorld()
  const { favs, toggleFav } = useApp()
  const [dayPick, setDay] = useState<string | null>(null)
  const [stage, setStage] = useState('all')
  const [text, setText] = useState('')
  const day = dayPick ?? W.days[0]?.id
  const stages = [...new Set(W.slots.map((s) => s.stage_id))]
  const rows = W.slots
    .filter((s) => W.date === day && (stage === 'all' || s.stage_id === stage)
      && (W.artistById(s.artist_id).name + ' ' + W.poiById(s.stage_id).name).toLowerCase().includes(text.toLowerCase()))
    .sort((a, b) => byTime(a.start, b.start))
  return (
    <>
      <div className="flex mb-4"><SearchField placeholder="Caută artist sau scenă…" value={text} onChange={setText} /></div>
      <div className="hscroll mb-3 -mx-5 px-5">{W.days.map((d) => <Chip key={d.id} label={d.label} sub={d.date} active={day === d.id} onClick={() => setDay(d.id)} />)}</div>
      <div className="hscroll mb-5 -mx-5 px-5">
        <Chip label="Toate" active={stage === 'all'} onClick={() => setStage('all')} />
        {stages.map((id) => <Chip key={id} label={W.poiById(id).name} active={stage === id} onClick={() => setStage(id)} />)}
      </div>
      {W.slots.length === 0 ? (
        <Card><Heading lead="Lineup" rest="în curând" size={22} /><p className="mb-0 mt-2" style={{ color: 'var(--text-2)' }}>Programul se publică în curând.</p></Card>
      ) : (
        <div className="flex flex-col gap-5">
          {rows.length === 0 && <Card><p className="m-0" style={{ color: 'var(--text-2)' }}>Niciun rezultat.</p></Card>}
          {rows.map((s) => {
            const a = W.artistById(s.artist_id)
            const on = favs.has(s.id)
            return (
              <div key={s.id} className="flex gap-4">
                <ArtistImage id={a.id} size={96} />
                <div className="flex-1 min-w-0">
                  <div className="font-head text-[22px] leading-tight">{a.name}</div>
                  <div className="mt-1 flex flex-col gap-0.5 text-[13px]" style={{ color: 'var(--text-2)' }}>
                    <span className="flex items-center gap-1.5"><Clock size={13} /> {hhmm(s.start)} – {hhmm(s.end)}</span>
                    <span className="flex items-center gap-1.5"><Calendar size={13} /> {W.days[0].long}</span>
                  </div>
                  <div className="text-right text-[14px] font-semibold mt-1" style={{ color: 'var(--accent-2)' }}>{W.poiById(s.stage_id).name}</div>
                  <div className="flex gap-2 mt-2">
                    <button onClick={() => toggleFav(s.id)} className="tap flex-1 h-10 text-[13px] font-head"
                      style={{ borderRadius: 999, background: on ? 'var(--accent)' : 'transparent', color: on ? 'var(--on-accent)' : 'var(--text)', border: `1px solid ${on ? 'var(--accent)' : 'color-mix(in srgb, var(--text) 40%, transparent)'}` }}>
                      {on ? 'În lineup' : 'Adaugă în lineup +'}
                    </button>
                    <button aria-label="Vezi pe hartă" onClick={() => go('map', `focus=${s.stage_id}`)} className="tap grid place-items-center shrink-0" style={{ width: 40, height: 40, borderRadius: 12, border: '1px solid var(--border)' }}>
                      <MapPin size={18} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
