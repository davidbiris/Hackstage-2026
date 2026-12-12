# Live ops slice: anomaly detection, camera counts, ops dashboard

Dec 12, 2026 · @Marius

A note on what the Live ops part is, where it lives, what state it is in and what comes next, so David, Iarina and their agents can work against it without reading the code. It covers everything pushed to `main` in commit `1a22da5`.

## What was pushed

Three folders, each with its own README, requirements, tests and `.gitignore`. Nothing outside them was changed except one added entry in `.claude/launch.json` (a launch configuration for the dashboard server).

| Folder | What it is | State |
| --- | --- | --- |
| `anomaly-detection/` | Learns each place's normal crowd flow and raises alerts. Serves the `/live` API. | Works on a simulated day. 13 tests. |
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

**Where the counts come from today.** A seeded synthetic festival day (`live/sim.py`), 14:00 to 02:00, with seven scripted incidents: a rush at the north-west gate, a toilet block that clogs gradually, a show that stops, a slow bar, a surge at Central Stage, and two "everybody runs out" events. Incidents can also be injected from the dashboard or the API.

**How well it works, on simulated counts.** Over 30 random days: no alert on days without incidents, all seven incidents caught on every day, two stray info alerts in total. A 25% slowdown at a toilet block or a bar was caught in 48 of 48 runs, in 6 to 26 minutes. None of this has been measured on a real festival.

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

All under `/live`, served by `ops-dashboard/server.py`.

| Endpoint | For whom | What it returns |
| --- | --- | --- |
| `GET /live/clock` | everyone | the festival clock: current time, running or paused, speed |
| `GET /live/pois` | everyone | monitored places in the `poi` shape, plus the map category |
| `GET /live/crowd?poi_id&start&end&step` | David, Iarina | `crowd_point` rows with `kind: "observed"`, every 5 minutes by default |
| `GET /live/state` | Iarina | one row per place: count, in, out, queue, **queue wait in minutes**, severity |
| `GET /live/alerts?status=active` | Iarina | alerts in the `alert` shape, with `redirect_poi_id` and `redirect_walk_min` |

`POST /live/clock` sets the time, pauses or changes the speed, so any screen can drive the demo clock.

## What Live ops reads from the others

- **David's map:** `data/map/nibiru_map.json` and `walk_times.json` for the places, stage capacities and walking times; `web/map/` for the page. Read only.
- **Nothing from the forecast, the lineup or Perfect Schedule yet.**

## Where it does not match the rest of the repo yet

Found while checking against what David pushed. These are the things to agree on when we sync.

| Topic | Live ops today | David's forecast and lineup |
| --- | --- | --- |
| Festival day | placeholder date 2026-08-15, 14:00 to 02:00 | 2026-07-18, 15:00 to 03:55, gates open 16:00 |
| Timestamps | ISO, `2026-08-15T16:30` | `HH:MM` |
| People on site | 20,000 at peak (placeholder) | 40,000 through the gates, about 30,000 at peak |
| Set times | placeholder schedule in `anomaly-detection/live/site.py` | 17 slots in `data/lineup/nibiru_day.json` |
| Toilets | about 100 people per block at peak | 1,000 to 2,000 per block at peak |
| Gates | counted, with a rush alert | no forecast points (peak 0), and none for the three VIP bars |
| Time step | counts every minute, served every 5 | every 5 minutes |

Two more differences from the plan document:

- **No `contracts/` folder exists.** The shapes are followed, but there are no committed fixtures.
- **Folder layout.** The plan suggested `live/` and one `web/`. After the team agreed on one folder per piece of work, Live ops is the three folders above.

## What comes next from Marius

In this order. The first three need nothing from anyone else.

1. **Connect camera counts to anomaly detection.** A small adapter that turns the counter's timeline into per-minute people in and out for one place id (a gate), so one place runs on real video while the rest stay simulated.
2. **Measure the camera counter.** Record its error against ground truth on the MOT20 and Jülich clips, then run it on footage of a real gate or bar queue and calibrate against a hand count.
3. **Compare each place with its neighbours.** A bar serving much slower than the other bars, which the plan lists as the third check. Also expose the drop rate (people who leave a queue unserved), which is simulated but not served.
4. **Line up with David's day.** Use the date, opening hours and attendance of his forecast, and replace the placeholder set times with `data/lineup/nibiru_day.json`.
5. **Add the forecast as a second alert layer.** Read `forecast/model/crowd_forecast.json`, show the forecast line next to the observed one in the dashboard, and alert when the whole site or a stage runs far from the plan. The baseline layer stays as it is.
6. **Feed observed counts back.** Serve observed counts and gate entries in the form David's forecast can rescale from. This is the plan's stretch link.

## What Live ops needs from the others

- **David, the map page.** The dashboard needs to select a place, hear about a selection and recolour a marker. `web/map/map.js` does not offer these, so `ops-dashboard/web/js/mapbridge.js` does them by reaching into the page, which breaks if the markup changes. A patch that adds the three functions to the existing `window.NibiruMap` is in `ops-dashboard/for-the-map-owner/map-select-highlight.patch`: 51 added lines, none removed, applies cleanly to the map as of Dec 12. It is yours to take, change or decline.
- **David, the forecast.** Which timestamp form and which day window we all use, and whether gates will get forecast points. Live ops can adapt to either answer.
- **Iarina.** Tell us if `/live/state` and `/live/alerts` have what Perfect Schedule needs for breaks and nudges, or which fields are missing.
- **Everyone.** Whether we still want the `contracts/` fixtures from the plan, and who commits them.

## Rules we keep

- **One folder per piece of work.** Live ops changes only `anomaly-detection/`, `camera-counts/` and `ops-dashboard/`. A change needed in someone else's folder goes to its owner as a request or a patch.
- **Place ids come from the map.** `anomaly-detection/live/site.py` is the only Live ops file that names places, and it fails at start-up if an id no longer exists.
- **Placeholders are labelled.** Attendance, visit rates and set times in the simulator are marked `PLACEHOLDER` in the code.
- **Simulated results are called simulated.** The detection figures above come from synthetic counts.
- **What stays out of git:** footage, counting results, model weights and the `.venv`.
