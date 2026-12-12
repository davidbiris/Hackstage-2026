// Time grid of one night: a column per stage, time running down from the first set to the last one.
import { Heart } from 'lucide-react'
import { fmtMin, toMin } from '../../lib/time'
import { fmtNum, genreLabel, type NightSlot } from './shared'

const PX = 1.7 // pixels per festival minute
const GUTTER = 60

export interface GridStage { id: string; name: string; capacity: number }

export default function LineupGrid({ stages, slots, genres, favs, now }: {
  stages: GridStage[]
  slots: NightSlot[]
  genres: Record<string, string>
  /** favorites per artist id; null when the night has no favorites data */
  favs: Record<string, number> | null
  /** live clock "HH:MM", drawn only on the demo night */
  now: string | null
}) {
  if (!slots.length) return null
  const t0 = Math.floor(Math.min(...slots.map((s) => toMin(s.start))) / 60) * 60
  const t1 = Math.ceil(Math.max(...slots.map((s) => toMin(s.end))) / 60) * 60
  const height = (t1 - t0) * PX
  const hours: number[] = []
  for (let m = t0; m <= t1; m += 60) hours.push(m)
  const nowMin = now ? toMin(now) : null
  const showNow = nowMin !== null && nowMin >= t0 && nowMin <= t1

  return (
    <div className="overflow-x-auto" style={{ border: '1px solid var(--border)', borderRadius: 'var(--r-card)', background: 'var(--surface)' }}>
      <div style={{ minWidth: GUTTER + stages.length * 170 }}>
        <div className="flex sticky top-0" style={{ borderBottom: '1px solid var(--border)' }}>
          <div style={{ width: GUTTER }} className="shrink-0" />
          {stages.map((s) => (
            <div key={s.id} className="flex-1 min-w-0 px-3 py-3" style={{ borderLeft: '1px solid var(--border)' }}>
              <div className="text-[15px] font-semibold truncate" title={s.name}>{s.name}</div>
              <div className="text-[13px] tabular-nums" style={{ color: 'var(--text-2)' }}>{s.capacity ? `${fmtNum(s.capacity)} locuri` : 'capacitate necunoscută'}</div>
            </div>
          ))}
        </div>
        <div className="relative flex" style={{ height: height + 26, paddingTop: 8 }}>
          <div className="relative shrink-0" style={{ width: GUTTER }}>
            {hours.map((m) => (
              <div key={m} className="absolute right-3 text-[12px] tabular-nums" style={{ top: (m - t0) * PX - 7, color: 'var(--text-2)' }}>{fmtMin(m)}</div>
            ))}
          </div>
          {/* hour lines */}
          {hours.map((m) => (
            <div key={m} className="absolute pointer-events-none" style={{ left: GUTTER, right: 0, top: (m - t0) * PX + 8, height: 1, background: 'var(--chart-grid)' }} />
          ))}
          {stages.map((st) => (
            <div key={st.id} className="relative flex-1 min-w-0" style={{ borderLeft: '1px solid var(--border)' }}>
              {slots.filter((s) => s.stage_id === st.id).map((s) => {
                const a = toMin(s.start), b = toMin(s.end)
                const h = (b - a) * PX - 3
                const fav = favs?.[s.artist_id] ?? 0
                const compact = h < 84
                const live = nowMin !== null && nowMin >= a && nowMin < b
                return (
                  <div key={s.id} className="absolute left-1.5 right-1.5 px-2.5 py-1.5 overflow-hidden"
                    title={`${s.artist}, ${s.start}–${s.end}`}
                    style={{
                      top: (a - t0) * PX + 1.5, height: h, borderRadius: 8,
                      background: 'var(--surface-2)',
                      border: `1px solid ${live ? 'color-mix(in srgb, var(--text) 45%, transparent)' : 'var(--border)'}`,
                    }}>
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0 text-[14px] font-semibold leading-tight truncate">{s.artist}</div>
                      {favs && fav > 0 && (
                        <span className="shrink-0 inline-flex items-center gap-1 text-[12px] tabular-nums" style={{ color: 'var(--text-sub)' }} title={`${fav} utilizatori l-au pus la favorite`}>
                          <Heart size={12} strokeWidth={2} />{fav}
                        </span>
                      )}
                    </div>
                    <div className="text-[12px] tabular-nums leading-snug truncate" style={{ color: 'var(--text-sub)' }}>
                      {s.start}–{s.end}{compact && genres[s.artist_id] ? <span className="ml-2" style={{ color: 'var(--text-2)' }}>{genreLabel(genres[s.artist_id])}</span> : null}
                    </div>
                    {!compact && genres[s.artist_id] && (
                      <div className="text-[12px] leading-snug truncate" style={{ color: 'var(--text-2)' }}>{genreLabel(genres[s.artist_id])}</div>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
          {showNow && (
            <div className="absolute pointer-events-none flex items-center" style={{ left: 0, right: 0, top: (nowMin! - t0) * PX + 8 - 9, height: 18 }}>
              <span className="text-[11px] font-semibold tabular-nums px-1.5" style={{ width: GUTTER, textAlign: 'right', color: 'var(--text)' }}>acum</span>
              <div className="flex-1" style={{ height: 1.5, background: 'var(--chart-now)' }} />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
