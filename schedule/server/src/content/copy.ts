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

// ---------- Wrapped reveal messages ----------
//
// Short lines spoken to "tu", 5 to 18 words, no emoji, never a number that is not in the data.
// Four kinds: general (the intro line), personal (from confirmed statistics), festival (festival-wide
// moments with a personal reference: "ai fost la setul în care…", never "ai sărit"), closing (the outro
// line). Each template belongs to a `fact`; build.ts decides which facts the data supports and the variant
// is picked per user with a stable hash, so the same person always gets the same lines.
// Placeholders are filled with phrases that already carry the Romanian plural ("1 set", "2 seturi",
// "20 de seturi"), so a template never inflects a number itself.

export type RevealKind = 'general' | 'personal' | 'festival' | 'closing'
export type RevealTemplate = { id: string; kind: RevealKind; fact: string; lines: string[] }

export const REVEAL_TEMPLATES: readonly RevealTemplate[] = [
  // A. general (intro line)
  { id: 'a_tally_1', kind: 'general', fact: 'a_tally', lines: ['Tu ai trăit festivalul. Noi am ținut socoteala.'] },
  { id: 'a_tally_2', kind: 'general', fact: 'a_tally', lines: ['Am numărat fiecare set la care ai fost. Hai să vedem.'] },
  { id: 'a_tally_3', kind: 'general', fact: 'a_tally', lines: ['Fiecare set confirmat de tine a intrat la socoteală.'] },
  { id: 'a_open_1', kind: 'general', fact: 'a_open', lines: ['Hai să vedem ce a rămas după {nights} de festival.'] },
  { id: 'a_open_2', kind: 'general', fact: 'a_open', lines: ['Povestea ta de la {festival_name}, pe scurt.'] },

  // B. personal statistics
  { id: 'b_top_stage_1', kind: 'personal', fact: 'b_top_stage', lines: ['Scena ta a fost {stage}.', 'Acolo ai văzut {stage_share}.'] },
  { id: 'b_top_stage_2', kind: 'personal', fact: 'b_top_stage', lines: ['Ai ajuns la {stage} de {stage_times}.'] },
  { id: 'b_top_stage_3', kind: 'personal', fact: 'b_top_stage', lines: ['La {stage} ai văzut {stage_share}.'] },
  { id: 'b_top_artist_1', kind: 'personal', fact: 'b_top_artist', lines: ['Cel mai mult timp l-ai petrecut la {top_artist}.'] },
  { id: 'b_top_artist_2', kind: 'personal', fact: 'b_top_artist', lines: ['Primul în topul tău: {top_artist}.', 'Setul la care ai stat cel mai mult.'] },
  { id: 'b_top_artist_3', kind: 'personal', fact: 'b_top_artist', lines: ['{top_artist} a avut cel mai mult din timpul tău.'] },
  { id: 'b_genre_1', kind: 'personal', fact: 'b_genre', lines: ['Genul tău la festival: {genre}.', 'Așa au sunat {genre_share}.'] },
  { id: 'b_genre_2', kind: 'personal', fact: 'b_genre', lines: ['{genre_sets} de {genre}.', 'Genul la care ai revenit cel mai des.'] },
  { id: 'b_stages_1', kind: 'personal', fact: 'b_stages', lines: ['Ai trecut pe la {stages_seen} din {stages_total}.'] },
  { id: 'b_stages_2', kind: 'personal', fact: 'b_stages', lines: ['Harta ta: {stages_seen} din {stages_total}.', 'Restul te așteaptă data viitoare.'] },
  { id: 'b_stages_3', kind: 'personal', fact: 'b_stages', lines: ['Ai prins seturi pe {stages_seen} din {stages_total}.'] },
  { id: 'b_all_stages_1', kind: 'personal', fact: 'b_all_stages', lines: ['Ai fost la toate cele {stages_total}.', 'N-a rămas nicio scenă nevăzută.'] },
  { id: 'b_artists_1', kind: 'personal', fact: 'b_artists', lines: ['{artists} ți-au ținut companie.'] },
  { id: 'b_artists_2', kind: 'personal', fact: 'b_artists', lines: ['Ai văzut live {artists_diff}.'] },

  // C. festival-wide moments, with a personal reference
  { id: 'c_overview_1', kind: 'festival', fact: 'c_overview', lines: ['{moments_total} de vârf {span}.', 'Tu ai fost la {moments_mine}.'] },
  { id: 'c_overview_2', kind: 'festival', fact: 'c_overview', lines: ['Festivalul a avut {moments_total} de vârf.', 'Tu ai fost la {moments_mine} dintre ele.'] },
  { id: 'c_overview_3', kind: 'festival', fact: 'c_overview', lines: ['Din {moments_total} de vârf la {festival_name}, ai fost la {moments_mine}.'] },
  { id: 'c_biggest_1', kind: 'festival', fact: 'c_biggest', lines: ['Cel mai mare moment al festivalului: {big_people} la {big_artist}.', 'Ai fost la setul acela.'] },
  { id: 'c_biggest_2', kind: 'festival', fact: 'c_biggest', lines: ['Nicăieri n-au fost mai mulți oameni ca la {big_artist}.', 'Tu ai fost la setul acela.'] },
  { id: 'c_biggest_3', kind: 'festival', fact: 'c_biggest', lines: ['Cea mai mare mulțime a festivalului s-a strâns la {big_artist}.', 'Și tu ai fost la setul acela.'] },
  { id: 'c_singalong_1', kind: 'festival', fact: 'c_singalong', lines: ['Ai fost la setul în care publicul a cântat cu {type_artist}.'] },
  { id: 'c_jump_1', kind: 'festival', fact: 'c_jump', lines: ['Ai fost la setul în care publicul a sărit la {type_artist}.'] },
  { id: 'c_surge_1', kind: 'festival', fact: 'c_surge', lines: ['Ai fost la setul în care mulțimea s-a strâns la {type_artist}.'] },

  // D. closing (outro line)
  { id: 'd_numbers_1', kind: 'closing', fact: 'd_numbers', lines: ['{sets} și {hours} de muzică.', 'Restul îl ții minte tu.'] },
  { id: 'd_numbers_2', kind: 'closing', fact: 'd_numbers', lines: ['{hours} de muzică live la {festival_name}.', 'Fiecare minut a fost al tău.'] },
  { id: 'd_numbers_3', kind: 'closing', fact: 'd_numbers', lines: ['Ai strâns {sets} și {hours} de muzică.', 'Până data viitoare, ține-le minte.'] },
  { id: 'd_first_last_1', kind: 'closing', fact: 'd_first_last', lines: ['De la {first_artist} la {last_artist}, a fost festivalul tău.'] },
  { id: 'd_first_last_2', kind: 'closing', fact: 'd_first_last', lines: ['Ai început cu {first_artist} și ai încheiat cu {last_artist}.'] },
  { id: 'd_neutral_1', kind: 'closing', fact: 'd_neutral', lines: ['Muzica s-a oprit. Clipurile rămân aici.'] },
  { id: 'd_neutral_2', kind: 'closing', fact: 'd_neutral', lines: ['Luminile s-au aprins. Amintirile rămân ale tale.'] },
]

