// "Pe scene acum": per stage, the set playing at the live clock time, the next one, and people vs capacity.
import { toMin } from '../../lib/time'
import { Panel, fmtInt } from './common'
import type { OverviewData } from './useOverview'

/** Meter fill by share of capacity: Live ops raises "overcrowding" at 90%. */
const meterColor = (r: number) => (r >= 0.9 ? 'var(--red)' : r >= 0.7 ? 'var(--amber)' : 'var(--accent-avatar)')

export default function StagesNow({ d }: { d: OverviewData }) {
  const { festival, world, state, forecastNow, liveUp, nowMin, now } = d
  const stages = festival.data?.stages ?? []
  const w = world.data
  const artist = (id: string) => w?.artists.find((a) => a.id === id)?.name ?? id

  return (
    <Panel title="Pe scene acum" note={liveUp ? `Oameni acum din Live ops, program din noaptea ${w?.night ?? ''} la ${now}` : `Live ops offline: oameni din prognoză pentru ${now}`}>
      {!stages.length && <div className="text-[14px]" style={{ color: 'var(--text-2)' }}>{festival.error ?? 'Se încarcă'}</div>}
      <div className="flex flex-col">
        {stages.map((st, i) => {
          const slots = (w?.slots ?? []).filter((s) => s.stage_id === st.id).sort((a, b) => toMin(a.start) - toMin(b.start))
          const cur = slots.find((s) => toMin(s.start) <= nowMin && nowMin < toMin(s.end))
          const next = slots.find((s) => toMin(s.start) > nowMin)
          const cap = w?.pois.find((p) => p.id === st.id)?.capacity ?? 0
          const count = liveUp
            ? state.data?.pois.find((p) => p.poi_id === st.id)?.count ?? null
            : forecastNow.data?.points.find((p) => p.poi_id === st.id)?.count ?? null
          const r = count !== null && cap ? count / cap : 0
          return (
            <div key={st.id} className="grid gap-x-6 py-4 items-center grid-cols-[minmax(0,1fr)_minmax(180px,240px)]"
              style={{ borderTop: i ? '1px solid var(--border)' : undefined }}>
              <div className="min-w-0 text-[14px] leading-snug">
                <div className="text-[15px] font-semibold truncate mb-1">{st.name}</div>
                {cur
                  ? <div className="truncate"><span style={{ color: 'var(--text-2)' }}>Acum </span><span className="font-semibold">{artist(cur.artist_id)}</span> <span className="tabular-nums" style={{ color: 'var(--text-2)' }}>{cur.start}–{cur.end}</span></div>
                  : <div style={{ color: 'var(--text-2)' }}>{!next ? 'Programul scenei s-a încheiat' : slots[0] === next ? 'Încă nu a început' : 'Pauză între seturi'}</div>}
                {(cur || next) && <div className="truncate" style={{ color: 'var(--text-2)' }}>
                  {next ? <>Urmează <span style={{ color: 'var(--text-sub)' }}>{artist(next.artist_id)}</span> la <span className="tabular-nums">{next.start}</span></> : 'Ultimul set al serii'}
                </div>}
              </div>
              <div className="min-w-0" title={count !== null && cap ? `${fmtInt(count)} din ${fmtInt(cap)} locuri (${Math.round(r * 100)}%)` : undefined}>
                <div className="flex items-baseline gap-2 text-[13px] mb-1.5">
                  <span className="text-[15px] font-semibold tabular-nums" style={{ color: 'var(--text)' }}>{count !== null ? fmtInt(count) : '–'}</span>
                  <span style={{ color: 'var(--text-2)' }}>din {cap ? fmtInt(cap) : '–'}</span>
                  <span className="ml-auto tabular-nums" style={{ color: 'var(--text-sub)' }}>{count !== null && cap ? `${Math.round(r * 100)}%` : ''}</span>
                </div>
                <div role="meter" aria-label={`Ocupare ${st.name}`} aria-valuemin={0} aria-valuemax={cap || 1} aria-valuenow={count ?? 0}
                  style={{ height: 8, borderRadius: 4, background: `color-mix(in srgb, ${meterColor(r)} 18%, transparent)`, overflow: 'hidden' }}>
                  <div style={{ width: `${Math.min(1, r) * 100}%`, height: '100%', borderRadius: 4, background: meterColor(r), transition: 'width .4s' }} />
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </Panel>
  )
}
