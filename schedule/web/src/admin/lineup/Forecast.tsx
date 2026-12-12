// "Prognoză pe scene": one small-multiple line chart per stage (David's crowd forecast through the demo night)
// against the stage's capacity, plus the sum over every place on the map. A summary table and the full
// 5-minute table are the charts' table view.
import { AlertTriangle } from 'lucide-react'
import { admin } from '../api'
import type { CrowdPoint, WorldData } from '../../api/types'
import { StateBox } from '../../components/ui'
import { fmtMin, toMin } from '../../lib/time'
import ForecastChart, { overRanges, type Pt, type SetBand } from './ForecastChart'
import { fmtNum, useLoad, type NightSlot } from './shared'

export default function Forecast({ world, stages, slots, now }: {
  world: WorldData
  stages: { id: string; name: string; capacity: number }[]
  slots: NightSlot[]
  now: string | null
}) {
  // /api/crowd?poi=<all map ids> returns every 5-minute point of those places in one call.
  const crowd = useLoad(() => admin.crowd({ poi: world.pois.map((p) => p.id) }), world.lineup_version)
  if (!crowd.data) return <StateBox loading={crowd.loading} error={crowd.error} onRetry={crowd.reload} loadingText="Se încarcă prognoza…" />

  const byPoi = new Map<string, CrowdPoint[]>()
  for (const p of crowd.data.points) {
    if (p.kind !== 'forecast') continue
    const a = byPoi.get(p.poi_id) ?? []
    a.push(p)
    byPoi.set(p.poi_id, a)
  }
  const series = (id: string): Pt[] => (byPoi.get(id) ?? []).map((p) => ({ m: toMin(p.ts), count: p.count })).sort((a, b) => a.m - b.m)

  // Site sum per time step, over every place the forecast covers.
  const sum = new Map<number, number>()
  for (const pts of byPoi.values()) for (const p of pts) { const m = toMin(p.ts); sum.set(m, (sum.get(m) ?? 0) + p.count) }
  const site: Pt[] = [...sum].map(([m, count]) => ({ m, count })).sort((a, b) => a.m - b.m)
  if (!site.length) return <p className="m-0" style={{ color: 'var(--text-2)' }}>Prognoza nu are puncte pentru această noapte.</p>

  const stageSeries = stages.map((s) => ({ ...s, pts: series(s.id) }))
  const all = stageSeries.flatMap((s) => s.pts)
  const sm: [number, number] = [Math.min(...all.map((p) => p.m)), Math.max(...all.map((p) => p.m))]
  const siteDomain: [number, number] = [site[0].m, site[site.length - 1].m]
  const nowMin = now ? toMin(now) : null
  const bands = (stageId: string): SetBand[] => slots.filter((s) => s.stage_id === stageId).map((s) => ({ start: toMin(s.start), end: toMin(s.end), label: s.artist }))
  const sitePeak = site.reduce((a, b) => (b.count > a.count ? b : a))

  return (
    <div className="flex flex-col gap-6" style={{ opacity: crowd.loading ? 0.6 : 1 }}>
      <p className="m-0 text-[14px] max-w-[760px]" style={{ color: 'var(--text-2)' }}>
        Câți oameni prognozează simularea lui David la fiecare scenă, din 5 în 5 minute, față de capacitatea scenei.
        Zonele gri sunt seturile, cele roșii sunt intervalele peste capacitate. Fiecare grafic are scara lui.
      </p>
      <div className="grid gap-4 grid-cols-2 max-[1180px]:grid-cols-1">
        {stageSeries.map((s) => {
          const over = overRanges(s.pts, s.capacity)
          const peak = s.pts.reduce((a, b) => (b.count > a.count ? b : a), { m: 0, count: 0 })
          return (
            <section key={s.id} className="p-4 min-w-0" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-card)' }}>
              <div className="flex items-baseline justify-between gap-3 mb-1">
                <h3 className="m-0 text-[16px] font-semibold truncate">{s.name}</h3>
                <span className="text-[13px] tabular-nums whitespace-nowrap" style={{ color: 'var(--text-2)' }}>vârf {fmtNum(peak.count)} la {fmtMin(peak.m)}</span>
              </div>
              <OverNote over={over} />
              <ForecastChart pts={s.pts} domain={sm} capacity={s.capacity} sets={bands(s.id)} now={nowMin} label={`Prognoza la ${s.name}`} />
            </section>
          )
        })}
      </div>

      <section className="p-4 min-w-0" style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-card)' }}>
        <div className="flex items-baseline justify-between gap-3 mb-1">
          <h3 className="m-0 text-[16px] font-semibold">Tot festivalul</h3>
          <span className="text-[13px] tabular-nums whitespace-nowrap" style={{ color: 'var(--text-2)' }}>vârf {fmtNum(sitePeak.count)} la {fmtMin(sitePeak.m)}</span>
        </div>
        <p className="m-0 mb-2 text-[13px]" style={{ color: 'var(--text-2)' }}>
          Suma prognozei pe toate cele {byPoi.size} locuri de pe hartă. Cei aflați pe drum între locuri nu intră aici: totalurile simulării (oameni pe teren, oameni pe drum) nu sunt servite de API.
        </p>
        <ForecastChart pts={site} domain={siteDomain} now={nowMin} label="Prognoza pentru tot festivalul" />
      </section>

      <SummaryTable rows={stageSeries} />
      <FullTable rows={stageSeries} />
    </div>
  )
}

