# Festival Wrapped + Creators: spec for the attendee and content workstream

> **Changed 12 Dec 2026: generic festival.** This spec is for a generic festival, not a named one. David's lineup (`data/lineup`) and map (`data/map`) are the source of truth. The festival name, nights (count and dates) and stages come from `schedule/contracts/festival.json`, and all copy uses `{festival_name}` as plain text. No festival, venue, date or artist name is hardcoded in copy, templates or fixtures: the examples below use placeholders or David's real artists and stages. The number of nights is a variable (`{n} nopți`, singular "o noapte"), and the Wrapped works for one night or several. Personas are genre-agnostic: `front_row_fan` (with its genre) replaces `front_row_trapper`, and `chill_mode` replaces `beach_chiller`. The twist compares the user's onboarding genres, mapped through `schedule/contracts/genre_map.json`, with the genre they saw most.

Owner: attendee app + content (one person). Read after `Hackstage plan: 3 workstreams and how they link` and `hackstage_content_plan.md`.

This file is the detailed spec for the user-facing Wrapped and for organizer content creation. It **supersedes the UI parts** of `hackstage_content_plan.md` (A5 Creators tab, A6 night story, A7 artist cards, B5 Daily Wrapped, B6 Festival Wrapped, B7 share rendering). The data shapes (`profile`, `moment`, `footage`, `content`, `attendance`, `persona`) and the no-location rule from that file stay exactly as they are.

## Instructions for Claude Code

- No live location of any kind. Everything personal comes from the user's schedule, their night-card answers and their onboarding profile.
- Build the Wrapped as a **data-driven story player**: the backend returns an ordered list of cards as JSON, and the frontend renders each card by its `type`. Adding or reordering cards must not need frontend changes beyond a new card component.
- Every card must render from fixtures alone. Every LLM call has a template fallback.
- The format is inspired by Spotify Wrapped (story cards, tease-then-reveal, one big number per card, sound, shareable cards). Do not copy Spotify's logo, colors, fonts or wording.
- **No logos at all**: no Spotify, festival, venue or any other brand's logos, wordmarks, icons or brand image files anywhere (story player, cards, share images, clip overlays, Creators tab). The festival name may appear only as plain text in copy, set in the app's normal fonts. The visual identity comes from the palette, type, grain and motion in section 5.
- Priorities: P0 first, then P1, then P2. A task is done when its acceptance criteria pass.

## 1. What we take from Spotify Wrapped

Patterns seen in the 2026 Spotify Wrapped flow, and what each becomes here:

