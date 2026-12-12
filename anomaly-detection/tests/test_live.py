"""Checks for the Live ops engine. From the anomaly-detection folder:   python -m unittest discover -s tests -v"""
import unittest

from live import config as C
from live.demo import demo_scenarios
from live.engine import Engine
from live.sim import Scenario

LAST = C.DAY_MINUTES - 1
RANK = {"info": 1, "warning": 2, "critical": 3}


def full_day(scenarios=(), seed=C.SEED) -> Engine:
    engine = Engine(seed=seed, scenarios=list(scenarios))
    engine.advance_to(LAST)
    return engine


class NormalDay(unittest.TestCase):
    def test_a_day_without_incidents_raises_no_alert(self):
        self.assertEqual(full_day().alerts("all"), [])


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


if __name__ == "__main__":
    unittest.main()
