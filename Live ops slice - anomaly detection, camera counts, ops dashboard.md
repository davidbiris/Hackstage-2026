# Live ops slice: anomaly detection, camera counts, ops dashboard

Dec 12, 2026 · @Marius

A note on what the Live ops part is, where it lives, what state it is in and what comes next, so David, Iarina and their agents can work against it without reading the code.

**Updated later on Dec 12**, after reading David's and Iarina's notes: Live ops now runs David's festival day and speaks festival time `HH:MM`. The answers to Iarina's questions in `schedule/docs/FOR_MARIUS.md` are at the end.

## What was pushed

Three folders, each with its own README, requirements, tests and `.gitignore`. Nothing outside them was changed except one added entry in `.claude/launch.json` (a launch configuration for the dashboard server).

| Folder | What it is | State |
| --- | --- | --- |
| `anomaly-detection/` | Learns each place's normal crowd flow and raises alerts. Serves the `/live` API. | Works on a simulated day. 17 tests. |
| `camera-counts/` | Counts people in and out through a gate from a camera. | Under testing. 21 tests. Not connected to the alerts yet. |
| `ops-dashboard/` | The `/ops` screen: the festival map coloured by alert level, a clock, the alert feed, charts per place. Also the server. | Works. Checked by hand in the browser. |

This is the "Marius: Live ops" part of "Hackstage plan 3 workstreams and how they link.md". Two things differ from that plan and are explained below: what an alert is measured against, and the folder layout.

## Anomaly detection

**The idea.** Every monitored place is compared with its own learned normal, minute by minute. If a toilet block usually lets 20 people a minute out and that drops to 15, it is a small alert; if it drops to 5, it is critical; if everybody runs out at once, it is critical within two minutes.

**This is the main difference from the plan.** The plan says an alert means "observed is far from forecast". We built the first layer without the forecast: it works on any place from its own recent history. Comparing with the forecast is still planned, as a second layer on top.

**What it watches.** 136 of the 193 places on the map: those typed `gate`, `stage`, `bar`, `food`, `toilet` or `experience`. Shops, services and places outside the fence are not monitored.

**Alert types.**

| Type | Applies to | Meaning |
| --- | --- | --- |
| `flow_drop` | bars, food, toilets, gates, experiences | fewer people get through than normal |
| `rush` | the same | far more people arrive than normal |
| `exodus` | the same, except gates | the place empties in two minutes and nobody goes in |
| `crowd_leaving` | stages | the audience walks off faster than normal during a set |
| `overcrowding` | stages | 90% of capacity or more |
| `evacuation` | stages | a large share of the crowd leaves every minute |

Severity is `info`, `warning` or `critical`. Each alert carries a message, a suggested action and, where it makes sense, the nearest place of the same kind that has no alert, with the walking time from the map ("Direct guests to Toilets – north promenade, 4 min walk").

**Where the counts come from today.** A seeded synthetic festival day (`live/sim.py`) with seven scripted incidents: a rush at the north-west gate, a toilet block that clogs gradually, a slow bar, a show that stops, a surge at Central Stage, and two "everybody runs out" events. Incidents can also be injected from the dashboard or the API.

**The day is David's.** Night 3, 2026-07-18, 15:00 to 04:00. The number of people on site follows the forecast's total minute by minute (about 30,000 at peak, 40,000 through the gates), and the stages fill and empty with the 17 sets of `data/lineup/nibiru_day.json`. If the lineup or the forecast is regenerated, Live ops follows at its next start.

**How well it works, on simulated counts.** Over 30 random days: all seven incidents caught on every day, with 4 stray info alerts in total; on days without incidents, 3 false alerts in total, all info level. A 25% slowdown at a toilet block or a bar was caught in 48 of 48 runs, in 6 to 20 minutes. None of this has been measured on a real festival.

## Camera counts

A band is drawn across a gate in the camera picture. Every head in the band is followed from one frame to the next and adds the share of the band it has walked, so a person who walks through adds up to exactly 1 and a person who steps in and backs out adds up to 0. It does not depend on keeping one identity per person, which is what breaks in a dense crowd.

