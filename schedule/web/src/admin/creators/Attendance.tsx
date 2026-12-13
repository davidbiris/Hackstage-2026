// "Prezența serii" inside Creators > În cifre: the night's attendance as GET /api/admin/attendance
// aggregates it. The day, the sets and the visits come from David's simulated day; Nibiru Arena as
// Live ops' cameras counted it is shown apart, every set of it, because that day is a bigger one.
import { attendanceWrap } from '../api'
import { Notice, Panel, usePoll } from '../overview/common'
import { HBars, Tile, shortDate } from '../public/Bars'
import { count, fmtNum } from '../../lib/ro'
import { hhmm } from '../../lib/time'
import { PostText } from './Recap'

const dash = <span style={{ color: 'var(--text-2)' }}>–</span>

export default function Attendance() {
  const q = usePoll(attendanceWrap, 30000)
  const a = q.data
  if (!a) {
    return q.loading ? <p className="text-[14px]" style={{ color: 'var(--text-2)' }}>Se încarcă</p>
      : <Notice>Prezența serii nu răspunde: {q.error}</Notice>
  }
  const best = a.sets[0]
  const visits = a.places.reduce((t, p) => t + p.visits, 0)
  return (
    <div className="flex flex-col gap-5">
      {q.error && <Notice>Nu am putut reîmprospăta: {q.error}</Notice>}
      <div className="grid gap-4 grid-cols-2 min-[1100px]:grid-cols-4">
        <Tile label="Au intrat pe porți" value={a.day.people_through_gates !== null ? fmtNum(a.day.people_through_gates) : dash}>
          Noaptea {a.night}{a.date ? `, ${shortDate(a.date)}` : ''}, din simularea zilei
        </Tile>
        <Tile label="Vârf pe teren" value={a.day.peak_on_site ? fmtNum(a.day.peak_on_site.count) : dash}>
          {a.day.peak_on_site ? `oameni în același timp, la ora ${hhmm(a.day.peak_on_site.ts)}` : 'Nicio zi simulată încă'}
        </Tile>
        <Tile label="Cel mai plin set" value={best ? fmtNum(best.peak) : dash}>
          {best ? <><span className="font-semibold" style={{ color: 'var(--text)' }}>{best.artist}</span>, {best.stage_name}, ora {hhmm(best.peak_ts)}</> : 'Niciun set cu public încă'}
        </Tile>
        <Tile label="Opriri la baruri, mâncare și restul" value={visits ? fmtNum(visits) : dash}>
          {a.places.map((p) => `${fmtNum(p.visits)} ${p.label.toLowerCase()}`).join(', ') || 'Nicio vizită numărată'}
        </Tile>
      </div>

      <div className="grid gap-5 grid-cols-1 min-[1200px]:grid-cols-2 items-start">
        <Panel title="Publicul fiecărui set" note="Cei mai mulți oameni la scenă în timpul setului, primele 10 seturi.">
          <HBars empty="Niciun set cu public încă."
            rows={a.sets.slice(0, 10).map((s) => ({
              key: s.slot_id, label: s.artist, value: s.peak,
              tip: <><span className="font-semibold">{count(s.peak, 'om', 'oameni')}</span><span className="block" style={{ color: 'var(--text-2)' }}>{s.stage_name}, {hhmm(s.start)}–{hhmm(s.end)}, în medie {fmtNum(s.average)}</span></>,
            }))} />
        </Panel>
        <div className="flex flex-col gap-5 min-w-0">
          <Panel title="Scenele" note="Momentul cel mai plin al fiecărei scene și cine cânta atunci.">
            <table className="w-full text-[14px]" style={{ borderCollapse: 'collapse' }}>
              <thead><tr className="text-left text-[13px]" style={{ color: 'var(--text-2)' }}>
                <th className="font-semibold py-1.5 pr-3">Scena</th>
                <th className="font-semibold py-1.5 pr-3">Artist</th>
                <th className="font-semibold py-1.5 pr-3">Ora</th>
                <th className="font-semibold py-1.5 pr-3 text-right">Oameni</th>
                <th className="font-semibold py-1.5 text-right">Din capacitate</th>
              </tr></thead>
              <tbody>{a.stages.map((s) => (
                <tr key={s.stage_id} style={{ borderTop: '1px solid var(--border)' }}>
                  <td className="py-2 pr-3 font-semibold">{s.stage_name}</td>
                  <td className="py-2 pr-3">{s.artist ?? '–'}</td>
                  <td className="py-2 pr-3 tabular-nums">{s.peak_ts ? hhmm(s.peak_ts) : '–'}</td>
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold">{s.peak !== null ? fmtNum(s.peak) : '–'}</td>
                  <td className="py-2 text-right tabular-nums" style={{ color: s.fill !== null && s.fill > 1 ? 'var(--amber)' : undefined }}>{s.fill !== null ? `${Math.round(s.fill * 100)}%` : '–'}</td>
                </tr>
              ))}</tbody>
            </table>
          </Panel>
          <Panel title="Unde s-au oprit oamenii" note="Câți oameni au ajuns la fiecare fel de loc, adunat pe toată seara, și locul cel mai căutat.">
            <table className="w-full text-[14px]" style={{ borderCollapse: 'collapse' }}>
              <thead><tr className="text-left text-[13px]" style={{ color: 'var(--text-2)' }}>
                <th className="font-semibold py-1.5 pr-3">Loc</th>
                <th className="font-semibold py-1.5 pr-3 text-right">Opriri</th>
                <th className="font-semibold py-1.5">Cel mai căutat</th>
              </tr></thead>
              <tbody>{a.places.map((p) => (
                <tr key={p.type} style={{ borderTop: '1px solid var(--border)' }}>
                  <td className="py-2 pr-3 font-semibold">{p.label} <span className="font-normal" style={{ color: 'var(--text-2)' }}>({p.places})</span></td>
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold">{fmtNum(p.visits)}</td>
                  <td className="py-2">{p.busiest ? <>{p.busiest.name} <span style={{ color: 'var(--text-2)' }}>({fmtNum(p.busiest.visits)})</span></> : '–'}</td>
                </tr>
              ))}</tbody>
            </table>
          </Panel>
        </div>
      </div>

      <div className="grid gap-5 grid-cols-1 min-[1200px]:grid-cols-2 items-start">
        {a.camera && (
          <Panel title="Nibiru Arena, numărată de Live ops"
            note={<>Cei mai mulți oameni numărați de camere în timpul fiecărui set{a.camera.attendees !== null && <>, într-o zi cu {fmtNum(a.camera.attendees)} de participanți</>}. E altă zi decât ziua simulată, deci cifrele nu se compară cu cele de mai sus.{a.camera.counting_since && <> Camerele numără de la {hhmm(a.camera.counting_since)}.</>}</>}>
            <table className="w-full text-[14px]" style={{ borderCollapse: 'collapse' }}>
              <thead><tr className="text-left text-[13px]" style={{ color: 'var(--text-2)' }}>
                <th className="font-semibold py-1.5 pr-3">Artist</th>
                <th className="font-semibold py-1.5 pr-3">Set</th>
                <th className="font-semibold py-1.5 pr-3 text-right">Cei mai mulți</th>
                <th className="font-semibold py-1.5 text-right">În medie</th>
              </tr></thead>
              <tbody>{a.camera.sets.map((s) => (
                <tr key={`${s.artist}-${s.start}`} style={{ borderTop: '1px solid var(--border)' }}>
                  <td className="py-2 pr-3 font-semibold">{s.artist}</td>
                  <td className="py-2 pr-3 tabular-nums">
                    {hhmm(s.start)}–{hhmm(s.end)}
                    {s.from && <span className="block text-[13px]" style={{ color: 'var(--text-2)' }}>numărat de la {hhmm(s.from)}</span>}
                    {s.people === null && <span className="block text-[13px]" style={{ color: 'var(--text-2)' }}>înainte să pornească camerele</span>}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold">{s.people !== null ? fmtNum(s.people) : dash}</td>
                  <td className="py-2 text-right tabular-nums">{s.average !== null ? fmtNum(s.average) : dash}</td>
                </tr>
              ))}</tbody>
            </table>
          </Panel>
        )}
        <PostText title="Textul postării" note="„Seara în cifre”, generat de server din cifrele zilei simulate." text={a.post_ro} />
      </div>
    </div>
  )
}
