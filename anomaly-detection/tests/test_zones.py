"""Checks for zones and cameras. From the anomaly-detection folder:   python -m unittest discover -s tests -v"""
import json
import tempfile
import unittest
from pathlib import Path

from live import config as C
from live.engine import Engine
from live.zones import Camera, ClipFeed, LiveStore, Zone, ZoneBoard


def festival(store=None) -> ZoneBoard:
    """The layout from the brief: one festival entrance, a main stage and toilets off the main area."""
    zones = [Zone("main-area", "Main area"), Zone("main-stage", "Main stage"), Zone("toilets", "Toilets", poi_id="toilet-1")]
    cameras = [Camera("entrance", "Festival entrance", None, "main-area", both_ways=False),
               Camera("stage-in", "Stage entrance", "main-area", "main-stage"),
               Camera("stage-out", "Stage exit", "main-stage", "main-area"),
               Camera("toilets-in", "Toilets entrance", "main-area", "toilets"),
               Camera("toilets-out", "Toilets exit", "toilets", "main-area")]
    return ZoneBoard(zones, cameras, store)


def counts(board: ZoneBoard) -> dict:
    return {z["zone_id"]: z["count"] for z in board.snapshot()["zones"]}


def clip_file(folder, rows) -> Path:
    path = Path(folder) / "clip.json"
    path.write_text(json.dumps(dict(timeline=[dict(seconds=s, entered=e, left=o) for s, e, o in rows])))
    return path


class MovingBetweenZones(unittest.TestCase):
    def test_people_move_from_zone_to_zone_as_they_cross_cameras(self):
        board = festival()
        board.store.add("entrance", 0, 100, 0)
        board.step(0)
        self.assertEqual(counts(board), {"main-area": 100, "main-stage": 0, "toilets": 0})
        board.store.add("stage-in", 1, 30, 0)          # entering the stage: stage up, main area down
        board.store.add("toilets-in", 1, 5, 0)
        board.step(1)
        self.assertEqual(counts(board), {"main-area": 65, "main-stage": 30, "toilets": 5})
        board.store.add("stage-out", 2, 10, 0)         # leaving the stage: the reverse
        board.store.add("toilets-out", 2, 4, 0)
        board.step(2)
        self.assertEqual(counts(board), {"main-area": 79, "main-stage": 20, "toilets": 1})
        self.assertEqual(board.snapshot()["people"], 100)       # nobody appeared or vanished inside the fence

    def test_the_festival_entrance_ignores_people_walking_out(self):
        board = festival()
        board.store.add("entrance", 0, 50, 20)
        board.step(0)
        self.assertEqual(counts(board)["main-area"], 50)

    def test_someone_walking_back_through_an_entrance_is_moved_back(self):
        board = festival()
        board.store.add("entrance", 0, 50, 0)
        board.store.add("stage-in", 0, 10, 3)
        board.step(0)
        self.assertEqual(counts(board), {"main-area": 43, "main-stage": 7, "toilets": 0})

    def test_flow_rates_are_kept_per_zone_and_per_camera(self):
        board = festival()
        for minute in range(5):
            board.store.add("entrance", minute, 40, 0)
            board.store.add("stage-in", minute, 12, 0)
            board.step(minute)
        area = board.zone_row("main-area", 4)
        self.assertEqual((area["inflow"], area["outflow"], area["inflow_per_min"], area["outflow_per_min"]), (40, 12, 40.0, 12.0))
        camera = board.camera_row("stage-in", 4)
        self.assertEqual((camera["entered"], camera["entered_per_min"], camera["entered_total"]), (12, 12.0, 60))
        self.assertEqual([r["count"] for r in board.zone_series("main-stage")], [12, 24, 36, 48, 60])

    def test_a_zone_never_goes_below_empty_and_a_head_count_overrules_the_sum(self):
        board = festival()
        board.store.add("stage-out", 0, 8, 0)           # a counting error: more out than were in
        board.step(0)
        self.assertEqual(counts(board)["main-stage"], 0)
        board.store.set_count("main-stage", 1, 500)
        board.store.add("stage-in", 2, 10, 0)
        board.step(1)
        board.step(2)
        self.assertEqual(counts(board)["main-stage"], 510)

    def test_fractions_of_people_add_up_to_whole_people(self):
        board = festival()
        for minute in range(10):
            board.store.add("entrance", minute, 0.3, 0)
            board.step(minute)
        self.assertEqual(sum(r["inflow"] for r in board.zone_series("main-area")), 3)
        self.assertEqual(counts(board)["main-area"], 3)

    def test_a_camera_must_name_known_zones(self):
        with self.assertRaises(ValueError):
            ZoneBoard([Zone("a", "A")], [Camera("c", "C", "a", "nowhere")])


