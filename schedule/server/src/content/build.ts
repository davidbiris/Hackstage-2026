// Builds the personal content payloads from attendance, persona, moments and organizer content:
// the festival Wrapped (spec section 7), the persona, the night card ("tonight") and highlights.
import type { DatabaseSync } from 'node:sqlite'
import {
  allUserIds, betweenSetsTypes, confirmedSets, dbFavorites, friendIds, getProfile, nightAnswered, nightAnswers, nightAttendance, slotFields,
} from './attendance.ts'
import { BETWEEN_SETS_LABELS, generateReveals, generateWrappedCopy, inNopti, momentVerb, nopti, oameni, REVEAL_MOMENT_TYPES, seturi } from './copy.ts'
import type { RevealLine } from './copy.ts'
import { approvedClipVideo, contentItems, isLive, withMoments } from './creators.ts'
import { clock, slotMinutes } from './data.ts'
import type { AttendanceRow, ContentData, Moment, NightSlot, Profile } from './data.ts'
import { computePersona, MIN_SETS_FOR_REVEALED, topGenre } from './persona.ts'
import type { Persona, PersonaInput, PersonaSet } from './persona.ts'

type User = { id: string; name: string }

const round1 = (x: number) => Math.round(x * 10) / 10
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name
const CHILL = new Set(['bar', 'food', 'experience'])
/** Card durations (spec section 3 card rules). */
const DATA_MS = 6000
const PERSONA_MS = 7000
const VIDEO_MAX_MS = 12000
const REVEAL_MS = 5000
/** Moment cards after the main one: clips from other sets the person was at. */
const MORE_CLIPS = 2
/** Sort key by crowd: a moment without a figure (`count: null`) ranks below every counted one. */
const crowdOf = (m: Moment) => m.count ?? -1

const userName = (db: DatabaseSync, id: string) =>
  (db.prepare('SELECT name FROM users WHERE id = ?').get(id) as { name: string } | undefined)?.name ?? id
export const displayName = (db: DatabaseSync, u: User, p: Profile | null = getProfile(db, u.id)) => p?.display_name || firstName(u.name)

/** Unit after a big number: 1 → singular, 20+ → "de …", else plural. */
const unit = (n: number, sg: string, pl: string) => {
  if (n === 1) return sg
  const r = Math.abs(n) % 100
  return Number.isInteger(n) && n !== 0 && (r === 0 || r >= 20) ? `de ${pl}` : pl
}

// ---------- persona ----------

type Ctx = { idx: Map<string, NightSlot>; confirmedByUser: Map<string, AttendanceRow[]> }
const ctx = (db: DatabaseSync, cd: ContentData): Ctx => {
  const confirmedByUser = new Map(allUserIds(db).map((id) => [id, confirmedSets(db, cd, id)]))
  return { idx: cd.slotIndex(), confirmedByUser }
}

/** Everything persona scoring needs for one user. */
export function personaInputFor(db: DatabaseSync, cd: ContentData, userId: string, c: Ctx = ctx(db, cd)): PersonaInput {
  const mine = c.confirmedByUser.get(userId) ?? confirmedSets(db, cd, userId)
  const friendSlots = friendIds(db, userId).map((f) => new Set((c.confirmedByUser.get(f) ?? []).map((r) => r.slot_id)))
  const sets: PersonaSet[] = mine.flatMap((r) => {
    const s = c.idx.get(r.slot_id)
    if (!s) return []
    return [{
      slot_id: r.slot_id, night: r.night, genre: cd.artist(s.artist_id).genre, stage_id: s.stage_id,
      headliner: s.billing >= 3, minutes: slotMinutes(s), stayed: r.stayed,
      friends_confirmed: friendSlots.filter((fs) => fs.has(r.slot_id)).length,
    }]
  })
  const demo = new Map(cd.slots(cd.demoNight()).map((s) => [s.slot_id, s.artist_id]))
  const favArtists = new Set([
    ...(cd.favoritesFixture().find((f) => f.user_id === userId)?.artist_ids ?? []),
    ...dbFavorites(db, userId).map((id) => demo.get(id)).filter((a): a is string => !!a),
  ])
  return {
    user_id: userId,
    profile: getProfile(db, userId),
    favorites_count: favArtists.size,
    sets,
    nights: nightAnswers(db, cd, userId).map((n) => ({ night: n.night, stayed_after_last_set: n.stayed_after_last_set, between_sets: n.between_sets })),
    max_sets: Math.max(sets.length, ...[...c.confirmedByUser.values()].map((v) => v.length)),
    festival_nights: cd.nights().length,
    stages_total: cd.stageIds().length,
    genre_map: cd.genreMap().map,
  }
}

