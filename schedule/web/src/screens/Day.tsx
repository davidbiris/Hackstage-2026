import { Fragment, useState } from 'react'
import { AlertTriangle, RefreshCw, Shuffle } from 'lucide-react'
// MOCK until scheduler: breaks, leave-early hints and the lineup-changed banner can't be derived from favorites yet.
import { level, lineup_changes } from '../mock/data'
import { Button, Card, Pill } from '../components/ui'
import { CrowdPill } from '../components/poi'
import Sheet from '../components/Sheet'
import TimelineItem from '../components/TimelineItem'
import WalkSegment from '../components/WalkSegment'
import { buildEntries, slotDensity, type Entry } from '../lib/plan'
import { dayKey, hhmm, makeDay } from '../lib/time'
import { useApp, useGo, useWorld } from '../state/AppContext'

export default function MyLineup() {
  const W = useWorld()
  const go = useGo()
  const { favs, favsReady } = useApp()
  const [changes, setChanges] = useState(false)
  const entries = buildEntries([...favs], W)
  const mine = lineup_changes.filter((c) => favs.has(c.slot_id)) // MOCK until scheduler

  if (!favsReady) return <div className="py-8 text-center" style={{ color: 'var(--text-2)' }}>Se încarcă…</div>
  if (entries.length === 0) {
    return (
      <>
        <Card className="mb-4"><p className="m-0" style={{ color: 'var(--text-2)' }}>Nu ai ales încă niciun concert. Adaugă artiști din „Toți artiștii” și îți construim ziua.</p></Card>
        <Button onClick={() => go('favorite', 'tab=all')}>Alege artiști</Button>
      </>
    )
  }

  const firstSlot = (e: Entry) => W.slotById(e.kind === 'show' ? e.slot_id : e.slot_ids[0])!
  const lastSlot = (e: Entry) => W.slotById(e.kind === 'show' ? e.slot_id : e.slot_ids[1])!
  const count = entries.reduce((n, e) => n + (e.kind === 'clash' ? 2 : 1), 0)
  const days = [...new Set(entries.map((e) => dayKey(firstSlot(e).start)))]

  let prev: Entry | null = null
  const rows = entries.map((e, i) => {
    const a = firstSlot(e)
    const p = prev ? lastSlot(prev) : null
    const newDay = !p || dayKey(p.start) !== dayKey(a.start)
    const w = p && !newDay ? W.walk(p.stage_id, a.stage_id) : null
    prev = e
    return (
      <Fragment key={i}>
        {days.length > 1 && newDay && <div className={`font-head text-[17px] ${i ? 'mt-4' : ''} mb-2`}>{makeDay(dayKey(a.start)).long}</div>}
        {w && <div style={{ paddingLeft: 56 }}><WalkSegment minutes={w.minutes} meters={w.meters} to={W.poiById(a.stage_id).name} /></div>}
        <EntryCard e={e} />
      </Fragment>
    )
  })

  return (
    <>
      <div className="mb-4 text-[15px]" style={{ color: 'var(--text-2)' }}>{days.length === 1 ? `${makeDay(days[0]).long}, ` : ''}{count} {count === 1 ? 'concert' : 'concerte'}</div>
      {mine.length > 0 && (
        <Card tint className="mb-5">
          <div className="font-head text-[17px] flex items-center gap-2"><RefreshCw size={18} color="var(--accent-text)" />Lineup-ul s-a schimbat, {mine.length} {mine.length === 1 ? 'modificare' : 'modificări'}</div>
          <button onClick={() => setChanges(true)} className="mt-2 text-[15px] font-semibold" style={{ color: 'var(--accent-text)' }}>Vezi ce s-a mutat</button>
        </Card>
      )}
      <div className="flex flex-col">{rows}</div>
      <Sheet open={changes} onClose={() => setChanges(false)}>
        <h3 className="font-head m-0 mb-3" style={{ fontSize: 22 }}><span style={{ color: 'var(--accent-text)' }}>Ce s-a</span> mutat</h3>
        {mine.map((c) => <div key={c.slot_id} className="py-3 text-[16px]" style={{ borderTop: '1px solid var(--border)' }}>{c.text}</div>)}
      </Sheet>
    </>
  )
}

function EntryCard({ e }: { e: Entry }) {
  const W = useWorld()
  const dens = (artistId: string) => level(slotDensity(W.artistById(artistId).popularity))
  if (e.kind === 'show') {
    const sl = W.slotById(e.slot_id)!
    return (
      <TimelineItem time={hhmm(sl.start)} end={hhmm(sl.end)}>
        <Card>
          <div className="font-head text-[20px] leading-tight">{W.artistById(sl.artist_id).name}</div>
          <div className="mt-3 flex gap-2 flex-wrap"><Pill>{W.poiById(sl.stage_id).name}</Pill><CrowdPill level={dens(sl.artist_id)} /></div>
        </Card>
      </TimelineItem>
    )
  }
  const [a, b] = e.slot_ids.map((id) => W.slotById(id)!)
  return (
    <TimelineItem time={hhmm(a.start)} end={hhmm(b.end)} dot="var(--amber)">
      <Card>
        <div className="flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: 'var(--amber)' }}><AlertTriangle size={15} /> Suprapunere</div>
        <div className="grid grid-cols-2 mt-3">
          {[a, b].map((s, i) => (
            <div key={s.id} className={i ? 'pl-3' : 'pr-3'} style={i ? { borderLeft: '1px solid var(--border)' } : undefined}>
              <div className="font-head text-[16px] leading-tight">{W.artistById(s.artist_id).name}</div>
              <div className="text-[13px] mt-1" style={{ color: 'var(--text-2)' }}>{W.poiById(s.stage_id).name}</div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-start gap-2 text-[15px]"><Shuffle size={18} className="shrink-0 mt-0.5" color="var(--accent-text)" />
          <span>Primele {e.first_min} min la <b>{W.artistById(a.artist_id).name}</b>, apoi <b>{W.artistById(b.artist_id).name}</b></span>
        </div>
      </Card>
    </TimelineItem>
  )
}
