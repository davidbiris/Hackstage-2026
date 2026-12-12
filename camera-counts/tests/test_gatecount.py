"""Checks for the gate counter. From the camera-counts folder:   python -m unittest discover -s tests -v"""
import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np

from gatecount import truth
from gatecount.flow import Band, FlowCounter
from gatecount.run import main
from gatecount.video import Source, count

BAND = Band((100, 240), (540, 240), 60)     # across a 640x480 picture; "in" is up the screen


def walk(counter, start, end, steps):
    """One person walking in a straight line from `start` to `end`, alone in the picture."""
    for here in np.linspace(start, end, steps + 1):
        counter.step([here], moved=np.tile(here, (len(counter.following), 1)))


class Geometry(unittest.TestCase):
    def test_in_is_left_of_the_line_as_seen_on_screen(self):
        np.testing.assert_allclose(BAND.inward, [0, -1])
        np.testing.assert_allclose(Band((0, 0), (0, 10), 5).inward, [1, 0])

    def test_a_band_needs_two_different_ends(self):
        with self.assertRaises(ValueError):
            Band((5, 5), (5, 5), 10)


class OnePerson(unittest.TestCase):
    def test_walking_through_counts_exactly_one_at_any_step_size(self):
        for steps in (7, 40, 500):
            with self.subTest(steps=steps):
                counter = FlowCounter(BAND)
                walk(counter, (300, 400), (300, 80), steps)
                counter.finish()
                self.assertAlmostEqual(counter.entered, 1.0)
                self.assertAlmostEqual(counter.left, 0.0)

    def test_the_other_way_counts_as_out(self):
        counter = FlowCounter(BAND)
        walk(counter, (300, 80), (300, 400), 25)
        counter.finish()
        self.assertAlmostEqual(counter.left, 1.0)
        self.assertAlmostEqual(counter.entered, 0.0)

    def test_stepping_in_and_backing_out_counts_nothing(self):
        counter = FlowCounter(BAND)
        walk(counter, (300, 300), (300, 245), 10)
        walk(counter, (300, 245), (300, 300), 10)
        counter.finish()
        self.assertAlmostEqual(counter.net, 0.0)
        self.assertEqual(counter.entered, 0.0)
        self.assertEqual(counter.left, 0.0)

    def test_walking_past_the_end_of_the_line_counts_nothing(self):
        counter = FlowCounter(BAND)
        walk(counter, (60, 400), (60, 80), 25)
        counter.finish()
        self.assertEqual(counter.entered, 0.0)

    def test_a_diagonal_walk_still_counts_one(self):
        counter = FlowCounter(BAND)
        walk(counter, (150, 400), (450, 80), 30)
        counter.finish()
        self.assertAlmostEqual(counter.entered, 1.0)

    def test_without_image_motion_short_steps_are_still_followed(self):
        counter = FlowCounter(BAND)
        for y in range(400, 80, -6):
            counter.step([(300, y)])
        counter.finish()
        self.assertAlmostEqual(counter.entered, 1.0)

    def test_two_people_passing_each_other_are_both_counted(self):
        counter = FlowCounter(BAND)
        for step in range(41):
            counter.step([(290, 400 - 8 * step), (320, 80 + 8 * step)])
        counter.finish()
        self.assertAlmostEqual(counter.entered, 1.0)
        self.assertAlmostEqual(counter.left, 1.0)


