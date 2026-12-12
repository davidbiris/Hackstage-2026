"""Zones and cameras: how many people are where, worked out from who crossed which camera line.

A camera watches one doorway between two zones. Every crossing in its "in" direction moves one
person from the zone on its `from` side to the zone on its `to` side; a crossing the other way
moves one back. A zone's count is the sum of those moves, so no camera has to see a whole crowd.
A side with no zone is outside the festival.

Crossings arrive per festival minute from two places, and a camera may use both:

  a clip      a counted video (the --json file written by camera-counts) replayed in a loop on
              the festival clock, optionally slowed down, with a pause between two plays, and only
              between two festival times. The counts were worked out beforehand; the dashboard
              plays the clip's video in step with them as the camera's live picture
  the store   crossings posted by a running counter (POST /live/cameras/{id}/crossings),
              kept in a small SQLite file so they survive a restart

Small counting errors add up over hours, so a zone's count drifts. POST /live/zones/{id}/count
sets it to a known number (a head count, or 0 when the zone is closed) and counting goes on from there.

Which zones and cameras exist is read from anomaly-detection/cameras.json. A zone can be tied to a
place on the map with `poi_id`; that place's count, inflow and outflow then come from its cameras
and no longer from the simulator, and the detector and the dashboard see them like any other place.
"""
import json
import sqlite3
from bisect import bisect_right
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from . import config as C
from . import day
from .sim import Obs

_HERE = Path(__file__).resolve().parents[1]          # anomaly-detection/
_REPO = _HERE.parent
CONFIG_FILE = _HERE / "cameras.json"
CLIPS_DIR = _REPO / "camera-counts" / "data" / "demo"     # the clips' videos; footage is not in git
RATE_MINUTES = 5                                     # flow rates are averaged over this many minutes


class ClipFeed:
    """Crossings from a counted video, replayed in a loop between two festival minutes.

    One play lasts the clip's length divided by `speed` (0.5 plays it at half speed), then nothing
    happens for `pause` seconds, then it plays again. All times here are festival seconds.
    """

    def __init__(self, path: str | Path, clip_from: float = 0.0, clip_to: float | None = None,
                 start: int = 0, end: int | None = None, speed: float = 1.0, pause: float = 0.0,
                 video: str | None = None):
        rows = json.loads(Path(path).read_text(encoding="utf-8"))["timeline"]
        self._t = [0.0] + [float(r["seconds"]) for r in rows]
        self._entered = [0.0] + [float(r["entered"]) for r in rows]
        self._left = [0.0] + [float(r["left"]) for r in rows]
        self.clip_from = max(0.0, clip_from)
        self.clip_to = min(self._t[-1], clip_to if clip_to is not None else self._t[-1])
        if self.clip_to <= self.clip_from:
            raise ValueError(f"{path}: nothing between second {clip_from} and second {clip_to}")
        if speed <= 0 or pause < 0:
            raise ValueError(f"{path}: speed must be above 0 and pause cannot be negative")
        self.start, self.end = start, C.DAY_MINUTES if end is None else end
        self.speed, self.pause, self.video = speed, pause, video
        self.play_seconds = (self.clip_to - self.clip_from) / speed
        self.cycle_seconds = self.play_seconds + pause

    def _so_far(self, second: float) -> tuple[float, float]:
        """People counted in and out up to this second of the clip."""
        i = bisect_right(self._t, second)
        if i >= len(self._t):
            return self._entered[-1], self._left[-1]
        t0, t1 = self._t[i - 1], self._t[i]
        w = (second - t0) / (t1 - t0) if t1 > t0 else 0.0
        return (self._entered[i - 1] + w * (self._entered[i] - self._entered[i - 1]),
                self._left[i - 1] + w * (self._left[i] - self._left[i - 1]))

    def _played(self, seconds: float) -> tuple[float, float]:
        """People counted in and out during the first `seconds` after the feed started."""
        loops, rest = divmod(max(0.0, seconds), self.cycle_seconds)
        a, z = self._so_far(self.clip_from), self._so_far(self.clip_to)
        b = self._so_far(self.clip_from + min(rest, self.play_seconds) * self.speed)
        return loops * (z[0] - a[0]) + b[0] - a[0], loops * (z[1] - a[1]) + b[1] - a[1]

    def between(self, second_a: float, second_b: float) -> tuple[float, float]:
        """People counted in and out between two moments of the festival day."""
        first, last = self.start * 60.0, self.end * 60.0
        a = self._played(min(max(second_a, first), last) - first)
        b = self._played(min(max(second_b, first), last) - first)
        return b[0] - a[0], b[1] - a[1]

    def crossings(self, minute: int) -> tuple[float, float]:
        return self.between(minute * 60.0, minute * 60.0 + 60.0)

    def clip_time(self, second: float) -> float | None:
        """The second of the clip that is playing at this moment of the day. None between two plays
        and outside the feed's hours."""
        if not self.start * 60.0 <= second < self.end * 60.0:
            return None
        rest = (second - self.start * 60.0) % self.cycle_seconds
        return self.clip_from + rest * self.speed if rest < self.play_seconds else None