export const personaFor = (db: DatabaseSync, cd: ContentData, userId: string): Persona => computePersona(personaInputFor(db, cd, userId))

/** Persona label of every user (shared context built once). Users without a label are left out. */
export function personaLabels(db: DatabaseSync, cd: ContentData): Map<string, string> {
  const c = ctx(db, cd)
  const out = new Map<string, string>()
  for (const id of allUserIds(db)) {
    const label = computePersona(personaInputFor(db, cd, id, c)).label
    if (label) out.set(id, label)
  }
  return out
}

// ---------- festival Wrapped ----------

export type Card = { type: string; duration_ms: number; palette?: string; props: Record<string, unknown> }
export type Wrapped = { user_id: string; scope: 'festival'; locale: 'ro'; cards: Card[]; share: { summary_png: string | null } }

/** A reveal message card (copy.ts): one or two short lines. Personal ones use the lists palette, festival-wide ones the moment palette. */
const revealCard = (r: RevealLine, category: 'personal' | 'festival'): Card => ({
  type: 'reveal', duration_ms: REVEAL_MS, palette: category === 'personal' ? 'lists' : 'moment',
  props: { category, template_id: r.template_id, lines: r.lines },
})

export function buildFestivalWrapped(db: DatabaseSync, cd: ContentData, user: User): Wrapped {
  const c = ctx(db, cd)
  const profile = getProfile(db, user.id)
  const name = displayName(db, user, profile)
  const isMinor = profile?.is_minor === true
  const festival = cd.festival()
  const nNights = cd.nights().length
  const multiNight = nNights > 1
  const input = personaInputFor(db, cd, user.id, c)
  const persona = computePersona(input)
  const confirmed = (c.confirmedByUser.get(user.id) ?? []).filter((r) => c.idx.has(r.slot_id))
  const slotOf = (r: AttendanceRow) => c.idx.get(r.slot_id)!
  const weight = (r: AttendanceRow) => (r.stayed === 'part' ? 0.5 : 1)

  const minutes = confirmed.reduce((t, r) => t + slotMinutes(slotOf(r)) * weight(r), 0)
  const hours = round1(minutes / 60)
  const nightsWithSets = new Set(confirmed.map((r) => r.night)).size
  const stagesSeen = new Set(confirmed.map((r) => slotOf(r).stage_id)).size
  const setsN = confirmed.length

  // The user's confirmed moment with the highest count (moments without a figure come last).
  const confirmedSlots = new Set(confirmed.map((r) => r.slot_id))
  // Crowd figures and moments only from the counted stage (Nibiru Arena, where the clips were filmed and Live ops
  // counts): a moment on another stage has no measured crowd behind it. Without a clip map, all of them.
  const counted = cd.countedStages()
  const moments = cd.moments().filter((m) => !counted.size || counted.has(m.poi_id))
  const items = contentItems(db, cd)
  const byCrowd = (a: Moment, b: Moment) => crowdOf(b) - crowdOf(a) || a.night - b.night || clock(a.ts) - clock(b.ts)
  const biggest = moments.filter((m) => confirmedSlots.has(m.slot_id)).sort(byCrowd)[0] as Moment | undefined
  // A set with several moments (real clips): when its biggest one has no approved clip but another does, show that one.
  const top = biggest && !approvedClipVideo(items, biggest.id)
    ? moments.filter((m) => m.slot_id === biggest.slot_id && approvedClipVideo(items, m.id)).sort(byCrowd)[0] ?? biggest
    : biggest
  const when = (m: Moment) => (multiNight ? `Noaptea ${m.night}, ${m.ts}` : m.ts)
  // After "the" moment: up to MORE_CLIPS more, one per other confirmed set that has an approved clip
  // (that set's biggest moment with a clip). Real footage (source "camera") goes before replay
  // placeholders, then biggest crowd first.
  const moreClips: Moment[] = []
  if (top) {
    const bySlot = new Map<string, Moment>()
    for (const m of moments) {
      if (m.slot_id === top.slot_id || !confirmedSlots.has(m.slot_id) || !approvedClipVideo(items, m.id)) continue
      const cur = bySlot.get(m.slot_id)
      if (!cur || crowdOf(m) > crowdOf(cur) || (crowdOf(m) === crowdOf(cur) && clock(m.ts) < clock(cur.ts))) bySlot.set(m.slot_id, m)
    }
    const real = (m: Moment) => (m.source === 'camera' ? 0 : 1)
    moreClips.push(...[...bySlot.values()].sort((a, b) => real(a) - real(b) || byCrowd(a, b)).slice(0, MORE_CLIPS))
  }

  // Top artists: confirmed minutes, then moments, then first seen.
  const byArtist = new Map<string, { name: string; mins: number; moments: number; order: number }>()
  for (const r of confirmed) {
    const s = slotOf(r)
    const a = byArtist.get(s.artist_id) ?? { name: s.artist, mins: 0, moments: 0, order: Infinity }
    a.mins += slotMinutes(s) * weight(r)
    a.moments += moments.filter((m) => m.slot_id === r.slot_id).length
    a.order = Math.min(a.order, r.night * 10000 + clock(s.start))
    byArtist.set(s.artist_id, a)
  }
  const topArtists = [...byArtist.values()].sort((a, b) => b.mins - a.mins || b.moments - a.moments || a.order - b.order).slice(0, 3).map((a) => a.name)

  // Moment cards: the main moment and the extra clips, minus any with neither a crowd figure nor a clip.
  const momentCards = (top ? [top, ...moreClips] : []).filter((m) => m.count !== null || approvedClipVideo(items, m.id))

  // Reveal messages (copy.ts): only numbers and names from the data above.
  const tg = topGenre(input.sets, cd.genreMap().labels)
  const inOrder = [...confirmed].sort((a, b) => a.night - b.night || clock(slotOf(a).start) - clock(slotOf(b).start))
  const byStage = new Map<string, { name: string; sets: number; mins: number }>()
  for (const r of confirmed) {
    const s = slotOf(r)
    const st = byStage.get(s.stage_id) ?? { name: s.stage_name, sets: 0, mins: 0 }
    st.sets++
    st.mins += slotMinutes(s) * weight(r)
    byStage.set(s.stage_id, st)
  }
  const topStage = [...byStage].sort((a, b) => b[1].sets - a[1].sets || b[1].mins - a[1].mins || a[0].localeCompare(b[0]))[0]?.[1]
  const festBiggest = moments.filter((m) => m.count !== null).sort(byCrowd)[0] as Moment | undefined
  const shownSlots = new Set(momentCards.map((m) => m.slot_id))
  const typeRank = (t: string) => (REVEAL_MOMENT_TYPES as readonly string[]).indexOf(t)
  const typeMoment = moments
    .filter((m) => confirmedSlots.has(m.slot_id) && !shownSlots.has(m.slot_id) && typeRank(m.type) >= 0)
    .sort((a, b) => typeRank(a.type) - typeRank(b.type) || byCrowd(a, b))[0]
  const reveals = generateReveals({
    user_id: user.id,
    festival_name: festival.name,
    nights: nNights,
    is_minor: isMinor,
    persona_label: persona.label,
    sets: setsN,
    hours,
    stages_seen: stagesSeen,
    stages_total: cd.stageIds().length,
    artists: byArtist.size,
    top_artist: topArtists[0] ?? null,
    first_artist: inOrder.length ? slotOf(inOrder[0]).artist : null,
    last_artist: inOrder.length ? slotOf(inOrder[inOrder.length - 1]).artist : null,
    top_stage: topStage ? { name: topStage.name, sets: topStage.sets } : null,
    top_genre: tg ? { label: tg.label, sets: tg.sets } : null,
    moments_total: moments.length,
    moments_mine: moments.filter((m) => confirmedSlots.has(m.slot_id)).length,
    biggest: festBiggest ? { artist: cd.artist(festBiggest.artist_id).name, count: festBiggest.count!, mine: confirmedSlots.has(festBiggest.slot_id) } : null,
    type_moment: typeMoment ? { type: typeMoment.type, artist: cd.artist(typeMoment.artist_id).name } : null,
  })
  const [personal1, personal2] = reveals.personal

  const cards: Card[] = []
  cards.push({
    type: 'intro', duration_ms: 0, palette: 'intro',
    props: { title: festival.name, subtitle: nopti(nNights), name, cta: 'Hai!', line: reveals.intro?.lines.join(' ') ?? null, line_id: reveals.intro?.template_id ?? null },
  })

  if (setsN > 0) {
    cards.push({
      type: 'big_number', duration_ms: DATA_MS, palette: 'numbers',
      props: { value: hours, unit: `${unit(hours, 'oră', 'ore')} de muzică live`, sub: `${seturi(setsN)} ${inNopti(nightsWithSets)}` },
    })
  }
  if (personal1) cards.push(revealCard(personal1, 'personal'))

  for (const m of momentCards) {
    const video = approvedClipVideo(items, m.id)
    const clipMs = m.clip_end !== null ? (m.clip_end - (m.clip_start ?? 0)) * 1000 : VIDEO_MAX_MS
    cards.push({
      type: 'moment', duration_ms: video ? Math.min(VIDEO_MAX_MS, clipMs || VIDEO_MAX_MS) : DATA_MS, palette: 'moment',
      props: {
        // No crowd figure: `count` and `count_text` are null and the card shows the clip without a number.
        moment_id: m.id, count: m.count, count_text: m.count === null ? null : oameni(m.count), artist: cd.artist(m.artist_id).name,
        verb: momentVerb(m.type), when: when(m), video, badge: 'Ai fost acolo.',
      },
    })
  }

  for (const r of reveals.festival) cards.push(revealCard(r, 'festival'))
  if (personal2) cards.push(revealCard(personal2, 'personal'))

  if (persona.label) {
    const revealed = setsN >= MIN_SETS_FOR_REVEALED && persona.label === persona.revealed
    // Friends who were at the sets shared with ≥ 2 friends (first names only: minor rule).
    const sharedSlots = new Set(input.sets.filter((s) => s.friends_confirmed >= 2).map((s) => s.slot_id))
    const friendNames = friendIds(db, user.id)
      .map((f) => ({ f, n: (c.confirmedByUser.get(f) ?? []).filter((r) => sharedSlots.has(r.slot_id)).length }))
      .filter((x) => x.n > 0).sort((a, b) => b.n - a.n || a.f.localeCompare(b.f))
      .map((x) => displayName(db, { id: x.f, name: userName(db, x.f) }))
    const answers = nightAnswers(db, cd, user.id)
    const placeCount = new Map<string, number>()
    for (const a of answers) if (a.between_sets && CHILL.has(a.between_sets)) placeCount.set(a.between_sets, (placeCount.get(a.between_sets) ?? 0) + 1)
    const copy = generateWrappedCopy({
      label: persona.label,
      revealed,
      twist: persona.twist,
      onboarding_genres: profile?.genres ?? [],
      top_genre: tg ? { label: tg.label, sets: tg.sets } : null,
      sets: setsN,
      nights_with_sets: nightsWithSets,
      stayed_after_nights: answers.filter((a) => a.stayed_after_last_set === true).length,
      chill_places: [...placeCount].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([p]) => p),
      shared_sets: sharedSlots.size,
      friend_first_names: friendNames,
      stages_seen: stagesSeen,
      stages_total: cd.stageIds().length,
      headliner_sets: input.sets.filter((s) => s.headliner).length,
    })
    const genre = persona.label === 'front_row_fan' && tg ? tg : null
    cards.push({
      type: 'persona', duration_ms: PERSONA_MS, palette: `persona:${persona.label}`,
      props: {
        label: persona.label, title: copy.title, genre: genre?.id ?? null, genre_label: genre?.label ?? null,
        declared: persona.declared, revealed: persona.revealed, twist: persona.twist, copy: copy.copy,
      },
    })
  }

  if (setsN > 0) {
    cards.push({
      type: 'summary', duration_ms: DATA_MS, palette: 'persona_default',
      props: {
        name,
        persona: persona.label,
        persona_title: persona.label ? cards.find((x) => x.type === 'persona')?.props.title ?? null : null,
        genre: (cards.find((x) => x.type === 'persona')?.props.genre as string | null | undefined) ?? null,
        numbers: [
          { value: setsN, label: unit(setsN, 'set', 'seturi') },
          { value: hours, label: `${unit(hours, 'oră', 'ore')} de muzică` },
          { value: stagesSeen, label: unit(stagesSeen, 'scenă', 'scene') },
          { value: nightsWithSets, label: unit(nightsWithSets, 'noapte', 'nopți') },
        ],
        top_artists: topArtists,
        // Minor rule: the share card leaves out set times and stage names (it never names a stage at all).
        moment: top ? { artist: cd.artist(top.artist_id).name, when: isMinor ? null : when(top) } : null,
      },
    })
  }

  // The web matches the outro buttons by position: the first opens the clips feed, the second closes.
  cards.push({
    type: 'outro', duration_ms: 0, palette: 'outro',
    props: { title: `Asta a fost ${festival.name}`, line: reveals.closing?.lines.join(' ') ?? null, line_id: reveals.closing?.template_id ?? null, buttons: ['Vezi highlights', 'Ne vedem data viitoare'] },
  })
  return { user_id: user.id, scope: 'festival', locale: 'ro', cards, share: { summary_png: null } }
}

