"""Runs a head detector and the flow counter over a video."""
import configparser
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

from .detectors import HeadDetector
from .flow import Band, FlowCounter

STEPS_PER_SECOND = 10.0   # how often heads are detected; more is slower, fewer lets fast walkers skip the band
MAX_DRIFT = 2.0           # pixels; a head's motion is trusted if tracing it back lands this close to the start
IMAGE_TYPES = {".jpg", ".jpeg", ".png", ".bmp"}


@dataclass
class Count:
    entered: float
    left: float
    net: float
    seconds: float            # length of video counted
    steps: int
    heads_in_band: float      # average number of heads followed in and around the band per step
    motion_lost: float        # share of those whose image motion could not be measured
    timeline: list[tuple[float, float, float]] = field(default_factory=list)   # (seconds, entered so far, left so far)


@dataclass
class Source:
    """A video file, or a folder of numbered frame images (how benchmark datasets ship)."""
    frames: Iterator[tuple[int, np.ndarray]]   # (frame number from 0, BGR image)
    fps: float
    width: int
    height: int


def open_source(path: str | Path, start: float = 0.0, end: float | None = None, fps: float | None = None) -> Source:
    """`start` and `end` are in seconds. `fps` overrides the frame rate the file reports."""
    path = Path(path)
    if path.is_dir():
        files = sorted(p for p in path.iterdir() if p.suffix.lower() in IMAGE_TYPES)
        if not files:
            raise SystemExit(f"No images in {path}")
        fps = fps or _sequence_fps(path) or 25.0
        first = cv2.imread(str(files[0]))
        last = len(files) if end is None else min(len(files), int(end * fps))
        chosen = range(int(start * fps), last)
        return Source(((i, cv2.imread(str(files[i]))) for i in chosen), fps, first.shape[1], first.shape[0])

    video = cv2.VideoCapture(str(path))
    if not video.isOpened():
        raise SystemExit(f"Cannot open {path}")
    fps = fps or video.get(cv2.CAP_PROP_FPS) or 25.0
    width, height = int(video.get(cv2.CAP_PROP_FRAME_WIDTH)), int(video.get(cv2.CAP_PROP_FRAME_HEIGHT))
    first, last = int(start * fps), (None if end is None else int(end * fps))

    def frames():
        index = 0
        try:
            while last is None or index < last:
                ok = video.grab()               # grab without decoding is cheap, and exact where seeking is not
                if not ok:
                    break
                if index >= first:
                    ok, frame = video.retrieve()
                    if not ok:
                        break
                    yield index, frame
                index += 1
        finally:
            video.release()

    return Source(frames(), fps, width, height)


def _sequence_fps(folder: Path) -> float | None:
    """Benchmark sequences keep their frame rate in a seqinfo.ini next to the image folder."""
    for info in (folder / "seqinfo.ini", folder.parent / "seqinfo.ini"):
        if info.exists():
            parser = configparser.ConfigParser()
            parser.read(info)
            return parser.getfloat("Sequence", "frameRate", fallback=None)
    return None


def count(source: Source, detector: HeadDetector, band: Band, steps_per_second: float = STEPS_PER_SECOND,
          scale: float = 1.0, timeline_every: float = 60.0,
          on_step: Callable[[np.ndarray, np.ndarray, float, float], None] | None = None) -> Count:
    """Counts people through `band`.

    `scale` multiplies the result; it is the calibration factor measured against a hand
    count. `on_step(frame, heads, entered, left)` is called once per step, for drawing,
    with the heads being followed.
    """
    stride = max(1, round(source.fps / steps_per_second))
    region = _region(band, source.width, source.height)
    counter = FlowCounter(band)
    timeline: list[tuple[float, float, float]] = []
    earlier = None               # grey image of the previous step
    first = last = None
    steps = followed = unmeasured = 0

    for index, frame in source.frames:
        first = index if first is None else first
        if (index - first) % stride:
            continue
        grey = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        moved = None
        if earlier is not None:
            moved = _moved(earlier, grey, counter.following, band.depth)
            followed += len(moved)
            unmeasured += int(np.isnan(moved).any(axis=1).sum())
        counter.step(detector.heads(frame, index, region), moved)
        steps += 1
        earlier, last = grey, index
        seconds = (index - first) / source.fps
        if seconds >= timeline_every * (len(timeline) + 1):
            timeline.append((round(seconds, 2), counter.entered * scale, counter.left * scale))
        if on_step:
            on_step(frame, counter.following, counter.entered * scale, counter.left * scale)

    counter.finish()
    seconds = 0.0 if first is None else (last - first) / source.fps
    timeline.append((round(seconds, 2), counter.entered * scale, counter.left * scale))
    return Count(entered=counter.entered * scale, left=counter.left * scale, net=counter.net * scale,
                 seconds=seconds, steps=steps, heads_in_band=followed / max(steps - 1, 1),
                 motion_lost=unmeasured / max(followed, 1), timeline=timeline)