class LiveStore:
    """Crossings posted by running counters, per camera and festival minute.
    With a path they are also written to a SQLite file and read back at start-up."""

    def __init__(self, path: str | Path | None = None):
        self.path = Path(path) if path else None
        self._rows: dict[tuple[str, int], list[float]] = {}
        self._counts: dict[tuple[str, int], float] = {}             # a zone's count set by hand at a minute
        if self.path and self.path.exists():
            db = self._db()
            for camera_id, minute, entered, left in db.execute("SELECT camera_id, minute, entered, left_ FROM crossings"):
                self._rows[(camera_id, minute)] = [entered, left]
            self._counts = {(z, m): n for z, m, n in db.execute("SELECT zone_id, minute, people FROM zone_counts")}
            db.close()

    def _db(self) -> sqlite3.Connection:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.path, isolation_level=None)       # every statement is saved at once
        db.execute("CREATE TABLE IF NOT EXISTS crossings (camera_id TEXT, minute INTEGER, entered REAL, left_ REAL, "
                   "PRIMARY KEY (camera_id, minute))")
        db.execute("CREATE TABLE IF NOT EXISTS zone_counts (zone_id TEXT, minute INTEGER, people REAL, "
                   "PRIMARY KEY (zone_id, minute))")
        return db

    def add(self, camera_id: str, minute: int, entered: float, left: float) -> None:
        row = self._rows.setdefault((camera_id, minute), [0.0, 0.0])
        row[0] += entered
        row[1] += left
        if self.path:
            db = self._db()
            db.execute("INSERT OR REPLACE INTO crossings VALUES (?, ?, ?, ?)", (camera_id, minute, row[0], row[1]))
            db.close()

    def get(self, camera_id: str, minute: int) -> tuple[float, float]:
        entered, left = self._rows.get((camera_id, minute), (0.0, 0.0))
        return entered, left

    def set_count(self, zone_id: str, minute: int, people: float) -> None:
        """Record that a zone held this many people at the end of a minute (a head count, or 0 at closing)."""
        self._counts[(zone_id, minute)] = people
        if self.path:
            db = self._db()
            db.execute("INSERT OR REPLACE INTO zone_counts VALUES (?, ?, ?)", (zone_id, minute, people))
            db.close()

    def count_at(self, zone_id: str, minute: int) -> float | None:
        return self._counts.get((zone_id, minute))

    def clear(self, camera_id: str | None = None) -> None:
        """Forget one camera's posted crossings, or with no camera everything that was posted or set by hand."""
        if camera_id is None:
            self._counts = {}
        self._rows = {k: v for k, v in self._rows.items() if camera_id is not None and k[0] != camera_id}
        if self.path and self.path.exists():
            db = self._db()
            db.execute("DELETE FROM crossings" if camera_id is None else "DELETE FROM crossings WHERE camera_id = ?",
                       () if camera_id is None else (camera_id,))
            if camera_id is None:
                db.execute("DELETE FROM zone_counts")
            db.close()


