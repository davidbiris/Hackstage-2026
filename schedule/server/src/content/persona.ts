// Persona scoring, content plan B4 (generic festival). Deterministic: the LLM never picks the label.
// Declared scores come from the onboarding profile, revealed scores from confirmed attendance and the
// user's own night-card answers. Never uses gender, age or place of origin (the profile fields
// age_band, is_minor, country, county and city are not read here).
import type { Profile, Stayed } from './data.ts'

export const LABELS = ['front_row_fan', 'partymaker', 'chill_mode', 'gasca_leader', 'explorer', 'headliner_hunter'] as const
export type Label = (typeof LABELS)[number]
export type Scores = Record<Label, number>

/** The persona contract shape. `revealed` is null when the user has no confirmed set yet. */
export type Persona = {
  user_id: string
  declared: Label | null
  revealed: Label | null
  label: Label | null
  twist: boolean
  /** 0–1 per label, from the side that picked `label` (revealed with ≥ 3 confirmed sets, else declared) */
  scores: Partial<Record<Label, number>>
}

/** A confirmed set, with what scoring needs to know about it. */
export type PersonaSet = {
  slot_id: string
  night: number
  /** lineup genre id of the artist (David's artists.json) */
  genre: string
  stage_id: string
  headliner: boolean
  minutes: number
  stayed: Stayed | null
  /** how many of the user's friends also confirmed this slot */
  friends_confirmed: number
}
export type PersonaNight = { night: number; stayed_after_last_set: boolean | null; between_sets: string | null }
export type PersonaInput = {
  user_id: string
  profile: Pick<Profile, 'reasons' | 'genres' | 'interests' | 'group_type'> | null
  /** distinct favorited artists */
  favorites_count: number
  /** confirmed sets only, all nights */
  sets: PersonaSet[]
  /** night-level answers (nights the user answered) */
  nights: PersonaNight[]
  /** most confirmed sets of any user (this user included) */
  max_sets: number
  festival_nights: number
  stages_total: number
  /** onboarding genre → lineup genre ids (schedule/contracts/genre_map.json) */
  genre_map: Record<string, string[]>
}

export const MIN_SETS_FOR_REVEALED = 3
const CHILL_PLACES = new Set(['bar', 'food', 'experience'])

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const r2 = (x: number) => Math.round(x * 100) / 100
/**
 * Revealed score from a rule: a met rule scores 0.6–1 (0.6 + 0.4 × strength), an unmet one 0–0.57
 * (how close it came). So any label whose rule holds beats every label whose rule does not.
 */
const rule = (met: boolean, closeness: number, strength: number) =>
  met ? 0.6 + 0.4 * clamp01(strength) : 0.57 * clamp01(closeness)

/** Most-seen lineup genre: most confirmed sets, then most minutes, then genre id. */
export function topGenreId(sets: Pick<PersonaSet, 'genre' | 'minutes' | 'stayed'>[]): { id: string; sets: number } | null {
  const by = new Map<string, { n: number; mins: number }>()
  for (const s of sets) {
    const g = by.get(s.genre) ?? { n: 0, mins: 0 }
    g.n++
    g.mins += s.minutes * (s.stayed === 'part' ? 0.5 : 1)
    by.set(s.genre, g)
  }
  const best = [...by].sort((a, b) => b[1].n - a[1].n || b[1].mins - a[1].mins || a[0].localeCompare(b[0]))[0]
  return best ? { id: best[0], sets: best[1].n } : null
}
/** Top genre with its display label (for the "Front-Row Fan · {genre}" copy). */
export function topGenre(sets: Pick<PersonaSet, 'genre' | 'minutes' | 'stayed'>[], labels: Record<string, string>) {
  const t = topGenreId(sets)
  return t ? { id: t.id, label: labels[t.id] ?? t.id, sets: t.sets } : null
}

export function declaredScores(i: Pick<PersonaInput, 'profile' | 'favorites_count'>): Scores {
  const p = i.profile
  const reasons = new Set(p?.reasons ?? [])
  const interests = new Set(p?.interests ?? [])
  const nGenres = p?.genres.length ?? 0
  const beachPool = (interests.has('plaja') ? 1 : 0) + (interests.has('piscina') ? 1 : 0)
  return {
    // At least one genre picked, higher with fewer picked. One genre stays below `petrec` (0.6 < 0.8).
    front_row_fan: nGenres > 0 ? Math.max(0.2, 0.6 - 0.1 * (nGenres - 1)) : 0,
    partymaker: reasons.has('petrec') ? 0.8 : 0,
    chill_mode: reasons.has('relaxez') ? 0.7 + 0.1 * beachPool : beachPool > 0 ? 0.4 + 0.1 * beachPool : 0,
    gasca_leader: p?.group_type?.startsWith('gasca_') ? 0.8 : 0,
    explorer: reasons.has('explorez') ? 0.8 : 0,
    headliner_hunter: i.favorites_count > 0 && i.favorites_count <= 4 ? 0.5 + 0.1 * (4 - i.favorites_count) : 0,
  }
}

