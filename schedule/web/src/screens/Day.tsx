import { Fragment, useState } from 'react'
import { AlertTriangle, RefreshCw, Shuffle } from 'lucide-react'
// MOCK until live ops: the lineup-changed banner is demo content (names and times resolved from the world).
import { lineup_changes } from '../mock/data'
import { api, errMsg } from '../api/client'
import { invalidate, setQueryData, useQuery } from '../api/query'
import type { TonightSet } from '../api/types'
import { Button, Card, Choice, Pill } from '../components/ui'
import { CrowdPill } from '../components/poi'
import Sheet from '../components/Sheet'
import TimelineItem from '../components/TimelineItem'
import WalkSegment from '../components/WalkSegment'
import { useSlotCrowd } from '../lib/crowd'
import { buildEntries, type Entry } from '../lib/plan'
import { hhmm } from '../lib/time'
import { useApp, useGo, useWorld } from '../state/AppContext'
import { FESTIVAL } from '../theme'

/** "Am fost" / "N-am fost" for one set: the same answer as the night card (Confirmă seara), which the Wrapped is built from. */
type Attended = { answer: (slotId: string) => boolean | null | undefined; mark: (slotId: string, v: boolean) => void }

function AttendedChoice({ slotId, at }: { slotId: string; at: Attended }) {
  const v = at.answer(slotId)
  if (v === undefined) return null // the night card is not loaded
  return <Choice size="sm" options={[{ id: true, label: 'Am fost' }, { id: false, label: 'N-am fost' }]} value={v} onChange={(x) => at.mark(slotId, x)} />
}