| Spotify pattern | Why it works | Our version |
|---|---|---|
| A **Wrapped tab and hero card** on the home screen ("Your 2026 Wrapped", "Let's go") | One obvious entry point, feels like an event | A **Wrapped** pill and hero card in the festival app: "{festival_name} Wrapped · {n} nopți · Hai!" |
| **Cold open with video and a date** ("Let's start at the very beginning, 1 January 00:00") | Starts with a memory, not a statistic | "Totul a început pe {date}, {HH:MM}" with the clip of the user's first confirmed set |
| **Tease card, then reveal card** ("You listened to a lot this year. We kept a tally." → "113 minutes listened") | Builds suspense, one idea per screen | "Ai stat mult în fața scenei. Am ținut socoteala." → "14 ore de muzică live" |
| **A playful made-up metric** ("listening age 43") | The most shared card, because it is about *you*, not numbers | "Ora ta de petrecere: 01:47" (the user's typical latest set time), with a short label like "Night owl" |
| **Count teaser, then a ranked list** ("You jumped between 434 genres" → "Your top genres", tap to change tracks) | A list feels like a personal chart | "Ai fost la 4 scene" → "Top artiștii tăi" (top 5), tap a row to play that artist's moment |
| **Big grid of covers** ("3,327 songs kept you company") | Shows volume visually | "21 de artiști ți-au ținut companie": grid of the artists' photos from the lineup, the user's top ones lit up |
| **Archetype with a 3D object** ("Your sound status", "You and your music had chemistry") | Identity, the thing people post | "Statusul tău de festival": the persona with its own object (see section 4) and the declared-vs-revealed twist |
| **"Oh, and one more thing"** bonus | A second peak after you think it is over | "Oh, și încă ceva": your gașcă (who you shared most sets with) or "tu vs. festivalul" |
| **End card with a call to action** ("That's all for this year", playlist, Listen, swipe up) | Ends with somewhere to go | "Asta a fost {festival_name}" + share card + "Vezi clipurile tale" + "Ne vedem data viitoare" |
| **Feed of editorial video clips after the story** (artist clip, short editorial caption, Follow, share) | Keeps people watching after Wrapped ends | The **organizer's highlight clips** from the Creators tab, as a vertical feed with the organizer's captions and an "Ai fost aici" badge on moments the user confirmed |
| **Wrapped Party** (compare with friends) | Social, brings friends in | **Wrapped Gașca**: compare with your friends (P1) |
| **Global lists** (Top Artists of 2026 Global, 2026 in Music) | Context for your personal numbers | "{festival_name} în cifre": top artists by crowd, biggest moments, from the organizer data |
| **Sound on every card** | Emotion | Each card plays **live audio from the festival's own footage** of that moment (the festival owns it; no licensed track previews needed) |

## 2. Entry points (P0)

- **Wrapped pill and hero card** on the app home, visible from the morning after the last night in `festival.json` (a "drop" toggle in the demo).
- **Push on drop day**: "{festival_name} Wrapped e gata. {n} nopți, un singur rezumat." (one night: "O noapte, un singur rezumat.") Opens the story player.
- **Daily Wrapped** (mini, 3–4 cards) after each night's confirmation card, from night 1. It trains people to confirm every night, which the full Wrapped depends on.
- Below the hero card: **"Highlights"** (the organizer clip feed) and **"{festival_name} în cifre"** (festival-wide lists).

## 3. The Festival Wrapped story (P0 unless marked)

Cards in order. Each card has a background style, an animation, an optional sound and a share button. `{}` marks data. Copy is Romanian. English is generated only for profiles whose country is not RO.

| # | Type | Content | Data | Media and sound |
|---|---|---|---|---|
| 1 | `intro` | "{festival_name}" · "{n} nopți" · "Hai!" button | — | Accent gradient blob animation. The **Hai!** tap also unlocks audio (browsers need a user gesture). |
| 2 | `cold_open` | "Hai să începem cu începutul" · "{date}" · "{HH:MM}" · "{artist}" | first confirmed slot | Clip of a moment from that set if one exists, otherwise a stage wide shot. Its live audio. |
| 3 | `tease` | "Ai stat mult în fața scenei." / "Am ținut socoteala." | — | Grain + slow blobs |
| 4 | `big_number` | "{14}" · "ore de muzică live" + a small line: "{9} seturi în {n} nopți" (one night: "{9} seturi într-o noapte") | confirmed slots, durations (`stayed: part` counts half) | Number counts up from 0 |
| 5 | `tease` | "Ora ta de petrecere?" | — | — |
| 6 | `big_number` | "{01:47}" · label "{Night owl}" + one line of copy | median end time of the user's latest set per night, plus `stayed_after_last_set` | Labels: before 23:30 "Early bird", 23:30–01:00 "Prime time", after 01:00 "Night owl", stayed after last set on ≥ 2 nights "Până la răsărit" |
| 7 | `count_tease` | "Ai fost la {4} scene" | distinct stages | Stage names fly in |
| 8 | `top_list` | "Top artiștii tăi" 1–5, tap a row to switch the sound | ranked by confirmed time, then by moments | Each row plays that artist's moment audio |
| 9 | `grid` | "{21} de artiști ți-au ținut companie" | all confirmed artists | Grid of lineup photos: all dim, the user's lit, then zoom on the top one |
| 10 | `moment` | "Momentul tău" · "{11.200} de oameni" · "au sărit la {artist}" · "{Noaptea n, HH:MM}" (just "{HH:MM}" when the festival has one night) | the user's confirmed moment with the highest `count` | **The organizer's clip** of that moment, full screen, with its audio. "Ai fost acolo." |
| 11 | `tease` | "Statusul tău de festival" | — | The persona object spins in, blurred |
| 12 | `persona` | Object + label + copy. If `twist`: "Ai zis că asculți {declared_genre}. Ai fost la {9} seturi de {top_genre}. Bine ai venit, Front-Row Fan · {top_genre}." | `persona` | Persona colors (section 4) |
| 13 | `one_more_thing` (P1) | "Oh, și încă ceva" | — | Light-streak burst |
| 14 | `gasca` (P1) or `vs_festival` | Gașca: "Ai împărțit {6} seturi cu {friend_1} și {friend_2}" + their avatars. If no friends: "Ai văzut mai multe seturi decât {78}% dintre cei de la festival." | friends' confirmed attendance, or a percentile over all users | — |
| 15 | `festival` | "{festival_name} a avut {N} momente de vârf. Cel mai mare: {count} de oameni la {artist}." | festival-wide moments (same data as the Creators tab) | Short reel montage |
| 16 | `summary` | Share card: name, persona, 4 numbers, top 3 artists, "Momentul meu: {artist} {time}" | everything above | Static design, the card people post |
| 17 | `outro` | "Asta a fost {festival_name}" · a closing reveal line · buttons "Vezi clipurile tale" · "Ne vedem data viitoare" | — | Leads into the highlights feed |

Card rules:
- **One idea per card.** At most one big number and two short lines.
- A tease card lasts 2.5 s. A data card lasts 6 s. A video card lasts the length of its clip (max 12 s).
- Built so far (Dec 12): card 10 can repeat. After "Momentul tău" come up to two more `moment` cards, one per other confirmed set that has an approved clip, real footage before placeholders, then biggest crowd first.
- Hide a card when its data is missing (no moments → skip 10; under 3 confirmed sets → card 12 uses the declared persona without the twist; no friends → 14 uses `vs_festival`).
- Numbers in copy must equal the numbers in the data. The LLM only writes the lines marked "copy", from the numbers passed in.

### Reveal messages (built Dec 13)

Short lines between the data cards, from the template catalog in `server/src/content/copy.ts` (`REVEAL_TEMPLATES`, 35 templates; the strongest facts have three variants). Romanian, spoken to "tu", 5 to 18 words, sentence case, no emoji, no dashes as punctuation, and never a number that is not in the person's data. Data that does not exist (songs, mosh pits) is never mentioned.

| Kind | Where | Facts it may use |
|---|---|---|
| A general | `line` on the `intro` card | festival name, number of nights; "Am ținut socoteala" only for someone with confirmed sets |
| B personal | up to 2 `reveal` cards (`category: "personal"`): one after `big_number`, one before `persona` | stage with the most confirmed sets, top artist by confirmed time, most-seen genre, stages seen of total, distinct artists |
| C festival-wide | up to 2 `reveal` cards (`category: "festival"`) after the moment cards, only when the person confirmed a set that has a detected moment | moments in the whole festival and how many were at their sets; the festival's biggest counted moment when its set is theirs; a `singalong`, `surge` or `jump` moment at a set of theirs not already on a moment card |
| D closing | `line` on the `outro` card | sets and hours, first and last artist in festival order |

Rules:
- "At a set you attended" means a confirmed set, so C is worded "Ai fost la setul în care publicul a cântat cu {artist}", never "ai sărit".
- No repeats: hours and sets stay on the big-number card; the genre is skipped for `front_row_fan` and the stages for `explorer` (their persona copy already says it).
- Same person, same lines: the variant is picked with a stable hash of the user id and the fact, never at random.
- Placeholders are filled with phrases that already carry the plural ("1 set", "2 seturi", "20 de seturi"); a missing value throws, so a `{…}` never reaches the app.
- Minor: no stage names in the reveal lines either (the summary card already leaves out times and stage names).

## 4. Personas: label, object and colors

The scoring stays as in `hackstage_content_plan.md` (B4). This adds the visual identity. Objects are rendered 3D-style PNGs (pre-made, transparent background) stored in `web/public/wrapped/personas/`. For the hackathon, generate or draw them once; the card just shows the image with a CSS float and spin.

| Label (RO on card) | Object | Colors | One-line copy direction |
|---|---|---|---|
| Front-Row Fan · {genre} | Microphone | Hot pink → red | You were always in the first rows for {genre} |
| Partymaker | Disco ball | Pink → purple | You stayed until the lights came on |
| Chill Mode | Sunglasses | Peach → sea blue | Between sets, the bars and chill zones were your main stage |
| Gașca Leader | Linked festival wristbands | Lime → pink | You never moved alone |
| Explorer | Compass | Orange → teal | You saw every stage at least once |
| Headliner Hunter | Crown | Gold → pink | You came for the big names and got them |

## 5. Visual and motion spec

- **Base**: black background (`#000`), the app's accent colour (use the app's exact token) as the main accent, white text.
- **Type**: heavy, wide display font for numbers and headlines (all caps for headlines, like the onboarding titles), a neutral sans for body. Romanian diacritics must render (ă â î ș ț). Use one font that supports them, loaded locally.
- **Backgrounds**: animated gradient blobs (2–3 radial gradients with heavy blur, slowly drifting) in a palette per card, plus a **film grain overlay** (SVG `feTurbulence` noise at 6–10% opacity). This is what gives the Spotify-like texture without copying it.
- **Palette per section**: intro and outro pink/purple; numbers sunset orange/pink; lists sea blue/teal; moment card video only, dark gradient at the bottom for text; persona uses the persona colors.
- **Motion**: numbers count up over 0.8 s; text enters word by word with a slight upward slide; grids animate dim → lit → zoom; persona object floats and spins slowly. Use Framer Motion.
- **Format**: designed for a 390×844 phone viewport, cards fill the screen, safe areas respected. Share images are 1080×1920.

