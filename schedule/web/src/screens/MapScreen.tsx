import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import { useQuery } from '../api/query'
import type { Poi, PoiType } from '../api/types'
import { useCrowdNow } from '../lib/crowd'
import { whereAt } from '../lib/plan'
import { toMin } from '../lib/time'
import { Walk } from '../components/WalkSegment'
import { Avatar, Card, Pill, Screen } from '../components/ui'
import { CrowdPill, poiIcon, typeLabel } from '../components/poi'
import Sheet from '../components/Sheet'
import { useApp, useEmbed, useFriendFavs, useWorld } from '../state/AppContext'
import { useNow } from '../state/LiveClock'

/** Drawn and tappable; the other on-site types are faint dots; transport points outside are left out. */
const SHOWN: PoiType[] = ['stage', 'gate', 'bar', 'food', 'toilet']
const FAINT: PoiType[] = ['experience', 'shop', 'service']
const DOT: Partial<Record<PoiType, string>> = { bar: 'var(--map-bar)', food: 'var(--map-food)', toilet: 'var(--map-toilet)' }
const AREA_FILL: Record<string, string> = {
  site: 'var(--map-site)', lawn: 'var(--map-lawn)', plaza: 'var(--map-venue)', venue: 'var(--map-venue)', stalls: 'var(--map-venue)',
  stage: 'color-mix(in srgb, var(--accent) 18%, transparent)', audience: 'color-mix(in srgb, var(--accent) 8%, transparent)',
}
const PAD = 33 // metres around the shown places: on a 390 px phone the gates in the corners keep a whole 44 px tap area

