# What the attendee and content workstream needs from the team

Kept up to date by Iarina's workstream. Each item says who it's for, what we use in the meantime, and where that stand-in lives, so it can be swapped out without touching our screens.

## From Marius (live ops, Creators pipeline)

| Need | Why | Stand-in until then |
| --- | --- | --- |
| `GET /live/moments?night=&poi_id=` (moment shape) | Wrapped "Momentul tău", night-card clip unlocks, Creators timeline | `schedule/contracts/fixtures/moments.json` (replay moments on headliner sets) |
| Creators backend: footage upload and sync, clip cutter and reel builder, captions (`/creators/*`) | Drafts in the Creators tab and clips in Wrapped and Highlights | `schedule/contracts/fixtures/footage.json`, `content.json` and silent-ish placeholder clips in `schedule/contracts/fixtures/clips/` |
| `PATCH /creators/content/{id}` (captions, status) | Approving a clip publishes it to Highlights and Wrapped | A stand-in endpoint in `schedule/server` that writes the status to our SQLite. Drop it when the real one exists. |
| The alert / nudge path the night-card push should reuse | B3 says the end-of-night card is pushed through the existing nudge path | The app's own nudge screen, triggered from Profil |
| Observed `crowd_point` and alerts from the replay | Breaks at quiet POIs, redirect nudges | David's forecast as the crowd level; alerts mocked with real POI ids |

## From David (lineup, map, forecast)

| Need | Why | Stand-in until then |
| --- | --- | --- |
| **The final video** (in progress, David). We wire it in as soon as it lands: tell us the file, its night, stage and start time, so `footage.json` can map video seconds to the festival clock and the moment clips can be cut from it. | Moment cards, Highlights and the Creators drafts play it, with its live audio | Generated abstract placeholder clips in `schedule/contracts/fixtures/clips/`. Every screen reads clips only through `content.video_path`, so swapping the files needs no screen changes. |
| Check the two fixture nights (`schedule/contracts/fixtures/lineup_n1.json`, `lineup_n2.json`) | Wrapped covers 3 nights; only night 3 is your real night | Built from your artists at venues listed in their `venues`, set times invented, marked `"source": "fixture"` |
| Check `schedule/contracts/genre_map.json` | Persona twist compares onboarding genres with your genre ids | Our first mapping; unmapped genres listed in the file |
| `GET /forecast/actuals?night=` (C1) and queues dodged (C2) | Daily Wrapped line "cozi evitate" (P1) | Card hidden until it exists |
| Can your simulated profiles (`forecast/profiles/profiles.jsonl`) stand in for "all attendees"? | "Ai văzut mai multe seturi decât X% dintre cei de la festival" (P1) | Not used yet |

## For the whole team

- **Who owns `schedule/contracts/`.** We created `schedule/contracts/festival.json`, `schedule/contracts/genre_map.json` and `schedule/contracts/fixtures/`. Please say if you want them elsewhere.
- **Map place types.** David's map adds `shop`, `service` and `outside` to the shared `poi.type` list. The night card's "between sets" options use the map's types (bar, food, experience, stage), so this needs to be agreed.
- **Festival name and hashtag.** `schedule/contracts/festival.json` holds a neutral placeholder ("Hackstage Fest 2026"). Change it there; nothing else hardcodes it.