@dataclass
class Zone:
    id: str
    name: str
    poi_id: str | None = None        # the place on the map this zone feeds with its numbers, if it feeds one
    place: str | None = None         # the place on the map its people stand in; the same as poi_id unless given
    start: float = 0.0               # people in it when the cameras start counting
    rest: bool = False               # holds everyone on site who is in no other zone (the Promenada)
    sets: list[dict] = field(default_factory=list)    # who plays there: artist, artist_id, start and end in festival minutes

    def __post_init__(self):
        self.place = self.place or self.poi_id


@dataclass
class Camera:
    id: str
    name: str
    from_zone: str | None            # None: outside the festival
    to_zone: str | None
    both_ways: bool = True           # False: only the "in" direction is counted (the festival entrance)
    clip: ClipFeed | None = None
    poi_id: str | None = None        # the gate on the map this camera watches, if it watches one
    at: tuple[float, float] | None = None    # where its doorway is on the map, in the map's metres


@lru_cache(maxsize=4)
def expected_people(minute: int) -> dict[str, int]:
    """People at every monitored place at this minute of a day without incidents, as the simulator
    spreads them over the lineup. Used once, to share out the people who are already on site when
    the cameras start counting."""
    from .pois import load_pois
    from .sim import World
    world, obs = World(load_pois(), day.slots(), C.SEED, []), {}
    for t in range(minute + 1):
        obs = world.step(t)
    return {poi_id: o.count for poi_id, o in obs.items()}


def _whole(before: float, after: float) -> int:
    """Whole people in a step of a running total, so that the steps add up to the rounded total."""
    return round(after) - round(before)


