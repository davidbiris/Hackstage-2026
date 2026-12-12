// Romanian copy for the Wrapped and the Creators captions. Deterministic templates only.
//
// ─── LLM HOOK ────────────────────────────────────────────────────────────────────────────────
// generateWrappedCopy(), generateCaptions() and generateRecapPost() are the only places an LLM may be
// plugged in later (content plan: one function per use, template fallback when no API key is set).
// The LLM writes copy only, from the numbers and names passed in: it never picks the persona label
// and never invents numbers. Not wired yet: LLM_ENABLED stays false and the templates below are used.
// ─────────────────────────────────────────────────────────────────────────────────────────────
import type { Captions } from './data.ts'

export const LLM_ENABLED = false

// ---------- numbers and plurals ----------

/** 10400 → "10.400", 6.5 → "6,5". */
export const roNum = (n: number) => {
  const [int, dec] = String(Math.abs(n)).split('.')
  const s = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (dec ? ',' + dec : '')
  return n < 0 ? '-' + s : s
}
const enNum = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/**
 * Romanian count: 1 → `one` ("o noapte"), 2–19 → "N pl" ("2 nopți"), 20+ → "N de pl" ("20 de nopți",
 * "10.400 de oameni"). The "de" follows the last two digits (101 → "101 nopți"). 0 → "0 pl".
 * Non-integers never take "de" ("6,5 ore").
 */
export const roCount = (n: number, one: string, pl: string) => {
  if (n === 1) return one
  if (!Number.isInteger(n) || n === 0) return `${roNum(n)} ${pl}`
  const r = Math.abs(n) % 100
  return r >= 1 && r <= 19 ? `${roNum(n)} ${pl}` : `${roNum(n)} de ${pl}`
}
/** Like roCount, but the singular keeps the digit: "1 set", "5 seturi", "20 de seturi". */
export const roCountN = (n: number, sg: string, pl: string) => (n === 1 ? `1 ${sg}` : roCount(n, '', pl))

