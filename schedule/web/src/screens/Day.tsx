import { Fragment } from 'react'
import { AlertTriangle, Shuffle } from 'lucide-react'
import { api, errMsg } from '../api/client'
import { invalidate, setQueryData, useQuery } from '../api/query'
import type { Slot, TonightSet } from '../api/types'
import { poiIcon } from '../components/poi'
import { Button, Card, Choice, Pill } from '../components/ui'
import TimelineItem from '../components/TimelineItem'
import WalkSegment from '../components/WalkSegment'
import { clashCurrent, stopsOnTheWay, type ClashSwitch, type LeaveAdvice, type Phase, type Stop } from '../lib/advice'
import { levelLabel } from '../lib/crowd'
import type { Entry } from '../lib/plan'
import { byTime, fmtMin, hhmm, toMin } from '../lib/time'
import { Advice, usePlan } from '../lib/usePlan'
import { useApp, useGo, useWorld } from '../state/AppContext'
import { useNow } from '../state/LiveClock'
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
  // The same live plan as the "Urmează" card on Home.
  const { entries, phases: ph, advice, crowdAt, switchOf } = usePlan()
  const stops = stopsOnTheWay(advice, W, crowdAt)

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

  const rows = entries.map((e, i) => {
    const a = firstSlot(e)
    const p = i > 0 ? lastSlot(entries[i - 1]) : null
    // The walk between two sets is drawn for the sets further ahead. The next set says it in its advice,
    // from where the person is now; for a set that is on or over it no longer helps.
    const w = p && ph[i] === 'later' ? W.walk(p.stage_id, a.stage_id) : null
    return (
      <Fragment key={i}>
        {w && <div style={{ paddingLeft: 56 }}><WalkSegment minutes={w.minutes} meters={w.meters} to={W.poiById(a.stage_id).name} /></div>}
        <EntryCard e={e} phase={ph[i]} at={at} sw={e.kind === 'clash' && ph[i] === 'now' ? switchOf(e) : null} advice={ph[i] === 'next' ? advice : null} stops={stops} />
      </Fragment>
    )
  })

  return (
    <>
      <div className="mb-2 text-[15px]" style={{ color: 'var(--text-2)' }}>{W.days[0].long}, {count} {count === 1 ? 'concert' : 'concerte'}</div>
      <p className="m-0 mb-4 text-[14px]" style={{ color: 'var(--text-2)' }}>
        Alege „Am fost” la seturile la care ai ajuns: din ele se face Wrapped-ul tău. <button onClick={() => go('tonight')} className="tap font-semibold" style={{ color: 'var(--accent-text)' }}>Deschide Confirmă seara</button>
      </p>
      <div className="flex flex-col gap-2">{rows}</div>
      {extraCards}
    </>
  )
}

/** A set that is over: name, stage and the "Am fost" answer, without a card. */
function PastSet({ s, at }: { s: Slot; at: Attended }) {
  const W = useWorld()
  return (
    <div>
      <div className="font-head text-[15px] leading-tight" style={{ color: 'var(--text-2)' }}>{W.artistById(s.artist_id).name}</div>
      <div className="mt-0.5 text-[14px]" style={{ color: 'var(--text-2)' }}>{W.poiById(s.stage_id).name}</div>
      <div className="mt-2"><AttendedChoice slotId={s.id} at={at} /></div>
    </div>
  )
}

const PhaseLabel = ({ phase }: { phase: Phase }) =>
  phase === 'now' ? <div className="mb-1 text-[14px] font-semibold">Acum</div>
    : phase === 'next' ? <div className="mb-1 text-[14px] font-semibold" style={{ color: 'var(--accent-text)' }}>Urmează</div>
      : null

const queueText = (min: number) => (Math.round(min) < 1 ? 'fără coadă' : `coadă ${Math.round(min)} min`)

/** One stop: the place on the first line, the live figures on a second line of its own, so a queue that
 *  changes every few seconds rewrites that line in place and nothing below it moves. */
function StopLine({ type, lead, stop }: { type: 'bar' | 'toilet'; lead: string; stop: Stop }) {
  return (
    <div className="flex gap-2 text-[14px]">
      <span className="shrink-0 mt-0.5" style={{ color: 'var(--text-2)' }}>{poiIcon(type, 16)}</span>
      <div className="min-w-0">
        <div className="truncate">{lead}: {stop.name}</div>
        <div className="truncate tabular-nums" style={{ color: 'var(--text-2)' }}>La {stop.walkMin} min de mers, {queueText(stop.queueMin)}</div>
      </div>
    </div>
  )
}