export default function MyLineup() {
  const W = useWorld()
  const go = useGo()
  const { favs, favsReady, userId, toast } = useApp()
  const [changes, setChanges] = useState(false)
  const entries = buildEntries([...favs], W)
  const mine = lineup_changes.filter((c) => favs.has(c.slot_id) && W.slotById(c.slot_id)) // MOCK until live ops

  // The night card of the lineup's night: which sets are answered "Am fost". Same data as Confirmă seara.
  const night = FESTIVAL.demoNight
  const tonightKey = `tonight:${userId}:${night}`
  const tonightQ = useQuery(tonightKey, () => api.tonight(night))
  const answers = new Map<string, boolean | null>((tonightQ.data?.sets ?? []).map((s) => [s.slot_id, s.confirmed]))
  const at: Attended = {
    answer: (id) => (tonightQ.data ? answers.get(id) ?? null : undefined),
    mark: async (id, v) => {
      try {
        setQueryData(tonightKey, await api.setAttended(night, id, v))
        invalidate(`wrapped:${userId}`); invalidate(`highlights:${userId}`)
      } catch (e) { toast(errMsg(e), 'error') }
    },
  }
  // Confirmed sets that are not (or no longer) in the lineup: they still count for the Wrapped.
  const extras: TonightSet[] = (tonightQ.data?.sets ?? []).filter((s) => s.confirmed === true && !favs.has(s.slot_id))
  const extraCards = extras.length > 0 && (
    <div className="mt-8">
      <div className="font-head text-[18px]">Ai mai fost la</div>
      <p className="m-0 mt-1 mb-4 text-[14px]" style={{ color: 'var(--text-2)' }}>Nu sunt în lineup-ul tău, dar le-ai confirmat, deci apar în Wrapped. Alege „N-am fost” ca să le scoți.</p>
      <div className="flex flex-col">
        {extras.map((s) => (
          <TimelineItem key={s.slot_id} time={hhmm(s.start)} end={hhmm(s.end)}>
            <Card>
              <div className="font-head text-[20px] leading-tight">{s.artist}</div>
              <div className="mt-3 flex gap-2 flex-wrap items-center"><Pill>{s.stage_name}</Pill></div>
              <div className="mt-3"><AttendedChoice slotId={s.slot_id} at={at} /></div>
            </Card>
          </TimelineItem>
        ))}
      </div>
    </div>
  )

  if (!favsReady) return <div className="py-8 text-center" style={{ color: 'var(--text-2)' }}>Se încarcă…</div>
  if (entries.length === 0) {
    return (
      <>
        <Card className="mb-4"><p className="m-0" style={{ color: 'var(--text-2)' }}>Nu ai ales încă niciun concert. Adaugă artiști din „Toți artiștii” și îți construim ziua.</p></Card>
        <Button onClick={() => go('favorite', 'tab=all')}>Alege artiști</Button>
        {extraCards}
      </>
    )
  }

  const firstSlot = (e: Entry) => W.slotById(e.kind === 'show' ? e.slot_id : e.slot_ids[0])!
  const lastSlot = (e: Entry) => W.slotById(e.kind === 'show' ? e.slot_id : e.slot_ids[1])!
  const count = entries.reduce((n, e) => n + (e.kind === 'clash' ? 2 : 1), 0)

  let prev: Entry | null = null
  const rows = entries.map((e, i) => {
    const a = firstSlot(e)
    const p = prev ? lastSlot(prev) : null
    const w = p ? W.walk(p.stage_id, a.stage_id) : null
    prev = e
    return (
      <Fragment key={i}>
        {w && <div style={{ paddingLeft: 56 }}><WalkSegment minutes={w.minutes} meters={w.meters} to={W.poiById(a.stage_id).name} /></div>}
        <EntryCard e={e} at={at} />
      </Fragment>
    )
  })

  return (
    <>
      <div className="mb-2 text-[15px]" style={{ color: 'var(--text-2)' }}>{W.days[0].long}, {count} {count === 1 ? 'concert' : 'concerte'}</div>
      <p className="m-0 mb-4 text-[14px]" style={{ color: 'var(--text-2)' }}>
        Alege „Am fost” la seturile la care ai ajuns: din ele se face Wrapped-ul tău. <button onClick={() => go('tonight')} className="font-semibold" style={{ color: 'var(--accent-text)' }}>Deschide Confirmă seara</button>
      </p>
      {mine.length > 0 && (
        <Card tint className="mb-5">
          <div className="font-head text-[17px] flex items-center gap-2"><RefreshCw size={18} color="var(--accent-text)" />Lineup-ul s-a schimbat, {mine.length} {mine.length === 1 ? 'modificare' : 'modificări'}</div>
          <button onClick={() => setChanges(true)} className="mt-2 text-[15px] font-semibold" style={{ color: 'var(--accent-text)' }}>Vezi ce s-a mutat</button>
        </Card>
      )}
      <div className="flex flex-col">{rows}</div>
      {extraCards}
      <Sheet open={changes} onClose={() => setChanges(false)}>
        <h3 className="font-head m-0 mb-3" style={{ fontSize: 22 }}><span style={{ color: 'var(--accent-text)' }}>Ce s-a</span> mutat</h3>
        {mine.map((c) => {
          const sl = W.slotById(c.slot_id)!
          return <div key={c.slot_id} className="py-3 text-[16px]" style={{ borderTop: '1px solid var(--border)' }}>{W.artistById(sl.artist_id).name}: de la {c.was_start} la {hhmm(sl.start)}, {W.poiById(sl.stage_id).name}</div>
        })}
      </Sheet>
    </>
  )
}

function EntryCard({ e, at }: { e: Entry; at: Attended }) {
  const W = useWorld()
  const crowd = useSlotCrowd()
  if (e.kind === 'show') {
    const sl = W.slotById(e.slot_id)!
    return (
      <TimelineItem time={hhmm(sl.start)} end={hhmm(sl.end)}>
        <Card>
          <div className="font-head text-[20px] leading-tight">{W.artistById(sl.artist_id).name}</div>
          <div className="mt-3 flex gap-2 flex-wrap"><Pill>{W.poiById(sl.stage_id).name}</Pill>{(() => { const l = crowd(sl); return l && <CrowdPill level={l} /> })()}</div>
          <div className="mt-3"><AttendedChoice slotId={sl.id} at={at} /></div>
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
        {at.answer(a.id) !== undefined && (
          <div className="mt-3 pt-3 flex flex-col gap-2" style={{ borderTop: '1px solid var(--border)' }}>
            {[a, b].map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate text-[14px] font-semibold">{W.artistById(s.artist_id).name}</span>
                <AttendedChoice slotId={s.id} at={at} />
              </div>
            ))}
          </div>
        )}
      </Card>
    </TimelineItem>
  )
}