function OverNote({ over }: { over: [number, number][] }) {
  if (!over.length) return <p className="m-0 mb-1 text-[13px]" style={{ color: 'var(--text-2)' }}>Sub capacitate toată noaptea</p>
  const mins = over.reduce((a, [s, e]) => a + e - s, 0)
  return (
    <p className="m-0 mb-1 text-[13px] flex items-start gap-1.5" style={{ color: 'var(--red)' }}>
      <AlertTriangle size={14} className="shrink-0 mt-[2px]" />
      <span>Peste capacitate {mins} min: {over.map(([s, e]) => `${fmtMin(s)}–${fmtMin(e)}`).join(', ')}</span>
    </p>
  )
}

type Row = { id: string; name: string; capacity: number; pts: Pt[] }

function SummaryTable({ rows }: { rows: Row[] }) {
  const th = 'text-left font-semibold py-2 px-3 text-[13px]'
  const td = 'py-2 px-3 text-[14px] tabular-nums'
  return (
    <div className="overflow-x-auto" style={{ border: '1px solid var(--border)', borderRadius: 'var(--r-card)' }}>
      <table className="w-full" style={{ borderCollapse: 'collapse' }}>
        <thead style={{ color: 'var(--text-2)' }}>
          <tr style={{ borderBottom: '1px solid var(--border)' }}>
            <th className={th}>Scenă</th><th className={`${th} text-right`}>Capacitate</th><th className={`${th} text-right`}>Vârf prognozat</th>
            <th className={`${th} text-right`}>Ora vârfului</th><th className={`${th} text-right`}>Minute peste capacitate</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const peak = r.pts.reduce((a, b) => (b.count > a.count ? b : a), { m: 0, count: 0 })
            const over = overRanges(r.pts, r.capacity).reduce((a, [s, e]) => a + e - s, 0)
            return (
              <tr key={r.id} style={{ borderTop: '1px solid var(--border)' }}>
                <td className={`${td} font-semibold`} style={{ fontVariantNumeric: 'normal' }}>{r.name}</td>
                <td className={`${td} text-right`}>{fmtNum(r.capacity)}</td>
                <td className={`${td} text-right`}>{fmtNum(peak.count)} <span style={{ color: 'var(--text-2)' }}>({r.capacity ? Math.round((peak.count / r.capacity) * 100) : 0}%)</span></td>
                <td className={`${td} text-right`}>{fmtMin(peak.m)}</td>
                <td className={`${td} text-right`} style={{ color: over ? 'var(--red)' : undefined }}>{over || '0'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function FullTable({ rows }: { rows: Row[] }) {
  const times = [...new Set(rows.flatMap((r) => r.pts.map((p) => p.m)))].sort((a, b) => a - b)
  const at = rows.map((r) => new Map(r.pts.map((p) => [p.m, p.count])))
  return (
    <details>
      <summary className="cursor-pointer text-[14px] font-semibold py-1" style={{ color: 'var(--text-sub)' }}>Toate valorile, din 5 în 5 minute</summary>
      <div className="mt-2 overflow-auto" style={{ maxHeight: 420, border: '1px solid var(--border)', borderRadius: 'var(--r-card)' }}>
        <table className="w-full text-[13px] tabular-nums" style={{ borderCollapse: 'collapse' }}>
          <thead className="sticky top-0" style={{ background: 'var(--surface)', color: 'var(--text-2)' }}>
            <tr><th className="text-left py-2 px-3">Ora</th>{rows.map((r) => <th key={r.id} className="text-right py-2 px-3 font-semibold">{r.name}</th>)}</tr>
          </thead>
          <tbody>
            {times.map((m) => (
              <tr key={m} style={{ borderTop: '1px solid var(--border)' }}>
                <td className="py-1.5 px-3">{fmtMin(m)}</td>
                {rows.map((r, i) => {
                  const v = at[i].get(m)
                  return <td key={r.id} className="text-right py-1.5 px-3" style={{ color: v !== undefined && r.capacity && v > r.capacity ? 'var(--red)' : undefined }}>{v === undefined ? '' : fmtNum(v)}</td>
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
