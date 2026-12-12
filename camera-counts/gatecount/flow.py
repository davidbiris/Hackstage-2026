"""Counts people through a gate by how far each head moves through a band.

A band is drawn across the gate. Every head in it is followed from one step to the next,
and adds the share of the band's depth it has walked. Someone who walks all the way
through adds up to exactly 1; someone who steps in and backs out adds up to 0.

Heads are linked between steps only by being close to where they were expected. That
link is allowed to be wrong, which is what makes this hold up in a packed crowd: mixing
up two neighbours walking the same way changes nothing, and a head that is lost keeps
the share it has already added. A counter that waits for one identity to cross a line
loses the whole person whenever that identity breaks.
"""
from dataclasses import dataclass

import numpy as np

COMMIT = 0.5    # a head counts as going in (or out) once it has moved this share of the band's depth that way
REACH = 1 / 3   # a head is linked to a detection this close to where it was expected, as a share of the depth
COAST = 3       # steps a head is kept moving on image motion alone while the detector does not see it
MARGIN = 1.5    # heads are followed while within this many band depths of the centre line


@dataclass(frozen=True)
class Band:
    """A strip across the gate.

    `a` and `b` are the two ends of its centre line, in pixels. `depth` is how thick the
    strip is, in pixels, along the walking direction; about three head widths works
    well. "In" is to the left of a -> b as the picture is seen on screen; swap the two
    ends to flip it.
    """
    a: tuple[float, float]
    b: tuple[float, float]
    depth: float

    def __post_init__(self):
        if self.length < 1 or self.depth < 1:
            raise ValueError("the band needs two different end points and a depth of at least 1 pixel")

    @property
    def length(self) -> float:
        return float(np.hypot(self.b[0] - self.a[0], self.b[1] - self.a[1]))

    @property
    def along(self) -> np.ndarray:
        """Unit vector from a to b."""
        return (np.asarray(self.b, float) - np.asarray(self.a, float)) / self.length

    @property
    def inward(self) -> np.ndarray:
        """Unit vector of the "in" direction. Image y grows downwards, hence the signs."""
        ax, ay = self.along
        return np.array([ay, -ax])

    def coords(self, points: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Pixel points (N, 2) -> (position along the line, distance walked in past the line)."""
        rel = np.asarray(points, float).reshape(-1, 2) - np.asarray(self.a, float)
        return rel @ self.along, rel @ self.inward

    def near(self, points: np.ndarray) -> np.ndarray:
        """Which points are in the band, or close enough to step into it."""
        along, past = self.coords(points)
        return (along >= 0) & (along <= self.length) & (np.abs(past) <= MARGIN * self.depth)

    def corners(self) -> np.ndarray:
        """The strip's four corners, for drawing."""
        a, b, half = np.asarray(self.a, float), np.asarray(self.b, float), self.inward * self.depth / 2
        return np.array([a - half, b - half, b + half, a + half])


class FlowCounter:
    """Running in and out totals for one band. Call `step` once per processed frame."""

    def __init__(self, band: Band, commit: float = COMMIT, reach: float = REACH, coast: int = COAST):
        self.band = band
        self._commit = commit
        self._reach = reach * band.depth
        self._coast = coast
        self._at = np.empty((0, 2))          # where each followed head is
        self._pending = np.empty(0)          # the share it has walked that is not yet in a total
        self._unseen = np.empty(0, int)      # steps since the detector last saw it
        self._in = 0.0
        self._out = 0.0

    @property
    def following(self) -> np.ndarray:
        """Positions (M, 2) of the heads being followed, as of the last step."""
        return self._at.copy()

    def step(self, heads: np.ndarray, moved: np.ndarray | None = None) -> None:
        """`heads` (N, 2): head positions detected in this frame.

        `moved` (M, 2): where image motion says each followed head is now, in the order
        of `following`; NaN where it could not be measured. Without it heads are looked
        for where they last were, which only works for steps much shorter than the band.
        """
        heads = np.asarray(heads, float).reshape(-1, 2)
        heads = heads[self.band.near(heads)]
        expected = self._at.copy()
        if moved is not None:
            moved = np.asarray(moved, float).reshape(-1, 2)
            known = ~np.isnan(moved).any(axis=1)
            expected[known] = moved[known]

        link = _link(expected, heads, self._reach)
        seen = link >= 0
        now = expected
        now[seen] = heads[link[seen]]
        # A linked head moves to its detection, so the shares of one walk telescope to
        # (end - start): detector jitter never adds up, however many steps it takes.
        self._pending += self._share(self._at, now)
        self._at = now
        self._unseen = np.where(seen, 0, self._unseen + 1)
        self._settle(np.abs(self._pending) >= self._commit)

        gone = (self._unseen > self._coast) | ~self.band.near(self._at)
        self._settle(gone)
        fresh = np.ones(len(heads), bool)
        fresh[link[seen]] = False
        self._at = np.vstack([self._at[~gone], heads[fresh]])
        self._pending = np.concatenate([self._pending[~gone], np.zeros(fresh.sum())])
        self._unseen = np.concatenate([self._unseen[~gone], np.zeros(fresh.sum(), int)])

    def _share(self, start: np.ndarray, end: np.ndarray) -> np.ndarray:
        """The share of the band's depth walked between two positions; positive is inwards."""
        along, before = self.band.coords(start)
        _, after = self.band.coords(end)
        half = self.band.depth / 2
        # Only the part of the move that lies inside the band counts. That is what makes
        # a full walk through add up to exactly 1, at any frame rate.
        share = (np.clip(after, -half, half) - np.clip(before, -half, half)) / self.band.depth
        return np.where((along >= 0) & (along <= self.band.length), share, 0.0)

    def _settle(self, which: np.ndarray) -> None:
        """Moves the pending shares of the chosen heads into the in and out totals."""
        pending = self._pending[which]
        self._in += pending[pending > 0].sum()
        self._out -= pending[pending < 0].sum()
        self._pending[which] = 0.0

    def finish(self) -> None:
        """Counts what is still pending. Call once, after the last step."""
        self._settle(np.ones(len(self._pending), bool))

    @property
    def entered(self) -> float:
        return self._in

    @property
    def left(self) -> float:
        return self._out

    @property
    def net(self) -> float:
        """In minus out, including shares not yet settled into either total."""
        return self._in - self._out + float(self._pending.sum())


def _link(expected: np.ndarray, heads: np.ndarray, reach: float) -> np.ndarray:
    """For each expected position, the index of the detection taken as the same head, or -1.

    Closest pairs are linked first; each detection is used once.
    """
    link = np.full(len(expected), -1)
    if not len(expected) or not len(heads):
        return link
    gap = np.linalg.norm(expected[:, None, :] - heads[None, :, :], axis=2)
    rows, cols = np.nonzero(gap <= reach)
    taken = np.zeros(len(heads), bool)
    for i in np.argsort(gap[rows, cols], kind="stable"):
        row, col = rows[i], cols[i]
        if link[row] < 0 and not taken[col]:
            link[row], taken[col] = col, True
    return link
