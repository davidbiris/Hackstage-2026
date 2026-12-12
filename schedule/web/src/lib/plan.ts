import type { World } from './world'
import { absMin, dayKey, FESTIVAL_NOW, fmtMin, hhmm, toMin } from './time'

export interface Span { start: string; end: string; poi_id: string; label: string; slot_id: string; day: string }

export const spansOf = (slotIds: string[], W: World): Span[] =>
  slotIds.map(W.slotById).filter((s) => !!s).sort((a, b) => a!.start.localeCompare(b!.start))
    .map((s) => ({ start: hhmm(s!.start), end: hhmm(s!.end), poi_id: s!.stage_id, label: W.artistById(s!.artist_id).name, slot_id: s!.id, day: dayKey(s!.start) }))

const playing = (s: Span, at: string) => toMin(s.start) <= toMin(at) && toMin(at) < toMin(s.end)
/** Where someone is at the demo festival time: the favorite slot playing now, else null. */
export const whereAt = (slotIds: string[], W: World, at = FESTIVAL_NOW): Span | null => spansOf(slotIds, W).find((s) => playing(s, at)) ?? null
export const nextShow = (slotIds: string[], W: World, at = FESTIVAL_NOW): Span | null => spansOf(slotIds, W).find((s) => toMin(s.start) > toMin(at)) ?? null

export type Entry =
  | { kind: 'show'; slot_id: string }
  | { kind: 'clash'; slot_ids: [string, string]; split_at: string; first_min: number }

/** My favorites sorted by start; two overlapping favorites become a clash card. */
export function buildEntries(slotIds: string[], W: World): Entry[] {
  const sl = slotIds.map(W.slotById).filter((s) => !!s).sort((a, b) => a!.start.localeCompare(b!.start) || a!.end.localeCompare(b!.end))
  const out: Entry[] = []
  for (const s of sl) {
    const last = out[out.length - 1]
    if (last?.kind === 'show') {
      const a = W.slotById(last.slot_id)!
      if (absMin(s!.start) < absMin(a.end)) {
        const from = absMin(s!.start), to = Math.min(absMin(a.end), absMin(s!.end))
        const mid = Math.round((from + to) / 2)
        out[out.length - 1] = { kind: 'clash', slot_ids: [a.id, s!.id], split_at: fmtMin(mid), first_min: mid - absMin(a.start) }
        continue
      }
    }
    out.push({ kind: 'show', slot_id: s!.id })
  }
  return out
}

export interface Together { start: string; end: string; poi_id: string; people: string[] }

export function groupPlan(per: { id: string; spans: Span[] }[]) {
  const together: Together[] = []
  const seen = new Set<string>()
  for (const p of per) for (const sp of p.spans) {
    if (seen.has(sp.slot_id)) continue
    const others = per.filter((q) => q.spans.some((x) => x.slot_id === sp.slot_id))
    if (others.length < 2) continue
    seen.add(sp.slot_id)
    together.push({ start: sp.start, end: sp.end, poi_id: sp.poi_id, people: others.map((q) => q.id) })
  }
  together.sort((a, b) => toMin(a.start) - toMin(b.start))
  const markers: { time: string; kind: 'meet' | 'split'; poi_id?: string }[] = []
  together.forEach((b, i) => {
    const prev = together[i - 1]
    if (prev && toMin(prev.end) <= toMin(b.start)) markers.push({ time: prev.end, kind: 'split' })
    markers.push({ time: b.start, kind: 'meet', poi_id: b.poi_id })
  })
  const last = together[together.length - 1]
  if (last) markers.push({ time: last.end, kind: 'split' })
  return { together, markers }
}

/** Hour grid for a day column view. */
export function timeRange(spans: Span[]) {
  if (!spans.length) return { start: 17 * 60, hours: 4 }
  const s = Math.floor(Math.min(...spans.map((x) => toMin(x.start))) / 60) * 60
  const e = Math.ceil(Math.max(...spans.map((x) => toMin(x.end))) / 60) * 60
  return { start: s, hours: Math.max(2, (e - s) / 60) }
}
export const hourLabel = (startMin: number, i: number) => `${String((Math.floor(startMin / 60) + i) % 24).padStart(2, '0')}:00`

// MOCK until scheduler: crowd level is derived from artist popularity; queues/alerts/breaks are not real data.
export const slotDensity = (artistPopularity: number) => Math.min(1, Math.max(0.1, artistPopularity / 100))
