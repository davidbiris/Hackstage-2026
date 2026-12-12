// Top row of Acasă: people counted now by Live ops, active alerts, drafts waiting, night confirmations.
import type { ReactNode } from 'react'
import { SEV_ORDER, SEV_LABEL, sevColor, fmtInt } from './common'
import type { OverviewData } from './useOverview'

function Tile({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="p-5 flex flex-col gap-2 min-w-0" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14 }}>
      <div className="text-[14px] font-semibold" style={{ color: 'var(--text-2)' }}>{label}</div>
      <div className="text-[32px] leading-none font-semibold" style={{ fontFamily: 'var(--font-head)' }}>{value}</div>
      {children && <div className="text-[13px] leading-snug" style={{ color: 'var(--text-2)' }}>{children}</div>}
    </div>
  )
}

const dash = <span style={{ color: 'var(--text-2)' }}>–</span>

export default function StatTiles({ d }: { d: OverviewData }) {
  const { liveUp, liveTotal, alerts, stats, festival } = d

  // People: the Live ops count, or nothing while Live ops is offline.
  const people = (
    <Tile label="Oameni în locurile monitorizate" value={liveTotal !== null ? fmtInt(liveTotal) : dash}>
      {liveTotal === null && 'Nicio numărătoare'}
    </Tile>
  )

  // Alerts
  const counts = { critical: 0, warning: 0, info: 0 }
  for (const a of alerts.data ?? []) counts[a.severity]++
  const alertTile = (
    <Tile label="Alerte active" value={liveUp && alerts.data ? fmtInt(alerts.data.length) : dash}>
      {liveUp && alerts.data ? (
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          {SEV_ORDER.map((s) => (
            <span key={s} className="inline-flex items-center gap-1.5">
              <span aria-hidden style={{ width: 8, height: 8, borderRadius: 2, background: sevColor(s) }} />
              {SEV_LABEL[s]} <span className="font-semibold" style={{ color: 'var(--text)' }}>{counts[s]}</span>
            </span>
          ))}
        </span>
      ) : 'Indisponibile cât timp Live ops e offline'}
    </Tile>
  )

  // Drafts
  const c = stats.data?.content
  const drafts = (
    <Tile label="Drafturi de aprobat" value={c ? fmtInt(c.draft) : dash}>
      {c ? <>Aprobate {c.approved}, publicate {c.published}</> : stats.error ?? 'Se încarcă'}
    </Tile>
  )

  // Confirmations: the last night before the demo night (the demo night is still running).
  const demo = festival.data?.demo_night
  const rows = stats.data?.confirmations ?? []
  const before = rows.filter((r) => demo === undefined || r.night < demo).sort((a, b) => b.night - a.night)[0]
  // A one-night festival has no earlier night: show the night itself.
  const last = before ?? rows.find((r) => r.night === demo)
  const tonight = before ? rows.find((r) => r.night === demo) : undefined
  const conf = (
    <Tile label={last ? `Au confirmat noaptea ${last.night}` : 'Confirmări'} value={last ? `${Math.round(last.rate * 100)}%` : dash}>
      {last ? <>{last.confirmed_users} din {last.inferred_users} participanți{tonight && <><br />Noaptea {tonight.night} până acum: {tonight.confirmed_users} din {tonight.inferred_users}</>}</> : 'Nicio noapte încheiată'}
    </Tile>
  )

  return <div className="grid gap-4 grid-cols-2 min-[1100px]:grid-cols-4">{people}{alertTile}{drafts}{conf}</div>
}
