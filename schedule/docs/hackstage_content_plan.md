# Hackstage: content layer plan (Creators tab + Festival Wrapped)

> **Changed 12 Dec 2026: generic festival.** This plan is for a generic festival, not a named one. David's lineup (`data/lineup`) and map (`data/map`) are the source of truth. The festival name, nights (count and dates) and stages live in one config, `schedule/contracts/festival.json`, filled from David's data. All copy uses `{festival_name}` as plain text, and no festival, venue, date or artist name is hardcoded in copy, templates or fixtures. The number of nights is a variable. David's real night is the demo night, and any extra nights are fixtures built from his artists and stages, marked `"source": "fixture"`. Personas are genre-agnostic (`front_row_fan`, `chill_mode`), and onboarding genres map to David's genre ids in `schedule/contracts/genre_map.json`. The edits below follow from this.

Extends `Hackstage plan: 3 workstreams and how they link` (the base plan). Read the base plan first. Everything here builds on its contract (`poi`, `walk_time`, `artist`, `slot`, `crowd_point`, `alert`, `favorites`), its festival clock and its repo layout.

**No live location tracking.** The app never tracks where a user is during the festival. Attendance comes from the user's schedule and their own answers in the night card, and crowd numbers come only from cameras and replay as aggregate counts. Do not add GPS, geofencing, Bluetooth or any per-user position signal anywhere.

Context: the product works for any festival described by `schedule/contracts/festival.json` (name, hashtag, nights with dates, stages), filled from David's lineup and map. The live demo runs David's real night on the festival clock. Wrapped covers every night in the config: with one night it is a one-night Wrapped, and with fixture nights added it covers all of them, the demo night being the last. Copy says "{n} nopți" with correct Romanian singular and plural ("o noapte", "2 nopți", "20 de nopți").

## Instructions for Claude Code

- Do not change the 7 existing contract shapes. The new shapes below are additions. If a change to an existing shape looks necessary, stop and list it as an open question instead of editing.
- Build against fixtures first (`schedule/contracts/fixtures/*.json`), then swap in the live endpoint. Every new feature must run on fixtures alone.
- Work in priority order: all **P0** tasks before any **P1**, all P1 before **P2**. The core loop from the base plan (forecast → live ops → alerts → schedule) has priority over everything in this file.
- Keep every LLM call behind one function per use (`generate_captions`, `generate_wrapped_copy`, `generate_night_story`) with a deterministic template fallback when no API key is set, so the demo never depends on the network.
- Each task has acceptance criteria. A task is done when they pass, with a test or a script that shows it.
- Default stack if the team has not chosen one: Python 3.11 + FastAPI for the backend (OpenCV and ffmpeg live here), React + Vite for `web/`. If the repo already uses something else, follow the repo.

## The idea in one paragraph

One **moment engine** feeds two content products. When the cameras see a crowd peak at a set (jumping, singalong, surge), Live ops creates a `moment` with the time, stage, artist, crowd count and energy. The organizer's **Creators** tab turns moments into highlight clips with captions, ready to post. The attendee who confirms they were at that set gets **the same moment** in their **Daily Wrapped** and their final **Festival Wrapped**: "You were one of {count} people jumping at {artist}, {HH:MM}", with the clip. Confirmed attendance also goes back to the simulator as real per-set attendance.

```
cameras / replay ──> crowd_point + energy ──> moment ──┬──> Creators tab: clip + captions ──> organizer approves
                                                       └──> Wrapped (only for users with confirmed attendance)
user schedule ──> attendance (inferred) ──> night card ──> attendance (confirmed) ──┬──> Wrapped + persona
                                                                                               └──> simulator: forecast vs actual
onboarding profile ──> persona (declared) ──┐
attendance (confirmed) ──> persona (revealed) ┴──> persona label + copy in Wrapped
```

## Repo additions