// ---------- night card ----------

const momentOn = (moments: Moment[], slotId: string) => {
  const m = moments.filter((x) => x.slot_id === slotId).sort((a, b) => crowdOf(b) - crowdOf(a))[0]
  return m ? { moment_id: m.id, ts: m.ts, count: m.count, type: m.type } : null
}

export function buildTonight(db: DatabaseSync, cd: ContentData, userId: string, night: number) {
  const lineup = cd.slots(night)
  const bySlot = new Map(lineup.map((s) => [s.slot_id, s]))
  const moments = cd.moments().filter((m) => m.night === night)
  const sets = nightAttendance(db, cd, userId, night)
    .filter((r) => bySlot.has(r.slot_id))
    .map((r) => ({ ...slotFields(bySlot.get(r.slot_id)!), inferred: r.inferred, confirmed: r.confirmed, stayed: r.stayed, moment: momentOn(moments, r.slot_id) }))
    .sort((a, b) => clock(a.start) - clock(b.start) || a.stage_id.localeCompare(b.stage_id))
  return {
    night,
    date: cd.nightDate(night),
    sets,
    lineup: lineup.map(slotFields),
    between_sets_options: betweenSetsTypes(cd).map((type) => ({ type, label: BETWEEN_SETS_LABELS[type] })),
    answered: nightAnswered(db, cd, userId, night),
  }
}

