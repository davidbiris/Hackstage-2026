// Creators, "Momente și drafturi", first level: the night's content grouped by set, one card per set.
import { useEffect, useRef } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { ContentItem, Moment } from '../../api/types'
import { fmtNum, mediaUrl } from '../../lib/ro'
import { byTime, hhmm, toMin } from '../../lib/time'
import type { World } from '../../lib/world'

/** Id (and ?set= value) of the group for items that do not belong to exactly one set. */
export const REELS = 'reels'

/** Keyboard focus ring shared by the links and buttons of this section. */
export const RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]'

export interface SetGroup {
  /** The set's slot id, or REELS. */
  id: string
  title: string
  stage: string | null
  start: string | null
  end: string | null
  items: ContentItem[]
  /** The group's moments by time. `live`: a clip of the moment is in the Wrapped. `artist` is shown only in the reels group. */
  moments: { m: Moment; live: boolean; artist: string }[]
  inWrapped: number
  drafts: number
  /** Largest crowd figure among the moments; null when none of them has a figure. */
  peak: number | null
  cover: string | null
}

const firstTs = (c: ContentItem) => (c.moments ?? []).map((m) => m.ts).sort(byTime)[0] ?? ''

/** Groups the content by the set of its moments (moment.slot_id). An item whose moments span several sets
 *  (a night reel), or that has no moment at all, cannot sit under one artist, so it goes to the REELS group. */
export function groupSets(items: ContentItem[], W: World): SetGroup[] {
  const by = new Map<string, ContentItem[]>()
  for (const c of items) {
    const slots = new Set((c.moments ?? []).map((m) => m.slot_id))
    const id = slots.size === 1 ? [...slots][0] : REELS
    by.set(id, [...(by.get(id) ?? []), c])
  }
  const groups = [...by].map(([id, list]): SetGroup => {
    const all = new Map<string, SetGroup['moments'][number]>()
    for (const c of list) for (const m of c.moments ?? []) {
      const live = c.kind === 'clip' && (c.status === 'approved' || c.status === 'published')
      all.set(m.id, { m, live: live || (all.get(m.id)?.live ?? false), artist: m.artist ?? W.artistById(m.artist_id).name })
    }
    const moments = [...all.values()].sort((a, b) => byTime(a.m.ts, b.m.ts))
    const counts = moments.map((x) => x.m.count).filter((n): n is number => n !== null)
    const slot = id === REELS ? undefined : W.slotById(id)
    const first = moments[0]?.m
    const sorted = [...list].sort((a, b) => byTime(firstTs(a), firstTs(b)))
    return {
      id, items: sorted, moments,
      // The lineup is the source for the set; a slot missing from it falls back to what the moment itself says.
      title: id === REELS ? 'Reel-uri' : slot ? W.artistById(slot.artist_id).name : first?.artist ?? W.artistById(first?.artist_id ?? id).name,
      stage: id === REELS ? null : slot ? W.poiById(slot.stage_id).name : first?.stage_name ?? (first ? W.poiById(first.poi_id).name : null),
      start: slot ? hhmm(slot.start) : null, end: slot ? hhmm(slot.end) : null,
      inWrapped: list.filter((c) => c.status === 'approved' || c.status === 'published').length,
      drafts: list.filter((c) => c.status === 'draft').length,
      peak: counts.length ? Math.max(...counts) : null,
      cover: mediaUrl(sorted.find((c) => c.thumbnail_path)?.thumbnail_path),
    }
  })
  // By set start; a set missing from the lineup sorts by its first moment; reels go last.
  const at = (g: SetGroup) => (g.id === REELS ? Infinity : toMin(g.start ?? g.moments[0]?.m.ts ?? '00:00'))
  return groups.sort((a, b) => at(a) - at(b))
}

/** The figures of a set as label and number pairs; the crowd peak only when a moment has a figure. */
export function setFigures(g: SetGroup): [string, string][] {
  return [
    ['Clipuri', fmtNum(g.items.length)], ['În Wrapped', fmtNum(g.inWrapped)], ['Drafturi', fmtNum(g.drafts)],
    ...(g.peak === null ? [] : [['Vârf de public', fmtNum(g.peak)] as [string, string]]),
  ]
}

/** `returnTo`: the set the organizer just came back from; its card takes the keyboard focus again. */
export function SetCards({ sets, hrefFor, returnTo }: { sets: SetGroup[]; hrefFor: (id: string | null) => string; returnTo?: string | null }) {
  const back = useRef<HTMLAnchorElement>(null)
  useEffect(() => { back.current?.focus() }, [])
  if (!sets.length) return <p className="m-0 text-[15px]" style={{ color: 'var(--text-2)' }}>Niciun conținut pentru noaptea asta.</p>
  return (
    <ul className="grid gap-4 m-0 p-0 list-none" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(340px, 100%), 1fr))' }}>
      {sets.map((g) => (
        <li key={g.id} className="flex">
          <Link to={{ search: hrefFor(g.id) }} ref={g.id === returnTo ? back : undefined}
            className={`group flex-1 min-w-0 flex gap-4 p-4 transition-colors duration-150 motion-reduce:transition-none hover:border-[var(--text-2)] ${RING}`}
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--r-card)', color: 'var(--text)' }}>
            {/* The cover keeps the clips' 9:16 shape at a fixed size, so the card does not jump when the image loads. */}
            <div className="shrink-0 overflow-hidden" style={{ width: 108, aspectRatio: '9 / 16', borderRadius: 12, background: 'var(--surface-2)' }}>
              {g.cover && <img src={g.cover} alt="" loading="lazy" className="block w-full h-full" style={{ objectFit: 'cover' }} />}
            </div>
            <div className="flex-1 min-w-0 flex flex-col">
              <div className="flex items-start gap-2">
                <h3 className="flex-1 min-w-0 m-0 text-[18px] font-semibold leading-tight" style={{ overflowWrap: 'anywhere' }}>{g.title}</h3>
                <ChevronRight size={20} strokeWidth={1.9} aria-hidden className="shrink-0 mt-0.5" style={{ color: 'var(--text-2)' }} />
              </div>
              {g.stage && <div className="mt-1 text-[14px] truncate" style={{ color: 'var(--text-2)' }}>{g.stage}</div>}
              {g.start && <div className="text-[14px] tabular-nums" style={{ color: 'var(--text-2)' }}>{g.start}–{g.end}</div>}
              <dl className="m-0 mt-auto pt-4 flex flex-col gap-1 text-[14px]">
                {setFigures(g).map(([label, value]) => (
                  <div key={label} className="flex items-baseline justify-between gap-3">
                    <dt style={{ color: 'var(--text-2)' }}>{label}</dt>
                    <dd className="m-0 font-semibold tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}
