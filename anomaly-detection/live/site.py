"""Everything in Live ops that is tied to one particular map.

The map itself is David's: data/map/nibiru_map.json (places, in metres) and
data/map/walk_times.json (walking minutes between places). When the map changes,
this is the only Live ops file that names places by id. `check()` fails loudly at
start-up if an id here is no longer on the map.
"""
from pathlib import Path

_MAP_DIR = Path(__file__).resolve().parents[2] / "data" / "map"      # the repository's shared data/map
MAP_FILE = _MAP_DIR / "nibiru_map.json"
WALK_FILE = _MAP_DIR / "walk_times.json"

# Place types Live ops counts people at (the shared-contract types).
# The map also has shop, service and outside, which are not monitored.
MONITORED_TYPES = ("gate", "stage", "bar", "food", "toilet", "experience")

# Share of all arrivals that come through each gate. PLACEHOLDER.
GATE_SHARE = {"gate-NW": 0.55, "gate-SE": 0.45}

# Share of the people on site that a full-pull act draws to each stage. PLACEHOLDER.
# With 20,000 on site this fills each stage to about two thirds of the map's capacity.
STAGE_DRAW = {"stage-A": 0.38, "stage-B": 0.30, "stage-C": 0.12, "stage-D": 0.045}

# PLACEHOLDER set times until the real lineup exists:
# stage -> (first set start, set length, gap between sets), in festival minutes.
STAGE_PLAN = {"stage-A": (150, 60, 30), "stage-B": (120, 60, 30), "stage-C": (90, 75, 30), "stage-D": (135, 45, 30)}

# Places within this walk of a stage get a rush when a set ends there.
NEAR_STAGE_MINUTES = 2.0

# The scripted incidents of the demo day: (time, kind, place, minutes).
DEMO_SCRIPT = [
    ("16:45", "surge", "gate-NW", 30),           # arrivals at the north-west gate more than double
    ("19:30", "clog", "toilet-3", 60),           # stalls block one after another by the Arena
    ("21:00", "show_stopped", "stage-C", 15),    # the act at the Berăria stops mid-set
    ("21:10", "slow_service", "bar-16", 40),     # the food ring bar serves at half speed
    ("22:20", "surge", "stage-B", 20),           # far more people than planned at Central Stage
    ("23:40", "exodus", "toilet-2", 15),         # everybody runs out of a toilet block
    ("00:20", "exodus", "stage-A", 15),          # the Arena empties mid-set
]


def check(poi_ids: set[str], stage_ids: set[str], gate_ids: set[str]) -> None:
    """Fail with a clear message if this file and the map have drifted apart."""
    problems = []
    for name, ids, wanted in (("STAGE_DRAW", set(STAGE_DRAW), stage_ids), ("STAGE_PLAN", set(STAGE_PLAN), stage_ids),
                              ("GATE_SHARE", set(GATE_SHARE), gate_ids)):
        if ids != wanted:
            problems.append(f"{name} lists {sorted(ids)} but the map has {sorted(wanted)}")
    missing = sorted({poi for _, _, poi, _ in DEMO_SCRIPT} - poi_ids)
    if missing:
        problems.append(f"DEMO_SCRIPT names places that are not on the map: {missing}")
    if problems:
        raise ValueError("live/site.py does not match data/map/nibiru_map.json: " + "; ".join(problems))