export const nopti = (n: number) => roCount(n, 'o noapte', 'nopți')
export const seturi = (n: number) => roCount(n, 'un set', 'seturi')
export const ore = (n: number) => roCount(n, 'o oră', 'ore')
export const artisti = (n: number) => roCount(n, 'un artist', 'artiști')
export const oameni = (n: number) => roCount(n, 'un om', 'oameni')
export const momente = (n: number) => roCount(n, 'un moment', 'momente')
export const scene = (n: number) => roCount(n, 'o scenă', 'scene')
/** "într-o noapte" / "în 2 nopți". */
export const inNopti = (n: number) => (n === 1 ? 'într-o noapte' : `în ${nopti(n)}`)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** "a", "a și b", "a, b și c". */
export const roList = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} și ${xs[xs.length - 1]}`)

// ---------- festival placeholders ----------

export type FestivalText = { name: string; hashtag: string }
/** Fills {festival_name} and {festival_hashtag}. */
export const fillFestival = (text: string, f: FestivalText) =>
  text.replaceAll('{festival_name}', f.name).replaceAll('{festival_hashtag}', f.hashtag)

// ---------- labels ----------

export const PERSONA_TITLES: Record<string, string> = {
  front_row_fan: 'Front-Row Fan',
  partymaker: 'Partymaker',
  chill_mode: 'Chill Mode',
  gasca_leader: 'Gașca Leader',
  explorer: 'Explorer',
  headliner_hunter: 'Headliner Hunter',
}
/** Onboarding genre ids as a person would say them. */
export const ONBOARDING_GENRE_LABELS: Record<string, string> = {
  techno: 'techno', house: 'house', afrobeats: 'afrobeats', latin: 'latin', pop: 'pop',
  hip_hop: 'hip-hop', melodic: 'melodic', drum_and_bass: 'drum & bass',
}
/** Map place types offered on the night card ("Între seturi ai stat mai mult…"). */
export const BETWEEN_SETS_LABELS: Record<string, string> = {
  bar: 'baruri', food: 'mâncare', experience: 'zone de relax', shop: 'magazine', stage: 'la scenă',
}
const BETWEEN_SETS_PLACES: Record<string, string> = {
  bar: 'barurile', food: 'locurile de mâncare', experience: 'zonele de relax', shop: 'magazinele', stage: 'scenele',
}
/** Moment type → verb before the artist ("10.400 de oameni au sărit la …"). */
export const MOMENT_VERBS: Record<string, { ro: string; en: string }> = {
  jump: { ro: 'au sărit la', en: 'jumped at' },
  singalong: { ro: 'au cântat cu', en: 'sang along with' },
  surge: { ro: 's-au strâns la', en: 'rushed to' },
  peak_attendance: { ro: 'au fost la', en: 'were at' },
}
export const momentVerb = (type: string) => (MOMENT_VERBS[type] ?? MOMENT_VERBS.peak_attendance).ro

// ---------- Wrapped copy ----------

/** Everything the persona card copy may use. Numbers here are the only numbers the copy may show. */
export type WrappedCopyInput = {
  label: string
  /** label came from confirmed attendance (≥ 3 confirmed sets), not only from onboarding */
  revealed: boolean
  twist: boolean
  /** onboarding genre ids */
  onboarding_genres: string[]
  /** most-seen lineup genre, display label, and how many confirmed sets had it */
  top_genre: { label: string; sets: number } | null
  sets: number
  nights_with_sets: number
  stayed_after_nights: number
  /** map place types the user picked for "between sets", most nights first */
  chill_places: string[]
  /** sets shared with at least two friends, and those friends' first names */
  shared_sets: number
  friend_first_names: string[]
  stages_seen: number
  stages_total: number
  headliner_sets: number
}
export type WrappedCopy = { title: string; copy: string }

/** Persona title and copy for the Wrapped persona card (template fallback; see LLM HOOK above). */
export function generateWrappedCopy(i: WrappedCopyInput): WrappedCopy {
  const genre = i.top_genre?.label
  const title = i.label === 'front_row_fan' && genre ? `${PERSONA_TITLES.front_row_fan} · ${genre}` : (PERSONA_TITLES[i.label] ?? i.label)
  const said = roList(i.onboarding_genres.map((g) => ONBOARDING_GENRE_LABELS[g] ?? g))
  let copy: string
  switch (i.label) {
    case 'front_row_fan':
      if (i.twist && genre && said) copy = `Ai zis că asculți ${said}. Ai fost la ${seturi(i.top_genre!.sets)} de ${genre}. Bine ai venit, ${title}.`
      else if (genre && i.top_genre!.sets > 0) copy = `Ai fost la ${seturi(i.top_genre!.sets)} de ${genre}, mereu în primele rânduri.`
      else copy = said ? `Ai venit pentru ${said}. Te vedem în primele rânduri.` : 'Te vedem în primele rânduri.'
      break
    case 'partymaker':
      copy = i.revealed && i.stayed_after_nights > 0
        ? `Ai rămas după ultimul set ${inNopti(i.stayed_after_nights)}. Ai stat până s-au aprins luminile.`
        : 'Ai venit să petreci. Ai stat până s-au aprins luminile.'
      break
    case 'chill_mode':
      copy = i.sets > 0 && i.chill_places.length
        ? `${cap(seturi(i.sets))} ${inNopti(i.nights_with_sets)}, iar între ele ${roList(i.chill_places.map((p) => BETWEEN_SETS_PLACES[p] ?? p))} au fost scena ta principală.`
        : 'Festivalul în ritmul tău: un set bun, apoi o pauză lungă.'
      break
    case 'gasca_leader':
      copy = i.revealed && i.shared_sets > 0
        ? `Ai fost la ${i.shared_sets} din ${roCountN(i.sets, 'set', 'seturi')} cu cel puțin doi prieteni${i.friend_first_names.length ? ` (${roList(i.friend_first_names)})` : ''}. Nu te-ai mișcat niciodată fără gașcă.`
        : 'Ai venit cu gașca. Nu te-ai mișcat niciodată fără ea.'
      break
    case 'explorer':
      copy = i.revealed && i.stages_seen >= i.stages_total && i.stages_total > 0
        ? `Ai văzut toate cele ${i.stages_total} scene cel puțin o dată.`
        : i.stages_seen > 0
          ? `Ai fost pe ${i.stages_seen} din ${i.stages_total} scene. Fiecare tură a meritat.`
          : 'Ai venit să explorezi. Fiecare scenă a meritat o tură.'
      break
    case 'headliner_hunter':
      copy = i.revealed && i.headliner_sets > 0
        ? `${cap(roCountN(i.headliner_sets, 'set', 'seturi'))} din ${i.sets} au fost cu numele mari. Ai venit pentru ele și le-ai prins.`
        : 'Ai venit pentru numele mari și le-ai prins.'
      break
    default:
      copy = ''
  }
  if (i.twist && i.label !== 'front_row_fan' && genre) copy += ` Surpriza: cele mai multe seturi au fost de ${genre}.`
  return { title, copy }
}

// ---------- captions ----------

export type CaptionMoment = { artist: string; count: number; type: string; night: number }
export type CaptionInput = {
  /** the content's moments, the first one is the headline */
  moments: CaptionMoment[]
  festival: FestivalText
  /** false when the festival has one night ("Noaptea {night}" is left out) */
  multi_night: boolean
}

/** Captions per channel (content plan A4 fallback template). Hashtag filled from festival.json. */
export function generateCaptions(i: CaptionInput): Captions {
  const m = i.moments[0]
  if (!m) {
    const t = `#${i.festival.hashtag}`
    return { tiktok_ro: t, instagram_ro: t, instagram_en: t, story_ro: t }
  }
  const verb = MOMENT_VERBS[m.type] ?? MOMENT_VERBS.peak_attendance
  const nightRo = i.multi_night ? ` Noaptea ${m.night} la` : ' la'
  const nightEn = i.multi_night ? ` Night ${m.night} at` : ' at'
  const ro = `${cap(oameni(m.count))} ${verb.ro} ${m.artist} 🔥${nightRo} #${i.festival.hashtag}`
  const en = `${m.count === 1 ? '1 person' : `${enNum(m.count)} people`} ${verb.en} ${m.artist} 🔥${nightEn} #${i.festival.hashtag}`
  return { tiktok_ro: ro, instagram_ro: ro, instagram_en: en, story_ro: ro }
}

