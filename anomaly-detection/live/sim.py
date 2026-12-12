"""Synthetic festival day: what the people counters would report, minute by minute.

Every POI gets a normal pattern for its type, with noise. Scenarios bend that pattern
(a toilet that clogs, a slow bar, a surge, an exodus). The detector never looks in here;
it only sees the counts this module emits.
"""
import random
from dataclasses import dataclass, field
from math import exp, pi, sin, sqrt

from . import day
from .config import DAY_MINUTES, minute_of
from .pois import Poi, walk_minutes
from .site import GATE_SHARE, NEAR_STAGE_MINUTES

SCENARIO_KINDS = {
    "flow": ("clog", "slow_service", "outage", "surge", "exodus"),
    "stage": ("surge", "show_stopped", "exodus"),
}
_DEFAULT_STEPS = {
    "clog": [[0, 0.85], [15, 0.7], [30, 0.25]],   # throughput as a share of demand, by minutes in
    "slow_service": [[0, 0.5]],
    "outage": [[0, 0.0]],
}


@dataclass
class Obs:
    count: int        # people at the POI (inside plus queue)
    inflow: int       # people arriving this minute
    outflow: int      # people leaving this minute
    queue: int = 0    # people waiting to be served
    dropped: int = 0  # people who saw the queue and walked away


@dataclass
class Scenario:
    id: str
    kind: str
    poi_id: str
    start: int
    end: int
    params: dict = field(default_factory=dict)

    def factor_at(self, minutes_in: int) -> float:
        if "factor" in self.params:
            return float(self.params["factor"])
        value = 1.0
        for offset, f in self.params.get("steps") or _DEFAULT_STEPS[self.kind]:
            if minutes_in >= offset:
                value = f
        return value

    def public(self) -> dict:
        return dict(id=self.id, kind=self.kind, poi_id=self.poi_id, start=self.start, end=self.end, params=self.params)


class Rng(random.Random):
    def poisson(self, lam: float) -> int:
        if lam <= 0:
            return 0
        if lam > 30:
            return max(0, round(self.gauss(lam, sqrt(lam))))
        limit, k, prod = exp(-lam), 0, self.random()
        while prod > limit:
            k += 1
            prod *= self.random()
        return k

    def binomial(self, n: int, p: float) -> int:
        if n <= 0 or p <= 0:
            return 0
        if p >= 1:
            return n
        if n < 25:
            return sum(self.random() < p for _ in range(n))
        return min(n, max(0, round(self.gauss(n * p, sqrt(n * p * (1 - p))))))


attendance = day.on_site            # people on site at festival minute t, from the forecast
_gate_arrivals = day.arrivals       # people coming in through all gates in minute t

_EVENING, _DINNER, _SNACK = minute_of("19:00"), minute_of("19:30"), minute_of("23:30")


def _time_of_day(kind: str, t: float) -> float:
    if kind in ("bar", "cafe"):    # drinks pick up through the evening
        return 0.8 + 0.4 / (1 + exp(-(t - _EVENING) / 60))
    if kind == "food":             # dinner around 19:30, a late snack around 23:30
        return 0.6 + 0.9 * exp(-(((t - _DINNER) / 70) ** 2)) + 0.5 * exp(-(((t - _SNACK) / 60) ** 2))
    return 1.0