## 6. Story player component (P0)

`web/src/wrapped/StoryPlayer.tsx`:
- Segmented progress bar at the top (one segment per card), back button on the left, sound toggle on the right, nothing in the middle (no logo or wordmark).
- Tap right half → next, tap left half → previous, press and hold → pause, swipe down → close.
- Auto-advance using each card's duration. Video cards advance when the clip ends.
- Sound: one shared `<audio>`/`<video>` controller. A card's sound fades in over 300 ms and the previous one fades out. The sound toggle state persists through the story.
- Preload the next card's media.
- Share button on every data card: renders that card to a 1080×1920 PNG (client-side with `html-to-image`) and opens the native share sheet (`navigator.share` with files), falling back to download.
- Card registry: `{ intro: IntroCard, tease: TeaseCard, big_number: BigNumberCard, ... }`. An unknown type is skipped with a console warning.

Acceptance: the fixture Wrapped for each demo user plays start to end with auto-advance, tap navigation, sound switching and one successful share PNG.

## 7. Wrapped API and payload (P0)

`GET /me/wrapped?user_id=u_017` (festival) and `GET /me/wrapped?user_id=u_017&night=3` (daily). Built server-side by `schedule/wrapped/build.py`.

```json
{
  "user_id": "u_017",
  "scope": "festival",
  "locale": "ro",
  "cards": [
    { "type": "intro", "duration_ms": 0, "props": { "title": "{festival_name}", "subtitle": "o noapte" } },
    { "type": "cold_open", "duration_ms": 8000, "props": { "date": "{date}", "time": "21:55", "artist": "INNA", "video": "media/clips/m_n1_0004.mp4" } },
    { "type": "big_number", "duration_ms": 6000, "palette": "sunset", "props": { "value": 6, "unit": "ore de muzică live", "sub": "5 seturi într-o noapte" } },
    { "type": "moment", "duration_ms": 12000, "props": { "count": 10400, "artist": "Ozuna", "when": "23:41", "video": "media/clips/m_n1_0042.mp4" } },
    { "type": "persona", "duration_ms": 7000, "props": { "label": "front_row_fan", "genre": "latin_global_pop", "declared": "partymaker", "twist": true, "copy": "..." } }
  ],
  "share": { "summary_png": null }
}
```

