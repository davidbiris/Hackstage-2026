// Live ops incidents: the simulated scenarios of the day (list, inject, remove) and the day reset.
// Body formats from anomaly-detection/live/api.py: NewScenario { kind, poi_id, start?, duration, params }, Reset { script, seed? }.
import { useMemo, useState } from 'react'
import { errMsg } from '../../api/client'
import { hhmm } from '../../lib/time'
import { useApp } from '../../state/AppContext'
import { live, type LivePoi } from '../api'
import { useAdminClock } from '../clock'
import { Btn, Notice, Panel, usePoll } from '../overview/common'
import Confirm from './Confirm'

/** anomaly-detection/live/sim.py SCENARIO_KINDS */
const KINDS = { flow: ['clog', 'slow_service', 'outage', 'surge', 'exodus'], stage: ['surge', 'show_stopped', 'exodus'] } as const
const KIND_LABEL: Record<string, string> = {
  clog: 'Blocaj treptat', slow_service: 'Servire lentă', outage: 'Oprire completă', surge: 'Aflux mare', exodus: 'Toată lumea pleacă', show_stopped: 'Show oprit',
}
const TYPE_LABEL: Record<string, string> = { stage: 'Scene', gate: 'Porți', toilet: 'Toalete', bar: 'Baruri', food: 'Mâncare', experience: 'Experiențe' }
const TYPE_ORDER = ['stage', 'gate', 'toilet', 'bar', 'food', 'experience']

const field = { background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 10, colorScheme: 'dark' as const }

export default function Incidents() {
  const { online, clock } = useAdminClock()
  const { toast } = useApp()
  const scenarios = usePoll(() => (online ? live.scenarios() : Promise.resolve(null)), online ? 5000 : 0, [online])
  const pois = usePoll(() => (online ? live.pois() : Promise.resolve(null)), 0, [online])
  const byId = useMemo(() => new Map((pois.data ?? []).map((p) => [p.id, p])), [pois.data])
  const [busyId, setBusyId] = useState<string | null>(null)

  const remove = async (id: string) => {
    setBusyId(id)
    try { await live.removeScenario(id); await scenarios.reload() } catch (e) { toast(errMsg(e), 'error') }
    setBusyId(null)
  }

  if (!online) {
    return <Panel title="Incidente Live ops"><Notice>Live ops offline: incidentele simulate nu pot fi citite sau schimbate.</Notice></Panel>
  }

  const minute = clock?.minute ?? 0
  const list = [...(scenarios.data ?? [])].sort((a, b) => a.start - b.start)

  return (
    <Panel title="Incidente Live ops" note="Incidente simulate în ziua Live ops. Detectorul nu le vede direct, doar efectul lor asupra numărătorilor.">
      {scenarios.error && <div className="mb-3"><Notice tone="red">{scenarios.error}</Notice></div>}
      {!list.length ? (
        <div className="text-[14px] mb-4" style={{ color: 'var(--text-2)' }}>Niciun incident programat.</div>
      ) : (
        <table className="w-full text-[14px] mb-5" style={{ borderCollapse: 'collapse' }}>
          <thead><tr className="text-left" style={{ color: 'var(--text-2)' }}>
            <th className="font-semibold py-1.5 pr-3">Interval</th><th className="font-semibold py-1.5 pr-3">Incident</th><th className="font-semibold py-1.5 pr-3">Loc</th><th className="font-semibold py-1.5 pr-3">Stare</th><th />
          </tr></thead>
          <tbody>{list.map((s) => {
            const st = minute < s.start ? 'urmează' : minute < s.end ? 'în desfășurare' : 'încheiat'
            return (
              <tr key={s.id} style={{ borderTop: '1px solid var(--border)' }}>
                <td className="py-2 pr-3 tabular-nums whitespace-nowrap">{hhmm(s.start_ts)}–{hhmm(s.end_ts)}</td>
                <td className="py-2 pr-3">{KIND_LABEL[s.kind] ?? s.kind}</td>
                <td className="py-2 pr-3">{byId.get(s.poi_id)?.name ?? s.poi_id}</td>
                <td className="py-2 pr-3" style={{ color: st === 'în desfășurare' ? 'var(--amber)' : 'var(--text-2)' }}>{st}</td>
                <td className="py-2 text-right"><Btn tone="ghost" disabled={busyId === s.id} onClick={() => remove(s.id)}>Elimină</Btn></td>
              </tr>
            )
          })}</tbody>
        </table>
      )}

      <Inject pois={pois.data ?? []} onAdded={() => void scenarios.reload()} />

      <div className="mt-5 pt-5 flex flex-col gap-3" style={{ borderTop: '1px solid var(--border)' }}>
        <div>
          <div className="text-[15px] font-semibold">Repornește ziua Live ops</div>
          <div className="text-[13px] mt-0.5" style={{ color: 'var(--text-2)' }}>Ceasul rămâne la ora curentă; ziua e recalculată de la 14:00 până acum.</div>
        </div>
        <LiveReset onDone={() => void scenarios.reload()} />
      </div>
    </Panel>
  )
}

