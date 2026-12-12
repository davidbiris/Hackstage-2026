"""Anomaly detector: compares each POI's live rates with its own learned baseline.

Throughput POIs (toilets, bars, food, experiences, gates) are judged on people in and
people out per minute. Stages are judged on the share of the crowd leaving per minute
and on occupancy. Nothing here reads a forecast.
"""
from collections import deque
from dataclasses import dataclass, field

from . import config as C
from .baseline import Baseline, Stat
from .playbook import describe
from .pois import Poi, walk_minutes
from .sim import Obs

KINDS = {"flow": ("exodus", "flow_drop", "rush"), "stage": ("evacuation", "crowd_leaving", "overcrowding")}


@dataclass
class Track:
    levels: deque = field(default_factory=lambda: deque(maxlen=C.CLOSE_AFTER))
    alert: dict | None = None


class Tracker:
    def __init__(self, poi: Poi):
        self.poi = poi
        self.family = "stage" if poi.type == "stage" else "flow"
        self.tracks = {k: Track() for k in KINDS[self.family]}
        if self.family == "stage":
            self.base = {"leave_rate": Baseline(trend=False, counts=False)}
        else:
            self.base = {"inflow": Baseline(), "outflow": Baseline()}
        self.counts: deque = deque(maxlen=3)   # the crowd over the last minutes
        self.onset_count = 0                   # stage crowd when an evacuation began
        self.leaving = None                    # (minute, leave rate as a multiple of this stage's normal), during a set
        self.last_alert_end = -10_000
        self.recovering = False                # a queue left by an incident is still flushing
        self.unconfirmed = 0                   # minutes in a row that looked odd without an alert
        self.queue_minutes = 0                 # minutes in a row with people waiting
        self.opened = False                    # the first visitor of the day has come

    @property
    def level(self) -> int:
        return max((t.alert["level"] for t in self.tracks.values() if t.alert), default=0)

    def active(self, kind: str) -> bool:
        return self.tracks[kind].alert is not None


def _info(signal: str, s: Stat, scale: float = 1.0) -> dict:
    return dict(signal=signal, observed=round(s.cur * scale, 2), baseline=round(s.mu * scale, 2),
                deviation_pct=round(s.p * 100, 1))