Daily Wrapped uses the same player with 3–4 cards: `big_number` (sets tonight), `moment` (if any), one fun line (`big_number` with "ora ta de petrecere" for that night), and a `tease` that says how many nights are left until the full Wrapped.

## 8. Highlights feed and festival lists (P0 feed, P1 lists)

- **Highlights feed** (`/me/highlights`): vertical full-screen feed of `content` items with `status: approved`, newest night first. Each item: clip autoplay, the organizer's caption (`instagram_ro`), artist name, share button, and an **"Ai fost aici"** badge if the user confirmed that slot. This is how organizer content reaches the app, the same way Spotify shows editorial clips after Wrapped.
- **"{festival_name} în cifre"** (`/me/festival`): top 10 artists by peak crowd, top 5 moments, total moments, peak night. Same numbers as the Creators tab, never computed twice.

## 9. Wrapped Gașca (P1)

Like Spotify's Wrapped Party, for friends already linked in the schedule app:
- Pick 2–5 friends → a short shared story: "Cel mai multe seturi: {friend}", "Cel mai târziu: {friend} ({HH:MM})", "Setul vostru comun: {artist}", group persona mix, one group share card.
- Only uses friends' data that is already visible to them in the schedule app (their lineups and confirmed sets). Minors appear by first name only.

