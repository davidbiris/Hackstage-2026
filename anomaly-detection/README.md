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
| `live/pois.py` | loads the map and picks the places to monitor |
| `live/sim.py`, `live/schedule.py` | a synthetic festival day that stands in for real counts |
| `live/engine.py` | the clock: runs the day, replays it, injects incidents |
| `live/demo.py` | runs a whole day in the terminal |
| `live/api.py` | the `/live` HTTP API (FastAPI router) |
| `tests/test_live.py` | 13 checks |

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
- Nothing else. When the map changes, `live/site.py` fails at start-up with a message naming the ids that no longer exist.

## What it gives to other folders

The `/live` API, served by `ops-dashboard/server.py`. Times are festival time.

| Endpoint | Returns |
| --- | --- |
| `GET /live/pois` | monitored places: `id, type, name, x, y, capacity, category` |
| `GET /live/state` | the clock, one row per place (count, in, out, queue, wait, severity) and the active alerts |
| `GET /live/alerts?status=active\|all` | alerts: `id, ts, poi_id, type, severity, message, action, redirect_poi_id, redirect_walk_min, ...` |
| `GET /live/crowd?poi_id&start&end&step` | `crowd_point` rows: `poi_id, ts, count, inflow, outflow, kind="observed"` |
| `GET /live/series/{poi_id}` | minute-by-minute numbers with the learned normal, for charts |
| `GET/POST /live/clock` | read or set the festival clock (`running`, `time`, `speed`) |
| `GET/POST/DELETE /live/scenarios` | list, inject or remove a simulated incident |
| `POST /live/reset` | start the day again |

Severities are `info`, `warning` and `critical`. Alert types are `flow_drop`, `rush`, `exodus` (places people pass through) and `crowd_leaving`, `overcrowding`, `evacuation` (stages).

## Where the counts come from

Today: `live/sim.py`, a seeded synthetic day. It emits, per place and minute, `count`, `inflow`, `outflow` and `queue`. The detector only sees those numbers.

Next: the same numbers from `camera-counts/`. Its `--json` output already holds people in and out over time for one gate; what is missing is a small adapter that turns it into per-minute rows for one place id. Not built yet.

## How well it works

On 30 random synthetic days: no alert on days without incidents, all 7 scripted incidents caught on every day, and 2 stray info alerts in total. A 25% slowdown at a toilet block or a bar was caught in 48 of 48 runs, in 6 to 26 minutes. These are results on simulated counts, not on a real festival.

## Known gaps

- Attendance, visit rates and set times are placeholders (`live/config.py`, `live/pois.py`, `live/site.py`). The real lineup in `data/lineup/` is not used yet.
- The simulator puts over 100 people in a toilet block at peak, while the map estimates a capacity of about 30.
- No comparison with the forecast yet, and no comparison of a place with its neighbours.