class Crowd(unittest.TestCase):
    def crowd(self, people_in, people_out, seen=1.0, jitter=0.0, seed=1):
        """Walkers in both directions, mixed across the whole gate.

        `seen` is the share of heads the detector finds each step; `jitter` is how far
        off, in pixels, its positions and the image motion are.
        """
        rng = np.random.default_rng(seed)
        steps = 400
        # 14 files of people 30 pixels apart, neighbours often walking opposite ways.
        # People in a file keep their distance: heads cannot overlap.
        files = np.linspace(120, 510, 14)
        heading_in = np.zeros(14, bool)
        heading_in[rng.permutation(14)[:10]] = True
        walkers = []
        for x, going_in in zip(files, heading_in):
            speed = rng.uniform(4, 9) * (-1 if going_in else 1)                # pixels per step
            people = (people_in if going_in else people_out) // (10 if going_in else 4)
            if not people:
                continue
            gaps = rng.uniform(30, 30 + 2 * ((steps - 90) * abs(speed) / people - 30), people) / abs(speed)
            for begin in np.cumsum(gaps):
                walkers.append((x + rng.uniform(-3, 3), 400 if going_in else 80, begin, speed))
        counter = FlowCounter(BAND)
        before = {}                                    # walker -> position at the previous step
        for step in range(steps):
            now = {n: np.array([x, y0 + speed * (step - begin)])
                   for n, (x, y0, begin, speed) in enumerate(walkers) if step >= begin}
            # image motion: each followed head is carried along with the walker it sits on
            moved = counter.following
            if before and len(moved):
                names = list(before)
                where = np.array([before[n] for n in names])
                for i, point in enumerate(moved):
                    n = names[np.linalg.norm(where - point, axis=1).argmin()]
                    moved[i] = point + (now[n] - before[n]) + rng.normal(0, jitter, 2)
            heads = [p + rng.normal(0, jitter, 2) for p in now.values() if rng.random() <= seen]
            counter.step(np.array(heads).reshape(-1, 2), moved)
            before = now
        counter.finish()
        return counter

    def test_mixed_streams_are_counted_separately(self):
        counter = self.crowd(300, 120)
        self.assertAlmostEqual(counter.entered, 300, delta=3)
        self.assertAlmostEqual(counter.left, 120, delta=3)

    def test_noisy_positions_and_motion_do_not_bias_the_count(self):
        counter = self.crowd(300, 120, jitter=2.0)
        self.assertAlmostEqual(counter.entered, 300, delta=6)
        self.assertAlmostEqual(counter.left, 120, delta=4)

    def test_heads_the_detector_misses_now_and_then_are_still_counted(self):
        counter = self.crowd(400, 0, seen=0.8, jitter=1.0)
        self.assertAlmostEqual(counter.entered / 400, 1.0, delta=0.03)

    def test_a_standing_crowd_counts_nothing(self):
        rng = np.random.default_rng(3)
        grid = np.array([(x, y) for x in range(120, 520, 40) for y in (200, 230, 260, 290)], float)
        standing = grid + rng.uniform(-5, 5, grid.shape)       # 40 people packed around the line
        counter = FlowCounter(BAND)
        for _ in range(3000):                                  # five minutes at 10 steps a second
            moved = counter.following + rng.normal(0, 0.3, (len(counter.following), 2))
            seen = rng.random(40) < 0.9
            counter.step(standing[seen] + rng.normal(0, 1.5, (seen.sum(), 2)), moved)
        counter.finish()
        self.assertLess(counter.entered, 1)
        self.assertLess(counter.left, 1)