class ZoneBoard:
    def __init__(self, zones: list[Zone] | None = None, cameras: list[Camera] | None = None,
                 store: LiveStore | None = None, start_minute: int = 0, scale: float = 1.0):
        self.zones = list(zones or [])
        self.cameras = list(cameras or [])
        self.store = store or LiveStore()
        self.start_minute = start_minute     # the minute the cameras start counting; the zones hold their start numbers until then
        self.scale = scale                   # real people per person of the simulated day (see load)
        self.zone_by_id = {z.id: z for z in self.zones}
        self.camera_by_id = {c.id: c for c in self.cameras}
        for c in self.cameras:
            for side in (c.from_zone, c.to_zone):
                if side is not None and side not in self.zone_by_id:
                    raise ValueError(f"camera {c.id} names the zone {side!r}, which is not in the list of zones")
            if c.from_zone == c.to_zone:
                raise ValueError(f"camera {c.id} must stand between two different zones")
        self.poi_ids = {z.poi_id for z in self.zones if z.poi_id} | {c.poi_id for c in self.cameras if c.poi_id}
        self.reset()

    @classmethod
    def load(cls, path: Path = CONFIG_FILE) -> "ZoneBoard":
        """The zones and cameras of cameras.json. No file means no cameras."""
        if not path.exists():
            return cls()
        raw = json.loads(path.read_text(encoding="utf-8"))
        minute = lambda ts: None if ts is None else C.minute_of(ts)
        cameras = []
        for c in raw.get("cameras", []):
            clip = c.get("clip")
            feed = clip and ClipFeed(_REPO / clip["file"], clip.get("clip_from", 0.0), clip.get("clip_to"),
                                     minute(clip.get("start")) or 0, minute(clip.get("end")),
                                     clip.get("speed", 1.0), clip.get("pause", 0.0), clip.get("video"))
            cameras.append(Camera(c["id"], c.get("name", c["id"]), c.get("from"), c.get("to"),
                                  c.get("both_ways", True), feed or None, c.get("poi_id"),
                                  tuple(c["at"]) if c.get("at") else None))
        zones = [Zone(z["id"], z.get("name", z["id"]), z.get("poi_id"), z.get("place"), z.get("start", 0.0),
                      z.get("rest", False),
                      [dict(artist=s["artist"], artist_id=s.get("artist_id"), start=minute(s["start"]), end=minute(s["end"]))
                       for s in z.get("sets", [])])
                 for z in raw.get("zones", [])]

        # The people already on site when the cameras start counting. This is the one invented
        # number: the day's attendance, of which the forecast's share is on site at that time,
        # spread over the places as the simulator spreads a normal day over the lineup. From then
        # on a zone only changes by the people its cameras see cross.
        start = raw.get("start") or {}
        start_minute, scale = minute(start.get("time")) or 0, 1.0
        for feed in (c.clip for c in cameras if c.clip):
            feed.start = max(feed.start, start_minute)
        if start.get("attendees"):
            scale = start["attendees"] / sum(day.arrivals(t) for t in range(C.DAY_MINUTES))
            expected = expected_people(start_minute)
            given = {z["id"] for z in raw.get("zones", []) if "start" in z}
            for z in zones:
                if z.id not in given and z.place and not z.rest:
                    z.start = round(scale * expected.get(z.place, 0))
            on_site = round(scale * day.on_site(start_minute))
            for z in zones:
                if z.rest and z.id not in given:
                    z.start = max(0, on_site - sum(o.start for o in zones if o is not z))
        return cls(zones, cameras, LiveStore(_HERE / raw["store"] if raw.get("store") else None), start_minute, scale)

    def check(self, poi_ids: set[str]) -> None:
        """Fail with a clear message if a zone or a camera is tied to a place that is not monitored on the map."""
        missing = sorted(self.poi_ids - poi_ids)
        if missing:
            raise ValueError(f"cameras.json names places that are not monitored on the map: {missing}")

    def reset(self) -> None:
        self.minute = -1
        self._now = {z.id: float(z.start) for z in self.zones}
        self._count = {z.id: [] for z in self.zones}                # people in the zone at the end of each minute
        self._in = {z.id: [0.0] for z in self.zones}                # running totals; entry t+1 is after minute t
        self._out = {z.id: [0.0] for z in self.zones}
        self._entered = {c.id: [0.0] for c in self.cameras}
        self._left = {c.id: [0.0] for c in self.cameras}

    def step(self, minute: int) -> dict[str, Obs]:
        """Apply this minute's crossings. Returns the counts of the places that zones are tied to."""
        if minute != self.minute + 1:
            raise ValueError(f"minutes must come in order: got {minute} after {self.minute}")
        self.minute = minute
        moved_in = {z.id: 0.0 for z in self.zones}
        moved_out = {z.id: 0.0 for z in self.zones}

        def move(people: float, source: str | None, target: str | None) -> None:
            if source is not None:
                moved_out[source] += people
            if target is not None:
                moved_in[target] += people

        for c in self.cameras:
            entered, left = c.clip.crossings(minute) if c.clip else (0.0, 0.0)
            posted = self.store.get(c.id, minute)
            entered, left = entered + posted[0], (left + posted[1]) if c.both_ways else 0.0
            self._entered[c.id].append(self._entered[c.id][-1] + entered)
            self._left[c.id].append(self._left[c.id][-1] + left)
            move(entered, c.from_zone, c.to_zone)
            move(left, c.to_zone, c.from_zone)

        for z in self.zones:
            # counting errors add up, so a zone can run below zero; it is held at empty
            self._now[z.id] = max(0.0, self._now[z.id] + moved_in[z.id] - moved_out[z.id])
            fixed = self.store.count_at(z.id, minute)
            if fixed is not None:        # a head count overrules the running sum from here on
                self._now[z.id] = max(0.0, fixed)
            self._count[z.id].append(self._now[z.id])
            self._in[z.id].append(self._in[z.id][-1] + moved_in[z.id])
            self._out[z.id].append(self._out[z.id][-1] + moved_out[z.id])
        places = {z.poi_id: Obs(**self._zone_numbers(z.id, minute)) for z in self.zones if z.poi_id}
        for c in self.cameras:
            if c.poi_id:        # a gate: everybody the camera saw come in passed through it this minute
                through = _whole(self._entered[c.id][minute], self._entered[c.id][minute + 1])
                places[c.poi_id] = Obs(count=through, inflow=through, outflow=through)
        return places

    # ---------------------------------------------------------------------- output

    def _zone_numbers(self, zone_id: str, t: int) -> dict:
        return dict(count=round(self._count[zone_id][t]),
                    inflow=_whole(self._in[zone_id][t], self._in[zone_id][t + 1]),
                    outflow=_whole(self._out[zone_id][t], self._out[zone_id][t + 1]))

    @staticmethod
    def _rate(totals: list[float], t: int) -> float:
        """People per minute over the last RATE_MINUTES minutes up to and including minute t."""
        first = max(0, t + 1 - RATE_MINUTES)
        return round((totals[t + 1] - totals[first]) / (t + 1 - first), 1)

    def audiences(self) -> list[dict]:
        """For every set played in a zone: the people the cameras counted there while it was on.
        `people` is the most at one time, which is what "you were there with N others" means;
        it is None for a set that has not started yet."""
        rows = []
        for z in self.zones:
            for s in z.sets:
                counts = self._count[z.id][s["start"]:min(s["end"], self.minute + 1)]
                peak = round(max(counts)) if counts else None
                rows.append(dict(zone_id=z.id, place=z.place, artist=s["artist"], artist_id=s["artist_id"],
                                 start=C.ts_of(s["start"]), end=C.ts_of(s["end"]), people=peak,
                                 others=None if peak is None else max(0, peak - 1),
                                 average=round(sum(counts) / len(counts)) if counts else None,
                                 at_start=round(counts[0]) if counts else None, at_end=round(counts[-1]) if counts else None,
                                 complete=self.minute + 1 >= s["end"]))
        return rows

    @classmethod
    def day_audiences(cls, path: Path = CONFIG_FILE) -> list[dict]:
        """The audiences of the whole day. Camera counts do not depend on the simulated incidents,
        so the cameras alone are run through the day."""
        board = cls.load(path)
        for minute in range(C.DAY_MINUTES):
            board.step(minute)
        return board.audiences()

    def zone_row(self, zone_id: str, t: int) -> dict:
        z = self.zone_by_id[zone_id]
        on = next((s["artist"] for s in z.sets if s["start"] <= t < s["end"]), None)
        return dict(zone_id=z.id, name=z.name, poi_id=z.poi_id, place=z.place, start=round(z.start), on_now=on, ts=C.ts_of(t),
                    **self._zone_numbers(z.id, t),
                    inflow_per_min=self._rate(self._in[z.id], t), outflow_per_min=self._rate(self._out[z.id], t))

    def camera_row(self, camera_id: str, t: int) -> dict:
        c = self.camera_by_id[camera_id]
        entered, left = self._entered[c.id], self._left[c.id]
        return dict(camera_id=c.id, name=c.name, from_zone=c.from_zone, to_zone=c.to_zone, both_ways=c.both_ways,
                    poi_id=c.poi_id, source="clip" if c.clip else "live", ts=C.ts_of(t),
                    entered=_whole(entered[t], entered[t + 1]), left=_whole(left[t], left[t + 1]),
                    entered_per_min=self._rate(entered, t), left_per_min=self._rate(left, t),
                    entered_total=round(entered[t + 1]), left_total=round(left[t + 1]))

    def snapshot(self) -> dict:
        """Every zone and camera at the current minute."""
        t = self.minute
        if t < 0:
            return dict(ts=None, minute=t, people=0, zones=[], cameras=[])
        zones = [self.zone_row(z.id, t) for z in self.zones]
        return dict(ts=C.ts_of(t), minute=t, people=sum(z["count"] for z in zones), zones=zones,
                    cameras=[self.camera_row(c.id, t) for c in self.cameras])

    def live(self, now: float) -> dict:
        """Every zone and camera at this moment of the day, to the second. `now` is in festival
        minutes and may fall inside the minute the engine has already closed: the people a clip has
        not shown yet are left out, so the numbers move in step with the clip's video."""
        t = self.minute
        if t < 0:
            return dict(ts=None, minute=t, second=0, people=0, zones=[], cameras=[])
        second = min(max(now, float(t)), t + 1.0) * 60.0
        moved = {z.id: 0.0 for z in self.zones}
        cameras = []
        for c in self.cameras:
            entered, left = c.clip.between(t * 60.0, second) if c.clip else (0.0, 0.0)
            posted = self.store.get(c.id, t)
            entered, left = entered + posted[0], (left + posted[1]) if c.both_ways else 0.0
            for zone_id, people in ((c.to_zone, entered - left), (c.from_zone, left - entered)):
                if zone_id is not None:
                    moved[zone_id] += people
            row = self.camera_row(c.id, t)
            row.update(entered_total=round(self._entered[c.id][t] + entered), left_total=round(self._left[c.id][t] + left),
                       clip=None)
            if c.clip:
                at = c.clip.clip_time(second)
                row["clip"] = dict(video=c.clip.video if c.clip.video and (CLIPS_DIR / c.clip.video).exists() else None,
                                   playing=at is not None, time=None if at is None else round(at, 2),
                                   speed=c.clip.speed)
            cameras.append(row)
        zones = []
        for z in self.zones:
            before = self._count[z.id][t - 1] if t else float(z.start)
            zones.append(dict(self.zone_row(z.id, t), count=round(max(0.0, before + moved[z.id]))))
        return dict(ts=C.ts_of(t), minute=t, second=int(second) % 60, people=sum(z["count"] for z in zones),
                    counting_since=C.ts_of(self.start_minute), zones=zones, cameras=cameras)

    def people(self, now: float, simulated: dict[str, int]) -> dict:
        """Where everybody is at this moment, for drawing one dot per person on the map.

        A zone with a place holds its people inside that place. The people of the zone that holds
        everyone else are not followed by any camera, so they are spread plausibly: `places` says
        how many of them are at each place without a camera (the simulator's count there, at the
        day's real scale) and the rest walk the grounds. `simulated` is the simulator's count per place."""
        live = self.live(now)
        fed = {z.place for z in self.zones if z.place} | {c.poi_id for c in self.cameras if c.poi_id}
        return dict(ts=live["ts"], minute=live["minute"], second=live["second"], people=live["people"],
                    counting_since=C.ts_of(self.start_minute),
                    zones=[dict(zone_id=z.id, name=z.name, place=z.place, rest=z.rest, start=round(z.start), count=row["count"])
                           for z, row in zip(self.zones, live["zones"])],
                    cameras=[dict(camera_id=c.id, name=c.name, from_zone=c.from_zone, to_zone=c.to_zone, poi_id=c.poi_id,
                                  at=c.at, entered_total=row["entered_total"], left_total=row["left_total"])
                             for c, row in zip(self.cameras, live["cameras"])],
                    places=[dict(poi_id=poi_id, people=round(self.scale * n))
                            for poi_id, n in simulated.items() if poi_id not in fed and n > 0])

    def zone_series(self, zone_id: str, start: int = 0, end: int | None = None) -> list[dict]:
        end = self.minute if end is None else min(end, self.minute)
        return [self.zone_row(zone_id, t) for t in range(max(0, start), end + 1)]

    def camera_series(self, camera_id: str, start: int = 0, end: int | None = None) -> list[dict]:
        end = self.minute if end is None else min(end, self.minute)
        return [self.camera_row(camera_id, t) for t in range(max(0, start), end + 1)]


if __name__ == "__main__":      # python -m live.zones: write the day's audiences for the attendee app's Wrapped
    out = _HERE / "wrapped" / "main_stage_audience.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(dict(
        about="People at each set of the camera-counted stage, from live/zones.py: the most at one time during the set "
              "(people), and that minus the attendee (others), as in 'you were singing with X and N other people'. "
              "Rewrite with: python -m live.zones",
        festival_date=C.FESTIVAL_DATE, night=C.NIGHT, sets=ZoneBoard.day_audiences()), ensure_ascii=False, indent=1) + "\n",
        encoding="utf-8")
    print(out.read_text(encoding="utf-8"))