/** Moments unlocked by a night's confirmed sets. */
export function unlockedMoments(db: DatabaseSync, cd: ContentData, rows: AttendanceRow[]) {
  const items = contentItems(db, cd)
  const confirmed = new Set(rows.filter((r) => r.confirmed === true).map((r) => r.slot_id))
  return cd.moments().filter((m) => confirmed.has(m.slot_id))
    .sort((a, b) => crowdOf(b) - crowdOf(a) || clock(a.ts) - clock(b.ts))
    .map((m) => ({ moment_id: m.id, slot_id: m.slot_id, artist: cd.artist(m.artist_id).name, ts: m.ts, count: m.count, video: approvedClipVideo(items, m.id) }))
}

// ---------- highlights ----------

const KIND_ORDER: Record<string, number> = { reel: 0, clip: 1, night_story: 2, artist_card: 3 }

/** Approved/published content, newest night first, with "Ai fost aici" (been_here) for this user. */
export function buildHighlights(db: DatabaseSync, cd: ContentData, userId: string) {
  const mine = new Set(confirmedSets(db, cd, userId).map((r) => r.slot_id))
  const items = contentItems(db, cd).filter((c) => isLive(c.status))
    .sort((a, b) => b.night - a.night || (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9) || a.id.localeCompare(b.id))
    .map((c) => {
      const full = withMoments(cd, c)
      return {
        ...full,
        video: c.video_path,
        caption: c.captions.instagram_ro,
        artists: [...new Set(full.moments.map((m) => cd.artist(m.artist_id).name))],
        been_here: full.moments.some((m) => mine.has(m.slot_id)),
        // One of David's clips without cleared rights, shown only while the "test clips" demo switch is on.
        test_only: cd.rightsBlocked(c.id),
      }
    })
  return { items }
}
