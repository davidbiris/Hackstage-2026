// "În cifre" (spec section 10, drop day): the night's attendance (Attendance.tsx), then the public festival
// recap as GET /api/admin/recap computes it from the moments.
// Every number here is read from the server, never recomputed, so it matches the in-app festival lists.
import { useRef, useState } from 'react'
import { recap, type RecapMoment } from '../api'
import { Btn, Notice, Panel, usePoll } from '../overview/common'
import { HBars, Tile, shortDate } from '../public/Bars'
import { useApp } from '../../state/AppContext'
import { count, fmtNum } from '../../lib/ro'
import { hhmm } from '../../lib/time'
import Attendance from './Attendance'

const dash = <span style={{ color: 'var(--text-2)' }}>–</span>

const heading = (title: string, sub: string) => (
  <div>
    <h2 className="font-head text-[18px] m-0">{title}</h2>
    <p className="m-0 mt-1 text-[13px]" style={{ color: 'var(--text-2)' }}>{sub}</p>
  </div>
)

export default function Recap() {
  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-4">
        {heading('Prezența serii', 'Cifrele de la finalul serii, adunate din simularea zilei și din camerele de la scena principală.')}
        <Attendance />
      </section>
      <section className="flex flex-col gap-4">
        {heading('Momentele serii', 'Momentele din clipurile filmate, cu totalul de oameni de la ora fiecăruia.')}
        <Moments />
      </section>
    </div>
  )
}

function Moments() {
  const q = usePoll(recap, 30000)
  const r = q.data
  if (!r) {
    return q.loading ? <p className="text-[14px]" style={{ color: 'var(--text-2)' }}>Se încarcă</p>
      : <Notice>Recapitularea nu răspunde: {q.error}</Notice>
  }
  const nightDate = (n: number | null | undefined) => shortDate(r.nights.find((x) => x.night === n)?.date)
  const peak = r.nights.find((n) => n.night === r.peak_night)
  const big = r.biggest_moment
  return (
    <div className="flex flex-col gap-5">
      {q.error && <Notice>Nu am putut reîmprospăta: {q.error}</Notice>}
      <div className="grid gap-4 grid-cols-1 min-[900px]:grid-cols-[1fr_1fr_1.6fr]">
        <Tile label="Momente detectate" value={fmtNum(r.total_moments)}>
          {r.nights.length ? r.nights.map((n) => `${fmtNum(n.moments)} în noaptea ${n.night}`).join(', ') : 'Nicio noapte cu momente încă'}
        </Tile>
        <Tile label="Noaptea de vârf" value={r.peak_night ?? dash}>
          {peak ? <>{nightDate(peak.night)}{peak.peak && <>, {count(peak.peak.count, 'om', 'oameni')} la {peak.peak.stage_name}, ora {hhmm(peak.peak.ts)}</>}</> : 'Încă nu există'}
        </Tile>
        <Tile label="Cel mai mare moment" value={big ? fmtNum(big.count) : dash}>
          {big ? <><span className="font-semibold" style={{ color: 'var(--text)' }}>{big.artist}</span>, {big.stage_name}, noaptea {big.night} ({nightDate(big.night)}), ora {hhmm(big.ts)}</> : 'Niciun moment detectat încă'}
        </Tile>
      </div>
      <div className="grid gap-5 grid-cols-1 min-[1200px]:grid-cols-2 items-start">
        <div className="flex flex-col gap-5 min-w-0">
          <TopMoments rows={r.top_moments} />
          <PostText title="Textul postării" note={`„${r.festival_name} în cifre”, generat de server din aceleași cifre.`} text={r.post_ro} />
        </div>
        <Panel title="Artiștii cu cel mai mare public" note="Cel mai mare număr de oameni prinși într-un moment al fiecărui artist, primii 10.">
          <HBars empty="Niciun moment detectat încă."
            rows={r.top_artists_by_crowd.map((a) => ({
              key: a.artist_id, label: a.artist, value: a.peak_count,
              tip: <><span className="font-semibold">{count(a.peak_count, 'om', 'oameni')}</span><span className="block" style={{ color: 'var(--text-2)' }}>noaptea {a.night}, {nightDate(a.night)}</span></>,
            }))} />
        </Panel>
      </div>
    </div>
  )
}

function TopMoments({ rows }: { rows: RecapMoment[] }) {
  return (
    <Panel title="Top 5 momente" note="Momentele cu cei mai mulți oameni, din toate nopțile.">
      {!rows.length ? <p className="m-0 text-[14px]" style={{ color: 'var(--text-2)' }}>Niciun moment detectat încă.</p> : (
        <table className="w-full text-[14px]" style={{ borderCollapse: 'collapse' }}>
          <thead><tr className="text-left text-[13px]" style={{ color: 'var(--text-2)' }}>
            <th className="font-semibold py-1.5 pr-3 text-right" style={{ width: 24 }}>#</th>
            <th className="font-semibold py-1.5 pr-3">Artist</th>
            <th className="font-semibold py-1.5 pr-3">Scena</th>
            <th className="font-semibold py-1.5 pr-3">Noaptea</th>
            <th className="font-semibold py-1.5 pr-3">Ora</th>
            <th className="font-semibold py-1.5 text-right">Oameni</th>
          </tr></thead>
          <tbody>{rows.map((m, i) => (
            <tr key={m.moment_id} style={{ borderTop: '1px solid var(--border)' }}>
              <td className="py-2 pr-3 text-right tabular-nums" style={{ color: 'var(--text-2)' }}>{i + 1}</td>
              <td className="py-2 pr-3 font-semibold">{m.artist}</td>
              <td className="py-2 pr-3">{m.stage_name}</td>
              <td className="py-2 pr-3 tabular-nums">{m.night}</td>
              <td className="py-2 pr-3 tabular-nums">{hhmm(m.ts)}</td>
              <td className="py-2 text-right tabular-nums font-semibold">{fmtNum(m.count)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </Panel>
  )
}

/** A read-only post text with a copy button. */
export function PostText({ title, note, text }: { title: string; note: string; text: string }) {
  const { toast } = useApp()
  const [copied, setCopied] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const copy = async () => {
    let ok = false
    try { await navigator.clipboard.writeText(text); ok = true } catch {
      // Clipboard API refused (no focus or not a secure context): copy from the selected textarea instead.
      area.current?.select()
      try { ok = document.execCommand('copy') } catch { ok = false }
    }
    if (ok) { setCopied(true); setTimeout(() => setCopied(false), 2000); toast('Textul a fost copiat.') }
    else toast('Nu am putut copia. Textul e selectat: copiază-l cu Ctrl+C.', 'error')
  }
  return (
    <Panel title={title} note={note}
      right={<Btn onClick={() => void copy()} disabled={!text}>{copied ? 'Copiat' : 'Copiază'}</Btn>}>
      <textarea ref={area} readOnly value={text} rows={Math.min(14, Math.max(5, text.split('\n').length + 1))}
        aria-label="Textul postării" onFocus={(e) => e.currentTarget.select()}
        className="w-full px-3 py-2 text-[14px] leading-snug outline-none resize-y"
        style={{ background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 10 }} />
    </Panel>
  )
}
