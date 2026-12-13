// Night confirmation card (content plan B3): confirm tonight's sets in one tap, unlock their moments.
import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronLeft, Plus } from 'lucide-react'
import { api, errMsg } from '../api/client'
import { invalidate, useQuery } from '../api/query'
import type { ConfirmResult, Stayed, TonightPayload, TonightSet } from '../api/types'
import Sheet from '../components/Sheet'
import { Button, Card, Chip, Choice, Heading, StateBox } from '../components/ui'
import { count, mediaUrl } from '../lib/ro'
import { byTime, hhmm, makeDay } from '../lib/time'
import { useApp, useBack, useEmbed, useGo } from '../state/AppContext'
import { FESTIVAL } from '../theme'

export default function Tonight() {
  const { userId } = useApp()
  const [params] = useSearchParams()
  const night = Number(params.get('night')) || FESTIVAL.demoNight
  const q = useQuery(`tonight:${userId}:${night}`, () => api.tonight(night))
  const back = useBack()
  const embed = useEmbed()
  return (
    <div className="scroll" style={{ padding: `${embed ? 16 : 48}px var(--page-x) 120px` }}>
      {!embed && <button aria-label="Înapoi" onClick={back} className="grid place-items-center -ml-2 mb-2" style={{ width: 44, height: 44 }}><ChevronLeft size={28} /></button>}
      {q.data ? <Form key={night} data={q.data} /> : <StateBox loading={q.loading} error={q.error} onRetry={q.refetch} />}
    </div>
  )
}

interface Answer { confirmed: boolean; stayed: Stayed }
const setTime = (s: TonightSet) => `${hhmm(s.start)} – ${hhmm(s.end)}`

function Form({ data }: { data: TonightPayload }) {
  const { userId, toast } = useApp()
  const go = useGo()
  const [answers, setAnswers] = useState<Record<string, Answer>>(() =>
    Object.fromEntries(data.sets.map((s) => [s.slot_id, { confirmed: s.confirmed ?? true, stayed: s.stayed ?? 'full' }])))
  const [added, setAdded] = useState<Record<string, Stayed>>({})
  const [stayedAfter, setStayedAfter] = useState<boolean | null>(null)
  const [between, setBetween] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ConfirmResult | null>(null)

  const planned = new Set(data.sets.map((s) => s.slot_id))
  const extra = data.lineup.filter((s) => added[s.slot_id])
  const addable = data.lineup.filter((s) => !planned.has(s.slot_id) && !added[s.slot_id]).sort((a, b) => byTime(a.start, b.start))
  const day = makeDay(data.date)

  const submit = async () => {
    setBusy(true)
    try {
      const r = await api.confirmNight({
        night: data.night,
        sets: [
          ...data.sets.map((s) => ({ slot_id: s.slot_id, confirmed: answers[s.slot_id].confirmed, stayed: answers[s.slot_id].confirmed ? answers[s.slot_id].stayed : null })),
          ...extra.map((s) => ({ slot_id: s.slot_id, confirmed: true, stayed: added[s.slot_id] })),
        ],
        stayed_after_last_set: stayedAfter,
        between_sets: between,
        unplanned_slot_ids: extra.map((s) => s.slot_id),
      })
      setResult(r)
      invalidate(`wrapped:${userId}`); invalidate(`highlights:${userId}`)
    } catch (e) { toast(errMsg(e), 'error') }
    setBusy(false)
  }

  if (result) return <Unlocked result={result} onWrapped={() => go('wrapped')} />

  return (
    <>
      <Heading lead="Confirmă" rest="seara" size={34} />
      <p className="mt-2 mb-6 text-[15px]" style={{ color: 'var(--text-2)' }}>Noaptea {data.night}, {day.long}. Am pus deja seturile din programul tău.</p>

      <div className="flex flex-col gap-3">
        {data.sets.length === 0 && <p className="m-0 text-[15px]" style={{ color: 'var(--text-2)' }}>Nu aveai seturi în program. Adaugă unde ai fost.</p>}
        {data.sets.map((s) => {
          const a = answers[s.slot_id]
          const set = (p: Partial<Answer>) => setAnswers((x) => ({ ...x, [s.slot_id]: { ...a, ...p } }))
          return (
            <SetRow key={s.slot_id} s={s}>
              <Choice options={[{ id: true, label: 'Am fost' }, { id: false, label: 'N-am fost' }]} value={a.confirmed} onChange={(v) => set({ confirmed: v })} />
              {a.confirmed && <Choice size="sm" options={[{ id: 'full' as Stayed, label: 'tot setul' }, { id: 'part' as Stayed, label: 'o parte' }]} value={a.stayed} onChange={(v) => set({ stayed: v })} />}
            </SetRow>
          )
        })}
        {extra.map((s) => (
          <SetRow key={s.slot_id} s={s}>
            <Choice size="sm" options={[{ id: 'full' as Stayed, label: 'tot setul' }, { id: 'part' as Stayed, label: 'o parte' }]} value={added[s.slot_id]} onChange={(v) => setAdded((x) => ({ ...x, [s.slot_id]: v }))} />
            <button onClick={() => setAdded(({ [s.slot_id]: _, ...rest }) => rest)} className="text-[14px] font-semibold" style={{ color: 'var(--text-2)' }}>Scoate</button>
          </SetRow>
        ))}
        {addable.length > 0 && (
          <button onClick={() => setPicking(true)} className="flex items-center justify-center gap-2 h-12 text-[15px] font-semibold"
            style={{ border: '1px dashed var(--border)', borderRadius: 'var(--r-card)', color: 'var(--accent-text)' }}>
            <Plus size={18} /> Am mai fost la…
          </button>
        )}
      </div>

      <div className="mt-8">
        <div className="font-head text-[17px] mb-3">Ai rămas după ultimul set?</div>
        <Choice options={[{ id: true, label: 'Da' }, { id: false, label: 'Nu' }]} value={stayedAfter} onChange={(v) => setStayedAfter(v === stayedAfter ? null : v)} />
      </div>
      {data.between_sets_options.length > 0 && (
        <div className="mt-6">
          <div className="font-head text-[17px] mb-3">Între seturi ai stat mai mult…</div>
          <div className="flex flex-wrap gap-2">
            {data.between_sets_options.map((o) => <Chip key={o.type} label={o.label} active={between === o.type} onClick={() => setBetween(between === o.type ? null : o.type)} />)}
          </div>
        </div>
      )}
      <p className="mt-3 text-[13px]" style={{ color: 'var(--text-2)' }}>Poți sări peste ultimele două întrebări.</p>

      <div className="absolute left-0 right-0 bottom-0 z-30 px-5 pb-6 pt-8" style={{ background: 'linear-gradient(to bottom, transparent, var(--bg) 40%)' }}>
        <Button onClick={busy ? undefined : submit}>{busy ? 'Se trimite…' : 'Confirmă'}</Button>
      </div>

      <Sheet open={picking} onClose={() => setPicking(false)}>
        <div className="font-head text-[20px] mb-3">Am mai fost la…</div>
        <div className="flex flex-col">
          {addable.map((s) => (
            <button key={s.slot_id} onClick={() => { setAdded((x) => ({ ...x, [s.slot_id]: 'full' })); setPicking(false) }}
              className="flex items-center gap-3 py-3 text-left" style={{ borderTop: '1px solid var(--border)' }}>
              <span className="text-[14px] tabular-nums" style={{ color: 'var(--text-2)', width: 96 }}>{setTime(s)}</span>
              <span className="flex-1 min-w-0">
                <span className="block font-semibold truncate">{s.artist}</span>
                <span className="block text-[13px] truncate" style={{ color: 'var(--text-2)' }}>{s.stage_name}</span>
              </span>
            </button>
          ))}
        </div>
      </Sheet>
    </>
  )
}

