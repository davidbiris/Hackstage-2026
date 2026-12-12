// Romanian number and plural rules used by the Wrapped, the night card and the Creators tab.
import { FESTIVAL } from '../theme'

/** 10400 → "10.400", 6.5 → "6,5" (dot for thousands, comma for decimals). */
export function fmtNum(n: number, decimals?: number) {
  const d = decimals ?? (Number.isInteger(n) ? 0 : 1)
  const [i, f] = Math.abs(n).toFixed(d).split('.')
  return `${n < 0 ? '-' : ''}${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${f ? ',' + f : ''}`
}

/** Romanian needs "de" between a number and its noun when the last two digits are 00 or 20–99 (and the number is ≥ 20). */
export const needsDe = (n: number) => Number.isInteger(n) && n >= 20 && (n % 100 === 0 || n % 100 >= 20)

/** count(10400, 'om', 'oameni') → "10.400 de oameni"; count(1, …) → "1 om". */
export const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${fmtNum(n)} ${needsDe(n) ? 'de ' : ''}${many}`)

/** 1 → "o noapte", 3 → "3 nopți", 20 → "20 de nopți". */
export const nightsLabel = (n: number) => (n === 1 ? 'o noapte' : count(n, 'noapte', 'nopți'))

/** Fills the {festival_name} / {festival_hashtag} placeholders the fixtures and templates use, in every string of a value. */
export function fillCopy<T>(v: T): T {
  if (typeof v === 'string') return v.replace(/\{festival_name\}/g, FESTIVAL.name).replace(/\{festival_hashtag\}/g, FESTIVAL.hashtag) as T
  if (Array.isArray(v)) return v.map(fillCopy) as T
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillCopy(x)])) as T
  return v
}

/** Server media paths ("media/clips/x.mp4") are served at /media/…; absolute URLs pass through. */
export const mediaUrl = (p: string | null | undefined) => (!p ? null : /^(\/|https?:|blob:)/.test(p) ? p : `/${p}`)
