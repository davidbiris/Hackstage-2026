// Demo controls: the Live ops festival clock, the Wrapped and test-clips switches and the demo data reset.
import { useEffect, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { errMsg } from '../../api/client'
import { fmtMin, hhmm, toMin } from '../../lib/time'
import { useApp } from '../../state/AppContext'
import { admin, type ClockChange, type DemoReset, type DemoSettings } from '../api'
import { useAdminClock } from '../clock'
import { Btn, Notice, Panel, usePoll } from '../overview/common'
import Confirm from './Confirm'

const SPEEDS = [1, 5, 15]
/** The speed is festival minutes per real second, so the clock Live ops starts with (one festival minute
 *  per real minute) is 1/60: a long fraction that says nothing as a number. */
const speedText = (speed: number) => {
  if (Math.abs(speed * 60 - 1) < 0.01) return 'timp real'
  const n = speed.toLocaleString('ro-RO', { maximumFractionDigits: 1 })
  return `${n}× (${n} min de festival pe secundă)`
}
/** The last minute of the Live ops day: one before `day_end` ("HH:MM" or ISO), where the night's last sets have ended. */
const lastMinute = (dayEnd: string) => fmtMin(toMin(dayEnd) - 1)

export function ClockControls() {
  const { clock, online, now, setClock } = useAdminClock()
  const { toast } = useApp()
  const [busy, setBusy] = useState(false)
  const [time, setTime] = useState('')
  const change = async (c: ClockChange) => {
    setBusy(true)
    try { await setClock(c) } catch (e) { toast(errMsg(e), 'error') }
    setBusy(false)
  }

  return (
    <Panel title="Ceasul festivalului" note="Ceasul Live ops: îl folosesc toate tab-urile din dashboard și harta alertelor.">
      {!online || !clock ? (
        <Notice>Live ops offline: ceasul nu poate fi controlat. Dashboardul folosește ora demo {now}.</Notice>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-baseline gap-3">
            <span className="text-[32px] leading-none font-semibold tabular-nums" style={{ fontFamily: 'var(--font-head)' }}>{now}</span>
            <span className="text-[14px]" style={{ color: 'var(--text-2)' }}>
              {clock.running ? `merge, ${speedText(clock.speed)}` : 'oprit'}. Ziua Live ops: {hhmm(clock.day_start)}–{hhmm(clock.day_end)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Btn tone="outline" disabled={busy} onClick={() => change({ running: !clock.running })}>
              {clock.running ? <><Pause size={15} />Pauză</> : <><Play size={15} />Pornește</>}
            </Btn>
            <div className="flex gap-1" role="group" aria-label="Viteza ceasului">
              {SPEEDS.map((s) => <Btn key={s} disabled={busy} pressed={clock.speed === s} onClick={() => change({ speed: s })}>{s}×</Btn>)}
            </div>
          </div>
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (time) void change({ time }) }}>
            <label className="text-[14px]" style={{ color: 'var(--text-2)' }} htmlFor="jump-time">Sari la ora</label>
            <input id="jump-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} required
              className="h-9 px-2 text-[14px] tabular-nums" style={{ background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 10, colorScheme: 'dark' }} />
            <Btn type="submit" disabled={busy || !time}>Sari</Btn>
            <Btn disabled={busy} onClick={() => change({ time: lastMinute(clock.day_end) })} title={`Sare la ${lastMinute(clock.day_end)}, sfârșitul zilei Live ops`}>Sfârșitul serii</Btn>
          </form>
          <div className="text-[13px]" style={{ color: 'var(--text-2)' }}>Orele dinainte de 12:00 sunt după miezul nopții. Live ops oprește ziua la {hhmm(clock.day_end)}.</div>
        </div>
      )}
    </Panel>
  )
}