/** Moment types that have their own festival template (`c_<type>`), most telling first. */
export const REVEAL_MOMENT_TYPES = ['singalong', 'surge', 'jump'] as const

/** Everything the reveal lines may use. Numbers here are the only numbers they may show. */
export type RevealInput = {
  user_id: string
  festival_name: string
  nights: number
  is_minor: boolean
  persona_label: string | null
  /** confirmed sets, hours of music (as on the big-number card), distinct stages and artists */
  sets: number
  hours: number
  stages_seen: number
  stages_total: number
  artists: number
  /** most confirmed minutes; first and last confirmed set in festival order */
  top_artist: string | null
  first_artist: string | null
  last_artist: string | null
  /** the stage with the most confirmed sets */
  top_stage: { name: string; sets: number } | null
  /** most-seen lineup genre (display label) */
  top_genre: { label: string; sets: number } | null
  /** detected moments in the whole festival, and those at the user's confirmed sets */
  moments_total: number
  moments_mine: number
  /** the festival's moment with the biggest crowd figure, and whether its set is one of the user's */
  biggest: { artist: string; count: number; mine: boolean } | null
  /** a moment at one of the user's confirmed sets that no moment card shows yet */
  type_moment: { type: string; artist: string } | null
}
export type RevealLine = { template_id: string; fact: string; lines: string[] }
export type Reveals = { intro: RevealLine | null; personal: RevealLine[]; festival: RevealLine[]; closing: RevealLine | null }

/**
 * FNV-1a, 32 bit, with the murmur3 finalizer so the low bits mix too (plain FNV's lowest bit is only the
 * parity of the input, which made `% 2` picks move together). Same string, same number: no Math.random.
 */
export function stableHash(s: string): number {
  let h = 0x811c9dc5
  for (const ch of s) {
    h ^= ch.codePointAt(0)!
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

/** "4 din cele 5 seturi", "ambele seturi", "toate cele 3 seturi". */
const shareOf = (n: number, total: number) =>
  n < total ? `${n} din cele ${roCountN(total, 'set', 'seturi')}` : total === 2 ? 'ambele seturi' : `toate cele ${roCountN(total, 'set', 'seturi')}`

/** Every placeholder a template line uses. */
export const placeholders = (line: string) => [...line.matchAll(/\{(\w+)\}/g)].map((m) => m[1])

/** Fills the placeholders. A missing value throws: a line is never served with a "{…}" left in it. */
export function fillTemplate(lines: string[], tokens: Record<string, string>): string[] {
  return lines.map((l) => l.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = tokens[k]
    if (v === undefined) throw new Error(`reveal: no value for {${k}}`)
    return v
  }))
}

