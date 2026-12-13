"""Writes schedule/contracts/arena_audience.json: the people at Nibiru Arena during each of its sets, from Live ops.

It runs Marius's camera model (anomaly-detection/live/zones.py) through the whole day, as `python -m live.zones`
does, without changing it. The difference is which sets it reports: every set David's lineup
(data/lineup/nibiru_day.json) puts on the stage Live ops counts, so all the acts filmed at Nibiru Arena are
covered, not only the three that anomaly-detection/cameras.json names.

Only minutes after the cameras start counting (cameras.json `start.time`) are used: before that Live ops holds
its starting number, not a measurement. A set that ends before then gets no figure (`people: null`); a set that
starts before then gets the figure of its measured part, and `start` is the minute measuring began.

The server reads the file as the clip map's `counts_file` (schedule/contracts/crowd_analysis_map.json).
Run again after a change to the lineup or to the cameras, from the repo root:

    .venv\\Scripts\\python schedule\\server\\scripts\\arena_audience.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "anomaly-detection"))

from live import config as C  # noqa: E402
from live.zones import CONFIG_FILE, ZoneBoard  # noqa: E402

OUT = ROOT / "schedule" / "contracts" / "arena_audience.json"
LINEUP = ROOT / "data" / "lineup" / "nibiru_day.json"


def main() -> None:
    cameras = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
    board = ZoneBoard.load(CONFIG_FILE)
    for minute in range(C.DAY_MINUTES):
        board.step(minute)

    zone = next(z for z in board.zones if z.sets)          # the stage zone: the one with sets on it
    since = board.start_minute
    counts = [board.zone_row(zone.id, t)["count"] for t in range(C.DAY_MINUTES)]

    lineup = json.loads(LINEUP.read_text(encoding="utf-8"))
    slots = sorted((s for s in lineup["slots"] if s["stage_id"] == zone.place), key=lambda s: C.minute_of(s["start"]))
    sets = []
    for s in slots:
        start, end = C.minute_of(s["start"]), min(C.minute_of(s["end"]), C.DAY_MINUTES)
        seen = counts[max(start, since):end]
        row = dict(slot_id=s["id"], artist_id=s["artist_id"], artist=s.get("artist"),
                   set_start=s["start"], set_end=s["end"])
        if seen:
            row.update(start=C.ts_of(max(start, since)), end=s["end"], people=round(max(seen)),
                       average=round(sum(seen) / len(seen)), at_start=round(seen[0]), at_end=round(seen[-1]),
                       complete=start >= since)
        else:
            row.update(start=s["start"], end=s["end"], people=None, average=None, at_start=None, at_end=None, complete=False)
        sets.append(row)

    OUT.write_text(json.dumps(dict(
        about="People at Nibiru Arena during each of its sets, counted by Live ops' cameras (anomaly-detection/live/zones.py, "
              "zone " + zone.id + "). people = the most at one time, average over the measured minutes. Only minutes after "
              "counting_since are measured: earlier sets have people null, and a set that began earlier is measured from "
              "`start`. Written by schedule/server/scripts/arena_audience.py; run it again after a lineup or camera change.",
        festival_date=C.FESTIVAL_DATE, night=C.NIGHT, zone_id=zone.id, place=zone.place,
        counting_since=C.ts_of(since), attendees=(cameras.get("start") or {}).get("attendees"),
        sets=sets), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for r in sets:
        print(f"{r['set_start']}-{r['set_end']}  {r['artist']:<15} {r['people'] if r['people'] is not None else '-':>7}  "
              f"{'' if r['complete'] or r['people'] is None else 'from ' + r['start']}")


if __name__ == "__main__":
    main()