export default function MapScreen() {
  const embed = useEmbed()
  const W = useWorld()
  const { favs, friendsQ } = useApp()
  const { byId } = useFriendFavs()
  const mapQ = useQuery('map', api.map)
  const now = useNow()
  const crowd = useCrowdNow()
  const shown = W.pois.filter((p) => SHOWN.includes(p.type))
  const faint = W.pois.filter((p) => FAINT.includes(p.type))
  const [q] = useSearchParams()
  const focus = q.get('focus')
  const [sel, setSel] = useState<string | null>(focus && shown.some((p) => p.id === focus) ? focus : null)
  // ?focus= comes from "Vezi pe hartă" in the artist list; follow it too if it changes while the map is open.
  useEffect(() => { if (focus && W.pois.some((p) => p.id === focus && SHOWN.includes(p.type))) setSel(focus) }, [focus, W])

  // Fit the shown places (David's metre coordinates) into the box.
  const xs = shown.map((p) => p.x), ys = shown.map((p) => p.y)
  const vx = Math.min(...xs) - PAD, vy = Math.min(...ys) - PAD
  const vw = Math.max(...xs) + PAD - vx, vh = Math.max(...ys) + PAD - vy
  const pct = (x: number, y: number) => ({ left: `${((x - vx) / vw) * 100}%`, top: `${((y - vy) / vh) * 100}%` })

  // me: the stage my schedule puts me at the festival clock's now, else the first gate (arrival point). No location tracking.
  const meAt = whereAt([...favs], W, now)?.poi_id ?? (W.pois.find((p) => p.type === 'gate') ?? W.pois[0])?.id
  const friends = (friendsQ.data?.friends ?? []).flatMap((f) => { const at = whereAt(byId[f.id] ?? [], W, now); return at ? [{ f, at: at.poi_id }] : [] })
  const poi = sel ? W.poiById(sel) : null
  const w = poi && meAt ? W.walk(meAt, poi.id) : null
  const c = poi ? crowd.at(poi.id) : null
  const liveOn = (stageId: string) => W.slots.find((s) => s.stage_id === stageId && toMin(s.start) <= toMin(now) && toMin(now) < toMin(s.end))
  const live = poi?.type === 'stage' ? liveOn(poi.id) : undefined
  const stages = shown.filter((p) => p.type === 'stage')

  const marker = (p: Poi) => {
    const big = p.id === focus || p.id === sel
    if (p.type === 'stage') return { width: big ? 34 : 28, height: big ? 34 : 28, borderRadius: 10, background: 'var(--accent)', color: 'var(--on-accent)', border: big ? '2px solid var(--text)' : undefined }
    if (p.type === 'gate') return { width: big ? 26 : 22, height: big ? 26 : 22, borderRadius: 22, background: 'var(--surface-2)', border: `1px solid ${big ? 'var(--text)' : 'var(--map-marker-border)'}`, color: 'var(--green)' }
    return { width: big ? 12 : 8, height: big ? 12 : 8, borderRadius: 12, background: DOT[p.type], border: `1px solid ${big ? 'var(--text)' : 'var(--map-bg)'}` }
  }

  return (
    <Screen title="Hartă" embed={embed}>
      <div className="relative w-full" style={{ aspectRatio: `${vw}/${vh}`, background: 'var(--map-bg)', border: '1px solid var(--border)', borderRadius: 'var(--r-card)', overflow: 'hidden' }}>
        <svg viewBox={`${vx} ${vy} ${vw} ${vh}`} preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
          {mapQ.data?.areas.map((a, i) => !AREA_FILL[a.kind] ? null : a.circle
            ? <circle key={i} cx={a.circle.x} cy={a.circle.y} r={a.circle.r} style={{ fill: AREA_FILL[a.kind] }} />
            : a.polygon && <polygon key={i} points={a.polygon.map((p) => p.join(',')).join(' ')} style={{ fill: AREA_FILL[a.kind] }} />)}
          <g fill="none" strokeLinecap="round" style={{ stroke: 'var(--map-road)' }} strokeWidth="7">
            {mapQ.data?.roads.map(([x1, y1, x2, y2], i) => <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />)}
          </g>
          <g fill="none" style={{ stroke: 'var(--map-road-dash)' }} strokeWidth="1" strokeDasharray="3 4" vectorEffect="non-scaling-stroke">
            {mapQ.data?.roads.map(([x1, y1, x2, y2], i) => <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} vectorEffect="non-scaling-stroke" />)}
          </g>
          {faint.map((p) => <circle key={p.id} cx={p.x} cy={p.y} r="2" style={{ fill: 'var(--map-faint)' }} opacity=".45" />)}
        </svg>
        {/* A 44 px tap area around each stage and gate. It lies under every marker, so it never takes a tap
            from a bar, food or toilet dot beside it; the marker button above stays the one for keyboard and screen reader. */}
        {shown.filter((p) => p.type === 'stage' || p.type === 'gate').map((p) => (
          <div key={p.id} aria-hidden onClick={() => setSel(p.id)} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ ...pct(p.x, p.y), width: 44, height: 44 }} />
        ))}
        {[...shown].sort((a, b) => rank(a.type) - rank(b.type)).map((p) => (
          <button key={p.id} onClick={() => setSel(p.id)} aria-label={p.name} className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center active:scale-95"
            style={{ ...pct(p.x, p.y), minWidth: 18, minHeight: 18, justifyContent: 'center' }}>
            <span className="grid place-items-center" style={marker(p)}>
              {(p.type === 'stage' || p.type === 'gate') && poiIcon(p.type, p.type === 'stage' ? 15 : 12)}
            </span>
            {p.type === 'stage' && (
              // Wide enough for the longest stage name on two lines. It lets taps through: the name lies over
              // the dots below the stage, and those have to stay tappable.
              <span className="absolute top-full mt-0.5 text-[12px] leading-tight text-center font-semibold pointer-events-none" style={{ width: 108, color: 'var(--text)', textShadow: '0 0 4px var(--shadow)' }}>{p.name}</span>
            )}
          </button>
        ))}
        {friends.map(({ f, at }, i) => {
          const p = W.poiById(at)
          return <div key={f.id} className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ ...pct(p.x, p.y), marginLeft: 20 + i * 12, marginTop: -18 }}><Avatar id={f.id} size={22} ring /></div>
        })}
        {meAt && (() => { const p = W.poiById(meAt); return (
          <div className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ ...pct(p.x, p.y), marginLeft: -22, marginTop: -16 }}>
            <span style={{ display: 'block', width: 14, height: 14, borderRadius: 14, background: 'var(--accent)', border: '3px solid var(--text)' }} />
          </div>) })()}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-3 text-[13px] items-center" style={{ color: 'var(--text-2)' }}>
        <Legend dot={{ background: 'var(--accent)' }}>Tu</Legend>
        <span className="flex items-center gap-1"><Avatar id={friends[0]?.f.id ?? 'x'} size={16} /> Prieteni</span>
        <Legend dot={{ background: DOT.bar }}>Baruri</Legend>
        <Legend dot={{ background: DOT.food }}>Mâncare</Legend>
        <Legend dot={{ background: DOT.toilet }}>Toalete</Legend>
      </div>

      <div className="mt-5 flex flex-col gap-2">
        {stages.map((s) => {
          const on = liveOn(s.id), l = crowd.at(s.id)?.level
          return (
            <Card key={s.id} onClick={() => setSel(s.id)} className="flex items-center gap-3">
              <span className="grid place-items-center shrink-0" style={{ width: 32, height: 32, borderRadius: 10, background: 'var(--accent)', color: 'var(--on-accent)' }}>{poiIcon('stage', 16)}</span>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-[15px] truncate">{s.name}</div>
                <div className="text-[13px] truncate" style={{ color: 'var(--text-2)' }}>{on ? `Acum: ${W.artistById(on.artist_id).name}` : 'Pauză între concerte'}</div>
              </div>
              {l && <CrowdPill level={l} />}
            </Card>
          )
        })}
      </div>

      <Sheet open={!!poi} onClose={() => setSel(null)}>
        {poi && (
          <div>
            <Pill className="mb-2">{typeLabel[poi.type]}</Pill>
            <h3 className="font-head m-0 mb-3" style={{ fontSize: 24 }}>{poi.name}</h3>
            <div className="flex flex-col gap-2 text-[16px]">
              {live && <Row k="Acum pe scenă" v={W.artistById(live.artist_id).name} />}
              <Row k="De la tine" v={meAt === poi.id ? 'Ești aici' : w ? <Walk minutes={w.minutes} meters={w.meters} /> : '-'} />
              {c?.level && <Row k="Aglomerație" v={<CrowdPill level={c.level} />} />}
              {c && <Row k="Oameni acum" v={`~${roundCount(c.count)}`} />}
              {c && c.queueMin !== null && <Row k="Coadă acum" v={c.queueMin >= 1 ? `~${Math.round(c.queueMin)} min` : 'Fără coadă'} />}
              {!crowd.live && <p className="m-0 py-2 text-[14px]" style={{ color: 'var(--text-2)', borderTop: '1px solid var(--border)' }}>Aglomerația apare când sunt date live.</p>}
            </div>
          </div>
        )}
      </Sheet>
    </Screen>
  )
}

const rank = (t: PoiType) => (t === 'stage' ? 3 : t === 'gate' ? 2 : 1)
const roundCount = (n: number) => (n >= 100 ? Math.round(n / 10) * 10 : n)
const Legend = ({ dot, children }: { dot: CSSProperties; children: ReactNode }) => (
  <span className="flex items-center gap-1"><span style={{ width: 10, height: 10, borderRadius: 10, ...dot }} /> {children}</span>
)
const Row = ({ k, v }: { k: string; v: ReactNode }) => (
  <div className="flex items-center justify-between py-2" style={{ borderTop: '1px solid var(--border)' }}><span style={{ color: 'var(--text-2)' }}>{k}</span><span>{v}</span></div>
)
