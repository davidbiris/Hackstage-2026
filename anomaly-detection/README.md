# Anomaly detection

Dec 12, 2026 · Marius

Watches the people counts of every monitored place on the festival map and raises an alert when a place stops behaving like itself. Each place is compared with its own learned normal, minute by minute. No forecast is involved.

Examples of what it catches: a toilet block where fewer people come out than usual (blocked stalls), a bar serving at half speed, a rush at a gate, a stage filling past its capacity, a crowd walking out mid-set, everybody running out of a place.

This folder is one of three that make up Live ops:

| Folder | What it is |
| --- | --- |
| `anomaly-detection/` | this: baselines, alert rules, the `/live` API |
| `camera-counts/` | counts people through a gate from a camera; will feed this folder |
| `ops-dashboard/` | the web page and the server that shows the alerts on the map |

## What is in here

| File | What it does |
| --- | --- |
| `live/baseline.py` | learns each place's normal rate from its own recent minutes |
| `live/detector.py` | the alert rules, and when an alert opens, escalates and resolves |
| `live/playbook.py` | the message and the suggested action for each alert |
| `live/config.py` | every threshold, in one place |
| `live/site.py` | **the only file that names places by id** (gates, stages, demo script) |
| `live/day.py` | the festival day: date, hours, people on site and set times, read from David's lineup and forecast |
| `live/pois.py` | loads the map and picks the places to monitor |
| `live/sim.py` | a synthetic festival day that stands in for real counts |
| `live/engine.py` | the clock: runs the day, replays it, injects incidents |
| `live/demo.py` | runs a whole day in the terminal |
| `live/api.py` | the `/live` HTTP API (FastAPI router) |
| `tests/test_live.py` | 20 checks |

## Run it

From this folder, with the repository's `.venv`:

```powershell
..\.venv\Scripts\python -m unittest discover -s tests
```

```powershell
..\.venv\Scripts\python -m live.demo
```

`live.demo --normal` runs a day with no incidents (it should print no alerts) and `--seed 7` picks another random day. The engine itself needs only the Python standard library; `live/api.py` needs FastAPI, which `ops-dashboard/requirements.txt` installs.

## What it reads from other folders

