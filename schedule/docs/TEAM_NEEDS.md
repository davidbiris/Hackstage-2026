# What the attendee and content workstream needs from the team

Kept up to date by Iarina's workstream. Each item says who it's for, what we use in the meantime, and where that stand-in lives, so it can be swapped out without touching our screens.

## From Marius (live ops, Creators pipeline)

| Need | Why | Stand-in until then |
| --- | --- | --- |
| `GET /live/moments?night=&poi_id=` (moment shape) | Wrapped "Momentul tău", night-card clip unlocks, Creators timeline | `schedule/contracts/fixtures/moments.json` (replay moments on headliner sets) |
| Creators backend: footage upload and sync, clip cutter and reel builder, captions (`/creators/*`) | Drafts in the Creators tab and clips in Wrapped and Highlights | `schedule/contracts/fixtures/footage.json`, `content.json` and silent-ish placeholder clips in `schedule/contracts/fixtures/clips/` |
| `PATCH /creators/content/{id}` (captions, status) | Approving a clip publishes it to Highlights and Wrapped | A stand-in endpoint in `schedule/server` that writes the status to our SQLite. Drop it when the real one exists. |
| The alert / nudge path the night-card push should reuse | B3 says the end-of-night card is pushed through the existing nudge path | The app's own nudge screen, triggered from Profil |
| ~~Observed crowd and alerts~~ **Connected (Dec 12):** the attendee app reads `/live/clock`, `/live/state` and `/live/alerts?status=active` (see `schedule/API.md`, "Live ops"). Still open, as questions: queue wait minutes on the alert itself, and the festival day window (see `FOR_MARIUS.md` section 6) | Live clock, crowd now, redirect nudges | Only while Live ops is offline: `FESTIVAL_NOW`, David's forecast, the mocked alert in `web/src/mock/data.ts` |

## From David (lineup, map, forecast)

| Need | Why | Stand-in until then |
| --- | --- | --- |
| **The final video** (in progress, David). The adapter is built (`schedule/server/src/content/crowdAnalysis.ts`, tested on a sample in your exact `clips.json` format). What we need: run the clipper with a `meta.yaml` whose `sets` cover our demo slot (night 3; the headliner on stage-A is `slot-05`, Ozuna, 23:20–00:50), then either tell us the `set_dir` (`<slug(festival)>/<set_id>` under `crowd-analysis/data/`), the night, stage and slot, and the festival-clock time at second 0 of the recording, or add that entry to `schedule/contracts/crowd_analysis_map.json` yourself (the `example` there shows every field). Put the official crowd figure in `crowd_size` if there is one; otherwise we use your forecast count. Two notes: approvals in your `review.html` stay in the browser and don't flow to us yet, so the Creators tab is where approval counts (`blocked_rights` clips can't be approved there, except as in-app test clips while the demo switch "Clipuri de test în aplicație" is on); and `samples/meta.example.yaml` still names a real festival and hashtag, which our app strips from the captions and replaces with ours, but the name stays in your `clip_id`s and folder names. | Moment cards, Highlights and the Creators drafts play it, with its live audio (Wrapped cuts it at 12 s with a fade-out) | Generated abstract placeholder clips in `schedule/contracts/fixtures/clips/`. Real clips replace the fixture moments and content of their slot only; every other slot stays on fixtures. |
| Check the two fixture nights (`schedule/contracts/fixtures/lineup_n1.json`, `lineup_n2.json`) | Wrapped covers 3 nights; only night 3 is your real night | Built from your artists at venues listed in their `venues`, set times invented, marked `"source": "fixture"` |
| Check `schedule/contracts/genre_map.json` | Persona twist compares onboarding genres with your genre ids | Our first mapping; unmapped genres listed in the file |
| `GET /forecast/actuals?night=` (C1) and queues dodged (C2) | Daily Wrapped line "cozi evitate" (P1) | Card hidden until it exists |
| Can your simulated profiles (`forecast/profiles/profiles.jsonl`) stand in for "all attendees"? | "Ai văzut mai multe seturi decât X% dintre cei de la festival" (P1) | Not used yet |

## From Dexter (crowd numbers per artist)

| Need | Why | Stand-in until then |
| --- | --- | --- |
| **People at the stage over time, per artist, for night 3** (at least NUSHA, A$AP Rocky, Playboi Carti: the sets we have video of). Save it as `schedule/contracts/artist_crowd.json`; the layout and a filled example are in `schedule/contracts/artist_crowd.example.json` (one series per artist, `ts` on the festival clock, `count`; a flat list or the shared `crowd_point` shape works too). Our set times: NUSHA 23:30 to 00:30 (stage-D), A$AP Rocky 00:45 to 01:45 and Playboi Carti 02:00 to 03:00 (stage-B). A point every 5 minutes is ideal; a clip uses the nearest point, at most 10 minutes away. | The crowd total of each video moment in Creators ("Artiști și momente"), in Highlights and on the Wrapped moment cards ("{count} de oameni au sărit la {artist}") | David's forecast count for that stage at the nearest 5-minute step (shown as "prognoză" in Creators). Nothing to change on our side when the file arrives: the numbers switch by themselves within 2 seconds. |

## For the whole team

- **Who owns `schedule/contracts/`.** We created `schedule/contracts/festival.json`, `schedule/contracts/genre_map.json` and `schedule/contracts/fixtures/`. Please say if you want them elsewhere.
- **Map place types.** David's map adds `shop`, `service` and `outside` to the shared `poi.type` list. The night card's "between sets" options use the map's types (bar, food, experience, stage), so this needs to be agreed.
- **Festival name and hashtag.** `schedule/contracts/festival.json` holds a neutral placeholder ("Hackstage Fest 2026"). Change it there; nothing else hardcodes it.