```
hackstage/
  schedule/contracts/
    festival.json   genre_map.json   (config: festival name, nights, stages; onboarding genre → lineup genre ids)
    schemas/moment.json  attendance.json  persona.json  content.json  footage.json  profile.json
    fixtures/moments.json  attendance.json  profiles.json  footage.json  content.json
  live/
    moments/        detector.py, energy.py          (Marius)
    creators/       footage.py, cutter.py, captions.py, story.py   (Marius)
  schedule/
    attendance/     infer.py, confirm.py           (Iarina)
    wrapped/        persona.py, daily.py, festival.py, copy.py, render/   (Iarina)
  forecast/
    actuals.py      forecast vs confirmed attendance (David)
  web/
    /ops/creators   new tab in the admin dashboard
    /me/tonight     night confirmation card
    /me/wrapped     Daily and Festival Wrapped story viewer
  media/
    footage/        organizer uploads (gitignored, one demo clip committed or downloaded by script)
    clips/          generated clips (gitignored)
```

## New contract shapes

All timestamps are festival clock (`night` 1 to the night count in `festival.json`, plus `ts` in `HH:MM` 5-minute steps, as the base plan), except `clip_start`/`clip_end`, which are seconds and can be finer.

### profile (from the host app's existing onboarding, read only)

The onboarding already collects these. Seed users get synthetic values. Do not collect anything new.

```json
{
  "user_id": "u_017",
  "display_name": "Andrei",
  "age_band": "18-24",
  "is_minor": false,
  "country": "RO", "county": "Cluj", "city": "Cluj-Napoca",
  "reasons": ["petrec", "gasca"],
  "genres": ["hip_hop", "pop"],
  "interests": ["show_uri", "plaja", "artificii"],
  "group_type": "gasca_baieti",
  "push_opt_in": true
}
```

Allowed values come from the onboarding screens:
- `reasons`: `petrec`, `relaxez`, `festival`, `familia`, `explorez`, `gasca`
- `genres`: `techno`, `house`, `afrobeats`, `latin`, `pop`, `hip_hop`, `melodic`, `drum_and_bass` (plus any others on the screen)
- `interests`: `show_uri`, `restaurante`, `parc_distractii`, `artificii`, `plaja`, `terasa_vip`, `piscina`, `shopping`
- `group_type`: `solo`, `cuplu`, `gasca_fete`, `gasca_baieti`, `gasca_studenti`, `familie`, `vip`, `teambuilding`

Privacy rules: never use gender, exact birth date, phone or name in any generated content except `display_name` on the user's own Wrapped. `age_band` and `is_minor` exist only to apply the minor rules below.

### moment

```json
{
  "id": "m_n1_0042",
  "night": 1,
  "ts": "23:41",
  "poi_id": "stage-A",
  "slot_id": "slot-05",
  "artist_id": "artist-ozuna",
  "type": "jump",
  "count": 10400,
  "energy": 3.4,
  "duration_s": 22,
  "footage_id": "f_stageA_n1",
  "clip_start": 8460.0,
  "clip_end": 8484.0,
  "source": "camera"
}
```

- `type`: `jump`, `singalong`, `surge`, `peak_attendance`
- `count`: the `crowd_point.count` for that POI at `ts` (observed). This is the number shown on screen.
- `energy`: robust z-score of the motion signal at the peak.
- `source`: `camera` (real clip) or `replay` (scripted).

### footage

```json
{ "id": "f_stageA_n1", "poi_id": "stage-A", "night": 1, "path": "media/footage/stageA_n1.mp4",
  "festival_start_ts": "21:00", "offset_s": 0.0, "duration_s": 14400, "status": "ready" }
```

`festival_start_ts` + `offset_s` map video seconds to the festival clock: `video_s = (moment_time - festival_start_ts) + offset_s`.

### content

```json
{
  "id": "c_n1_reel",
  "night": 1,
  "kind": "reel",
  "moment_ids": ["m_n1_0042", "m_n1_0031", "m_n1_0017"],
  "video_path": "media/clips/c_n1_reel.mp4",
  "thumbnail_path": "media/clips/c_n1_reel.jpg",
  "captions": {
    "tiktok_ro": "...", "instagram_ro": "...", "instagram_en": "...", "story_ro": "..."
  },
  "status": "draft"
}
```

- `kind`: `clip` (one moment), `reel` (top moments of the night), `night_story` (text recap), `artist_card`
- `status`: `draft` → `approved` → `published` (published is a flag only, no real posting)

