# For David: what the attendee app shares with your work, and what still needs connecting

Dec 12, 2026 · from Iarina's workstream (attendee app, Wrapped, Creators)

Everything of ours lives in `schedule/`. We only **read** your folders (`data/`, `forecast/`, `crowd-analysis/`) and never write to them. This note lists every file of yours we depend on, what we assume about it, what you can read from us, and the few things we need from you.

## In one minute

1. **Your lineup, map, walk times and forecast are our source of truth.** The app runs on them now: night 3 of our festival is your real night (`data/lineup/nibiru_day.json`).
2. **Your highlight clipper is connected on our side.** We need one map entry per set you cut (section 3), and your clips replace our placeholders in Creators, Highlights and the Wrapped.
3. **Please check 4 things:** our two fixture nights, the genre mapping, the place types, and a few data gaps (section 6).

## 1. What we read from you

All paths are set in one config, `schedule/contracts/festival.json` → `sources`, so if you move or rename a file, only that config changes. The server watches these files and reloads when you save them.

| Your file | Fields we use | What for | Our assumptions |
| --- | --- | --- | --- |
| `data/map/nibiru_map.json` | `pois` (`id`, `type`, `name`, `x`, `y`, `capacity`), `graph`/walkways, `areas` | Map screen, stage and place names everywhere in the app, place types offered in the night card | Coordinates in metres, y down. Stage ids `stage-A`…`stage-D`. Names are always read from here, never typed in our code. |
| `data/map/walk_times.json` | `ids`, `minutes[i][j]` | Walking time between sets in the schedule, "X min, Y m" lines | Metres are derived as minutes × 60 × 1.2 (your 1.2 m/s). |
| `data/lineup/artists.json` | `id`, `name`, `genre`, `ro_listeners` (else `spotify.monthly_listeners` × 0.006) | Artist list, persona genres, a 0–100 `popularity` (log scale of Romanian listeners) | Artists with no listener number get popularity 10 (8 artists today). |
| `data/lineup/nibiru_day.json` | `date`, `slots` (`id`, `artist_id`, `stage_id`, `start`, `end`, `lineup_version`) | Night 3 of the festival: favorites, schedule, night card, Wrapped | Times are `HH:MM` on the festival clock; times before 12:00 are after midnight. The highest `lineup_version` in the file is the lineup's version. |
| `forecast/model/crowd_forecast.json` | `crowd_points` (`poi_id`, `ts`, `count`) | Crowd level per place (calm / moderate / busy = count ÷ capacity), and the crowd count on a moment when no official figure exists | 5-minute bins. Places without `capacity` (the gates today) get no level. |
| `crowd-analysis/data/<festival>/<set>/clips.json` and the clip folders | Every field your `render.py` writes | Moments and clips in Creators, Highlights and the Wrapped | See section 3. |

Read but not used yet: `forecast/profiles/profiles.jsonl` (see section 6).

## 2. What you can read from us

The API runs on the laptop at port 8787 (`npm --prefix schedule/server run dev`). The full contract is in `schedule/API.md`.