- Head positions come from a YOLO head model, or from annotation files when checking the counter itself.
- The command line takes a video and writes the totals, a timeline of people in and out, and an annotated video.
- The 21 tests cover synthetic walks and crowds and a rendered test video where the count must match the truth within 3%.
- Runs exist on MOT20 and on the Jülich entrance-corridor experiments, on Marius's machine only. **No accuracy figure against ground truth is recorded yet.**
- The footage (2.5 GB) and the model weights (80 MB) are not in git. The head model is CC BY-NC and `ultralytics` is AGPL: fine for the hackathon, to be replaced before anything ships.

## Ops dashboard

- The map is David's `web/map` page, loaded as it is. A place in alert takes the alert colour and a halo; a stage's audience area is tinted; the hover card gets a live line ("Critical · 143 people here, 127 queuing").
- A clock bar: play, pause, speed, and a slider through the day with a mark per scripted incident.
- The alert feed, sorted by severity, with the suggested action. Clicking an alert flies to the place.
- A panel for the selected place: current numbers, the observed rate against the learned normal with alert periods shaded, a minute-by-minute table, and a form to start an incident there.

## Run it

From the repository root, with the root `.venv`:

```powershell
.venv\Scripts\python -m pip install -r ops-dashboard\requirements.txt
.venv\Scripts\python -m uvicorn server:app --app-dir ops-dashboard --port 8000
```

Then open http://127.0.0.1:8000/ops/. The API is documented at http://127.0.0.1:8000/docs. Tests run from inside each folder with `..\.venv\Scripts\python -m unittest discover -s tests`. Each folder's README has the details.

## What the others can read from Live ops

All under `/live`, served by `ops-dashboard/server.py` on port 8000. The endpoints are polled; requests from other origins are allowed. Every time is festival time `HH:MM`, and a time earlier than 15:00 is after midnight.

| Endpoint | For whom | What it returns |
| --- | --- | --- |
| `GET /live/clock` | everyone | `night, date, ts, running, speed, day_start, day_end` |
| `GET /live/pois` | everyone | monitored places in the `poi` shape, plus the map category |
| `GET /live/crowd?poi_id&start&end&step` | David, Iarina | `crowd_point` rows with `kind: "observed"` and the `lineup_version`, every 5 minutes by default |
| `GET /live/state` | Iarina | one row per place: `count, inflow, outflow, queue, queue_wait_min, severity` |
| `GET /live/alerts?status=active` | Iarina | alerts in the `alert` shape, plus `redirect_walk_min`, `queue_wait_min` and `redirect_queue_wait_min` |

`POST /live/clock` takes `running` (play or pause), `time` (jump to `HH:MM`) and `speed`, so any screen can drive the demo clock.

## What Live ops reads from the others

- **David's map:** `data/map/nibiru_map.json` and `walk_times.json` for the places, stage capacities and walking times; `web/map/` for the page. Read only.
- **David's lineup:** `data/lineup/nibiru_day.json` for the date and the set times. Read only.
- **David's forecast:** `forecast/model/crowd_forecast.json`, only its totals, for the hours of the day and the people on site. Read only. The forecast per place is not used yet.
- **Nothing from Perfect Schedule.**

## What matches the rest of the repo, and what does not yet

Now the same as David's forecast and lineup and Iarina's app:

| Topic | Shared by all three |
| --- | --- |
| Festival day | night 3, 2026-07-18, 15:00 to 04:00 |
| Timestamps | festival time `HH:MM`; before 15:00 means after midnight |
| People on site | the forecast's total: about 30,000 at peak, 40,000 through the gates |
| Set times | the 17 slots of `data/lineup/nibiru_day.json` |
| Lineup version | `crowd_point.lineup_version` is the forecast's |

Still different:

| Topic | Live ops today | David's forecast |
| --- | --- | --- |
| Toilets | about 100 people per block at peak | 1,000 to 2,000 per block at peak |
| Stages | every stage peaks at 75 to 81% of capacity on a normal day | Central Stage and the Berăria go over capacity |
| Gates | counted (entries only), with a rush alert | no forecast points, and none for the three VIP bars |
| Time step | counts every minute, served every 5 | every 5 minutes |

The first two are the simulator's own placeholder visit rates. They go away when Live ops compares with the forecast place by place (step 4 below).

Two more differences from the plan document:

- **No `contracts/` folder exists.** The shapes are followed, but there are no committed fixtures.
- **Folder layout.** The plan suggested `live/` and one `web/`. After the team agreed on one folder per piece of work, Live ops is the three folders above.