function SetRow({ s, children }: { s: TonightSet; children: ReactNode }) {
  return (
    <Card className="!p-4">
      <div className="flex items-baseline justify-between gap-3">
        <div className="font-head text-[18px] leading-tight min-w-0 truncate">{s.artist}</div>
        <div className="text-[14px] tabular-nums shrink-0" style={{ color: 'var(--text-2)' }}>{setTime(s)}</div>
      </div>
      <div className="text-[14px] mt-0.5 mb-3" style={{ color: 'var(--text-2)' }}>{s.stage_name}</div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </Card>
  )
}

function Unlocked({ result, onWrapped }: { result: ConfirmResult; onWrapped: () => void }) {
  return (
    <>
      <Heading lead="Gata," rest="seara e confirmată" size={30} />
      <div className="flex flex-col gap-4 mt-6">
        {result.unlocked.length === 0 && <p className="m-0 text-[15px]" style={{ color: 'var(--text-2)' }}>N-a fost niciun moment de vârf la seturile tale în seara asta.</p>}
        {result.unlocked.map((m) => {
          const src = mediaUrl(m.video)
          return (
            <Card key={m.moment_id} className="!p-0 overflow-hidden">
              {src && <video src={src} controls playsInline preload="metadata" className="block w-full" style={{ aspectRatio: '9 / 16', maxHeight: 420, objectFit: 'cover', background: 'var(--page)' }} />}
              <div className="p-4">
                <div className="font-head text-[20px]">{m.artist}</div>
                <div className="mt-1 text-[15px]">Ai fost acolo: {hhmm(m.ts)}{m.count !== null && `, ${count(m.count, 'om', 'oameni')}`}</div>
                {!src && <div className="mt-2 text-[14px]" style={{ color: 'var(--text-2)' }}>Clipul apare aici după ce îl aprobă organizatorul.</div>}
              </div>
            </Card>
          )
        })}
      </div>
      <div className="mt-6"><Button onClick={onWrapped}>Vezi Wrapped-ul</Button></div>
    </>
  )
}
