/** Festival time used while Live ops is offline; the live one comes from state/LiveClock.tsx (useNow). */
export const FESTIVAL_NOW = '21:00'

/** Slot times are festival clock "HH:MM" (one night, crossing midnight). Tolerates ISO date-times too. */
export const hhmm = (t: string) => (t.length > 5 && t.includes('T') ? t.slice(11, 16) : t.slice(0, 5))
/** Minutes on the festival night: hours before 12:00 are after midnight, so 00:50 sorts after 23:20. */
export const toMin = (t: string) => {
  const hm = hhmm(t)
  const m = +hm.slice(0, 2) * 60 + +hm.slice(3, 5)
  return m < 720 ? m + 1440 : m
}
/** Sort comparator for festival-clock times. */
export const byTime = (a: string, b: string) => toMin(a) - toMin(b)
export const fmtMin = (m: number) => {
  const x = ((Math.round(m) % 1440) + 1440) % 1440
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`
}

const WD = ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă']
const WD_SHORT = ['DUM', 'LUN', 'MAR', 'MIE', 'JOI', 'VIN', 'SÂM']
const MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie']

export interface Day { id: string; label: string; date: string; long: string }
/** key: the night's date, YYYY-MM-DD. */
export function makeDay(key: string): Day {
  const [y, m, d] = key.split('-').map(Number)
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return { id: key, label: WD_SHORT[wd], date: `${d} ${MONTHS[m - 1]}`, long: `${WD[wd]}, ${d} ${MONTHS[m - 1]}` }
}