class Truth(unittest.TestCase):
    def test_crossings_follow_each_annotated_person_over_the_line(self):
        tracks = {
            1: {f: (300, 400 - 10 * f) for f in range(1, 30)},      # in
            2: {f: (200, 100 + 10 * f) for f in range(1, 30)},      # out
            3: {f: (60, 400 - 10 * f) for f in range(1, 30)},       # passes beside the line
            4: {f: (400, 300) for f in range(1, 30)},               # stands still
        }
        self.assertEqual(truth.crossings(tracks, BAND), (1, 1))
        self.assertEqual(truth.crossings(tracks, BAND, last_frame=5), (0, 0))

    def test_shares_count_someone_half_way_through_as_half_a_person(self):
        tracks = {1: {f: (300, 400 - 10 * f) for f in range(1, 17)},       # stops on the centre line
                  2: {f: (200, 100 + 10 * f) for f in range(1, 30)}}       # walks all the way out
        entered, left = truth.shares(tracks, BAND)
        self.assertAlmostEqual(entered, 0.5)
        self.assertAlmostEqual(left, 1.0)

    def test_slack_stops_a_wobbling_annotation_from_crossing_repeatedly(self):
        wobble = {1: {f: (300, 240 + (3 if f % 2 else -3)) for f in range(1, 40)}}
        self.assertGreater(sum(truth.crossings(wobble, BAND)), 10)
        self.assertEqual(truth.crossings(wobble, BAND, slack=8), (0, 0))

    def test_annotation_rows_marked_ignore_are_skipped(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "gt.txt"
            path.write_text("1,1,90,90,20,20,1,1,1\n1,2,190,90,20,20,0,1,1\n2,1,90,100,20,20,1,1,1\n")
            tracks = truth.load_tracks(path)
            self.assertEqual(tracks, {1: {1: (100.0, 100.0), 2: (100.0, 110.0)}})
            body = truth.load_tracks(path, boxes="body")
            self.assertAlmostEqual(body[1][1][1], 90 + 20 * truth.HEAD_FROM_TOP)


# --- the whole pipeline on a rendered overhead video -------------------------

FPS, SECONDS, WIDTH, HEIGHT = 25, 24, 640, 480


def walkers(seed=7):
    """People seen from above: x, time they appear (s), speed (px/s, negative is up the screen = in)."""
    rng = np.random.default_rng(seed)
    people = []
    for lane, x in enumerate(range(120, 540, 30)):            # shoulder to shoulder, 14 abreast
        going_in = lane < 9
        t = rng.uniform(0, 1.5)
        while t < SECONDS - 6:
            people.append((x + rng.uniform(-3, 3), t, rng.uniform(70, 130) * (-1 if going_in else 1)))
            t += rng.uniform(0.6, 1.6)                        # the next person follows close behind
    return people


def position(person, t):
    x, begin, speed = person
    if t < begin:
        return None
    y = (HEIGHT + 20 if speed < 0 else -20) + speed * (t - begin)
    return (x, y) if -20 <= y <= HEIGHT + 20 else None


def render(people):
    rng = np.random.default_rng(0)
    ground = cv2.GaussianBlur(rng.integers(150, 200, (HEIGHT, WIDTH), dtype=np.uint8), (0, 0), 3)
    for i in range(FPS * SECONDS):
        frame = ground.copy()
        for person in people:
            at = position(person, i / FPS)
            if at:
                centre = (int(round(at[0])), int(round(at[1])))
                cv2.ellipse(frame, centre, (14, 8), 0, 0, 360, 110, -1)     # shoulders
                cv2.circle(frame, centre, 7, 30, -1)                        # head
        noisy = np.clip(frame.astype(int) + rng.integers(-6, 7, frame.shape), 0, 255).astype(np.uint8)
        yield i, cv2.cvtColor(noisy, cv2.COLOR_GRAY2BGR)


class DarkBlobs:
    """Stand-in head detector for the rendered video: heads are the only dark blobs."""

    def heads(self, frame, index, region):
        dark = (cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY) < 60).astype(np.uint8)
        _, _, stats, centres = cv2.connectedComponentsWithStats(dark)
        return centres[1:][stats[1:, cv2.CC_STAT_AREA] > 40]