### attendance

```json
{ "user_id": "u_017", "slot_id": "slot-05", "night": 1,
  "inferred": true, "confirmed": true, "stayed": "full", "confirmed_at": "02:10" }
```

- `inferred`: the set was in the user's schedule for that night.
- `confirmed`: `true`, `false` or `null` (not answered yet).
- `stayed`: the user's own answer, `full` (whole set) or `part` (part of it). `null` if not answered.

Night-level answers from the same card, stored once per user per night:

```json
{ "user_id": "u_017", "night": 1, "stayed_after_last_set": true,
  "between_sets": "bar", "unplanned_slot_ids": ["slot-11"] }
```

- `between_sets`: a place `type` from the map, or `null`. The card only offers types that exist in David's map among `bar`, `food`, `experience` (attractions and chill zones), `shop` and `stage` (stayed at a stage).
- `unplanned_slot_ids`: sets the user adds that were not in their schedule.

### persona

```json
{ "user_id": "u_017", "declared": "partymaker", "revealed": "front_row_fan",
  "label": "front_row_fan", "twist": true, "scores": { "front_row_fan": 0.71, "partymaker": 0.64 } }
```

`twist` is true when the genre the user saw most (lineup genre of their confirmed sets) is not one of the lineup genres their onboarding genres map to in `genre_map.json`. The Wrapped copy uses it. The shape is unchanged: the genre for `front_row_fan` ("Front-Row Fan · Latin") is computed by the Wrapped builder from attendance and passed to the card, not stored in `persona`.

## Workstream A: Creators tab (Marius)

### A1. Energy signal and moment detector (P0)

- Replay: add an `energy` value per stage per 5-minute step to the scripted day. Script 3–4 clear peaks on the demo night (one per headliner set), and generate fixture moments for any fixture nights in `festival.json`.
- Real clip (one stage, the same clip as the camera counting in the base plan if possible): compute energy with OpenCV. Downscale to 320 px wide, take dense optical flow (Farneback) between frames at 5 fps, use the mean absolute vertical flow per frame as the raw signal, smooth over 1 s, and take a rolling robust z-score (median / MAD over the last 60 s).
- A moment opens when z ≥ 2.5 for at least 3 s and the stage occupancy is ≥ 60% of capacity. It closes when z < 1.5. Merge moments less than 20 s apart. `type` is `jump` when the vertical flow dominates and `surge` when occupancy rose more than 15% in 5 minutes.
- Endpoint: `GET /live/moments?night=1` and `GET /live/moments?night=1&poi_id=stage-A`.

Acceptance: on the fixture day, the detector returns the scripted peaks and nothing else. On the real clip, it finds at least one moment and prints its video seconds.

### A2. Footage upload and sync (P0)

- `POST /creators/footage` (multipart: file, poi_id, night, festival_start_ts). Stores under `media/footage/`, reads duration with `ffprobe`.
- In the Creators tab, a footage list with an **offset slider** (±60 s) and a preview at the first moment, so the organizer can line up one clap or drop and fix the sync once.

Acceptance: after upload, every moment on that POI and night has `footage_id`, `clip_start` and `clip_end` (moment start − 8 s to moment end + 4 s, clamped to the video).

### A3. Clip cutter and reel builder (P0)

- One clip per moment with ffmpeg: cut `[clip_start, clip_end]`, crop to 9:16 (1080×1920, centred), and burn in an overlay: big number (`{count} OAMENI`), artist, stage name and time, plus `{festival_name}` as small plain text (no logo or wordmark).
- Overlay through an ASS subtitle file rather than `drawtext`, so fonts and diacritics (ă, â, î, ș, ț) render the same on every machine.
- Reel: the top 3–5 moments of the night by `count × energy`, concatenated with 0.3 s crossfades, max 30 s, plus a 1.5 s intro card ("{FESTIVAL_NAME} · NOAPTEA {night}", without the night when the festival has one night) and an outro card with the total night attendance.
- Thumbnail: the frame at the peak of the top moment.
- Run as a background job. The tab shows progress.

