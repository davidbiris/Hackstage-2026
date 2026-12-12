"""Checks for the Live ops engine. From the anomaly-detection folder:   python -m unittest discover -s tests -v"""
import json
import re
import unittest

from live import config as C
from live import day, site
from live.demo import demo_scenarios
from live.detector import Detector
from live.engine import Engine
from live.sim import Obs, Scenario

LAST = C.DAY_MINUTES - 1
RANK = {"info": 1, "warning": 2, "critical": 3}


def full_day(scenarios=(), seed=C.SEED) -> Engine:
    engine = Engine(seed=seed, scenarios=list(scenarios))
    engine.advance_to(LAST)
    return engine


class NormalDay(unittest.TestCase):
    def test_a_day_without_incidents_raises_no_alert(self):
        self.assertEqual(full_day().alerts("all"), [])


class NightWindingDown(unittest.TestCase):
    """Late in the night people go home from every stage at once. That is not one stage's problem."""

    def alerts(self, leave_after, minutes=120, change=80):
        """Two stages with a set on, 5,000 people each, 1% leaving a minute; from minute `change`
        the share leaving becomes `leave_after[stage]`."""
        stages = [e.by_id[i] for e in [Engine(scenarios=[])] for i in ("stage-A", "stage-B")]
        detector = Detector(stages, [dict(stage_id=p.id, start=0, end=600) for p in stages])
        for t in range(minutes):
            obs = {}
            for p in stages:
                share = leave_after[p.id] if t >= change else 0.01
                wobble = 1 + 0.1 * (((t * 7 + len(p.id) * 3 + ord(p.id[-1])) % 5) - 2) / 2
                obs[p.id] = Obs(count=5000, inflow=50, outflow=round(5000 * share * wobble))
            detector.update(t, obs)
        return {(a["poi_id"], a["type"]) for a in detector.alerts}

    def test_every_stage_thinning_out_together_is_not_an_alert(self):
        self.assertEqual(self.alerts({"stage-A": 0.022, "stage-B": 0.022}), set())

    def test_one_stage_losing_its_audience_still_is(self):
        self.assertEqual(self.alerts({"stage-A": 0.01, "stage-B": 0.022}), {("stage-B", "crowd_leaving")})

    def test_a_stage_that_loses_far_more_than_the_others_still_is(self):
        self.assertEqual(self.alerts({"stage-A": 0.02, "stage-B": 0.05}), {("stage-B", "crowd_leaving")})