export function AppDemo() {
  const { toast } = useApp()
  const demo = usePoll(admin.demo, 0)
  const [busy, setBusy] = useState(false)
  const [cleared, setCleared] = useState<DemoReset['cleared'] | null>(null)
  useEffect(() => { if (cleared) { const t = setTimeout(() => setCleared(null), 15000); return () => clearTimeout(t) } }, [cleared])

  const on = demo.data?.wrapped_released ?? false
  const testClips = demo.data?.test_clips ?? false
  const set = async (patch: Partial<DemoSettings>) => {
    setBusy(true)
    try { demo.setData(await admin.setDemo(patch)) } catch (e) { toast(errMsg(e), 'error') }
    setBusy(false)
  }
  const sw = (checked: boolean, labelId: string, onClick: () => void) => (
    <button role="switch" aria-checked={checked} aria-labelledby={labelId} disabled={busy || !demo.data} onClick={onClick}
      className="ml-auto shrink-0 relative disabled:opacity-40" style={{ width: 46, height: 26, borderRadius: 13, background: checked ? 'var(--accent)' : 'var(--surface-2)', border: '1px solid var(--border)' }}>
      <span aria-hidden style={{ position: 'absolute', top: 2, left: checked ? 22 : 2, width: 20, height: 20, borderRadius: 10, background: checked ? 'var(--on-accent)' : 'var(--text-2)', transition: 'left .15s' }} />
    </button>
  )

  return (
    <Panel title="Aplicația participanților">
      <div className="flex items-start gap-4">
        <div className="min-w-0">
          <div className="text-[15px] font-semibold" id="wrapped-label">Wrapped lansat</div>
          <div className="text-[13px] mt-0.5" style={{ color: 'var(--text-2)' }}>
            {demo.error ? demo.error : on ? 'Cardul Wrapped apare pe ecranul principal al aplicației.' : 'Cardul Wrapped e ascuns în aplicație.'}
          </div>
        </div>
        {sw(on, 'wrapped-label', () => void set({ wrapped_released: !on }))}
      </div>

      <div className="mt-5 pt-5 flex items-start gap-4" style={{ borderTop: '1px solid var(--border)' }}>
        <div className="min-w-0">
          <div className="text-[15px] font-semibold" id="test-clips-label">Clipuri de test în aplicație</div>
          <div className="text-[13px] mt-0.5" style={{ color: 'var(--text-2)' }}>
            {testClips
              ? 'Clipurile fără drepturi confirmate pot fi aprobate în Creators și apar în aplicație, marcate „Clip de test”. Nu pot fi publicate.'
              : 'Clipurile fără drepturi confirmate rămân drafturi în Creators și nu apar în aplicație.'}
          </div>
        </div>
        {sw(testClips, 'test-clips-label', () => void set({ test_clips: !testClips }))}
      </div>

      <div className="mt-5 pt-5 flex flex-col gap-3" style={{ borderTop: '1px solid var(--border)' }}>
        <div>
          <div className="text-[15px] font-semibold">Resetează datele demo</div>
          <div className="text-[13px] mt-0.5" style={{ color: 'var(--text-2)' }}>Pune aplicația înapoi la începutul demo-ului, fără să atingă conturile.</div>
        </div>
        <div>
          <Confirm label="Resetează datele demo" confirmLabel="Da, resetează"
            onConfirm={async () => { try { setCleared((await admin.resetDemo()).cleared); toast('Datele demo au fost resetate.') } catch (e) { toast(errMsg(e), 'error') } }}>
            <div className="font-semibold mb-1">Șterge</div>
            <div>răspunsurile din cardul de seară (seturi confirmate, nopți răspunse), modificările făcute în Creators (aprobări, respingeri, texte editate) și evenimentele Wrapped (deschideri, distribuiri).</div>
            <div className="font-semibold mt-2 mb-1">Păstrează</div>
            <div>utilizatorii, prieteniile, grupurile și favoritele. Participanții din simulare revin la seturile la care au fost în simulare.</div>
          </Confirm>
        </div>
        {cleared && (
          <div className="text-[13px]" style={{ color: 'var(--text-sub)' }}>
            Șterse: {cleared.attendance} seturi confirmate, {cleared.attendance_nights} nopți răspunse, {cleared.content_overrides} modificări Creators, {cleared.wrapped_events} evenimente Wrapped.
          </div>
        )}
      </div>
    </Panel>
  )
}