class World:
    def __init__(self, pois: list[Poi], slots: list[dict], seed: int, scenarios: list[Scenario]):
        self.rng = Rng(seed)
        self.pois = pois
        self.scenarios = scenarios          # shared with the engine, read every minute
        self.slots = {}
        for s in slots:
            self.slots.setdefault(s["stage_id"], []).append(s)
        stages = [p for p in pois if p.type == "stage"]
        self.demand, self.cap_rate, self.state = {}, {}, {}
        for p in pois:
            if p.type == "stage":
                self.state[p.id] = dict(count=0)
                continue
            near = [s for s in stages if walk_minutes(s, p) <= NEAR_STAGE_MINUTES]
            self.demand[p.id] = [self._demand(p, t, near) for t in range(DAY_MINUTES)]
            self.cap_rate[p.id] = p.params["headroom"] * max(self.demand[p.id])
            self.state[p.id] = dict(queue=0, inside=0, carry=0.0)

    def _demand(self, p: Poi, t: int, near: list[Poi]) -> float:
        if p.type == "gate":
            return _gate_arrivals(t) * GATE_SHARE[p.id]
        bump = 0.0
        for stage in near:       # people head for a drink or the toilets when a set ends
            for s in self.slots.get(stage.id, []):
                if 0 <= t - s["end"] <= 25:
                    bump += sin(pi * (t - s["end"]) / 25) * s["pull"]
        return p.params["per_capita"] * attendance(t) * p.popularity * _time_of_day(p.kind, t) * (1 + 0.4 * bump)

    def _active(self, poi_id: str, t: int) -> list[Scenario]:
        return [s for s in self.scenarios if s.poi_id == poi_id and s.start <= t < s.end]

    def step(self, t: int) -> dict[str, Obs]:
        return {p.id: (self._step_stage(p, t) if p.type == "stage" else self._step_flow(p, t)) for p in self.pois}

    def _step_flow(self, p: Poi, t: int) -> Obs:
        st, rng = self.state[p.id], self.rng
        lam, cap = self.demand[p.id][t], self.cap_rate[p.id]
        leave_p, exodus = 1 / p.params["dwell"], False
        for sc in self._active(p.id, t):
            if sc.kind == "surge":
                lam *= sc.params.get("factor", 2.5)
            elif sc.kind == "exodus":
                lam = 0.0
                exodus = t - sc.start < sc.params.get("leave_minutes", 3)
            else:                # clog, slow_service, outage: fewer people get through
                cap = min(cap, sc.factor_at(t - sc.start) * self.demand[p.id][t])

        arrivals = rng.poisson(lam)
        patience = p.params["patience"]
        join = arrivals
        if patience and st["queue"] > patience:      # a long queue puts people off
            join = rng.binomial(arrivals, patience / st["queue"])
        queue = st["queue"] + join

        st["carry"] += cap
        can_serve = int(st["carry"])
        st["carry"] -= can_serve
        admit = min(queue, can_serve)
        queue -= admit
        inside = st["inside"] + admit

        out = rng.binomial(inside, 0.7 if exodus else leave_p)
        inside -= out
        if exodus:               # the people waiting walk away too
            out += queue
            queue = 0
        st["queue"], st["inside"] = queue, inside
        return Obs(count=queue + inside, inflow=join, outflow=out, queue=queue, dropped=arrivals - join)

    def _step_stage(self, p: Poi, t: int) -> Obs:
        st, rng = self.state[p.id], self.rng
        count = st["count"]
        slot = next((s for s in self.slots.get(p.id, []) if s["start"] <= t < s["end"]), None)
        base = p.params["draw"] * attendance(t)
        target = min(base * (slot["pull"] if slot else 0.2), 0.85 * p.capacity)
        pace, churn = 1 / 12, 0.01
        lam_in = lam_out = None
        for sc in self._active(p.id, t):
            if sc.kind == "surge":
                target = base * (slot["pull"] if slot else 0.5) * sc.params.get("factor", 1.4)
                pace = 1 / 6
            elif sc.kind == "show_stopped":
                lam_in, lam_out = 0.3 * churn * count, (churn + sc.params.get("leave_rate", 0.03)) * count
            elif sc.kind == "exodus":
                leaving = t - sc.start < sc.params.get("leave_minutes", 3)
                lam_in, lam_out = 0.0, (0.3 if leaving else 0.05) * count
        if lam_in is None:
            gap = target - count
            lam_in = churn * count + max(0.0, pace * gap)
            lam_out = churn * count + max(0.0, -pace * gap)
        inflow = rng.poisson(lam_in)
        outflow = min(count, rng.poisson(lam_out))
        st["count"] = count + inflow - outflow
        return Obs(count=st["count"], inflow=inflow, outflow=outflow)