/** The placeholder values for one person (only those the data has). */
export function revealTokens(i: RevealInput): Record<string, string> {
  const t: Record<string, string> = {
    festival_name: i.festival_name,
    nights: nopti(i.nights),
    span: i.nights === 1 ? 'în toată noaptea' : `în cele ${roCountN(i.nights, 'noapte', 'nopți')}`,
    sets: roCountN(i.sets, 'set', 'seturi'),
    hours: roCountN(i.hours, 'oră', 'ore'),
    stages_seen: String(i.stages_seen),
    stages_total: roCountN(i.stages_total, 'scenă', 'scene'),
    artists: roCountN(i.artists, 'artist', 'artiști'),
    artists_diff: roCountN(i.artists, 'artist diferit', 'artiști diferiți'),
    moments_total: roCountN(i.moments_total, 'moment', 'momente'),
    moments_mine: String(i.moments_mine),
  }
  if (i.top_artist) t.top_artist = i.top_artist
  if (i.first_artist) t.first_artist = i.first_artist
  if (i.last_artist) t.last_artist = i.last_artist
  if (i.top_stage) {
    t.stage = i.top_stage.name
    t.stage_share = shareOf(i.top_stage.sets, i.sets)
    t.stage_times = roCountN(i.top_stage.sets, 'dată', 'ori')
  }
  if (i.top_genre) {
    t.genre = i.top_genre.label
    t.genre_sets = roCountN(i.top_genre.sets, 'set', 'seturi')
    t.genre_share = shareOf(i.top_genre.sets, i.sets)
  }
  if (i.biggest) {
    t.big_artist = i.biggest.artist
    t.big_people = oameni(i.biggest.count)
  }
  if (i.type_moment) t.type_artist = i.type_moment.artist
  return t
}

const variantOf = (userId: string, fact: string, tokens: Record<string, string>): RevealLine => {
  const vs = REVEAL_TEMPLATES.filter((t) => t.fact === fact)
  const t = vs[stableHash(`${userId}:${fact}`) % vs.length]
  return { template_id: t.id, fact, lines: fillTemplate(t.lines, tokens) }
}
const oneOf = <T>(userId: string, slot: string, xs: T[]) => xs[stableHash(`${userId}:${slot}`) % xs.length]

/** At most 2 personal facts the data supports, in priority order (the person's own picks first). */
export function personalFacts(i: RevealInput): string[] {
  if (i.sets < 1) return []
  const ok: string[] = []
  // A minor's story names no stage (same rule as the summary card).
  if (!i.is_minor && i.top_stage && i.top_stage.sets >= 2) ok.push('b_top_stage')
  if (i.sets >= 2 && i.top_artist) ok.push('b_top_artist')
  // The Front-Row Fan and Explorer persona cards already say the genre and the stages.
  if (i.top_genre && i.top_genre.sets >= 2 && i.persona_label !== 'front_row_fan') ok.push('b_genre')
  // One stage only: the stage card already says it ("toate cele 3 seturi"), unless it is left out (minor).
  const oneStageSaid = i.stages_seen === 1 && ok.includes('b_top_stage')
  if (i.stages_total >= 2 && i.stages_seen >= 1 && !oneStageSaid && i.persona_label !== 'explorer') ok.push(i.stages_seen < i.stages_total ? 'b_stages' : 'b_all_stages')
  if (i.artists >= 2) ok.push('b_artists')
  const first3 = ok.slice(0, 3)
  if (first3.length === 3) first3.splice(stableHash(`${i.user_id}:b_drop`) % 3, 1)
  return first3
}

/** At most 2 festival-wide facts, and none unless the person was at one of the moments. */
export function festivalFacts(i: RevealInput): string[] {
  if (i.moments_mine < 1) return []
  const out: string[] = []
  if (i.moments_total >= 2) out.push('c_overview')
  if (i.biggest?.mine) out.push('c_biggest')
  else if (i.type_moment && (REVEAL_MOMENT_TYPES as readonly string[]).includes(i.type_moment.type)) out.push(`c_${i.type_moment.type}`)
  return out
}

/** The reveal lines of one person's Wrapped (template fallback; same LLM rule as above: copy only, no new numbers). */
export function generateReveals(i: RevealInput): Reveals {
  const tokens = revealTokens(i)
  const introFact = oneOf(i.user_id, 'intro', i.sets > 0 ? ['a_tally', 'a_open'] : ['a_open'])
  const closingFact = oneOf(i.user_id, 'closing',
    i.sets >= 2 && i.first_artist && i.last_artist && i.first_artist !== i.last_artist ? ['d_numbers', 'd_first_last'] : i.sets >= 1 ? ['d_numbers'] : ['d_neutral'])
  return {
    intro: variantOf(i.user_id, introFact, tokens),
    personal: personalFacts(i).map((f) => variantOf(i.user_id, f, tokens)),
    festival: festivalFacts(i).map((f) => variantOf(i.user_id, f, tokens)),
    closing: variantOf(i.user_id, closingFact, tokens),
  }
}