// ---------- festival recap ("în cifre") ----------

export type RecapPostInput = {
  festival: FestivalText
  nights: number
  total_moments: number
  /** the moment with the most people, if any */
  biggest: { artist: string; count: number; type: string; night: number } | null
  /** night with the biggest peak, if any */
  peak_night: number | null
}

/**
 * Short Romanian recap post for the whole festival (template fallback; see LLM HOOK above). Uses only
 * the numbers passed in. E.g. "Hackstage Fest 2026 în cifre: 3 nopți și 42 de momente. Cel mai mare:
 * 10.400 de oameni au sărit la Delia, în Noaptea 1. Cea mai plină noapte a fost Noaptea 1. #HackstageFest"
 */
export function generateRecapPost(i: RecapPostInput): string {
  const multi = i.nights > 1
  const parts = [`${i.festival.name} în cifre: ${nopti(i.nights)} și ${momente(i.total_moments)}.`]
  if (i.biggest) {
    const when = multi ? `, în Noaptea ${i.biggest.night}` : ''
    parts.push(`Cel mai mare: ${oameni(i.biggest.count)} ${momentVerb(i.biggest.type)} ${i.biggest.artist}${when}.`)
  }
  if (multi && i.peak_night !== null) parts.push(`Cea mai plină noapte a fost Noaptea ${i.peak_night}.`)
  parts.push(`#${i.festival.hashtag}`)
  return parts.join(' ')
}
