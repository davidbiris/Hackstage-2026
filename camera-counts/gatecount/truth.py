"""Ground truth from annotated tracks, in the MOTChallenge text format.

Each row is  frame, id, left, top, width, height, keep, class, visibility  (the last two
are optional). Rows whose `keep` is 0 are ones the benchmark itself ignores.

The truth is counted the plain way, by following every annotated person across the
band's centre line. It shares no code with the flow counter it is used to check.
"""
from collections import defaultdict
from pathlib import Path

import numpy as np

from .flow import Band

HEAD_FROM_TOP = 0.08   # for full-body boxes: the head centre sits this share of the height below the top


def load_tracks(path: str | Path, boxes: str = "head", classes: tuple[int, ...] | None = None) -> dict[int, dict[int, tuple[float, float]]]:
    """-> {person id: {frame number: head position (x, y)}}.

    `boxes` says what the annotation boxes enclose: "head" (use the centre) or "body"
    (use a point near the top). `classes` keeps only those class numbers, when given.
    """
    if boxes not in ("head", "body"):
        raise ValueError('boxes must be "head" or "body"')
    rows = np.loadtxt(path, delimiter=",", ndmin=2)
    tracks: dict[int, dict[int, tuple[float, float]]] = defaultdict(dict)
    for row in rows:
        frame, person, left, top, width, height = row[:6]
        if len(row) > 6 and row[6] == 0:
            continue
        if classes is not None and len(row) > 7 and int(row[7]) not in classes:
            continue
        y = top + height / 2 if boxes == "head" else top + height * HEAD_FROM_TOP
        tracks[int(person)][int(frame)] = (left + width / 2, y)
    return dict(tracks)


def heads_by_frame(tracks: dict[int, dict[int, tuple[float, float]]]) -> dict[int, np.ndarray]:
    """-> {frame number: head positions (N, 2)}."""
    frames: dict[int, list] = defaultdict(list)
    for positions in tracks.values():
        for frame, point in positions.items():
            frames[frame].append(point)
    return {frame: np.array(points, float) for frame, points in frames.items()}


def crossings(tracks: dict[int, dict[int, tuple[float, float]]], band: Band,
              first_frame: int | None = None, last_frame: int | None = None, slack: float = 0.0) -> tuple[int, int]:
    """How many times annotated people crossed the band's centre line -> (in, out).

    Hand-drawn boxes wobble by a few pixels, so someone standing on the line would
    cross it again and again. With `slack`, a person only changes side once they are
    that many pixels past the line.
    """
    entered = left = 0
    for positions in tracks.values():
        frames = sorted(f for f in positions
                        if (first_frame is None or f >= first_frame) and (last_frame is None or f <= last_frame))
        if len(frames) < 2:
            continue
        along, past = band.coords(np.array([positions[f] for f in frames]))
        side = 0                                    # -1 before the line, +1 past it, 0 not yet clear
        for i in range(len(frames)):
            now = 1 if past[i] >= slack else -1 if past[i] <= -slack else 0
            if now == 0 or now == side:
                continue
            if side != 0 and 0 <= along[i] <= band.length:
                if now > 0:
                    entered += 1
                else:
                    left += 1
            side = now
    return entered, left


def shares(tracks: dict[int, dict[int, tuple[float, float]]], band: Band,
           first_frame: int | None = None, last_frame: int | None = None) -> tuple[float, float]:
    """How much of the band annotated people walked, in people -> (in, out).

    Someone who was half-way through when the video started or ended counts as half a
    person here, where `crossings` counts them as one or as none. On a short clip that
    difference is large, and this is the figure the counter should match.
    """
    entered = left = 0.0
    half = band.depth / 2
    for positions in tracks.values():
        frames = sorted(f for f in positions
                        if (first_frame is None or f >= first_frame) and (last_frame is None or f <= last_frame))
        if len(frames) < 2:
            continue
        along, past = band.coords(np.array([positions[f] for f in frames]))
        depth_in = np.clip(past, -half, half) / band.depth
        beside = (along[:-1] < 0) | (along[:-1] > band.length)
        walked = float(np.where(beside, 0.0, np.diff(depth_in)).sum())
        entered += max(walked, 0.0)
        left += max(-walked, 0.0)
    return entered, left