## What comes next from Marius

In this order. The first three need nothing from anyone else.

1. **Connect camera counts to anomaly detection.** A small adapter that turns the counter's timeline into per-minute people in and out for one place id (a gate), so one place runs on real video while the rest stay simulated.
2. **Measure the camera counter.** Record its error against ground truth on the MOT20 and Jülich clips, then run it on footage of a real gate or bar queue and calibrate against a hand count.
3. **Compare each place with its neighbours.** A bar serving much slower than the other bars, which the plan lists as the third check. Also expose the drop rate (people who leave a queue unserved), which is simulated but not served.
4. **Add the forecast as a second alert layer.** Read the forecast per place, show the forecast line next to the observed one in the dashboard, and alert when the whole site or a stage runs far from the plan. The baseline layer stays as it is.
5. **Feed observed counts back.** Serve observed counts and gate entries in the form David's forecast can rescale from. This is the plan's stretch link.

Done since the first version of this note: Live ops runs David's day, date and set times, and serves festival time `HH:MM`.

Not decided yet: the Creators work that `schedule/docs/hackstage_content_plan.md` assigns to Marius (moments, footage, clips, captions). See the answers to Iarina below.

## What Live ops needs from the others

- **David, the map page.** The dashboard needs to select a place, hear about a selection and recolour a marker. `web/map/map.js` does not offer these, so `ops-dashboard/web/js/mapbridge.js` does them by reaching into the page, which breaks if the markup changes. A patch that adds the three functions to the existing `window.NibiruMap` is in `ops-dashboard/for-the-map-owner/map-select-highlight.patch`: 51 added lines, none removed, applies cleanly to the map as of Dec 12. It is yours to take, change or decline.
- **David, the forecast.** Whether gates will get forecast points, and whether the toilet numbers (1,000 to 2,000 people per block) are meant as real demand. Both matter once Live ops compares with the forecast.
- **Iarina.** Whether the answers below cover what the attendee app needs.
- **Everyone.** Whether we still want the `contracts/` fixtures from the plan, and who commits them.

## Answers to Iarina's questions

The questions are in section 6 of `schedule/docs/FOR_MARIUS.md`.

| # | Question | Answer |
| --- | --- | --- |
| 1 | Where does the service run, and is it pull or SSE? | Port 8000, paths under `/live` (table above). Pull only; poll every second or slower. Requests from other origins are allowed, so the app can call it directly or through your proxy. No SSE yet. |
| 2 | Will you serve the festival clock, and can the demo control it? | Yes. `GET /live/clock` returns `{ night: 3, ts: "21:36", ... }`. `POST /live/clock` with `{ "time": "03:00" }` jumps, `{ "running": false }` pauses, `{ "speed": 2 }` changes the speed. The clock moves minute by minute, not in 5-minute steps. |
| 3 | Which alert types reach attendees, and do they carry a queue time? | Suggested for attendees: `flow_drop` and `rush` at bars, food stands and toilets, when `redirect_poi_id` is set (warning and critical). They carry `queue_wait_min` for the place and `redirect_queue_wait_min` and `redirect_walk_min` for the alternative. There is no type `queue`. Messages are in English and written for the organizer, so the app should write its own text. |
| 4 | Moments: Marius's detector, David's clipper, or both? | **Open.** Not built in Live ops. Marius to decide. |
| 5 | Creators: hosted in the ops dashboard or linked out? | **Open.** Nothing built on the Live ops side; the `/creators` endpoints do not exist. |
| 6 | Can the end-of-night card ride the nudge path? | **Open.** Not built. The clock's `day_end` and the last set's end are available if the app wants to trigger it itself. |

## Rules we keep

- **One folder per piece of work.** Live ops changes only `anomaly-detection/`, `camera-counts/` and `ops-dashboard/`. A change needed in someone else's folder goes to its owner as a request or a patch.
- **Place ids come from the map.** `anomaly-detection/live/site.py` is the only Live ops file that names places, and it fails at start-up if an id no longer exists.
- **Placeholders are labelled.** Attendance, visit rates and set times in the simulator are marked `PLACEHOLDER` in the code.
- **Simulated results are called simulated.** The detection figures above come from synthetic counts.
- **What stays out of git:** footage, counting results, model weights and the `.venv`.
