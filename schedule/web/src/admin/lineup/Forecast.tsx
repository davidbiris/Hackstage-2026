// "Prognoză pe scene": one small-multiple line chart per stage (David's crowd forecast through the demo night)
// against the stage's capacity, plus the whole site from the simulation's totals (people on the grounds, and
// those of them walking between places). A summary table and the 5-minute tables are the charts' table view.
import { AlertTriangle } from 'lucide-react'
import { admin, forecastTotals, type ForecastTotals } from '../api'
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
  const totals = useLoad(() => forecastTotals(), world.lineup_version)
  if (!crowd.data) return <StateBox loading={crowd.loading} error={crowd.error} onRetry={crowd.reload} loadingText="Se încarcă prognoza…" />

  const byPoi = new Map<string, CrowdPoint[]>()
  for (const p of crowd.data.points) {
    if (p.kind !== 'forecast') continue
    const a = byPoi.get(p.poi_id) ?? []
    a.push(p)
    byPoi.set(p.poi_id, a)
  }
  const series = (id: string): Pt[] => (byPoi.get(id) ?? []).map((p) => ({ m: toMin(p.ts), count: p.count })).sort((a, b) => a.m - b.m)

  const stageSeries = stages.map((s) => ({ ...s, pts: series(s.id) }))
  const all = stageSeries.flatMap((s) => s.pts)
  if (!all.length) return <p className="m-0" style={{ color: 'var(--text-2)' }}>Prognoza nu are puncte pentru această noapte.</p>
  const sm: [number, number] = [Math.min(...all.map((p) => p.m)), Math.max(...all.map((p) => p.m))]
  const nowMin = now ? toMin(now) : null
  const bands = (stageId: string): SetBand[] => slots.filter((s) => s.stage_id === stageId).map((s) => ({ start: toMin(s.start), end: toMin(s.end), label: s.artist }))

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

      <SiteSection totals={totals.data} loading={totals.loading} error={totals.error} reload={totals.reload} now={nowMin} />

      <SummaryTable rows={stageSeries} />
      <FullTable rows={stageSeries} />
    </div>
  )
}

// ---------- whole site: on the grounds (line) and walking between places (band under it) ----------

const ON_SITE = 'pe teren'
const WALKING = 'pe drum între locuri'

function SiteSection({ totals, loading, error, reload, now }: {
  totals: ForecastTotals | undefined; loading: boolean; error: string | undefined; reload: () => void; now: number | null
}) {
  const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-card)' }
  const title = <h3 className="m-0 text-[16px] font-semibold">Tot festivalul</h3>
  if (!totals) return <section className="p-4" style={card}>{title}<StateBox loading={loading} error={error} onRetry={reload} loadingText="Se încarcă prognoza…" /></section>
  const rows = totals.points.map((p) => ({ m: toMin(p.ts), on: p.on_site, walk: p.walking })).sort((a, b) => a.m - b.m)
  if (!rows.length) return <section className="p-4" style={card}>{title}<p className="m-0 mt-1 text-[14px]" style={{ color: 'var(--text-2)' }}>Prognoza nu are totaluri pentru această noapte.</p></section>
  const site: Pt[] = rows.map((r) => ({ m: r.m, count: r.on }))
  const walking: Pt[] = rows.map((r) => ({ m: r.m, count: r.walk }))
  const domain: [number, number] = [rows[0].m, rows[rows.length - 1].m]
  const peak = rows.reduce((a, b) => (b.on > a.on ? b : a))
  const walkPeak = rows.reduce((a, b) => (b.walk > a.walk ? b : a))
  const swatch = (kind: 'line' | 'band') => (
    <svg width={18} height={12} aria-hidden className="shrink-0">
      {kind === 'band'
        ? <><rect x={0} y={4} width={18} height={8} fill="var(--chart-area-2)" /><line x1={0} x2={18} y1={4} y2={4} stroke="var(--chart-series-2)" strokeWidth={2} /></>
        : <line x1={0} x2={18} y1={6} y2={6} stroke="var(--chart-series)" strokeWidth={2} strokeLinecap="round" />}
    </svg>
  )
  return (
    <section className="p-4 min-w-0" style={{ ...card, opacity: loading ? 0.6 : 1 }}>
      <div className="flex items-baseline justify-between gap-3 mb-1 flex-wrap">
        {title}
        <span className="text-[13px] tabular-nums whitespace-nowrap" style={{ color: 'var(--text-2)' }}>
          vârf {fmtNum(peak.on)} {ON_SITE} la {fmtMin(peak.m)} · {fmtNum(walkPeak.walk)} {WALKING} la {fmtMin(walkPeak.m)}
        </span>
      </div>
      <p className="m-0 mb-2 text-[13px]" style={{ color: 'var(--text-2)' }}>
        Totalurile simulării lui David, din {totals.bin_minutes} în {totals.bin_minutes} minute: câți oameni sunt pe teren și câți dintre ei merg între locuri.
      </p>
      <div className="flex items-center gap-4 mb-1 text-[13px]" style={{ color: 'var(--text-sub)' }}>
        <span className="flex items-center gap-1.5">{swatch('line')}Oameni {ON_SITE}</span>
        <span className="flex items-center gap-1.5">{swatch('band')}Dintre ei, {WALKING}</span>
      </div>
      <ForecastChart pts={site} domain={domain} now={now} label="Prognoza pentru tot festivalul: oameni pe teren și oameni pe drum" name={ON_SITE} under={{ pts: walking, name: WALKING }} />
      <details className="mt-2">
        <summary className="cursor-pointer text-[14px] font-semibold py-1" style={{ color: 'var(--text-sub)' }}>Toate valorile pentru tot festivalul</summary>
        <div className="mt-2 overflow-auto" style={{ maxHeight: 360, border: '1px solid var(--border)', borderRadius: 'var(--r-card)' }}>
          <table className="w-full text-[13px] tabular-nums" style={{ borderCollapse: 'collapse' }}>
            <thead className="sticky top-0" style={{ background: 'var(--surface)', color: 'var(--text-2)' }}>
              <tr><th className="text-left py-2 px-3">Ora</th><th className="text-right py-2 px-3 font-semibold">Pe teren</th><th className="text-right py-2 px-3 font-semibold">Pe drum</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.m} style={{ borderTop: '1px solid var(--border)' }}>
                  <td className="py-1.5 px-3">{fmtMin(r.m)}</td>
                  <td className="text-right py-1.5 px-3">{fmtNum(r.on)}</td>
                  <td className="text-right py-1.5 px-3">{fmtNum(r.walk)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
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