| Endpoint | What it gives you |
| --- | --- |
| `GET /api/favorites/aggregate` | `{ artist_id, count }[]`: how many users favorited each artist (the demand signal in the base plan) |
| `GET /api/favorites/pairs` | `{ artist_a, artist_b, count }[]`: users who favorited both artists (fan overlap, for clashes) |
| `GET /api/world` | The world as we read it from your files (POIs, walk matrix, artists with our popularity, the demo night's slots). Useful to check we read your data the way you meant it. |
| `GET /api/festival` | Our festival config, with stage names resolved from your map |

Confirmed attendance from the night card is stored but not exposed yet. It's the input for your forecast-vs-actual (C1 in the content plan). Tell us the shape you want and we'll add an endpoint.

## 3. Connecting your highlight clipper

The adapter is `schedule/server/src/content/crowdAnalysis.ts`. It's tested on a sample in your exact `clips.json` format (`schedule/contracts/fixtures/crowd-analysis-sample/`).

**Why it needs a map entry.** Your output has the time inside the recording, the artist name and the stage label. It has no festival night, no festival-clock time and no ids from our lineup. So each set you cut needs one entry in `schedule/contracts/crowd_analysis_map.json`:

```json
{
  "set_dir": "hackstage-fest-2026/ozuna",
  "night": 3,
  "poi_id": "stage-A",
  "slot_id": "slot-05",
  "artist_id": "artist-ozuna",
  "recording_start_ts": "23:20:00",
  "crowd_size": null
}
```

- `set_dir`: `<slug(festival)>/<set_id>` under `crowd-analysis/data/`, exactly as your clipper writes it.
- `recording_start_ts`: the festival-clock time at **second 0 of the recording** (not of the set).
- `crowd_size`: the official figure if you have one. With `null`, we use your forecast count for that stage at the clip's time.

You can add the entry yourself and push it, or send us these values and we'll add it. Our demo headliner is Ozuna on stage-A, night 3, `slot-05`, 23:20–00:50, so a clip from that set is the one the demo shows.

**What happens to each clip:**

| Your field | Becomes |
| --- | --- |
| `source.in_s` / `out_s` | moment `clip_start` / `clip_end`; the moment time is `recording_start_ts` + the clip's middle |
| `category` | moment `type`: jumping, drop, crowd_motion, pit → `jump`; singalong, call_response → `singalong`; cheer, spectacle, flashlights → `surge`; anything else → `peak_attendance` |
| `scores.final` | moment `energy` |
| `captions.social_ro` | TikTok and Story captions |
| `captions.ro` / `captions.en` | Instagram RO / EN captions |
| `hashtags` | dropped; we add our festival hashtag from `festival.json` |
| `status: blocked_rights` | shown in Creators as "Drepturi blocate, doar pentru test", and it can't be approved. Demo only: with the organizer switch "Clipuri de test în aplicație" on (Setări și demo, off by default), it can be approved and shown inside the attendee app, labelled "Clip de test"; it can never be marked published. Set `clips_allowed: true` when the rights are cleared and it becomes a normal clip |
| `files.mp4` / `files.thumb` | served read-only at `/media/ca/<set_dir>/clips/...` |

Your clips for a slot replace our placeholder moments and clips for that slot only; every other slot stays on placeholders. The Wrapped moment card plays the first 12 seconds of a clip (the spec's limit), while Highlights and Creators play the whole clip.

**Things to know on your side:**

- **Approvals don't sync.** Approving in your `review.html` stays in your browser. For the app, approval happens in our Creators tab (`/ops/creators`). If you want one place to approve, the simplest link is your `labels.json` export: we can read it and mark those clips approved. Say if you want that.
- **Brand names.** Our app has a no-logos, no-brand-names rule: the festival is generic, named only in our config. `samples/meta.example.yaml` still names a real festival and hashtag. We strip the name and hashtags from captions, but they stay in your `clip_id`s and folder names, so please use a neutral festival name in the `meta.yaml` for our demo video.
- **Logo.** Please run without the `logo` option, because a burned-in logo can't be removed on our side.
- **Energy.** `scores.final` is your fused excitement score, not the motion z-score the content plan describes for `energy`. That's fine for us; it only ranks moments.

## 4. Lineup changes

When you change the lineup (a swap), write the new times to `data/lineup/nibiru_day.json` and raise `lineup_version` on the changed slots. Our server picks up the file within a second and sends `lineup_changed` to every phone. Rebuilding schedules from that event is the next thing we build. Slot ids must stay the same across versions, because favorites and attendance point at them.

## 5. Shared conventions

- **Festival clock:** `HH:MM` strings in 5-minute steps on one night; times before 12:00 count as after midnight (`23:20 → 00:50`).
- **Ids:** we use yours unchanged: `stage-A`, `slot-05`, `artist-ozuna`, `bar-19`. The fixture nights use `n1-slot-01`, `n2-slot-01`, … so they never collide with yours.
- **The 7 base contract shapes** (`poi`, `walk_time`, `artist`, `slot`, `crowd_point`, `alert`, `favorites`) and the 6 content shapes are unchanged. We extended nothing in your files.
- **Generic festival:** name, hashtag, nights, dates, stages and colours live in `schedule/contracts/festival.json`. No festival, venue or brand name is hardcoded in our code, and no logos.

## 6. Please check or decide

| # | Question | Where | What we do until then |
| --- | --- | --- | --- |
| 1 | Are our two **fixture nights** plausible? Built only from your artists, each at a venue in their `venues`; set times invented; five acts play twice across the 3 nights. | `schedule/contracts/fixtures/lineup_n1.json`, `lineup_n2.json` | Used for the 3-night Wrapped, marked `"source": "fixture"` |
| 2 | Does the **onboarding genre → your genre** mapping make sense? `manele_party`, `ro_rock`, `greek_balkan` and `comedy` have no onboarding genre. | `schedule/contracts/genre_map.json` | Used for the persona twist ("you said hip-hop, you saw mostly Latin") |
| 3 | **Place types:** your map adds `shop`, `service` and `outside` to the shared `poi.type` list. OK to keep? | `data/map/nibiru_map.json` | The night card offers bar, food, experience, shop and stage as "between sets" answers |
| 4 | **Gates have no `capacity`**, so they show no crowd level. Can you add one? | `data/map/nibiru_map.json` | No level shown for gates |
| 5 | **8 artists have no listener numbers.** | `data/lineup/artists.json` | Popularity 10 |
| 6 | Can your **33,037 simulated profiles** stand in for "all attendees", for the line "Ai văzut mai multe seturi decât X% dintre cei de la festival"? | `forecast/profiles/profiles.jsonl` | Card not shown yet |
| 7 | **Forecast vs actual** (`GET /forecast/actuals?night=`, C1) and **queues dodged** (C2): yours per the content plan. | `forecast/` | The "cozi evitate" line is hidden |
| 8 | The **final video**: run the clipper on our demo set and give us the map entry from section 3. | `crowd-analysis/` | Placeholder clips |

## 7. Try it

1. From the repo root, run `npm --prefix schedule/server run dev`, then `npm --prefix schedule/web run dev`.
2. Open http://localhost:5173 for the attendee app, and http://localhost:5173/ops/creators for the Creators tab.
3. On a phone on the same Wi-Fi, use the laptop's address instead of localhost.

The users are 12 attendees from David's simulated profiles ("Participant <device id>"); switch between them in Profil → "Schimbă profilul".
