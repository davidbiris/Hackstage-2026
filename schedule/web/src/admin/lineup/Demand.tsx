// "Cerere și conflicte": the demand signal from favorites (top artists, demo night) and the fan clashes of a
// night, the base plan's "fan clashes as an organizer metric".
import { useState } from 'react'
import { admin, type AggregateRow, type ClashPair } from '../api'
import type { WorldData } from '../../api/types'
import { StateBox } from '../../components/ui'
import { toMin } from '../../lib/time'
import { fans, fmtNum, useLoad, type NightSlot } from './shared'

const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-card)' }

export function TopArtists({ world, agg, slots, stageName }: { world: WorldData; agg: AggregateRow[]; slots: NightSlot[]; stageName: (id: string) => string }) {
  const [hover, setHover] = useState<string | null>(null)
  const names = new Map(world.artists.map((a) => [a.id, a.name]))
  const rows = [...agg].sort((a, b) => b.count - a.count || (names.get(a.artist_id) ?? '').localeCompare(names.get(b.artist_id) ?? '')).slice(0, 12)
  const max = Math.max(1, ...rows.map((r) => r.count))
  const total = agg.reduce((a, r) => a + r.count, 0)
  return (
    <section className="p-5 min-w-0" style={card}>
      <h3 className="m-0 text-[16px] font-semibold">Cei mai doriți artiști</h3>
      <p className="m-0 mt-1 mb-4 text-[13px]" style={{ color: 'var(--text-2)' }}>
        Câți utilizatori au pus fiecare artist la favorite în noaptea 3 ({fmtNum(agg.length)} artiști, {fmtNum(total)} favorite).
      </p>
      {!rows.length && <p className="m-0 text-[14px]" style={{ color: 'var(--text-2)' }}>Nimeni nu are încă favorite.</p>}
      <ul className="m-0 p-0 list-none flex flex-col gap-1">
        {rows.map((r) => {
          const slot = slots.find((s) => s.artist_id === r.artist_id)
          const name = names.get(r.artist_id) ?? r.artist_id
          const on = hover === r.artist_id
          return (
            <li key={r.artist_id} tabIndex={0} className="relative grid items-center gap-3 py-1" style={{ gridTemplateColumns: 'minmax(96px, 150px) 1fr' }}
              onPointerEnter={() => setHover(r.artist_id)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(r.artist_id)} onBlur={() => setHover(null)}
              aria-label={`${name}: ${fans(r.count)}${slot ? `, ${stageName(slot.stage_id)} ${slot.start}–${slot.end}` : ''}`}>
              <span className="text-[14px] truncate" title={name}>{name}</span>
              <span className="flex items-center gap-2 min-w-0">
                <span style={{
                  width: `calc((100% - 48px) * ${r.count / max})`, minWidth: 4, height: 18, borderRadius: '0 4px 4px 0',
                  background: 'var(--chart-series)', filter: on ? 'brightness(1.2)' : undefined,
                }} />
                <span className="text-[13px] tabular-nums" style={{ color: 'var(--text-sub)' }}>{r.count}</span>
              </span>
              {on && slot && (
                <span className="absolute z-10 px-3 py-2 text-[13px] whitespace-nowrap pointer-events-none" style={{ left: 160, top: -46, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8 }}>
                  <span className="font-bold">{fans(r.count)}</span>
                  <span className="block" style={{ color: 'var(--text-2)' }}>{stageName(slot.stage_id)}, {slot.start}–{slot.end}</span>
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function Clashes({ night, slots, world, stageName }: { night: number; slots: NightSlot[]; world: WorldData; stageName: (id: string) => string }) {
  const clashes = useLoad(() => admin.clashes(night), night)
  const stats = useLoad(() => admin.stats())
  if (!clashes.data) return <StateBox loading={clashes.loading} error={clashes.error} onRetry={clashes.reload} loadingText="Se încarcă conflictele…" />
  const c = clashes.data
  const inferred = stats.data?.confirmations.find((x) => x.night === night)?.inferred_users
  const bySlot = new Map(slots.map((s) => [s.id, s]))
  const walk = (a: string, b: string) => {
    const i = world.walk.ids.indexOf(a), j = world.walk.ids.indexOf(b)
    return i < 0 || j < 0 ? null : world.walk.minutes[i][j]
  }
  const detail = (p: ClashPair) => {
    const a = bySlot.get(p.slot_a), b = bySlot.get(p.slot_b)
    if (!a || !b) return p.kind === 'overlap' ? 'Se suprapun' : 'Prea departe de mers'
    if (p.kind === 'overlap') {
      const o = Math.min(toMin(a.end), toMin(b.end)) - Math.max(toMin(a.start), toMin(b.start))
      return `Se suprapun ${o} min`
    }
    const gap = toMin(b.start) - toMin(a.end)
    const w = walk(p.stage_a, p.stage_b)
    return `Prea departe: pauză ${gap} min, drum ${w === null ? '?' : Math.round(w)} min`
  }
  const one = c.fans_with_clash === 1
  return (
    <section className="p-5 min-w-0" style={{ ...card, opacity: clashes.loading ? 0.6 : 1 }}>
      <h3 className="m-0 text-[16px] font-semibold">Conflicte între favorite, noaptea {c.night}</h3>
      <div className="mt-3 flex items-baseline gap-3 flex-wrap">
        <span style={{ fontSize: 56, fontWeight: 800, lineHeight: 1 }}>{fmtNum(c.fans_with_clash)}</span>
        <span className="text-[18px] font-semibold">{one ? 'fan își pierde' : 'fani își pierd'} un favorit</span>
      </div>
      <p className="m-0 mt-2 mb-4 text-[13px] max-w-[640px]" style={{ color: 'var(--text-2)' }}>
        {inferred !== undefined ? `Din ${fans(inferred)} cu cel puțin un set în program în noaptea asta. ` : ''}
        Doi favoriți se ciocnesc când seturile se suprapun sau când pauza dintre ele e mai scurtă decât drumul pe jos între scene.
      </p>
      {!c.pairs.length ? (
        <p className="m-0 text-[14px]" style={{ color: 'var(--text-sub)' }}>Niciun conflict în noaptea asta: fiecare fan își poate vedea toți favoriții.</p>
      ) : (
        <div className="overflow-x-auto" style={{ border: '1px solid var(--border)', borderRadius: 10 }}>
          <table className="w-full" style={{ borderCollapse: 'collapse' }}>
            <thead style={{ color: 'var(--text-2)' }}>
              <tr className="text-[13px]">
                <th className="text-left font-semibold py-2 px-3">Primul set</th>
                <th className="text-left font-semibold py-2 px-3">Al doilea set</th>
                <th className="text-left font-semibold py-2 px-3">Problema</th>
                <th className="text-right font-semibold py-2 px-3">Fani</th>
              </tr>
            </thead>
            <tbody>
              {c.pairs.slice(0, 15).map((p) => (
                <tr key={`${p.slot_a}-${p.slot_b}`} style={{ borderTop: '1px solid var(--border)' }}>
                  <td className="py-2 px-3"><SetCell artist={p.artist_a} stage={stageName(p.stage_a)} slot={bySlot.get(p.slot_a)} /></td>
                  <td className="py-2 px-3"><SetCell artist={p.artist_b} stage={stageName(p.stage_b)} slot={bySlot.get(p.slot_b)} /></td>
                  <td className="py-2 px-3 text-[14px]">{detail(p)}</td>
                  <td className="py-2 px-3 text-right text-[15px] font-semibold tabular-nums">{fmtNum(p.fans)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {c.pairs.length > 15 && <p className="m-0 px-3 py-2 text-[13px]" style={{ color: 'var(--text-2)', borderTop: '1px solid var(--border)' }}>Încă {c.pairs.length - 15} perechi cu mai puțini fani.</p>}
        </div>
      )}
    </section>
  )
}

function SetCell({ artist, stage, slot }: { artist: string; stage: string; slot?: NightSlot }) {
  return (
    <div className="min-w-0">
      <div className="text-[14px] font-semibold">{artist}</div>
      <div className="text-[13px] tabular-nums" style={{ color: 'var(--text-2)' }}>{stage}{slot ? `, ${slot.start}–${slot.end}` : ''}</div>
    </div>
  )
}

export function SwapPlaceholder() {
  return (
    <section className="p-5" style={{ ...card, background: 'transparent', borderStyle: 'dashed' }}>
      <h3 className="m-0 text-[16px] font-semibold">Rocadă și sugestii AI</h3>
      <p className="m-0 mt-1 text-[14px] max-w-[680px]" style={{ color: 'var(--text-2)' }}>
        În lucru la David. Aici vor apărea vederea de rocadă (alegi două seturi, le schimbi scena sau ora și compari înainte și după),
        scorul lineup-ului (aglomerare plus conflicte între favorite) și primele trei rocade sugerate de AI, fiecare cu motivul ei.
      </p>
    </section>
  )
}
