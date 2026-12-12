// When to leave for the next set, where to stop on the way and when to change stages in a clash.
// Pure: the caller passes the lineup entries, the festival time and the live crowd rows. Nothing here
// forecasts: every figure is the lineup, the walk table or what Live ops counts right now.
import type { Slot } from '../api/types'
import type { Level, PoiCrowd } from './crowd'
import type { Entry } from './plan'
import { toMin } from './time'
import type { World } from './world'

export type Phase = 'past' | 'now' | 'next' | 'later'
export type Clash = Extract<Entry, { kind: 'clash' }>
/** The live crowd at a place right now; null when there is no live row (offline, or not monitored). */
export type CrowdAt = (poiId: string) => PoiCrowd | null

/** Extra minutes for getting through the crowd at a stage, by its live level right now. */
const CROWD_MARGIN_MIN: Record<Level, number> = { calm: 0, mid: 5, busy: 10 }
/** The level counted now is used only for a move this close: it says nothing about a stage hours from now. */
const CROWD_WINDOW_MIN = 30
/** A stop is suggested only with at least this many minutes before it is time to leave. */
const STOP_SPARE_MIN = 15

const slotsOf = (e: Entry, W: World) => (e.kind === 'show' ? [e.slot_id] : e.slot_ids).map((id) => W.slotById(id)!)
/** An entry in festival minutes (toMin scale, so 00:30 comes after 23:30). A clash runs from its first start to its last end. */
const span = (e: Entry, W: World) => {
  const s = slotsOf(e, W)
  return { start: Math.min(...s.map((x) => toMin(x.start))), end: Math.max(...s.map((x) => toMin(x.end))) }
}
/** The live level at a stage, when the move there (festival minute `at`) is close enough for it to matter. */
const levelFor = (stageId: string, at: number, now: string, crowdAt: CrowdAt): Level | null =>
  at - toMin(now) <= CROWD_WINDOW_MIN ? crowdAt(stageId)?.level ?? null : null

/** One phase per entry. Exactly one 'next': the first entry starting after `now` (entries are sorted by start). */
export function phases(entries: Entry[], W: World, now: string): Phase[] {
  const t = toMin(now)
  let seenNext = false
  return entries.map((e) => {
    const { start, end } = span(e, W)
    if (end <= t) return 'past'
    if (start <= t) return 'now'
    if (seenNext) return 'later'
    seenNext = true
    return 'next'
  })
}

export interface ClashSwitch {
  /** festival minutes (toMin scale) */
  at: number
  /** how much earlier than the middle of the overlap; 0 when the live crowd does not move it */
  earlierMin: number
  /** live level at the second stage now, when it was used */
  level: Level | null
}

/** When to change stages in a clash: the middle of the overlap (plan.ts), earlier by the crowd margin of the
 *  second stage when it is moderate or busy now and the switch is near, never before the second set starts. */
export function clashSwitch(e: Clash, W: World, now: string, crowdAt: CrowdAt): ClashSwitch {
  const [a, b] = slotsOf(e, W)
  const mid = toMin(a.start) + e.first_min
  const level = levelFor(b.stage_id, mid, now, crowdAt)
  const at = Math.max(toMin(b.start), mid - (level ? CROWD_MARGIN_MIN[level] : 0))
  return { at, earlierMin: mid - at, level }
}

/** The set of a clash that is on which the person is at: the first until the switch, then the second
 *  while it plays, then the first again if it outlasts the second. */
export function clashCurrent(e: Clash, W: World, now: string, switchAt: number): Slot {
  const [a, b] = slotsOf(e, W)
  const t = toMin(now)
  return t >= switchAt && t < toMin(b.end) ? b : a
}

/** The stage the person is at now, as far as the lineup says: the set playing now, else the set that
 *  finished last, else null (before their first set). `switchAt` gives the switch time of a clash that is on. */