class Clips(unittest.TestCase):
    def test_a_clip_is_replayed_in_a_loop_between_two_festival_times(self):
        with tempfile.TemporaryDirectory() as folder:
            # 120 s of video: 30 people in the first minute, 90 in the second
            feed = ClipFeed(clip_file(folder, [(60, 30, 0), (120, 120, 2)]), start=10, end=15)
            self.assertEqual(feed.crossings(9), (0.0, 0.0))
            self.assertEqual([round(feed.crossings(m)[0]) for m in range(10, 15)], [30, 90, 30, 90, 30])
            self.assertEqual(feed.crossings(15), (0.0, 0.0))
            self.assertAlmostEqual(feed.crossings(11)[1], 2.0)

    def test_a_clip_can_be_cut_to_its_steady_part(self):
        with tempfile.TemporaryDirectory() as folder:
            feed = ClipFeed(clip_file(folder, [(60, 0, 0), (120, 50, 0), (180, 100, 0)]), clip_from=60)
            self.assertEqual([round(feed.crossings(m)[0]) for m in range(4)], [50, 50, 50, 50])


    def test_a_clip_can_be_slowed_down_and_paused_between_two_plays(self):
        with tempfile.TemporaryDirectory() as folder:
            # 60 s of video with 60 people, at half speed (120 s) and then 60 s of nothing
            feed = ClipFeed(clip_file(folder, [(60, 60, 0)]), speed=0.5, pause=60)
            self.assertEqual([round(feed.crossings(m)[0]) for m in range(6)], [30, 30, 0, 30, 30, 0])
            self.assertEqual(feed.clip_time(30), 15.0)           # half a minute in: second 15 of the clip
            self.assertIsNone(feed.clip_time(150))                # between two plays
            self.assertEqual(feed.clip_time(180 + 20), 10.0)      # the second play
            self.assertAlmostEqual(feed.between(0, 30)[0], 15.0)

    def test_the_numbers_move_second_by_second_with_the_clip(self):
        with tempfile.TemporaryDirectory() as folder:
            feed = ClipFeed(clip_file(folder, [(60, 60, 0), (120, 120, 0)]), video="clip.mp4")
            board = ZoneBoard([Zone("promenada", "Promenada")], [Camera("gate", "Gate", None, "promenada", clip=feed)])
            board.step(0)
            board.step(1)                                         # the engine has closed minute 1 already
            self.assertEqual(board.snapshot()["zones"][0]["count"], 120)
            live = board.live(1.25)                               # a quarter of a minute into minute 1
            self.assertEqual(live["zones"][0]["count"], 75)
            self.assertEqual(live["cameras"][0]["entered_total"], 75)
            self.assertEqual(live["cameras"][0]["clip"]["time"], 75.0)
            self.assertTrue(live["cameras"][0]["clip"]["playing"])
            self.assertEqual(board.live(2.0)["zones"][0]["count"], 120)


