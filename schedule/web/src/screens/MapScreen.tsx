import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
// MOCK until scheduler: queue waits and crowd levels are static demo numbers.
import { crowd_points, level } from '../mock/data'
import { slotDensity, whereAt } from '../lib/plan'
import { FESTIVAL_NOW, hhmm, toMin } from '../lib/time'
import { Walk } from '../components/WalkSegment'
import { Avatar, Card, Pill, Screen } from '../components/ui'
import { CrowdPill, poiIcon, typeLabel } from '../components/poi'
import Sheet from '../components/Sheet'
import { useApp, useEmbed, useFriendFavs, useWorld } from '../state/AppContext'

const MAP_W = 340, MAP_H = 440
const pct = (x: number, y: number) => ({ left: `${(x / MAP_W) * 100}%`, top: `${(y / MAP_H) * 100}%` })

export default function MapScreen() {
  const embed = useEmbed()
  const W = useWorld()
  const { favs, friendsQ } = useApp()
  const { byId } = useFriendFavs()
  const pois = W.pois
  const [q] = useSearchParams()
  const focus = q.get('focus')
  const [sel, setSel] = useState<string | null>(focus && pois.some((p) => p.id === focus) ? focus : null)
  // me: the stage I'm watching at FESTIVAL_NOW, else the first gate (arrival point)
  const meAt = whereAt([...favs], W)?.poi_id ?? (pois.find((p) => p.type === 'gate') ?? pois[0])?.id
  const friends = (friendsQ.data?.friends ?? []).flatMap((f) => { const at = whereAt(byId[f.id] ?? [], W); return at ? [{ f, at: at.poi_id }] : [] })
  const poi = sel ? W.poiById(sel) : null
  const w = poi && meAt ? W.walk(meAt, poi.id) : null
  const nowCrowd = (poi_id: string) => {
    const live = W.slots.find((sl) => sl.stage_id === poi_id && toMin(hhmm(sl.start)) <= toMin(FESTIVAL_NOW) && toMin(FESTIVAL_NOW) < toMin(hhmm(sl.end)))
    if (live) return { density: slotDensity(W.artistById(live.artist_id).popularity), wait_min: 0 }
    return crowd_points.find((x) => x.poi_id === poi_id && x.ts.endsWith('20:15')) ?? { density: 0.2, wait_min: 2 }
  }
  const c = poi ? nowCrowd(poi.id) : null

  return (
    <Screen title="Hartă" embed={embed}>
      <div className="relative w-full" style={{ aspectRatio: `${MAP_W}/${MAP_H}`, background: '#0b0b0f', border: '1px solid var(--border)', borderRadius: 'var(--r-card)', overflow: 'hidden' }}>
        <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="absolute inset-0 w-full h-full">
          
          <g fill="none" stroke="#202028" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round">
            <path d="M170 25 V415" /><path d="M85 95 H250 V120" /><path d="M40 205 H300" /><path d="M70 310 H235" />
            <path d="M85 95 V310" /><path d="M250 120 V300" />
          </g>
          <g fill="none" stroke="#2a2a33" strokeWidth="1.5" strokeDasharray="4 5"><path d="M170 25 V415" /><path d="M40 205 H300" /></g>
        </svg>
        {pois.map((p) => (
          <button key={p.id} onClick={() => setSel(p.id)} aria-label={p.name} className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center active:scale-95"
            style={pct(p.x, p.y)}>
            <span className="grid place-items-center" style={p.id === focus ? { width: 40, height: 40, borderRadius: 14, background: 'var(--accent)', color: '#000', border: '2px solid #fff' } : p.type === 'stage'
              ? { width: 34, height: 34, borderRadius: 12, background: 'var(--accent)', color: '#000' }
              : { width: 26, height: 26, borderRadius: 26, background: 'var(--surface-2)', border: '1px solid #444', color: p.type === 'gate' ? 'var(--green)' : '#fff' }}>
              {poiIcon(p.type, p.type === 'stage' ? 18 : 14)}
            </span>
            <span className="mt-0.5 text-[9.5px] leading-tight text-center font-semibold" style={{ maxWidth: 70, color: p.type === 'stage' ? '#fff' : 'var(--text-2)', textShadow: '0 0 4px #000' }}>{p.name}</span>
          </button>
        ))}
        {friends.map(({ f, at }, i) => {
          const p = W.poiById(at)
          return <div key={f.id} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ ...pct(p.x, p.y), marginLeft: 22 + i * 14, marginTop: -20 }}><Avatar id={f.id} size={24} ring /></div>
        })}
        {meAt && (() => { const p = W.poiById(meAt); return (
          <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ ...pct(p.x, p.y), marginLeft: -22, marginTop: 22 }}>
            <span style={{ display: 'block', width: 16, height: 16, borderRadius: 16, background: 'var(--accent)', border: '3px solid #fff' }} />
          </div>) })()}
      </div>
      <div className="flex gap-3 mt-3 text-[13px] items-center" style={{ color: 'var(--text-2)' }}>
        <span className="flex items-center gap-1"><span style={{ width: 10, height: 10, borderRadius: 10, background: 'var(--accent)' }} /> Tu</span>
        <span className="flex items-center gap-1"><Avatar id={friends[0]?.f.id ?? 'x'} size={16} /> Prieteni</span>
      </div>
      <Sheet open={!!poi} onClose={() => setSel(null)}>
        {poi && c && (
          <div>
            <Pill className="mb-2">{typeLabel[poi.type]}</Pill>
            <h3 className="font-head m-0 mb-3" style={{ fontSize: 24 }}>{poi.name}</h3>
            <div className="flex flex-col gap-2 text-[16px]">
              <Row k="De la tine" v={meAt === poi.id ? 'Ești aici' : w ? <Walk minutes={w.minutes} meters={w.meters} /> : '-'} />
              <Row k="Aglomerație" v={<CrowdPill level={level(c.density)} />} />
              {poi.type !== 'stage' && <Row k="Coadă" v={`~${c.wait_min} min`} />}
            </div>
          </div>
        )}
      </Sheet>
    </Screen>
  )
}
const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div className="flex items-center justify-between py-2" style={{ borderTop: '1px solid var(--border)' }}><span style={{ color: 'var(--text-2)' }}>{k}</span><span>{v}</span></div>
)
export { Card }