class RenderedVideo(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.people = walkers()
        tracks = {n: {i + 1: position(p, i / FPS) for i in range(FPS * SECONDS) if position(p, i / FPS)}
                  for n, p in enumerate(cls.people)}
        cls.true_in, cls.true_out = truth.crossings(tracks, BAND)
        cls.result = count(Source(render(cls.people), FPS, WIDTH, HEIGHT), DarkBlobs(), BAND)

    def test_the_scene_is_a_real_test(self):
        self.assertGreater(self.true_in, 100)
        self.assertGreater(self.true_out, 50)

    def test_counts_match_the_truth_within_three_percent(self):
        self.assertAlmostEqual(self.result.entered / self.true_in, 1.0, delta=0.03)
        self.assertAlmostEqual(self.result.left / self.true_out, 1.0, delta=0.03)

    def test_motion_is_measured_for_nearly_every_head(self):
        self.assertLess(self.result.motion_lost, 0.02)


class CommandLine(unittest.TestCase):
    def test_a_video_file_with_annotated_tracks_runs_end_to_end(self):
        people = walkers(seed=11)
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            video = cv2.VideoWriter(str(folder / "clip.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), FPS, (WIDTH, HEIGHT))
            rows = []
            for i, frame in render(people):
                video.write(frame)
                for n, person in enumerate(people):
                    at = position(person, i / FPS)
                    if at:
                        rows.append(f"{i + 1},{n + 1},{at[0] - 7:.1f},{at[1] - 7:.1f},14,14,1,1,1")
            video.release()
            (folder / "gt.txt").write_text("\n".join(rows) + "\n")
            main([str(folder / "clip.mp4"), "--tracks", str(folder / "gt.txt"), "--line", "100,240,540,240",
                  "--depth", "60", "--out", str(folder / "counted.mp4"), "--json", str(folder / "counts.json"),
                  "--preview", str(folder / "band.jpg")])
            self.assertTrue((folder / "band.jpg").exists())
            main([str(folder / "clip.mp4"), "--tracks", str(folder / "gt.txt"), "--line", "100,240,540,240",
                  "--depth", "60", "--out", str(folder / "counted.mp4"), "--json", str(folder / "counts.json")])
            import json
            report = json.loads((folder / "counts.json").read_text())
            self.assertGreater(report["truth"]["entered"], 100)
            self.assertAlmostEqual(report["entered"] / report["truth"]["entered"], 1.0, delta=0.03)
            self.assertAlmostEqual(report["left"] / report["truth"]["left"], 1.0, delta=0.03)
            self.assertGreater((folder / "counted.mp4").stat().st_size, 10_000)


class Reporting(unittest.TestCase):
    """The counter reports to the Live ops backend; a small local server stands in for it."""

    def setUp(self):
        import json
        import threading
        from http.server import BaseHTTPRequestHandler, HTTPServer
        self.posts, self.refuse = [], False
        test = self

        class Backend(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                if test.refuse:
                    self.send_response(503)
                else:
                    test.posts.append((self.path, body))
                    self.send_response(200)
                self.end_headers()

            def log_message(self, *args):
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Backend)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.server.server_port}/live"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def test_reports_carry_the_people_since_the_last_report(self):
        from gatecount.publish import Publisher
        publisher = Publisher(self.url, "cam-gate", every=5)
        for seconds, entered, left in [(1, 0.5, 0), (5, 3.0, 0), (6, 3.5, 0), (10, 7.0, 1.0)]:
            publisher.update(seconds, entered, left)
        publisher.flush(8.0, 1.0)
        self.assertEqual([path for path, _ in self.posts], ["/live/cameras/cam-gate/crossings"] * 3)
        self.assertEqual([body for _, body in self.posts],
                         [dict(entered=3.0, left=0.0), dict(entered=4.0, left=1.0), dict(entered=1.0, left=0.0)])

    def test_a_report_that_fails_goes_out_with_the_next_one(self):
        import contextlib
        import io
        from gatecount.publish import Publisher
        publisher = Publisher(self.url, "cam-gate", every=5)
        self.refuse = True
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertFalse(publisher.flush(4.0, 0.0))
        self.refuse = False
        self.assertTrue(publisher.flush(6.0, 0.0))
        self.assertEqual(self.posts[0][1], dict(entered=6.0, left=0.0))

    def test_a_counted_video_is_reported_in_full(self):
        people = walkers(seed=5)
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            video = cv2.VideoWriter(str(folder / "clip.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), FPS, (WIDTH, HEIGHT))
            rows = []
            for i, frame in render(people):
                video.write(frame)
                for n, person in enumerate(people):
                    at = position(person, i / FPS)
                    if at:
                        rows.append(f"{i + 1},{n + 1},{at[0] - 7:.1f},{at[1] - 7:.1f},14,14,1,1,1")
            video.release()
            (folder / "gt.txt").write_text("\n".join(rows) + "\n")
            import contextlib
            import io
            import json
            with contextlib.redirect_stdout(io.StringIO()):
                main([str(folder / "clip.mp4"), "--tracks", str(folder / "gt.txt"), "--line", "100,240,540,240",
                      "--depth", "60", "--json", str(folder / "counts.json"), "--post", self.url, "--camera", "cam-gate",
                      "--post-every", "2"])
            report = json.loads((folder / "counts.json").read_text())
            self.assertGreater(len(self.posts), 3)
            self.assertAlmostEqual(sum(body["entered"] for _, body in self.posts), report["entered"], places=6)
            self.assertAlmostEqual(sum(body["left"] for _, body in self.posts), report["left"], places=6)


if __name__ == "__main__":
    unittest.main()
