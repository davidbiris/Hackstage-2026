// DEV ONLY. Answers the Wrapped, night card, Creators and Highlights endpoints from contracts/fixtures while
// schedule/server does not serve them yet (client.ts imports this only on a 404 in dev, so it is never in a build).
// State (approvals, caption edits, confirmed nights) lives in memory and resets on reload.
import attendance from '../../../../contracts/fixtures/attendance.json'
import contentFixture from '../../../../contracts/fixtures/content.json'
import momentsFixture from '../../../../contracts/fixtures/moments.json'
import lineupN1 from '../../../../contracts/fixtures/lineup_n1.json'
import lineupN2 from '../../../../contracts/fixtures/lineup_n2.json'
import type { ConfirmBody, ConfirmResult, ContentItem, HighlightItem, Moment, TonightPayload, TonightSet, WorldData, WrappedPayload } from './types'

const wrappedFiles = import.meta.glob('../../../../contracts/fixtures/wrapped/*.json', { eager: true, import: 'default' }) as Record<string, WrappedPayload>
const clipFiles = import.meta.glob('../../../../contracts/fixtures/clips/*', { eager: true, query: '?url', import: 'default' }) as Record<string, string>

/** media/clips/x.mp4 → the fixture file, served by Vite from the contracts folder. */
const media = (p: string | null) => {
  if (!p) return null
  const f = p.split('/').pop()
  return Object.entries(clipFiles).find(([k]) => k.endsWith(`/${f}`))?.[1] ?? null
}

const moments = momentsFixture as Moment[]
const store: ContentItem[] = (contentFixture as Omit<ContentItem, 'moments'>[]).map((c) => ({ ...c, moments: [] })) as ContentItem[]
const confirmed = new Map<string, Set<string>>() // user → confirmed slot ids (night card answers in this session)

type RawSlot = { id: string; stage_id: string; artist_id: string; artist?: string; start: string; end: string }
let world: Promise<WorldData> | null = null
async function slotsOf(night: number, user: string) {
  if (night === 1) return { date: lineupN1.date, slots: lineupN1.slots as RawSlot[], stage: (id: string) => id, artist: (s: RawSlot) => s.artist ?? s.artist_id }
  if (night === 2) return { date: lineupN2.date, slots: lineupN2.slots as RawSlot[], stage: (id: string) => id, artist: (s: RawSlot) => s.artist ?? s.artist_id }
  world ??= fetch('/api/world', { headers: { 'X-User-Id': user } }).then((r) => r.json())
  const w = await world
  const artists = new Map(w.artists.map((a) => [a.id, a.name]))
  const pois = new Map(w.pois.map((p) => [p.id, p.name]))
  return { date: w.date, slots: w.slots as RawSlot[], stage: (id: string) => pois.get(id) ?? id, artist: (s: RawSlot) => artists.get(s.artist_id) ?? s.artist_id }
}

const isApproved = (momentId: string) => store.some((c) => c.kind === 'clip' && c.moment_ids.includes(momentId) && c.status === 'approved')

export function wrapped(user: string): WrappedPayload {
  const w = wrappedFiles[`../../../../contracts/fixtures/wrapped/${user}.json`] ?? Object.values(wrappedFiles)[0]
  return { ...w, cards: w.cards.map((c) => (c.type === 'moment' ? { ...c, props: { ...c.props, video: media(c.props.video) } } : c)) }
}

export async function tonight(user: string, night: number): Promise<TonightPayload> {
  const { date, slots, stage, artist } = await slotsOf(night, user)
  const rows = attendance.sets.filter((s) => s.user_id === user && s.night === night)
  const mine = confirmed.get(user)
  const toSet = (s: RawSlot): TonightSet => {
    const row = rows.find((r) => r.slot_id === s.id)
    const m = moments.find((x) => x.slot_id === s.id)
    return {
      slot_id: s.id, artist_id: s.artist_id, artist: artist(s), stage_id: s.stage_id, stage_name: stage(s.stage_id), start: s.start, end: s.end,
      inferred: !!row?.inferred, confirmed: mine ? mine.has(s.id) : (row?.confirmed ?? null), stayed: (row?.stayed as TonightSet['stayed']) ?? null,
      moment: m ? { moment_id: m.id, ts: m.ts, count: m.count, type: m.type } : null,
    }
  }
  return {
    night, date,
    sets: slots.filter((s) => rows.some((r) => r.slot_id === s.id && r.inferred)).map(toSet),
    lineup: slots.map(toSet),
    between_sets_options: [{ type: 'bar', label: 'la bar' }, { type: 'food', label: 'la mâncare' }, { type: 'chill', label: 'în zona de relax' }, { type: 'stage', label: 'la scenă' }],
    answered: !!mine,
  }
}

export async function confirm(user: string, body: ConfirmBody): Promise<ConfirmResult> {
  const ids = new Set([...body.sets.filter((s) => s.confirmed).map((s) => s.slot_id), ...body.unplanned_slot_ids])
  confirmed.set(user, ids)
  const { slots, artist } = await slotsOf(body.night, user)
  const unlocked = moments
    .filter((m) => m.night === body.night && ids.has(m.slot_id))
    .map((m) => {
      const c = store.find((x) => x.kind === 'clip' && x.moment_ids.includes(m.id))
      const s = slots.find((x) => x.id === m.slot_id)
      return { moment_id: m.id, slot_id: m.slot_id, artist: s ? artist(s) : m.artist_id, ts: m.ts, count: m.count, video: isApproved(m.id) ? media(c?.video_path ?? null) : null }
    })
  return { ok: true, unlocked }
}

const withMoments = (c: ContentItem): ContentItem => ({
  ...c, video_path: media(c.video_path), thumbnail_path: media(c.thumbnail_path), moments: moments.filter((m) => c.moment_ids.includes(m.id)),
})

export function content(night: number) {
  return { items: store.filter((c) => c.night === night).map(withMoments) }
}

export function patchContent(id: string, patch: Partial<Pick<ContentItem, 'captions' | 'status'>>): ContentItem {
  const c = store.find((x) => x.id === id)
  if (!c) throw new Error('Nu am găsit conținutul')
  if (patch.captions) c.captions = { ...c.captions, ...patch.captions }
  if (patch.status) c.status = patch.status
  return withMoments(c)
}

export function highlights(user: string): HighlightItem[] {
  const mine = new Set([...attendance.sets.filter((s) => s.user_id === user && s.confirmed).map((s) => s.slot_id), ...(confirmed.get(user) ?? [])])
  return store
    .filter((c) => c.status === 'approved')
    .sort((a, b) => b.night - a.night)
    .map((c) => ({ ...withMoments(c), been_here: moments.some((m) => c.moment_ids.includes(m.id) && mine.has(m.slot_id)) }))
}