class StartingNumbers(unittest.TestCase):
    def test_a_zone_starts_from_its_number_and_changes_only_by_crossings(self):
        board = ZoneBoard([Zone("promenada", "Promenada", start=1000, rest=True), Zone("stage", "Stage", place="stage-A", start=400)],
                          [Camera("door", "Door", "promenada", "stage")], start_minute=5)
        board.store.add("door", 6, 30, 10)
        for minute in range(8):
            board.step(minute)
        counts = lambda t: [board.zone_row(z, t)["count"] for z in ("promenada", "stage")]
        self.assertEqual(counts(5), [1000, 400])            # nobody crossed yet
        self.assertEqual(counts(7), [980, 420])
        self.assertEqual(board.snapshot()["people"], 1400)   # nobody was invented or lost

    def test_the_shipped_day_starts_with_the_days_share_of_its_attendance(self):
        board = Engine().zones
        on_site = sum(z.start for z in board.zones)
        self.assertEqual(board.start_minute, C.minute_of("22:45"))
        self.assertTrue(100_000 < on_site < 155_000, on_site)
        stage = board.zone_by_id["main-stage"]
        self.assertEqual(stage.place, "stage-A")
        self.assertTrue(0.1 * on_site < stage.start < 0.4 * on_site, stage.start)
        # clips do not play before the cameras start counting
        self.assertEqual([c.clip.crossings(board.start_minute - 1) for c in board.cameras if c.clip], [(0.0, 0.0)] * 5)

    def test_people_says_where_everybody_is(self):
        engine = Engine()
        engine.advance_to(engine.zones.start_minute + 3)
        simulated = {poi_id: rows[-1][0].count for poi_id, rows in engine.history.items()}
        people = engine.zones.people(engine.minute + 0.5, simulated)
        zones = {z["zone_id"]: z for z in people["zones"]}
        self.assertEqual(zones["main-stage"]["place"], "stage-A")
        self.assertTrue(zones["promenada"]["rest"])
        places = {p["poi_id"]: p["people"] for p in people["places"]}
        self.assertNotIn("stage-A", places)      # counted by cameras, so not spread by the simulator
        self.assertNotIn("toilet-1", places)
        self.assertGreater(places["stage-B"], 5_000)
        self.assertLess(sum(places.values()), zones["promenada"]["count"])
        doors = {c["camera_id"]: c for c in people["cameras"]}
        self.assertEqual(doors["cam-stage-in"]["at"], (625, 342.5))

    def test_no_zone_has_the_same_recording_going_in_and_coming_out(self):
        board = Engine().zones
        recording = lambda c: c.clip.video.rsplit("-", 1)[1]       # corridor-a and turnstiles-a are one recording
        for zone in ("main-stage", "toilets"):
            feeds = [recording(c) for c in board.cameras if c.clip and zone in (c.from_zone, c.to_zone)]
            self.assertEqual(len(feeds), len(set(feeds)), zone)
        self.assertEqual(len({c.clip.video for c in board.cameras if c.clip}), 5)


class Audiences(unittest.TestCase):
    def test_a_sets_audience_is_the_most_people_counted_there_during_it(self):
        stage = Zone("stage", "Stage", place="stage-A", start=100,
                     sets=[dict(artist="First", artist_id="a-1", start=2, end=5), dict(artist="Later", artist_id="a-2", start=8, end=10)])
        board = ZoneBoard([Zone("promenada", "Promenada", start=1000, rest=True), stage], [Camera("door", "Door", "promenada", "stage")])
        for minute, (entered, left) in enumerate([(10, 0), (10, 0), (20, 0), (0, 5), (0, 5), (50, 0)]):
            board.store.add("door", minute, entered, left)
        for minute in range(6):
            board.step(minute)
        first, later = board.audiences()
        self.assertEqual((first["people"], first["others"], first["at_start"], first["at_end"]), (140, 139, 140, 130))
        self.assertEqual(first["average"], 135)
        self.assertTrue(first["complete"])
        self.assertEqual((later["people"], later["complete"]), (None, False))      # not on yet
        self.assertEqual(board.zone_row("stage", 3)["on_now"], "First")
        self.assertIsNone(board.zone_row("stage", 5)["on_now"])

    def test_the_shipped_main_stage_has_the_three_sets_one_after_another(self):
        sets = ZoneBoard.day_audiences()
        self.assertEqual([s["artist"] for s in sets], ["NUSHA", "A$AP Rocky", "Playboi Carti"])
        self.assertEqual({s["place"] for s in sets}, {"stage-A"})
        for before, after in zip(sets, sets[1:]):
            self.assertLessEqual(C.minute_of(before["end"]), C.minute_of(after["start"]))
        for s in sets:
            self.assertGreaterEqual(C.minute_of(s["start"]), C.minute_of("22:45"))   # counted by the cameras, not before them
            self.assertTrue(20_000 < s["people"] < 40_000, s)


