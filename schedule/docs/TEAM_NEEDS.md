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

## Crowd numbers per filmed set (Marius, "Dexter")

**Connected (Dec 12).** `schedule/contracts/crowd_analysis_map.json` `counts_file` points at `anomaly-detection/wrapped/main_stage_audience.json` (people the cameras counted at the main stage during the NUSHA, A$AP Rocky and Playboi Carti sets, written by `python -m live.zones`). Every clip moment takes the number at its own time, on a straight line from the set's `at_start` to its `at_end`; Creators ("Artiști și momente"), Highlights and the Wrapped moment cards show it. The file is watched: a new version changes the numbers within 2 seconds.

| Still open | Why | What we do until then |
| --- | --- | --- |
| David: the lineup (`data/lineup/nibiru_day.json`) still has NUSHA on stage-D and A$AP Rocky and Playboi Carti on stage-B, while the cameras counted them at stage-A (Nibiru Arena), where Ozuna is also listed from 23:20 to 00:50 | Creators shows the three sets at Nibiru Arena (our map file says where they were filmed), the app's lineup screens show David's stages | Nothing breaks: the set is matched by artist, not by stage |
| Marius: the two days differ in size (155,000 people on the camera day, about 40,000 on the forecast day), so the filmed sets show 26,000 to 29,000 people next to 11,000 for Ozuna (fixture) | The festival recap and the Wrapped compare moments by crowd | We show the numbers as they come |
| Marius: a minute-by-minute series per set in the file (today `GET /live/zones/main-stage/series` has it only while the server runs) | A clip would show the exact count of its minute instead of a point on the start-to-end line | Straight line between `at_start` and `at_end` (the layouts we accept are in `schedule/contracts/artist_crowd.example.json`) |

## Romanian texts in your folders (Dec 13)

Iarina allowed UI-only changes in your folders as long as the processing logic stays the same. It is one separate commit, so it can be reverted on its own. Only strings a person reads were translated. No ids, field names, enum values, thresholds, routes or file names changed.

| Folder | What changed | Checked |
| --- | --- | --- |
| `anomaly-detection/live/playbook.py`, `cameras.json` (Marius) | Alert `message` and `action` texts, zone and camera names | `python -m unittest discover -s tests`: 43 of 43 before and after; no test checks message text |
| `ops-dashboard/web/` (Marius) | Labels of the Live ops page, severity names as in our dashboard (Critic / Atenție / Info), `lang="ro"` | Strings only; numbers are still formatted with `toLocaleString('en')` ("27,334") |
| `data/map/build_map.py` and its outputs (David) | Place names, descriptions, category labels and capacity notes ("Toalete – promenada nord", "Bar – inelul de mâncare sud") | Every id, coordinate, capacity and walk time is identical; rerunning `build_map.py` reproduces `nibiru_map.json`, `nibiru_map.js` and `walk_times.json` byte for byte |

Code that reads names still works: `"VIP" in name` matches the same five places, and the "Bar – " and "Acces rapid – " prefixes that `web/map/map.js` strips are kept. Left in English: API error messages, the legend names "Music spot", "Food corner" and "Fashion street", and the filters of David's shared `web/map/map.js`. The Live ops server shows the new alert texts only after a restart, which resets its clock to 22:45.

## Known, for you to fix

- David: NUSHA is on stage-D and A$AP Rocky / Playboi Carti on stage-B in the lineup, while the cameras counted them at the main stage (see above).
- Marius: 155,000 people on the camera day against about 40,000 on the forecast day.
- The NUSHA clip shows a real festival logo.
- Captions from David's clipper contain emoji.
- All 12 simulated attendees get the persona "Front-Row Fan".
- Marius and David: with lineup v3 Live ops counts up to 36,163 people at Nibiru Arena (Playboi Carti), above the 30,000 that Nibiru publishes as its capacity. The starting crowd at 22:45 comes from David's forecast on a 155,000-person day. The app shows the counts as they are (`schedule/contracts/arena_audience.json`, rewritten by `schedule/server/scripts/arena_audience.py`).
- Marius: `anomaly-detection/wrapped/main_stage_audience.json` is from before lineup v3 and covers three sets; the app now reads all seven Arena sets through the script above. The running Live ops server shows the new numbers only after a restart.

## For the whole team

- **Who owns `schedule/contracts/`.** We created `schedule/contracts/festival.json`, `schedule/contracts/genre_map.json` and `schedule/contracts/fixtures/`. Please say if you want them elsewhere.
- **Map place types.** David's map adds `shop`, `service` and `outside` to the shared `poi.type` list. The night card's "between sets" options use the map's types (bar, food, experience, stage), so this needs to be agreed.
- **Festival name and hashtag.** `schedule/contracts/festival.json` holds a neutral placeholder ("Hackstage Fest 2026"). Change it there; nothing else hardcodes it.