class IncidentDay(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.scenarios = demo_scenarios()
        cls.engine = full_day(cls.scenarios)
        cls.alerts = cls.engine.alerts("all")

    def hits(self, sc):
        return [a for a in self.alerts if a["poi_id"] == sc.poi_id and sc.start <= a["minute"] <= sc.end]

    def test_every_incident_is_caught_while_it_lasts(self):
        for sc in self.scenarios:
            with self.subTest(incident=f"{sc.kind} at {sc.poi_id}"):
                self.assertTrue(self.hits(sc))

    def test_expected_alert_types_and_severities(self):
        expected = {"gate-NW": ("rush", "critical"), "toilet-3": ("flow_drop", "critical"),
                    "stage-C": ("crowd_leaving", "warning"), "bar-16": ("flow_drop", "critical"),
                    "stage-B": ("overcrowding", "critical"), "toilet-2": ("exodus", "critical"),
                    "stage-A": ("evacuation", "critical")}
        for sc in self.scenarios:
            with self.subTest(poi=sc.poi_id):
                kind, peak = expected[sc.poi_id]
                found = {(a["type"], a["peak_severity"]) for a in self.hits(sc)}
                self.assertIn((kind, peak), found)

    def test_sudden_incidents_are_caught_within_two_minutes(self):
        for sc in self.scenarios:
            if sc.kind == "exodus":
                with self.subTest(poi=sc.poi_id):
                    self.assertLessEqual(min(a["minute"] for a in self.hits(sc)) - sc.start, 2)

    def test_no_alert_on_a_poi_without_an_incident(self):
        touched = {sc.poi_id for sc in self.scenarios}
        self.assertEqual([a for a in self.alerts if a["poi_id"] not in touched], [])

    def test_alerts_carry_the_contract_fields(self):
        for a in self.alerts:
            for key in ("id", "ts", "poi_id", "type", "severity", "message", "action", "redirect_poi_id"):
                self.assertIn(key, a)
            self.assertIn(a["severity"], RANK)

    def test_all_alerts_resolve_after_the_incidents_end(self):
        self.assertEqual(self.engine.alerts("active"), [])


class ToiletExample(unittest.TestCase):
    """A toilet block that normally lets about 20 people a minute out, and then clogs."""

    def run_clog(self, factor):
        start = C.minute_of("20:00")
        engine = full_day([Scenario("sc-1", "clog", "toilet-3", start, start + 45, dict(factor=factor))])
        return [a for a in engine.alerts("all") if a["poi_id"] == "toilet-3"]

    def test_a_small_drop_is_a_small_alert(self):
        alerts = self.run_clog(0.75)                 # 20 a minute becomes 15
        self.assertTrue(alerts)
        self.assertLess(max(RANK[a["peak_severity"]] for a in alerts), RANK["critical"])

    def test_a_collapse_is_critical(self):
        alerts = self.run_clog(0.25)                 # 20 a minute becomes 5
        self.assertEqual(max(RANK[a["peak_severity"]] for a in alerts), RANK["critical"])


class EngineBehaviour(unittest.TestCase):
    def test_going_back_in_time_replays_the_same_day(self):
        engine = Engine(scenarios=demo_scenarios())
        engine.advance_to(400)
        first = engine.snapshot()
        engine.advance_to(450)
        engine.advance_to(400)
        self.assertEqual(engine.snapshot(), first)

    def test_an_injected_incident_raises_an_alert(self):
        engine = Engine()
        engine.advance_to(C.minute_of("21:00"))
        engine.add_scenario("outage", "bar-08", duration=20)
        engine.advance_to(C.minute_of("21:15"))
        self.assertTrue([a for a in engine.alerts("active") if a["poi_id"] == "bar-08"])

    def test_a_scenario_must_fit_the_poi_type(self):
        engine = Engine()
        with self.assertRaises(ValueError):
            engine.add_scenario("clog", "stage-A")

    def test_crowd_points_follow_the_contract(self):
        engine = Engine()
        engine.advance_to(59)
        points = engine.crowd_points("toilet-1")
        self.assertEqual(len(points), 12)            # one per 5 minutes
        self.assertEqual(set(points[0]), {"poi_id", "ts", "count", "inflow", "outflow", "kind", "lineup_version"})
        self.assertEqual(points[0]["kind"], "observed")
        self.assertEqual(points[0]["lineup_version"], day.LINEUP_VERSION)


class SharedDay(unittest.TestCase):
    """Live ops runs the day of David's lineup and forecast, on the festival clock the team shares."""

    HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

    def test_the_day_and_the_sets_are_the_lineups(self):
        lineup = json.loads(site.LINEUP_FILE.read_text(encoding="utf-8"))
        self.assertEqual(C.FESTIVAL_DATE, lineup["date"])
        slots = {s["id"]: s for s in day.slots()}
        self.assertEqual(set(slots), {s["id"] for s in lineup["slots"]})
        for s in lineup["slots"]:
            self.assertEqual((C.ts_of(slots[s["id"]]["start"]), C.ts_of(slots[s["id"]]["end"])), (s["start"], s["end"]))
            self.assertLess(slots[s["id"]]["start"], slots[s["id"]]["end"])      # also for a set that crosses midnight

    def test_festival_time_is_hh_mm_and_counts_on_after_midnight(self):
        self.assertEqual(C.ts_of(0), "15:00")
        self.assertEqual(C.ts_of(C.minute_of("00:20")), "00:20")
        self.assertGreater(C.minute_of("00:20"), C.minute_of("23:40"))
        self.assertEqual(C.minute_of("2026-07-19T00:20"), C.minute_of("00:20"))     # ISO is still accepted

    def test_everything_served_carries_festival_time_and_the_night(self):
        engine = Engine(scenarios=demo_scenarios())
        engine.advance_to(C.minute_of("00:30"))
        snap = engine.snapshot()
        self.assertEqual((snap["night"], snap["ts"]), (C.NIGHT, "00:30"))
        times = [r["ts"] for r in snap["pois"]] + [p["ts"] for p in engine.crowd_points("stage-A")]
        for a in engine.alerts("all"):
            times += [a["ts"], a["updated_ts"]] + ([a["ended_ts"]] if a["ended_ts"] else [])
        for ts in times:
            self.assertRegex(ts, self.HHMM)

    def test_an_active_alert_carries_the_queue_wait_in_minutes(self):
        engine = Engine(scenarios=demo_scenarios())
        engine.advance_to(C.minute_of("21:35"))          # the food ring bar has been slow for 25 minutes
        alert = next(a for a in engine.alerts("active") if a["poi_id"] == "bar-16")
        row = next(r for r in engine.snapshot()["pois"] if r["poi_id"] == "bar-16")
        self.assertEqual(alert["queue_wait_min"], row["queue_wait_min"])
        self.assertGreater(alert["queue_wait_min"], 3)
        self.assertIsNotNone(alert["redirect_poi_id"])
        self.assertLess(alert["redirect_queue_wait_min"], alert["queue_wait_min"])
        engine.advance_to(C.minute_of("22:30"))          # resolved: the waits are no longer current
        done = next(a for a in engine.alerts("all") if a["poi_id"] == "bar-16")
        self.assertEqual((done["status"], done["queue_wait_min"]), ("resolved", None))


if __name__ == "__main__":
    unittest.main()