def _region(band: Band, width: int, height: int) -> tuple[int, int, int, int]:
    """The part of the picture a detector needs to look at: the band plus room for whole heads around it."""
    corners, pad = band.corners(), max(band.depth, 32)
    x0, y0 = np.floor(corners.min(axis=0) - pad).astype(int)
    x1, y1 = np.ceil(corners.max(axis=0) + pad).astype(int)
    return max(x0, 0), max(y0, 0), min(x1, width), min(y1, height)


def _moved(before: np.ndarray, after: np.ndarray, points: np.ndarray, depth: float) -> np.ndarray:
    """Where the image motion between two grey images carries each point; NaN where it cannot tell.

    Motion is read from a patch about one head wide (a third of the band's depth), so
    that it follows the person and not the ground around them. A point whose own motion
    cannot be measured borrows that of the nearest point within two band depths, since
    neighbours in a crowd move together.
    """
    if not len(points):
        return np.empty((0, 2))
    start = points.astype(np.float32).reshape(-1, 1, 2)
    patch = int(np.clip(depth / 3, 15, 41)) | 1
    options = dict(winSize=(patch, patch), maxLevel=3)
    forward, found, _ = cv2.calcOpticalFlowPyrLK(before, after, start, None, **options)
    back, found_back, _ = cv2.calcOpticalFlowPyrLK(after, before, forward, None, **options)
    drift = np.linalg.norm((back - start).reshape(-1, 2), axis=1)
    good = (found.ravel() == 1) & (found_back.ravel() == 1) & (drift <= MAX_DRIFT)
    moved = forward.reshape(-1, 2).astype(float)
    moved[~good] = np.nan
    if good.any():
        for i in np.flatnonzero(~good):
            gap = np.linalg.norm(points[good] - points[i], axis=1)
            if gap.min() <= 2 * depth:
                moved[i] = points[i] + (moved[good][gap.argmin()] - points[good][gap.argmin()])
    return moved


def draw(frame: np.ndarray, band: Band, heads: np.ndarray, entered: float, left: float) -> np.ndarray:
    """The frame with the band, its "in" arrow, the heads being counted and the running totals."""
    picture = frame.copy()
    corners = band.corners().astype(np.int32)
    tint = picture.copy()
    cv2.fillPoly(tint, [corners], (0, 200, 255))
    picture = cv2.addWeighted(tint, 0.25, picture, 0.75, 0)
    cv2.polylines(picture, [corners], True, (0, 200, 255), 2)
    middle = (np.asarray(band.a, float) + np.asarray(band.b, float)) / 2
    tip = middle + band.inward * max(band.depth, 40)
    cv2.arrowedLine(picture, tuple(middle.astype(int)), tuple(tip.astype(int)), (0, 255, 0), 3, tipLength=0.3)
    size = max(frame.shape[1] / 1280, 0.5)
    cv2.putText(picture, "IN", (int(tip[0] + 14 * size), int(tip[1] + 8 * size)), cv2.FONT_HERSHEY_SIMPLEX, 1.0 * size, (0, 255, 0), 2)
    _, past = band.coords(heads)
    for (x, y), inside in zip(heads, np.abs(past) <= band.depth / 2):
        cv2.circle(picture, (int(x), int(y)), max(int(4 * size), 2), (0, 255, 0) if inside else (160, 160, 160), -1)
    label = f"in {entered:.0f}   out {left:.0f}"
    cv2.putText(picture, label, (int(20 * size), int(50 * size)), cv2.FONT_HERSHEY_SIMPLEX, 1.4 * size, (0, 0, 0), 6)
    cv2.putText(picture, label, (int(20 * size), int(50 * size)), cv2.FONT_HERSHEY_SIMPLEX, 1.4 * size, (255, 255, 255), 2)
    return picture