function Inject({ pois, onAdded }: { pois: LivePoi[]; onAdded: () => void }) {
  const { toast } = useApp()
  const [poiId, setPoiId] = useState('')
  const [kind, setKind] = useState('')
  const [start, setStart] = useState('')
  const [duration, setDuration] = useState(30)
  const [busy, setBusy] = useState(false)

  const poi = pois.find((p) => p.id === poiId)
  const kinds = poi ? KINDS[poi.type === 'stage' ? 'stage' : 'flow'] : []
  const groups = TYPE_ORDER.map((t) => [t, pois.filter((p) => p.type === t).sort((a, b) => a.name.localeCompare(b.name, 'ro'))] as const).filter(([, l]) => l.length)

  const submit = async () => {
    if (!poi || !kind) return
    setBusy(true)
    try {
      const sc = await live.addScenario({ kind, poi_id: poi.id, duration, ...(start ? { start } : {}) })
      toast(`Incident adăugat: ${KIND_LABEL[sc.kind] ?? sc.kind}, ${hhmm(sc.start_ts)}–${hhmm(sc.end_ts)}`)
      onAdded()
    } catch (e) { toast(errMsg(e), 'error') }
    setBusy(false)
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <div className="text-[15px] font-semibold">Adaugă un incident</div>
      <div className="grid gap-3 grid-cols-2 min-[1500px]:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_auto_auto]">
        <label className="flex flex-col gap-1 text-[13px]" style={{ color: 'var(--text-2)' }}>Loc
          <select value={poiId} onChange={(e) => { setPoiId(e.target.value); setKind('') }} required className="h-9 px-2 text-[14px]" style={field}>
            <option value="">Alege locul</option>
            {groups.map(([t, l]) => (
              <optgroup key={t} label={TYPE_LABEL[t] ?? t}>{l.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[13px]" style={{ color: 'var(--text-2)' }}>Tip
          <select value={kind} onChange={(e) => setKind(e.target.value)} required disabled={!poi} className="h-9 px-2 text-[14px] disabled:opacity-50" style={field}>
            <option value="">{poi ? 'Alege tipul' : 'Întâi locul'}</option>
            {kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[13px]" style={{ color: 'var(--text-2)' }}>Începe la
          <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className="h-9 px-2 text-[14px] tabular-nums" style={field} title="Gol: din minutul următor" />
        </label>
        <label className="flex flex-col gap-1 text-[13px]" style={{ color: 'var(--text-2)' }}>Durată (min)
          <input type="number" min={1} max={240} value={duration} onChange={(e) => setDuration(Math.max(1, +e.target.value || 1))} className="h-9 px-2 w-24 text-[14px] tabular-nums" style={field} />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <Btn type="submit" tone="primary" disabled={busy || !poi || !kind}>Adaugă incidentul</Btn>
        <span className="text-[13px]" style={{ color: 'var(--text-2)' }}>Fără oră de început, pornește din minutul următor.</span>
      </div>
    </form>
  )
}

function LiveReset({ onDone }: { onDone: () => void }) {
  const { toast } = useApp()
  const [script, setScript] = useState<'demo' | 'none'>('demo')
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-1" role="radiogroup" aria-label="Ziua după repornire">
        <Btn pressed={script === 'demo'} onClick={() => setScript('demo')}>Cu incidentele demo</Btn>
        <Btn pressed={script === 'none'} onClick={() => setScript('none')}>Zi normală, fără incidente</Btn>
      </div>
      <div>
        <Confirm label="Repornește ziua" confirmLabel="Da, repornește"
          onConfirm={async () => {
            try { const r = await live.reset(script); toast(`Ziua Live ops a repornit cu ${r.scenarios} incidente.`); onDone() } catch (e) { toast(errMsg(e), 'error') }
          }}>
          {script === 'demo'
            ? 'Incidentele adăugate de mână se pierd și revin cele 7 incidente scriptate. Alertele de până acum sunt recalculate.'
            : 'Toate incidentele se pierd, inclusiv cele 7 scriptate. Ziua devine normală și alertele de până acum dispar.'}
        </Confirm>
      </div>
    </div>
  )
}
