"""Learned baseline for one signal of one POI.

The baseline is a straight line fitted to the last REF_LEN accepted samples, so it
follows the slow rise and fall of the day. Samples taken while the POI looks abnormal
are not accepted, which freezes the baseline for the length of an incident.
"""
from collections import deque
from dataclasses import dataclass
from math import sqrt

from .config import HOLD_AHEAD, MIN_REF, REF_LEN, SLOW


@dataclass
class Stat:
    cur: float      # observed value, averaged over the window
    mu: float       # what the baseline expects now
    sigma: float    # normal minute-to-minute spread
    z: float        # distance from the baseline in standard errors
    p: float        # distance from the baseline as a share of it (-0.25 = 25% below)


class Baseline:
    def __init__(self, trend: bool = True, counts: bool = True):
        self.trend, self.counts = trend, counts
        self.vals: list[float] = []
        self.ok: list[bool] = []
        self.ref: deque = deque()                  # (index, value) of the samples learned from
        self.sx = self.sy = self.sxx = self.sxy = self.syy = 0.0

    def push(self, x: float) -> None:
        self.vals.append(float(x))
        self.ok.append(True)
        # The newest SLOW samples are the ones being judged. A sample joins the baseline
        # only once it is older than that and was never rejected.
        i = len(self.vals) - 1 - SLOW
        if i >= 0 and self.ok[i]:
            self._shift(i, self.vals[i], 1)
            self.ref.append((i, self.vals[i]))
            if len(self.ref) > REF_LEN:
                self._shift(*self.ref.popleft(), -1)

    def _shift(self, x: float, y: float, sign: int) -> None:
        self.sx += sign * x
        self.sy += sign * y
        self.sxx += sign * x * x
        self.sxy += sign * x * y
        self.syy += sign * y * y

    def reject_last(self, n: int = 1) -> None:
        """Keep the last n samples out of the baseline (n <= SLOW: they have not joined it yet)."""
        for i in range(max(0, len(self.ok) - min(n, SLOW)), len(self.ok)):
            self.ok[i] = False

    def stat(self, window: int) -> Stat | None:
        m = len(self.ref)
        if m < MIN_REF or len(self.vals) < window:
            return None
        xbar, ybar = self.sx / m, self.sy / m
        sxx = self.sxx - m * xbar * xbar
        sxy = self.sxy - m * xbar * ybar
        slope = sxy / sxx if self.trend and sxx > 0 else 0.0
        sse = max(self.syy - m * ybar * ybar - slope * sxy, 0.0)
        sigma = sqrt(sse / (m - 2))

        cur = sum(self.vals[-window:]) / window
        # a frozen baseline holds still instead of following its old trend
        x0 = min(len(self.vals) - 1 - (window - 1) / 2, self.ref[-1][0] + HOLD_AHEAD)
        mu = max(ybar + slope * (x0 - xbar), 0.0)
        # never trust a spread smaller than counting noise
        sigma = max(sigma, 0.8 * sqrt(max(mu, 0.5)) if self.counts else 0.1 * mu + 1e-4)
        lever = (x0 - xbar) ** 2 / sxx if self.trend and sxx > 0 else 0.0
        var = sigma ** 2 / window + sigma ** 2 * (1 / m + lever) + (0.03 * mu) ** 2
        return Stat(cur=cur, mu=mu, sigma=sigma, z=(cur - mu) / sqrt(var), p=(cur - mu) / mu if mu > 1e-9 else 0.0)
