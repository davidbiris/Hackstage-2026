"""Everything in Live ops that is tied to one particular map, and where the shared files are.

The map itself is David's: data/map/nibiru_map.json (places, in metres) and
data/map/walk_times.json (walking minutes between places). When the map changes,
this is the only Live ops file that names places by id. `check()` fails loudly at
start-up if an id here is no longer on the map.
"""
from pathlib import Path

_REPO = Path(__file__).resolve().parents[2]
MAP_FILE = _REPO / "data" / "map" / "nibiru_map.json"
WALK_FILE = _REPO / "data" / "map" / "walk_times.json"
LINEUP_FILE = _REPO / "data" / "lineup" / "nibiru_day.json"                 # read by day.py
FORECAST_FILE = _REPO / "forecast" / "model" / "crowd_forecast.json"        # read by day.py

# Place types Live ops counts people at (the shared-contract types).
# The map also has shop, service and outside, which are not monitored.
MONITORED_TYPES = ("gate", "stage", "bar", "food", "toilet", "experience")

# Share of all arrivals that come through each gate. PLACEHOLDER.
GATE_SHARE = {"gate-NW": 0.55, "gate-SE": 0.45}

# Share of the people on site that a top-billed act draws to each stage. PLACEHOLDER.
# With 30,000 on site, each stage's biggest act of the night fills it to about 80% of the map's capacity.
STAGE_DRAW = {"stage-A": 0.30, "stage-B": 0.34, "stage-C": 0.11, "stage-D": 0.045}

# Places within this walk of a stage get a rush when a set ends there.
NEAR_STAGE_MINUTES = 2.0

# The scripted incidents of the demo day: (time, kind, place, minutes).
# The three stage incidents are timed to fall inside a set of the lineup.
DEMO_SCRIPT = [
    ("18:00", "surge", "gate-NW", 30),           # arrivals at the north-west gate more than double
    ("19:30", "clog", "toilet-3", 60),           # stalls block one after another by the Arena
    ("21:10", "slow_service", "bar-16", 40),     # the food ring bar serves at half speed
    ("21:35", "show_stopped", "stage-C", 15),    # the act at the Berăria stops mid-set
    ("22:30", "surge", "stage-B", 20),           # far more people than planned at Central Stage
    ("23:40", "exodus", "toilet-2", 15),         # everybody runs out of a toilet block
    ("00:20", "exodus", "stage-A", 15),          # the Arena empties mid-set
]


def check(poi_ids: set[str], stage_ids: set[str], gate_ids: set[str]) -> None:
    """Fail with a clear message if this file and the map have drifted apart."""
    problems = []
    for name, ids, wanted in (("STAGE_DRAW", set(STAGE_DRAW), stage_ids), ("GATE_SHARE", set(GATE_SHARE), gate_ids)):
        if ids != wanted:
            problems.append(f"{name} lists {sorted(ids)} but the map has {sorted(wanted)}")
    missing = sorted({poi for _, _, poi, _ in DEMO_SCRIPT} - poi_ids)
    if missing:
        problems.append(f"DEMO_SCRIPT names places that are not on the map: {missing}")
    if problems:
        raise ValueError("live/site.py does not match data/map/nibiru_map.json: " + "; ".join(problems))
