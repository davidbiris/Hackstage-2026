"""The scripted incidents for the demo day, and a command that runs the whole day headless.

    python -m live.demo              run the day with the incidents and print every alert
    python -m live.demo --normal     run a day with no incidents (should stay quiet)
    python -m live.demo --seed 7     use another random day
"""
import argparse
import sys

from . import config as C
from .engine import Engine
from .sim import Scenario
from .site import DEMO_SCRIPT as SCRIPT

def demo_scenarios() -> list[Scenario]:
    out = []
    for i, (at, kind, poi_id, minutes) in enumerate(SCRIPT, 1):
        start = C.minute_of(at)
        out.append(Scenario(f"sc-{i}", kind, poi_id, start, start + minutes))
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--normal", action="store_true", help="no incidents")
    ap.add_argument("--seed", type=int, default=C.SEED)
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")      # POI names have Romanian letters

    scenarios = [] if args.normal else demo_scenarios()
    engine = Engine(seed=args.seed, scenarios=scenarios)
    engine.advance_to(C.DAY_MINUTES - 1)

    print(f"{len(engine.pois)} POIs monitored, seed {args.seed}, {len(scenarios)} scripted incidents\n")
    for sc in scenarios:
        print(f"  incident  {C.ts_of(sc.start)[11:]}-{C.ts_of(sc.end)[11:]}  {sc.kind:<13} {sc.poi_id}")
    print()
    alerts = sorted(engine.alerts("all"), key=lambda a: a["ts"])
    for a in alerts:
        ended = a["ended_ts"][11:] if a["ended_ts"] else "open "
        print(f"  {a['ts'][11:]}-{ended}  {a['peak_severity']:<8} {a['type']:<13} {a['peak_message']}")
        print(f"  {'':<34}-> {a['peak_action']}")
    print(f"\n{len(alerts)} alerts")


if __name__ == "__main__":
    main()