Acceptance: `python -m live.creators.cutter --night 1` writes one clip per moment and one reel, all 1080×1920, playable in a browser, with readable Romanian diacritics.

### A4. Captions (P0)

`generate_captions(content)` returns JSON with the keys `tiktok_ro`, `instagram_ro`, `instagram_en`, `story_ro`. The input is the moments (artist, stage, time, count, type) plus the night's totals. Prompt rules:
- Romanian first, natural and in the festival's voice (young, hip-hop, short), max 150 characters for TikTok and story.
- Use only numbers from the input. No invented numbers, no names of people other than the artists.
- Max 3 hashtags, always including `#{festival_hashtag}` from `festival.json`.

Template fallback without an API key: `"{count} de oameni au sărit la {artist} 🔥 Noaptea {night} la #{festival_hashtag}"` (without "Noaptea {night}" when the festival has one night).

Acceptance: captions for the fixture reel contain the same numbers as the overlay, and the fallback works with no key set.

### A5. Creators tab UI (P0)

New route `/ops/creators` next to the existing live ops view, same night/clock selector:
- **Moments timeline** for the night: one row per stage, moments as markers sized by count. Click to preview the clip.
- **Drafts**: cards with video, the captions per channel (editable), and **Approve** / **Regenerate** buttons. Approving sets `status: approved`.
- **Footage**: the upload list and sync slider from A2.

Acceptance: from an empty state, the demo can go upload → moments appear → reel drafted → edit caption → approve, without touching the terminal.

### A6. Night story (P1)

`generate_night_story(night)` writes a short organizer recap from the night's data: attendance peak, top 3 moments, alerts raised and how fast they were handled, forecast vs actual per stage (from David's `actuals`). Output: a text post plus a list of the content ids to attach. It also handles the "something went wrong" night: given an artist cancellation in the fixtures (a slot with `cancelled: true`), it reports where the crowd went instead.

### A7. Artist cards (P2)

One 1080×1920 image per set: crowd count, peak time, top moment type, ready for the artist to repost.

## Workstream B: attendance, persona and Wrapped (Iarina)

### B1. Seed data (P0)

