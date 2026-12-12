/** Fixed demo festival time (a shared clock comes later). */
export const FESTIVAL_NOW = '21:00'

export const hhmm = (iso: string) => iso.slice(11, 16)
/** minutes of day; after-midnight (before 06:00) sorts after the evening */
export const toMin = (hm: string) => {
  const m = +hm.slice(0, 2) * 60 + +hm.slice(3, 5)
  return m < 360 ? m + 1440 : m
}
export const fmtMin = (m: number) => {
  const x = ((Math.round(m) % 1440) + 1440) % 1440
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`
}
/** absolute minutes, comparable across days */
export const absMin = (iso: string) => Date.parse(`${iso.slice(0, 16)}:00Z`) / 60000

/** Festival day key: shows before 06:00 belong to the previous day. */
export function dayKey(iso: string) {
  const date = iso.slice(0, 10)
  if (+iso.slice(11, 13) >= 6) return date
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10)
}

const WD = ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă']
const WD_SHORT = ['DUM', 'LUN', 'MAR', 'MIE', 'JOI', 'VIN', 'SÂM']
const MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie']

export interface Day { id: string; label: string; date: string; long: string }
export function makeDay(key: string): Day {
  const [y, m, d] = key.split('-').map(Number)
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return { id: key, label: WD_SHORT[wd], date: `${d} ${MONTHS[m - 1]}`, long: `${WD[wd]}, ${d} ${MONTHS[m - 1]}` }
}