export function revealedScores(i: PersonaInput): Scores {
  const n = i.sets.length
  if (n === 0) return { front_row_fan: 0, partymaker: 0, chill_mode: 0, gasca_leader: 0, explorer: 0, headliner_hunter: 0 }

  // front_row_fan: ≥ 60% of sets are one genre, and stayed full on ≥ 80% of those.
  const top = topGenreId(i.sets)!
  const topShare = top.sets / n
  const topFull = i.sets.filter((s) => s.genre === top.id && s.stayed !== 'part').length / top.sets
  const frontRow = rule(topShare >= 0.6 && topFull >= 0.8,
    Math.min(topShare / 0.6, topFull / 0.8),
    ((topShare - 0.6) / 0.4 + (topFull - 0.8) / 0.2) / 2)

  // partymaker: most sets of anyone, and stayed after the last set on ≥ 2 nights (1 on a one-night festival).
  const needNights = Math.min(2, Math.max(1, i.festival_nights))
  const answered = new Set([...i.nights.map((x) => x.night), ...i.sets.map((s) => s.night)]).size
  const stayedAfter = i.nights.filter((x) => x.stayed_after_last_set === true).length
  const setsRatio = i.max_sets > 0 ? n / i.max_sets : 0
  const party = rule(n >= i.max_sets && stayedAfter >= needNights,
    Math.min(setsRatio, stayedAfter / needNights),
    answered > 0 ? stayedAfter / answered : 0)

  // chill_mode: ≤ 1 set per night on average, and between_sets is bar/food/experience on most nights.
  const perNight = answered > 0 ? n / answered : n
  const chillNights = i.nights.filter((x) => x.between_sets !== null && CHILL_PLACES.has(x.between_sets)).length
  const chillShare = answered > 0 ? chillNights / answered : 0
  const chill = rule(perNight <= 1 && chillShare > 0.5,
    Math.min(perNight > 0 ? 1 / perNight : 1, chillShare / 0.51),
    (chillShare - 0.5) / 0.5)

  // gasca_leader: ≥ 50% of sets shared with ≥ 2 friends.
  const shared = i.sets.filter((s) => s.friends_confirmed >= 2).length / n
  const gasca = rule(shared >= 0.5, shared / 0.5, (shared - 0.5) / 0.5)

  // explorer: sets on every stage.
  const stages = new Set(i.sets.map((s) => s.stage_id)).size
  const explorer = rule(i.stages_total > 0 && stages >= i.stages_total,
    i.stages_total > 0 ? stages / i.stages_total : 0,
    n / (2 * Math.max(1, i.stages_total)))

  // headliner_hunter: mostly headliner slots.
  const head = i.sets.filter((s) => s.headliner).length / n
  const headliner = rule(head > 0.5, head / 0.51, (head - 0.5) / 0.5)

  return { front_row_fan: frontRow, partymaker: party, chill_mode: chill, gasca_leader: gasca, explorer, headliner_hunter: headliner }
}

/** Highest score; ties go to the earlier label in LABELS. Null when every score is 0. */
const best = (s: Scores): Label | null => {
  let out: Label | null = null
  for (const l of LABELS) if (s[l] > 0 && (out === null || s[l] > s[out])) out = l
  return out
}
const rounded = (s: Scores) => Object.fromEntries(LABELS.map((l) => [l, r2(s[l])])) as Scores

/** The lineup genres the user's onboarding genres map to. */
export const mappedGenres = (genres: string[], map: Record<string, string[]>) => new Set(genres.flatMap((g) => map[g] ?? []))

export function computePersona(i: PersonaInput): Persona {
  const dec = declaredScores(i)
  const rev = revealedScores(i)
  const declared = best(dec)
  const revealed = i.sets.length > 0 ? best(rev) : null
  const useRevealed = i.sets.length >= MIN_SETS_FOR_REVEALED && revealed !== null
  const label = useRevealed ? revealed : declared
  // Twist: the most-seen genre is not among the genres the onboarding picks map to. It is a revealed
  // fact, so it needs the same ≥ 3 confirmed sets (spec section 3: below that the card has no twist).
  const top = topGenreId(i.sets)
  // No onboarding genres picked → nothing to contradict, no twist.
  const twist = useRevealed && top !== null && (i.profile?.genres.length ?? 0) > 0 && !mappedGenres(i.profile?.genres ?? [], i.genre_map).has(top.id)
  return { user_id: i.user_id, declared, revealed, label, twist, scores: rounded(useRevealed ? rev : dec) }
}