/** The stops there is time for before the next set, under its advice. */
function Stops({ stops }: { stops: { bar: Stop | null; toilet: Stop | null } }) {
  if (!stops.bar && !stops.toilet) return null
  return (
    <div className="mt-3 flex flex-col gap-2">
      {stops.bar && <StopLine type="bar" lead="Ai timp de un bar" stop={stops.bar} />}
      {stops.toilet && <StopLine type="toilet" lead="Ai timp de toaletă" stop={stops.toilet} />}
    </div>
  )
}

function EntryCard({ e, phase, at, sw, advice, stops }: { e: Entry; phase: Phase; at: Attended; sw: ClashSwitch | null; advice: LeaveAdvice | null; stops: { bar: Stop | null; toilet: Stop | null } }) {
  const W = useWorld()
  const now = useNow()
  const past = phase === 'past'
  if (e.kind === 'show') {
    const sl = W.slotById(e.slot_id)!
    if (past) return <TimelineItem time={hhmm(sl.start)} end={hhmm(sl.end)} past><div className="pb-2"><PastSet s={sl} at={at} /></div></TimelineItem>
    return (
      <TimelineItem time={hhmm(sl.start)} end={hhmm(sl.end)}>
        <Card tint={phase === 'next'}>
          <PhaseLabel phase={phase} />
          <div className="font-head text-[20px] leading-tight">{W.artistById(sl.artist_id).name}</div>
          <div className="mt-3 flex gap-2 flex-wrap"><Pill>{W.poiById(sl.stage_id).name}</Pill></div>
          {advice && <Advice a={advice}><Stops stops={stops} /></Advice>}
          <div className="mt-3"><AttendedChoice slotId={sl.id} at={at} /></div>
        </Card>
      </TimelineItem>
    )
  }
  const [a, b] = e.slot_ids.map((id) => W.slotById(id)!)
  const end = hhmm(byTime(a.end, b.end) > 0 ? a.end : b.end)
  if (past) {
    return (
      <TimelineItem time={hhmm(a.start)} end={end} past>
        <div className="pb-2 flex flex-col gap-3"><PastSet s={a} at={at} /><PastSet s={b} at={at} /></div>
      </TimelineItem>
    )
  }
  // `sw` comes only for a clash that is on (it follows the crowd counted now at the second stage);
  // one that has not started keeps the plan's split.
  const switchAt = sw ? sw.at : toMin(a.start) + e.first_min
  const current = sw && toMin(now) >= switchAt ? clashCurrent(e, W, now, switchAt) : null
  return (
    <TimelineItem time={hhmm(a.start)} end={end} dot="var(--amber)">
      <Card tint={phase === 'next'}>
        <PhaseLabel phase={phase} />
        <div className="flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: 'var(--amber)' }}><AlertTriangle size={15} /> Suprapunere</div>
        <div className="grid grid-cols-2 mt-3">
          {[a, b].map((s, i) => (
            <div key={s.id} className={i ? 'pl-3' : 'pr-3'} style={i ? { borderLeft: '1px solid var(--border)' } : undefined}>
              <div className="font-head text-[16px] leading-tight">{W.artistById(s.artist_id).name}</div>
              <div className="text-[13px] mt-1" style={{ color: 'var(--text-2)' }}>{W.poiById(s.stage_id).name}</div>
            </div>
          ))}
        </div>
        {advice && <Advice a={advice}><Stops stops={stops} /></Advice>}
        <div className="mt-3 flex items-start gap-2 text-[15px]"><Shuffle size={18} className="shrink-0 mt-0.5" color="var(--accent-text)" />
          {current
            ? <span>Ești la <b>{W.artistById(current.artist_id).name}</b></span>
            : <span className="tabular-nums">Primele {switchAt - toMin(a.start)} min la <b>{W.artistById(a.artist_id).name}</b>, apoi <b>{W.artistById(b.artist_id).name}</b> de la {fmtMin(switchAt)}</span>}
        </div>
        {sw && !current && sw.level && sw.earlierMin > 0 && (
          <p className="m-0 mt-1 text-[14px] tabular-nums" style={{ color: 'var(--text-2)', paddingLeft: 26 }}>La {W.poiById(b.stage_id).name} e {levelLabel[sw.level].toLowerCase()} acum, așa că treci cu {sw.earlierMin} min mai devreme.</p>
        )}
        {at.answer(a.id) !== undefined && (
          <div className="mt-3 pt-3 flex flex-col gap-2" style={{ borderTop: '1px solid var(--border)' }}>
            {[a, b].map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3">
                <span className="min-w-0 text-[14px] leading-tight font-semibold">{W.artistById(s.artist_id).name}</span>
                <AttendedChoice slotId={s.id} at={at} />
              </div>
            ))}
          </div>
        )}
      </Card>
    </TimelineItem>
  )
}