- Extend the existing seed users with a `profile` (genre picks follow the taste mix of David's lineup through `genre_map.json`, most are 18–24, about 10% are minors, group types weighted toward `gasca_*`).
- Generate `attendance` for every night before the demo night, consistent with each user's favorites: about 75% of favorited sets attended, plus a few unplanned ones. Mark some as confirmed, some not answered. Fixture nights use only David's artists and stages.
- 3 or 4 hand-made demo users with clear stories: one Partymaker who turns out to be a Front-Row Fan of a genre they did not pick in onboarding (the twist), one Chill Mode, one Gașca Leader with friends in the seed set, and one minor (to show the minor rules).

### B2. Attendance inference (P0)

`infer_attendance(user_id, night)`: a set is inferred as attended when it is in the user's generated schedule for that night (after any lineup changes). That is the only input. No location, no device signals.

### B3. Night confirmation card (P0)

- Route `/me/tonight`, triggered at the end of the night (a push in the demo, using the existing nudge path).
- **Step 1, sets:** the night's scheduled sets **pre-ticked**, ✓ / ✗ per set, and a small toggle per ticked set: **tot setul / o parte**. A "+ Am mai fost la…" button adds unplanned sets from that night's lineup.
- **Step 2, two quick taps:** "Ai rămas după ultimul set?" (da / nu) and "Între seturi ai stat mai mult…" with one option per place type that exists on the map (for example baruri / mâncare / zone de relax / la scenă). Both can be skipped.
- One **Confirm** button. Under 15 seconds in total.
- Each confirmed set with a moment **unlocks that moment's clip** right away ("Ai fost acolo: {HH:MM}, {count} de oameni").
- `POST /me/attendance/confirm` with `{night, sets: [{slot_id, confirmed, stayed}], stayed_after_last_set, between_sets, unplanned_slot_ids}`.

Acceptance: a demo user confirms the demo night in one tap (defaults accepted) and sees at least one unlocked clip.

### B4. Persona (P0)

Deterministic scoring in `persona.py`. The LLM writes copy only and never picks the label.

| Label | Declared from onboarding | Revealed from confirmed attendance and the user's night-card answers |
|---|---|---|
| `front_row_fan` | at least one genre picked (higher with fewer genres picked) | ≥ 60% of attended sets are one lineup genre, and `stayed: full` on ≥ 80% of them. The copy names that genre: "Front-Row Fan · Latin" |
| `partymaker` | `petrec` in reasons | most sets attended overall, and `stayed_after_last_set` on ≥ 2 nights (on the only night when the festival has one) |
| `chill_mode` | `relaxez` in reasons or `plaja`/`piscina` in interests | ≤ 1 set per night on average, and `between_sets` is `bar`, `food` or `experience` on most nights |
| `gasca_leader` | `group_type` starts with `gasca_` | shares ≥ 50% of attended sets with ≥ 2 friends |
| `explorer` | `explorez` in reasons | attended sets on all 4 stages |
| `headliner_hunter` | few favorites (≤ 4) | attended mostly headliner slots |

- Genres: an attended set's genre is its artist's `genre` in David's `artists.json`. Onboarding genres are compared through `schedule/contracts/genre_map.json`, the one place that maps onboarding genres (`techno`, `house`, `afrobeats`, `latin`, `pop`, `hip_hop`, `melodic`, `drum_and_bass`…) to lineup genre ids, so the team can check it.
- Twist: `twist` is true when the user's most-seen lineup genre is not among the lineup genres their onboarding genres map to.
- Score each label 0–1 for declared and for revealed. `declared` is the top declared score, `revealed` the top revealed score, `label = revealed` when at least 3 sets are confirmed, otherwise `declared`.
- Never use gender, age or location of origin in scoring. There is no position data to use: everything "revealed" comes from what the user confirmed or answered.

Acceptance: unit tests where each hand-made demo user gets the expected label, and the twist user has `twist: true`.

### B5. Daily Wrapped (P1)

Route `/me/wrapped?night=N`, shown after the night card. 3 story cards: night numbers (sets seen, hours of music from the confirmed slots, walking estimated from `walk_time` between the confirmed stages in order), the best moment you were at (with clip), and one line from David's data ("you dodged 2 queues tonight"). Its job is to get people to confirm every night, so it must be fast to load and fun.

### B6. Festival Wrapped (P0)

Route `/me/wrapped`, after the last night. Full-screen story cards, tap to advance, 9:16:

1. **Intro**: "{festival_name} · {n} nopți" (singular "o noapte") and the user's display name
2. **Your numbers**: sets seen, hours of music, estimated km walked between stages (from `walk_time`, labelled as an estimate), stages visited
3. **Top artist**: most time spent, plus "you were one of N people at that set"
4. **Your loudest moment**: the highest-count moment the user confirmed, with the clip playing
5. **Persona reveal**: label, short copy, and if `twist`: "You said {declared_genre}. You were at {k} {top_genre} sets. Welcome, Front-Row Fan · {top_genre}."
6. **Your gașcă**: friends, sets shared, where you met up (if any friends)
7. **The festival**: festival-wide totals (attendance peak, total moments, biggest moment of the festival) from the same data as the Creators tab
8. **Share card**: one 1080×1920 summary image with a **Download** button

`generate_wrapped_copy(user)` writes the short texts for cards 3, 5 and 6 in Romanian (English if the profile country is not RO), using only the numbers passed in. Template fallback for each card.

Acceptance: each demo user's Wrapped renders all applicable cards, the clip plays, and the share card downloads as PNG.

### B7. Share image rendering (P1)

Render the share card server-side from an HTML template with Playwright (screenshot at 1080×1920), or client-side with `html-to-image`. Pick one and keep it in `wrapped/render/`.

### Minor rules (P0, small)

For `is_minor: true`: Wrapped stays the same but card 6 shows friends by first name only, the share card leaves out set times and stage names (only counts and the persona), and the minor's clips are the same crowd-wide shots everyone gets. No content about minors goes into the organizer Creators tab beyond aggregate counts.

## Workstream C: actuals for the simulator (David)

### C1. Forecast vs actual (P1)

`forecast/actuals.py`: from confirmed attendance, scaled up by the confirmation rate per set, compute the actual crowd per slot and compare it with the forecast. Expose `GET /forecast/actuals?night=N` with `{slot_id, forecast, actual_estimate, observed_camera, error_pct}`.

Used by: the night story (A6), the Daily Wrapped "queues dodged" line (B5), and a pitch line: "attendee confirmations become real per-set attendance data, which recalibrates next year's forecast".

### C2. Queues dodged (P1)

For each user break placed by the scheduler at a quieter POI, compare the expected wait there with the wait at the nearest busy alternative. Count the breaks where the saving was ≥ 5 minutes. That is the "queues dodged" number in Wrapped.

## API summary

| Method | Path | Owner |
|---|---|---|
| GET | `/live/moments?night=&poi_id=` | Marius |
| POST | `/creators/footage` | Marius |
| PATCH | `/creators/footage/{id}` (offset) | Marius |
| POST | `/creators/build?night=` | Marius |
| GET | `/creators/content?night=` | Marius |
| PATCH | `/creators/content/{id}` (captions, status) | Marius |
| GET | `/me/tonight?user_id=&night=` | Iarina |
| POST | `/me/attendance/confirm` | Iarina |
| GET | `/me/persona?user_id=` | Iarina |
| GET | `/me/wrapped?user_id=&night=` (omit night for festival) | Iarina |
| GET | `/forecast/actuals?night=` | David |

## Build order

Fits into the base plan's phases. Nothing here starts before forecast v0 and the favorites aggregate ship.

| Base phase | Content work |
|---|---|
| 1. Kickoff | Agree the 6 new shapes, commit their fixtures, pick the one demo video clip and check its frame rate and length |
| 2. Build on fixtures | A1 (replay energy + moment fixtures), A3 on fixture moments, B1, B4 with unit tests |
| 3. Integration 1 | Moments read real `crowd_point`; persona reads real favorites |
| 4. Build depth | A2, A4, A5, B2, B3, B6. Then P1: A6, B5, B7, C1, C2 |
| 5. Integration 2 | Night card push uses the existing nudge path; confirmed attendance unlocks real clips; Wrapped festival card uses the same totals as Creators |
| 6. Freeze | Pre-build all clips and reels for the demo nights so nothing renders live on stage. Keep a recording. |

**Minimum that still tells the story if time runs out:** A1 + A3 + A5 on fixtures (one reel and approve), B3 + B4 + B6 with cards 1, 4, 5 and 8.

## Demo script (append to the base plan's demo story)

7. **Creators.** The demo night, the headliner's stage. The moments timeline shows a peak during the headliner's set. The reel is already drafted: "{count} de oameni au sărit la {artist}". The organizer edits one word in the caption and approves.
8. **Attendee, end of night.** The demo user gets the push, opens the night card with sets already selected, confirms in one tap, and that moment's clip unlocks.
9. **Festival Wrapped.** Tap through: numbers, loudest moment (same clip as the organizer's reel), persona reveal with the twist, gașcă, festival totals, download the share card. End on the share card.

Pitch line: "Everyone predicts the crowd. We predict it, listen to it, and turn it into content: the organizer's best clip of the night is also the moment in your Wrapped."

## Out of scope

- Real posting to TikTok or Instagram (approve only sets a status)
- Any live location tracking (GPS, geofencing, Bluetooth beacons). Attendance is schedule plus the user's own confirmation.
- Face recognition of any kind. Cameras give counts and motion only.
- More than one real video clip
- Accounts and sign-in (the user switcher from the base plan stays)

## Open decisions

- [ ] Which video clip is used for the real energy detection and the reel (needs a crowd shot of a stage, ideally with a visible jump moment)
- [ ] LLM provider and whether an API key is available on demo day (the fallbacks must work either way)
- [x] Lineup: David's lineup and map are the source of truth, for a generic festival configured in `schedule/contracts/festival.json`
- [ ] Wrapped language default: Romanian with an EN toggle, or by profile country
- [ ] Who renders share images: server (Playwright) or client (`html-to-image`)
