// The live plan behind "Lineup-ul meu" and the "Urmează" card on Home: which set is over, on or next,
// when to leave for the next one, and the words that say it. Both screens read it from here, so they
// can never give two different answers about the same evening.
import type { ReactNode } from 'react'
import type { Slot } from '../api/types'
import { useApp, useWorld } from '../state/AppContext'
import { useLiveClock } from '../state/LiveClock'
import { clashCurrent, clashSwitch, leaveAdvice, phases, type Clash, type ClashSwitch, type CrowdAt, type LeaveAdvice, type Phase } from './advice'
import { levelLabel, useCrowdNow } from './crowd'
import { buildEntries, type Entry } from './plan'
import { fmtMin, toMin } from './time'

export interface Plan {
  entries: Entry[]
  /** one per entry; all 'later' while the festival clock does not answer */
  phases: Phase[]
  /** for the 'next' entry; null offline and when nothing is next */
  advice: LeaveAdvice | null
  /** the set the person is at now, as far as the lineup says (in a clash: the one the switch time puts them at) */
  current: Slot | null
  /** the set the advice is about: the first set of the 'next' entry. Offline: the first set of the plan. */
  next: Slot | null
  /** when that entry is a clash: its second set */
  nextClash: Slot | null
  /** the live crowd the advice was computed from */
  crowdAt: CrowdAt
  /** when to change stages in a clash */
  switchOf: (e: Clash) => ClashSwitch
}

/** The switch time of a clash once the switch has happened (key: its two slot ids). Kept for the whole
 *  visit, across screens, so a stage that gets calmer afterwards does not send the person back. */
const switched = new Map<string, number>()

export function usePlan(): Plan {
  const W = useWorld()
  const { favs } = useApp()
  const entries = buildEntries([...favs], W)
  // The plan follows the festival clock and what Live ops counts now. Until the clock has answered, and
  // while it is offline, there is no "now" (the time stands at the first set), so nothing is over, on
  // or next: the timeline is the plain plan.
  const { now, online, clock } = useLiveClock()
  const live = online && !!clock
  const crowd = useCrowdNow()
  const ph: Phase[] = live ? phases(entries, W, now) : entries.map(() => 'later')
  const switchOf = (e: Clash): ClashSwitch => {
    const key = e.slot_ids.join('+')
    const kept = switched.get(key)
    if (kept !== undefined) return { at: kept, earlierMin: 0, level: null }
    const sw = clashSwitch(e, W, now, crowd.at)
    if (toMin(now) >= sw.at) switched.set(key, sw.at)
    return sw
  }
  const advice = leaveAdvice(entries, ph, W, now, crowd.at, (e) => switchOf(e).at)

  // The last entry that is on, the one the advice counts the walk from.
  const on = entries[ph.lastIndexOf('now')]
  const current = !on ? null : on.kind === 'clash' ? clashCurrent(on, W, now, switchOf(on).at) : W.slotById(on.slot_id)!
  const coming = entries[live ? ph.indexOf('next') : 0]
  const next = coming ? W.slotById(coming.kind === 'clash' ? coming.slot_ids[0] : coming.slot_id)! : null
  const nextClash = coming?.kind === 'clash' ? W.slotById(coming.slot_ids[1])! : null

  return { entries, phases: ph, advice, current, next, nextClash, crowdAt: crowd.at, switchOf }
}

/** When to leave for the next set and why. `children` go under the reason (the lineup lists the stops
 *  there is time for). Renders nothing when there is nothing to say. */
export function Advice({ a, children }: { a: LeaveAdvice; children?: ReactNode }) {
  const W = useWorld()
  const word = a.level ? levelLabel[a.level].toLowerCase() : null
  let head: string, why: string | null = null
  if (a.walkMin === null || a.fromId === null) {
    // Before their first set the lineup does not say where the person is, so there is no walk to count:
    // only the live crowd can ask them to come earlier.
    if (a.marginMin === 0) return null
    head = `Fii la scenă la ${fmtMin(a.leaveAt)}`
    why = `La scenă e ${word} acum, așa că vii cu ${a.marginMin} min mai devreme.`
  } else if (a.walkMin === 0) {
    head = 'Următorul set e tot aici'
  } else {
    head = a.minutesLeft <= 0 ? 'Pleacă acum' : `Pleacă la ${fmtMin(a.leaveAt)}`
    why = `${a.walkMin} min de mers de la ${W.poiById(a.fromId).name}.`
    if (word) why += a.marginMin > 0 ? ` La scenă e ${word} acum, așa că pleci cu ${a.marginMin} min mai devreme.` : ` La scenă e ${word} acum.`
  }
  return (
    <div className="mt-4">
      <div className="text-[22px] font-bold leading-tight tabular-nums">{head}</div>
      {why && <p className="m-0 mt-1 text-[14px] tabular-nums" style={{ color: 'var(--text-2)' }}>{why}</p>}
      {children}
    </div>
  )
}