## 10. Creators tab: what organizers do with content (P0)

The organizer workflow, in the admin dashboard tab `/ops/creators`. Pipeline (detection, sync, cutting, captions) is as specified in `hackstage_content_plan.md` A1–A4.

### What the tab produces, and when

| When | Content | Where it goes |
|---|---|---|
| During each night | **Moment clips** as soon as a moment is detected and footage is synced | Draft in Creators; after approval, into the in-app Highlights feed |
| End of each night | **Night reel** (top 3–5 moments, max 30 s, 9:16) + captions for TikTok / Instagram / story | Organizer approves → social + Highlights feed |
| Next morning | **Night story** post: attendance peak, top moments, biggest crowd, one line per stage | Social + push to app users who were there |
| After each set | **Artist card** (P1): crowd count, peak time, top moment | Sent to the artist's team to repost |
| Drop day (day after the last night) | **"{festival_name} în cifre"** public recap (festival totals, top artists by crowd, biggest moment) + the announcement of user Wrapped | Social + in-app festival lists |
| Drop day + after | **Repost wall**: user share cards tagged `#{festival_hashtag}Wrapped` | Organizer picks the best to repost (manual in the demo) |

### Tab layout

- **Tonight**: moments timeline per stage (markers sized by crowd), live count of drafts waiting for approval.
- **Drafts**: cards with video, captions per channel (editable inline), **Approve**, **Regenerate captions**, **Reject**. Approving a clip publishes it to the Highlights feed.
- **Footage**: upload, offset slider for sync, processing status.
- **Festival recap**: preview of the public "în cifre" post and the counts behind it.
- **Wrapped stats** (P1): how many users confirmed each night, how many opened and shared their Wrapped. This shows organizers that the attendee data keeps coming in.

Acceptance: in the demo, the organizer approves the night-5 reel, and the same clip appears in a demo user's Highlights feed with the "Ai fost aici" badge, and as card 10 of their Wrapped.

## 11. Content guardrails

- Clips are wide crowd and stage shots from the festival's own cameras. No face detection or identification. Clips in a minor's Wrapped are the same crowd-wide clips everyone gets.
- Captions and Wrapped copy use only the numbers and names passed in. No invented quotes, no names of attendees in organizer content.
- User share cards show only what the user chose to share. Minors' share cards omit set times (counts and persona only).

## 12. Build order for this workstream

1. **Fixtures**: 4 demo users' Wrapped payloads written by hand to match section 7, plus 3 fixture clips (any crowd video cut to 6–12 s, 9:16).
2. **Story player** (section 6) on those fixtures, with `intro`, `tease`, `big_number`, `moment`, `persona`, `summary`, `outro`.
3. **Backgrounds and motion** (section 5): blobs, grain, count-up, word reveal.
4. **Builder** `build.py` producing the payload from real `attendance`, `persona` and `moment` data.
5. **Creators tab** drafts + approve, wired to the Highlights feed.
6. **Share PNG** and native share.
7. P1: `top_list` with audio switching, `grid`, `gasca`, Daily Wrapped, festival lists, artist cards, Wrapped stats.

Minimum demo if time runs out: story player with cards 1, 4, 10, 12, 16 and 17, plus one approved clip shown both in Creators and in the user's Wrapped.

## 13. Demo script for this part

1. **Creators, demo night.** A moment appears during the headliner's set on their stage. The reel is drafted. The organizer edits a caption and approves.
2. **Attendee, end of night.** Night card, one tap to confirm, that moment's clip unlocks in the Daily Wrapped.
3. **Drop day.** Hero card "{festival_name} Wrapped · Hai!". Play: cold open → hours of music → party hour → top artists → "Momentul tău" with the same clip the organizer approved → persona twist → summary card → share.
4. **Outro → Highlights feed**, showing the organizer's reel with the "Ai fost aici" badge.

Pitch line: "Spotify knows what you listened to. We know what you lived: the clip the organizer posts is the same moment in your Wrapped, and you're in the crowd."

## Open decisions

- [ ] Display font with Romanian diacritics (and its license)
- [ ] Persona objects: generate 6 images, or use simpler flat icons for the hackathon
- [ ] Which crowd clips are used as fixtures before real footage exists
- [ ] Drop timing in the demo: a manual "drop Wrapped" button in the Creators tab, or automatic after the last night on the festival clock