- `data/map/nibiru_map.json` and `data/map/walk_times.json` (David's map). Places with type `gate`, `stage`, `bar`, `food`, `toilet` or `experience` are monitored: 136 of 193. Stage capacities and walking times come from there.
- `data/lineup/nibiru_day.json` (David's lineup): the date and the 17 set times.
- `forecast/model/crowd_forecast.json` (David's forecast): only its totals, for the hours of the day (15:00 to 04:00) and the number of people on site. The per-place forecast is not used.

All read only. When the map changes, `live/site.py` fails at start-up with a message naming the ids that no longer exist. When the lineup or the forecast is regenerated, Live ops follows it at the next start.

## What it gives to other folders

The `/live` API, served by `ops-dashboard/server.py` on port 8000. It is polled; there is no pushed stream.

**Every time is festival time, `HH:MM`**, on one festival day, the same form the forecast and the attendee app use. A time earlier than 15:00 is after midnight. The day is night 3, 2026-07-18.

| Endpoint | Returns |
| --- | --- |
| `GET /live/pois` | monitored places: `id, type, name, x, y, capacity, category` |
| `GET /live/clock` | `night, date, ts, minute, running, speed, day_start, day_end, day_minutes` |
| `POST /live/clock` | set the clock: `running` (play or pause), `time` (jump to `HH:MM`), `speed` (festival minutes per second) |
| `GET /live/state` | the clock, one row per place (`count, inflow, outflow, queue, queue_wait_min, severity`) and the active alerts |
| `GET /live/alerts?status=active\|all` | alerts: `id, ts, poi_id, type, severity, message, action, redirect_poi_id`, plus `redirect_walk_min`, `queue` (people waiting), `queue_wait_min` and `redirect_queue_wait_min` (minutes, while the alert is active) |
| `GET /live/crowd?poi_id&start&end&step` | `crowd_point` rows: `poi_id, ts, count, inflow, outflow, kind="observed", lineup_version` |
| `GET /live/series/{poi_id}` | minute-by-minute numbers with the learned normal, for charts |
| `GET/POST/DELETE /live/scenarios` | list, inject or remove a simulated incident |
| `POST /live/reset` | start the day again |

Severities are `info`, `warning` and `critical`. Alert types are `flow_drop`, `rush`, `exodus` (places people pass through) and `crowd_leaving`, `overcrowding`, `evacuation` (stages).

## Where the counts come from

Today: `live/sim.py`, a seeded synthetic day. It emits, per place and minute, `count`, `inflow`, `outflow` and `queue`. The detector only sees those numbers.

The day follows David's: the people on site are his forecast's total, minute by minute; gate entries are the rise in that total, scaled to his 40,000 people through the gates; stages fill and empty with his set times. How many people go to each bar, toilet or stage is still a placeholder of ours.

Next: the same numbers from `camera-counts/`. Its `--json` output already holds people in and out over time for one gate; what is missing is a small adapter that turns it into per-minute rows for one place id. Not built yet.

## How well it works

On 30 random synthetic days of David's festival day:

- **Days with the 7 scripted incidents:** every incident caught on every day. Median delay: 1 minute for the two "everybody runs out" events, 3 to 7 minutes for the gate rush, the stopped show, the stage surge and the slow bar, 12 minutes for the toilet block that clogs gradually (worst case 25). 4 stray alerts in total, all info level.
- **Days without incidents:** 3 false alerts in total, all info level: two food stands, and the Arena during the last set while the site empties.
- **A 25% slowdown** at a toilet block or a bar: caught in 48 of 48 runs, in 6 to 20 minutes, never as critical.

These are results on simulated counts, not on a real festival.

## Known gaps

- Visit rates per place and the share of the crowd each stage draws are placeholders (`live/pois.py`, `live/site.py`). They do not match the forecast place by place: the forecast puts 1,000 to 2,000 people at each toilet block and two stages over capacity, the simulator about 100 per block and every stage at 75 to 81%.
- Gates count entries only, not people leaving.
- After about midnight the site empties while sets still play. "The audience is leaving" therefore only counts what a stage loses beyond the pace of the other stages with a set on. With a single set on there is nothing to compare with, so it is less reliable then; the last 30 minutes of the night are not judged for it.
- Alert messages are in English.
- No comparison with the forecast per place yet, and no comparison of a place with its neighbours.

## Zones and cameras

`live/zones.py` works out how many people are where from who crossed which camera line. A camera stands between two zones; a crossing in its "in" direction moves one person from one zone to the other. Everyone who is in no other zone is on the Promenada. The zones and cameras are listed in `cameras.json`.

- A zone tied to a place on the map (`poi_id`) gives that place its count, inflow and outflow, in place of the simulator's. A camera tied to a gate gives the gate its flow. Today: Toilets – Berăria (`toilet-1`) and the south-east gate (`gate-SE`). Their rows in `/live/state` carry `source: "camera"`.
- Counts come from clips counted beforehand (`camera-counts/feeds/`), replayed in a loop on the festival clock, or from a running counter that posts to the API. Posted crossings are kept in `data/crossings.sqlite` (not in git).
- The zones do not start empty. `start` in `cameras.json` gives the time the cameras start counting (22:45) and the day's attendance (155,000). The forecast's share of that attendance is on site at that time (about 116,600), spread over the places as the simulator spreads a normal day over the lineup. That starting spread is the only invented number: from then on a zone changes only by the people its cameras see cross. Before 22:45 the zones hold their starting numbers.
- `GET /live/people` says where everybody is, for the dashboard's people on the map: each zone's count and its place on the map, what every camera has counted, and how the people no camera follows are spread over the places without a camera.
- The main stage zone stands in Nibiru Arena (`place`) but does not feed it (`poi_id`): Live ops' own figures for that stage are still the simulator's, on the forecast's 40,000-person day, so the two differ.
- Small counting errors add up over hours, so a zone's count drifts. `POST /live/zones/{id}/count` sets it to a known number.

| Endpoint | Returns or does |
| --- | --- |
| `GET /live/zones` | every zone (`count`, `inflow`, `outflow`, rates per minute) and every camera, to the second; for a clip camera, which second of its video is on now |
| `GET /live/zones/{id}/series`, `GET /live/cameras/{id}/series` | minute-by-minute history |
| `GET /live/people` | each zone's count and place on the map, each camera's totals and doorway, people at the places without a camera |
| `GET /live/audience` | for every set on a camera-counted stage: the people counted there during it (`people` is the most at one time, `others` is that minus one), for the attendee app's Wrapped |
| `POST /live/cameras/{id}/crossings` | a counter reports `entered` and `left` since its last report |
| `POST /live/zones/{id}/count` | set a zone to a known number of people |
| `POST /live/zones/forget` | forget everything posted or set by hand |

The main stage zone carries its own schedule (`sets` in `cameras.json`): NUSHA 23:30, A$AP Rocky 00:45, Playboi Carti 02:00. `python -m live.zones` writes their audiences to `wrapped/main_stage_audience.json`. The shared lineup still has these three on other stages; it has to follow before the two agree.

`tests/test_zones.py` has 23 checks.