class Gates(unittest.TestCase):
    def test_a_camera_at_a_gate_feeds_that_gate_on_the_map(self):
        board = ZoneBoard([Zone("promenada", "Promenada")],
                          [Camera("gate", "South-east gate", None, "promenada", both_ways=False, poi_id="gate-SE")])
        for minute in range(10):
            board.store.add("gate", minute, 45, 3)
        engine = Engine(zones=board)
        engine.advance_to(9)
        gate = next(r for r in engine.snapshot()["pois"] if r["poi_id"] == "gate-SE")
        self.assertEqual((gate["inflow"], gate["outflow"], gate["source"]), (45, 45, "camera"))
        self.assertEqual(engine.zones.snapshot()["zones"][0]["count"], 450)


class PostedCrossings(unittest.TestCase):
    def test_posted_crossings_survive_a_restart(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "crossings.sqlite"
            store = LiveStore(path)
            store.add("entrance", 3, 12.5, 0)
            store.add("entrance", 3, 2.5, 1)
            store.set_count("toilets", 4, 9)
            again = LiveStore(path)
            self.assertEqual(again.get("entrance", 3), (15.0, 1.0))
            self.assertEqual(again.count_at("toilets", 4), 9)
            again.clear("entrance")
            self.assertEqual(LiveStore(path).get("entrance", 3), (0.0, 0.0))
            self.assertEqual(LiveStore(path).count_at("toilets", 4), 9)


class InTheEngine(unittest.TestCase):
    def test_a_place_tied_to_a_zone_shows_the_camera_counts(self):
        board = festival()
        for minute in range(30):
            board.store.add("entrance", minute, 60, 0)
            board.store.add("toilets-in", minute, 20, 0)
            if minute:
                board.store.add("toilets-out", minute, 20, 0)
        engine = Engine(zones=board)
        engine.advance_to(29)
        rows = {r["poi_id"]: r for r in engine.snapshot()["pois"]}
        toilet = rows["toilet-1"]
        self.assertEqual((toilet["count"], toilet["inflow"], toilet["outflow"], toilet["source"]), (20, 20, 20, "camera"))
        self.assertEqual(rows["toilet-2"]["source"], "simulated")
        self.assertEqual(engine.crowd_points("toilet-1", step=5)[0]["inflow"], 100)

    def test_going_back_in_time_replays_the_same_zone_counts(self):
        board = festival()
        for minute in range(60):
            board.store.add("entrance", minute, 25.4, 0)
            board.store.add("stage-in", minute, 7.7, 0.2)
        engine = Engine(zones=board)
        engine.advance_to(59)
        first = engine.zones.snapshot()
        engine.advance_to(20)
        engine.advance_to(59)
        self.assertEqual(engine.zones.snapshot(), first)

    def test_a_zone_tied_to_an_unknown_place_fails_at_start_up(self):
        with self.assertRaises(ValueError):
            Engine(zones=ZoneBoard([Zone("z", "Z", poi_id="toilet-99")], []))

    def test_the_shipped_cameras_file_loads_and_stays_quiet_on_a_normal_day(self):
        engine = Engine()
        engine.advance_to(C.DAY_MINUTES - 1)
        self.assertGreaterEqual(len(engine.zones.cameras), 5)
        self.assertEqual([a for a in engine.alerts("all") if a["poi_id"] in engine.zones.poi_ids], [])
        self.assertIn("gate-SE", engine.zones.poi_ids)
        late = engine.zones.zone_row("promenada", C.minute_of("23:00"))
        self.assertGreater(late["count"], 20_000)


if __name__ == "__main__":
    unittest.main()