function whereNow(entries: Entry[], ph: Phase[], W: World, now: string, switchAt: (e: Clash) => number): string | null {
  let here: string | null = null
  let lastEnd = -Infinity
  entries.forEach((e, i) => {
    if (ph[i] !== 'past' && ph[i] !== 'now') return
    const s = slotsOf(e, W)
    const stage = e.kind === 'clash' && ph[i] === 'now' ? clashCurrent(e, W, now, switchAt(e)).stage_id : s[s.length - 1].stage_id
    const end = ph[i] === 'now' ? Infinity : span(e, W).end
    if (end >= lastEnd) { here = stage; lastEnd = end }
  })
  return here
}

export interface LeaveAdvice {
  /** where the person is now; null when the lineup does not say */
  fromId: string | null
  /** the stage of the next set */
  toId: string
  /** null when `fromId` is unknown; 0 when the next set is at the stage they are at */
  walkMin: number | null
  /** live level at the next stage now; null without a live row or when leaving is not near */
  level: Level | null
  marginMin: number
  /** festival minutes (toMin scale): start, less the walk, less the crowd margin */
  leaveAt: number
  /** minutes from now until `leaveAt`; zero or less means leave now */
  minutesLeft: number
}

/** Advice for the 'next' entry (for a clash: its first set). Null when nothing is next. */
export function leaveAdvice(entries: Entry[], ph: Phase[], W: World, now: string, crowdAt: CrowdAt, switchAt: (e: Clash) => number): LeaveAdvice | null {
  const i = ph.indexOf('next')
  if (i < 0) return null
  const dest = slotsOf(entries[i], W)[0]
  const fromId = whereNow(entries, ph, W, now, switchAt)
  const walkMin = fromId === null ? null : fromId === dest.stage_id ? 0 : W.walk(fromId, dest.stage_id)?.minutes ?? null
  const arrive = toMin(dest.start) - (walkMin ?? 0)
  const level = levelFor(dest.stage_id, arrive, now, crowdAt)
  const marginMin = level ? CROWD_MARGIN_MIN[level] : 0
  const leaveAt = arrive - marginMin
  return { fromId, toId: dest.stage_id, walkMin, level, marginMin, leaveAt, minutesLeft: leaveAt - toMin(now) }
}

export interface Stop {
  name: string
  /** from where the person is now to the stop */
  walkMin: number
  /** live queue wait now */
  queueMin: number
}

/** The best bar and the best toilet to stop at before the next set: the smallest detour plus live queue,
 *  among places with a live queue figure that are not busy now (a busy place without a long queue has an
 *  incident: slow service, clogged toilets) and that fit in the time left. Nothing without live rows, with
 *  less than STOP_SPARE_MIN to spare, or when the starting point is unknown. */
export function stopsOnTheWay(advice: LeaveAdvice | null, W: World, crowdAt: CrowdAt): { bar: Stop | null; toilet: Stop | null } {
  const none = { bar: null, toilet: null }
  if (!advice || advice.fromId === null || advice.walkMin === null || advice.minutesLeft < STOP_SPARE_MIN) return none
  const { fromId, toId, walkMin, minutesLeft } = advice
  // The walk table covers every pair of places on the map; the same place twice is no walk at all.
  const walk = (a: string, b: string) => (a === b ? 0 : W.walk(a, b)?.minutes ?? null)
  const best = (type: 'bar' | 'toilet'): Stop | null => {
    let top: Stop | null = null
    let topCost = Infinity
    for (const p of W.pois) {
      if (p.type !== type) continue
      const c = crowdAt(p.id)
      if (!c || c.queueMin === null || c.level === 'busy') continue
      const there = walk(fromId, p.id), onward = walk(p.id, toId)
      if (there === null || onward === null) continue
      const cost = Math.max(0, there + onward - walkMin) + c.queueMin
      if (cost > minutesLeft) continue
      if (cost < topCost || (cost === topCost && top !== null && there < top.walkMin)) {
        top = { name: p.name, walkMin: there, queueMin: c.queueMin }
        topCost = cost
      }
    }
    return top
  }
  return { bar: best('bar'), toilet: best('toilet') }
}