class Detector:
    def __init__(self, pois: list[Poi], slots: list[dict]):
        self.trackers = {p.id: Tracker(p) for p in pois}
        self.slots = {}
        for s in slots:
            self.slots.setdefault(s["stage_id"], []).append(s)
        self.alerts: list[dict] = []
        # the night closes when its last set ends; from a little before that, people leaving is expected
        self.closing = max((s["end"] for s in slots), default=C.DAY_MINUTES) - C.CLOSING_MINUTES

    # ------------------------------------------------------------------ per minute

    def update(self, t: int, obs: dict[str, Obs]) -> dict[str, dict]:
        views = {}
        for pid, o in obs.items():
            tr = self.trackers[pid]
            cands, view, pushed = self._stage(tr, t, o) if tr.family == "stage" else self._flow(tr, t, o)
            opened = False
            for kind in KINDS[tr.family]:
                level, immediate, info = cands.get(kind, (0, False, {}))
                opened |= self._lifecycle(tr, kind, t, level, immediate, info)

            # Anything that looks abnormal stays out of the baseline, so an incident cannot
            # teach the POI that it is normal. Odd minutes that never become an alert are
            # only kept out for a while, or a baseline that fell behind could never catch up.
            tr.unconfirmed = tr.unconfirmed + 1 if cands and not tr.level else 0
            hold = tr.level or tr.recovering or 0 < tr.unconfirmed <= C.MAX_UNCONFIRMED
            for b in tr.base.values():
                if opened:
                    b.reject_last(C.FREEZE_BACK)
                elif pushed and hold:
                    b.reject_last(1)
            tr.counts.append(o.count)
            view["level"] = tr.level
            views[pid] = view
        return views

    # ------------------------------------------------------- toilets, bars, food, gates

    def _flow(self, tr: Tracker, t: int, o: Obs):
        inflow, outflow = tr.base["inflow"], tr.base["outflow"]
        # A place is not learned from, or judged, before its first visitor of the day: the empty
        # hours before the gates open would teach it that nobody coming is normal.
        tr.opened = tr.opened or bool(o.inflow or o.count)
        if not tr.opened:
            return {}, dict(expected_in=None, expected_out=None, sigma_out=None), False
        inflow.push(o.inflow)
        outflow.push(o.outflow)
        i_f, i_s = inflow.stat(C.FAST), inflow.stat(C.SLOW)
        o_f, o_s = outflow.stat(C.FAST), outflow.stat(C.SLOW)
        cands = {}
        if o_s is None or i_s is None:          # still warming up
            return cands, dict(expected_in=None, expected_out=None, sigma_out=None), True
        view = dict(expected_in=round(i_s.mu, 2), expected_out=round(o_s.mu, 2), sigma_out=round(o_s.sigma, 2))
        poi = tr.poi
        backlog = o.queue >= C.BACKLOG_MINUTES * max(o_s.mu, 5.0)      # people are waiting
        tr.queue_minutes = tr.queue_minutes + 1 if backlog else 0
        # right after an alert the rates are still settling, so nothing new opens
        settled = t - tr.last_alert_end > C.SETTLE_AFTER

        # Exodus: the place empties within two minutes and nobody goes back in.
        if tr.active("exodus"):
            if i_f.p <= -0.6:                    # still nobody going in
                cands["exodus"] = (3, False, {})
            return cands, view, True
        before = tr.counts[-2] if len(tr.counts) >= 2 else 0       # the crowd two minutes ago
        if (settled and not tr.level and poi.type != "gate" and i_s.mu >= C.MIN_RATE
                and before >= C.EXODUS_MIN_CROWD and o.count <= C.EXODUS_REMAINING * before
                and sum(inflow.vals[-2:]) <= C.EXODUS_INFLOW * 2 * i_s.mu):
            cands["exodus"] = (3, True, dict(signal="count", observed=o.count, baseline=before))
            return cands, view, True

        # Flow drop: fewer people get through than normal.
        if o_s.mu >= C.MIN_RATE and (settled or tr.active("flow_drop")):
            level, used_o, used_i = 0, o_s, i_s
            busy = o_s.mu >= C.BUSY_RATE
            warn = C.DROP_WARNING_QUEUE if backlog else C.DROP_WARNING
            note = C.DROP_INFO_QUEUE if backlog else C.DROP_INFO
            if busy and o_f.p <= C.DROP_CRITICAL_FAST[0] and o_f.z <= C.DROP_CRITICAL_FAST[1]:
                level, used_o, used_i = 3, o_f, i_f
            elif o_s.p <= warn[0] and o_s.z <= warn[1]:
                level = 3 if o_s.p <= C.DROP_CRITICAL else 2
            elif o_s.p <= note[0] and o_s.z <= note[1]:
                level = 1
            elif tr.queue_minutes >= C.QUEUE_MINUTES and o_s.p <= 0:
                level = 1                        # the queue will not clear and no more people get through
            # A drop is a fault when people are waiting. Without a queue it is only a fault
            # at a busy POI whose arrivals did not fall with it: otherwise it is a quiet
            # moment. Once an alert is open this no longer excuses it, because a long
            # queue turns arrivals away and inflow falls during a real fault too.
            fault = backlog or (busy and used_i.p > 0.6 * used_o.p)
            if level and (fault or tr.active("flow_drop")):
                cands["flow_drop"] = (level, False, dict(_info("outflow", used_o), queue=o.queue))

        # Rush: far more people arrive than normal. A gate alerts before the queue forms;
        # the others only once people are waiting.
        gate = poi.type == "gate"
        low, high = C.RUSH_GATE if gate else C.RUSH
        if (i_s.mu >= (C.BUSY_RATE * 2 if gate else C.MIN_RATE) and i_s.z >= C.RUSH_Z and i_s.p >= low
                and (settled or tr.active("rush"))):
            if gate:
                cands["rush"] = (3 if i_s.p >= high else 2, False, _info("inflow", i_s))
            elif backlog:
                cands["rush"] = (2 if i_s.p >= high else 1, False, _info("inflow", i_s))
        if "rush" not in cands and tr.active("rush") and backlog:
            cands["rush"] = (1, False, {})       # arrivals are back to normal, the queue is not

        tr.recovering = backlog and (tr.recovering or bool(cands) or tr.level > 0)
        return cands, view, True

    # --------------------------------------------------------------------------- stages

    def _winding_down(self, tr: Tracker, t: int) -> float:
        """How many times faster than normal the audiences of the other stages are leaving: 1 or
        more. Late in the night people go home from all stages at once, which says nothing about
        one stage. The slowest of the others is used, so a real problem at one of them does not
        hide a problem here. A stage's pace stands for a while after its set, so the comparison
        holds through a changeover."""
        others = [o.leaving[1] for o in self.trackers.values()
                  if o is not tr and o.family == "stage" and o.leaving and t - o.leaving[0] <= C.PACE_HOLDS]
        return max(1.0, min(others)) if others else 1.0

    def _stage(self, tr: Tracker, t: int, o: Obs):
        poi, cands = tr.poi, {}
        slots = self.slots.get(poi.id, [])
        playing = any(s["start"] <= t < s["end"] for s in slots)
        # the first minutes of a set, the changeover after it and the end of the night are expected movement
        steady = t < self.closing and any(s["start"] + 10 <= t < s["end"] - 3 for s in slots)
        crowd = tr.counts[-1] if tr.counts else 0
        leave = o.outflow / crowd if crowd > 0 else 0.0
        view = dict(leave_rate=round(leave * 100, 2), expected_leave_rate=None)

        occupancy = o.count / poi.capacity
        if occupancy >= C.OCCUPANCY_WARNING:
            cands["overcrowding"] = (3 if occupancy >= C.OCCUPANCY_CRITICAL else 2, False,
                                     dict(signal="occupancy", observed=round(occupancy * 100, 1), count=o.count))

        # Evacuation: a large share of the crowd leaves every minute, set or no set.
        if crowd >= C.STAGE_MIN_CROWD and leave >= C.EVAC_LEAVE_RATE:
            tr.onset_count = tr.onset_count or crowd
            cands["evacuation"] = (3, False, dict(signal="leave_rate", observed=round(leave * 100, 1)))
        elif tr.active("evacuation") and playing and o.count < 0.5 * tr.onset_count:
            cands["evacuation"] = (3, False, {})    # the crowd has not come back
        elif not tr.active("evacuation"):
            tr.onset_count = 0

        # Crowd leaving: during a set, people walk off faster than this stage's normal.
        # The surplus walking off after overcrowding is expected and does not count.
        pushed = False
        surplus = tr.active("overcrowding") or (not tr.active("crowd_leaving") and t - tr.last_alert_end <= C.SETTLE_AFTER)
        if steady and not surplus and crowd >= C.STAGE_MIN_CROWD:
            base = tr.base["leave_rate"]
            base.push(leave)
            pushed = True
            s = base.stat(C.FAST)
            if s is not None:
                view["expected_leave_rate"] = round(s.mu * 100, 2)
                # only what this stage loses beyond the pace of the other stages counts against it
                above = (1 + s.p) / self._winding_down(tr, t) - 1
                tr.leaving = (t, 1 + s.p)
                if "evacuation" not in cands:
                    if above >= C.LEAVING_WARNING[0] and s.z >= C.LEAVING_WARNING[1]:
                        cands["crowd_leaving"] = (2, False, _info("leave_rate", s, 100))
                    elif above >= C.LEAVING_INFO[0] and s.z >= C.LEAVING_INFO[1]:
                        cands["crowd_leaving"] = (1, False, _info("leave_rate", s, 100))
        elif tr.active("crowd_leaving") and "evacuation" not in cands and playing and not surplus:
            cands["crowd_leaving"] = (tr.tracks["crowd_leaving"].alert["level"], False, {})
        return cands, view, pushed

    # ------------------------------------------------------------------ alert lifecycle

    def _lifecycle(self, tr: Tracker, kind: str, t: int, level: int, immediate: bool, info: dict) -> bool:
        """Opens, escalates, downgrades and resolves one alert type on one POI. True when it opens."""
        track = tr.tracks[kind]
        track.levels.append(level)
        recent = list(track.levels)
        a = track.alert
        if a is None:
            new = 3 if level == 3 and immediate else 0
            for lv in (3, 2, 1):                 # a level must hold for a few minutes to open
                n = C.OPEN_AFTER[lv]
                if not new and len(recent) >= n and min(recent[-n:]) >= lv:
                    new = lv
            if not new:
                return False
            a = dict(id=f"al-{len(self.alerts) + 1:04d}", ts=C.ts_of(t), poi_id=tr.poi.id, type=kind,
                     level=new, severity=C.SEVERITY[new], status="active", minute=t, peak_severity=C.SEVERITY[new],
                     updated_ts=C.ts_of(t), ended_ts=None, ended_minute=None, message="", action="", peak_message="", peak_action="",
                     redirect_poi_id=None)
            track.alert = a
            self.alerts.append(a)
            self._refresh(tr, a, info, True)
            return True

        sustained = min(recent[-2:]) if len(recent) >= 2 else 0
        if sustained > a["level"]:
            a["level"] = sustained
        elif len(recent) == C.CLOSE_AFTER and max(recent) < a["level"]:
            a["level"] = max(recent)
        if a["level"] == 0:
            a.update(status="resolved", ended_ts=C.ts_of(t), ended_minute=t, updated_ts=C.ts_of(t))
            track.alert = None
            tr.last_alert_end = t
            if tr.family == "stage":
                # After an incident the audience is not the one the old normal was learned from
                # (and it may be much later in the night), so the stage learns its normal again.
                tr.base["leave_rate"] = Baseline(trend=False, counts=False)
            return False
        a["severity"] = C.SEVERITY[a["level"]]
        if a["level"] > _rank(a["peak_severity"]):
            a["peak_severity"] = a["severity"]
        a["updated_ts"] = C.ts_of(t)
        self._refresh(tr, a, info if level else {}, level >= _rank(a["peak_severity"]))
        return False

    def _refresh(self, tr: Tracker, a: dict, info: dict, at_peak: bool) -> None:
        a.update(info)
        redirect = self._redirect(tr.poi) if a["type"] in ("flow_drop", "rush") and a["level"] >= 2 else None
        a["redirect_poi_id"] = redirect.id if redirect else None
        a["redirect_walk_min"] = round(walk_minutes(tr.poi, redirect), 1) if redirect else None
        a["message"], a["action"] = describe(a["type"], tr.poi, a["level"], a, redirect)
        if at_peak and info:                     # what the alert said at its worst
            a["peak_message"], a["peak_action"] = a["message"], a["action"]

    def _redirect(self, poi: Poi) -> Poi | None:
        """Shortest walk to a POI of the same kind that has no alert of its own."""
        vip = "VIP" in poi.name                  # general guests cannot be sent to a VIP bar
        options = [o.poi for o in self.trackers.values()
                   if o.poi.kind == poi.kind and o.poi.id != poi.id and o.level == 0 and ("VIP" in o.poi.name) == vip]
        return min(options, key=lambda q: walk_minutes(poi, q), default=None)


def _rank(severity: str) -> int:
    return {"info": 1, "warning": 2, "critical": 3}[severity]
