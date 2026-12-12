"""Ties the synthetic day, the detector and the festival clock together.

The engine is deterministic: the same seed and the same scenarios always give the same
day. Going back in time, or changing a scenario in the past, replays the day from its start.
"""
import time

from . import config as C
from . import day
from .detector import Detector
from .pois import load_pois
from .sim import SCENARIO_KINDS, Scenario, World
from .zones import ZoneBoard


class Clock:
    """Festival time. `speed` is festival minutes per real second."""

    def __init__(self, speed: float = 1.0):
        self.speed = speed
        self._base = 0.0
        self._since = None          # None while paused

    @property
    def running(self) -> bool:
        return self._since is not None

    def now(self) -> float:
        t = self._base if self._since is None else self._base + (time.monotonic() - self._since) * self.speed
        return min(t, C.DAY_MINUTES - 1)

    def play(self) -> None:
        if self._since is None:
            self._since = time.monotonic()

    def pause(self) -> None:
        self._base, self._since = self.now(), None

    def jump(self, minute: float) -> None:
        self._base = max(0.0, min(float(minute), C.DAY_MINUTES - 1))
        if self._since is not None:
            self._since = time.monotonic()

    def set_speed(self, speed: float) -> None:
        self.jump(self.now())
        self.speed = max(0.0, float(speed))


class Engine:
    def __init__(self, seed: int = C.SEED, scenarios: list[Scenario] | None = None, zones: ZoneBoard | None = None):
        self.seed = seed
        self.zones = ZoneBoard.load() if zones is None else zones      # camera-fed zones, see zones.py
        self.scenarios: list[Scenario] = list(scenarios or [])
        self._scenario_seq = len(self.scenarios)
        self.reset()

    def reset(self) -> None:
        self.pois = load_pois()
        self.by_id = {p.id: p for p in self.pois}
        self.slots = day.slots()
        unknown = sorted({s["stage_id"] for s in self.slots} - {p.id for p in self.pois if p.type == "stage"})
        if unknown:
            raise ValueError(f"the lineup has sets on stages that are not on the map: {unknown}")
        self.world = World(self.pois, self.slots, self.seed, self.scenarios)
        self.detector = Detector(self.pois, self.slots)
        self.zones.check(set(self.by_id))
        self.zones.reset()
        self.minute = -1
        self.history = {p.id: [] for p in self.pois}

    def step(self) -> None:
        self.minute += 1
        obs = self.world.step(self.minute)
        obs.update(self.zones.step(self.minute))       # places counted by cameras replace their simulated counts
        views = self.detector.update(self.minute, obs)
        for pid, o in obs.items():
            self.history[pid].append((o, views[pid]))

    def advance_to(self, minute: float) -> None:
        minute = max(0, min(int(minute), C.DAY_MINUTES - 1))
        if minute < self.minute:
            self.reset()
        while self.minute < minute:
            self.step()

    def _replay(self) -> None:
        now = self.minute
        self.reset()
        self.advance_to(now)

    # ------------------------------------------------------------------- scenarios

    def add_scenario(self, kind: str, poi_id: str, start: int | None = None, duration: int = 30,
                     params: dict | None = None) -> Scenario:
        poi = self.by_id.get(poi_id)
        if poi is None:
            raise KeyError(f"unknown poi {poi_id}")
        allowed = SCENARIO_KINDS["stage" if poi.type == "stage" else "flow"]
        if kind not in allowed:
            raise ValueError(f"{kind} does not apply to a {poi.type}; use one of {', '.join(allowed)}")
        start = self.minute + 1 if start is None else int(start)
        self._scenario_seq += 1
        sc = Scenario(f"sc-{self._scenario_seq}", kind, poi_id, start, start + int(duration), dict(params or {}))
        self.scenarios.append(sc)
        if start <= self.minute:
            self._replay()
        return sc

    def remove_scenario(self, scenario_id: str) -> bool:
        gone = [s for s in self.scenarios if s.id == scenario_id]
        if not gone:
            return False
        self.scenarios[:] = [s for s in self.scenarios if s.id != scenario_id]   # the world shares this list
        if gone[0].start <= self.minute:
            self._replay()
        return True

    # ---------------------------------------------------------------------- output

    def _row(self, poi_id: str, t: int) -> dict:
        p = self.by_id[poi_id]
        o, view = self.history[poi_id][t]
        row = dict(poi_id=poi_id, type=p.type, ts=C.ts_of(t), count=o.count, inflow=o.inflow, outflow=o.outflow,
                   severity=C.SEVERITY.get(view["level"]), source="camera" if poi_id in self.zones.poi_ids else "simulated",
                   **view)
        if p.type != "stage":
            row["queue"] = o.queue
            row["queue_wait_min"] = self._wait(poi_id, t)
        return row

    def _wait(self, poi_id: str | None, t: int) -> float | None:
        """Minutes a person joining the queue now would wait: queue length over the serving rate
        of the last five minutes. None for a stage, which has no queue."""
        if poi_id is None or self.by_id[poi_id].type == "stage" or t < 0:
            return None
        recent = self.history[poi_id][max(0, t - 4):t + 1]
        queue = recent[-1][0].queue
        rate = sum(h[0].outflow for h in recent) / len(recent)
        return round(queue / max(rate, 0.2), 1) if queue else 0.0

    def snapshot(self) -> dict:
        t = self.minute
        return dict(night=C.NIGHT, ts=C.ts_of(t), minute=t, pois=[self._row(p.id, t) for p in self.pois],
                    alerts=self.alerts("active"))

    def series(self, poi_id: str, start: int = 0, end: int | None = None) -> list[dict]:
        """Minute-by-minute history of one POI, with the learned baseline, for charts."""
        end = self.minute if end is None else min(end, self.minute)
        return [self._row(poi_id, t) for t in range(max(0, start), end + 1)]

    def crowd_points(self, poi_id: str | None = None, start: int = 0, end: int | None = None, step: int = 5) -> list[dict]:
        """The shared `crowd_point` shape. One point per `step` minutes: ts is the start of
        the bucket, count the average over it, inflow and outflow the totals in it."""
        end = self.minute if end is None else min(end, self.minute)
        points = []
        for pid in ([poi_id] if poi_id else self.history):
            hist = self.history[pid]
            for b in range(max(0, start) // step, (end + 1) // step):
                bucket = [h[0] for h in hist[b * step:(b + 1) * step]]
                points.append(dict(poi_id=pid, ts=C.ts_of(b * step), count=round(sum(o.count for o in bucket) / step),
                                   inflow=sum(o.inflow for o in bucket), outflow=sum(o.outflow for o in bucket),
                                   kind="observed", lineup_version=day.LINEUP_VERSION))
        return points

    def alerts(self, status: str = "active") -> list[dict]:
        """The shared `alert` shape, plus the queue wait in minutes at the place and at the place
        guests are redirected to. The waits are the current ones, so only an active alert has them."""
        rows = []
        for a in self.detector.alerts:
            if status != "all" and a["status"] != status:
                continue
            live = a["status"] == "active"
            rows.append(dict(a, queue_wait_min=self._wait(a["poi_id"], self.minute) if live else None,
                             redirect_queue_wait_min=self._wait(a["redirect_poi_id"], self.minute) if live else None))
        return sorted(rows, key=lambda a: (a["status"] != "active", -a["level"], a["minute"]))
