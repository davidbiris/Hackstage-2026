// "Alerte active": the five most urgent active alerts, each with a way into the Live ops tab at its place.
import { useNavigate } from 'react-router-dom'
import { hhmm } from '../../lib/time'
import { Btn, Panel, SevTag, byUrgency, placeNamer } from './common'
import type { OverviewData } from './useOverview'

export default function AlertsTop({ d }: { d: OverviewData }) {
  const nav = useNavigate()
  const { liveUp, alerts, livePois, world } = d
  const name = placeNamer(livePois.data, world.data?.pois)
  const list = [...(alerts.data ?? [])].sort(byUrgency)
  const top = list.slice(0, 5)

  return (
    <Panel title="Alerte active" note={liveUp && list.length > 5 ? `Primele 5 din ${list.length}, după gravitate` : 'După gravitate, cele mai noi întâi'}>
      {!liveUp ? (
        <div className="text-[14px]" style={{ color: 'var(--text-2)' }}>Live ops offline: alertele apar aici când serverul pornește din nou.</div>
      ) : !top.length ? (
        <div className="text-[14px]" style={{ color: 'var(--text-2)' }}>Nicio alertă activă acum.</div>
      ) : (
        <ul className="m-0 p-0 list-none flex flex-col">
          {top.map((a, i) => (
            <li key={a.id} className="py-3 flex flex-col gap-1.5" style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
              <div className="flex items-center gap-2 min-w-0">
                <SevTag s={a.severity} />
                <span className="text-[15px] font-semibold truncate">{name(a.poi_id)}</span>
                <span className="ml-auto text-[12px] tabular-nums shrink-0" style={{ color: 'var(--text-2)' }}>de la {hhmm(a.ts)}</span>
              </div>
              <div className="text-[14px] leading-snug">{a.message}</div>
              <div className="text-[13px] leading-snug" style={{ color: 'var(--text-sub)' }}><span style={{ color: 'var(--text-2)' }}>Acțiune: </span>{a.action}</div>
              <div><Btn onClick={() => nav(`/admin/live?poi=${encodeURIComponent(a.poi_id)}`)}>Deschide în Live ops</Btn></div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
