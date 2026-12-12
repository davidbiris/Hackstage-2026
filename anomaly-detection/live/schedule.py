"""PLACEHOLDER stage schedule, until the real lineup (the `slot` shape) exists.

Live ops needs set times for two things: the synthetic day moves crowds with them,
and the detector treats the changeover between two sets as expected movement.
Times are festival minutes (0 = day start).
"""
from math import exp

from .site import STAGE_PLAN

_LAST_END = 665


def placeholder_slots() -> list[dict]:
    slots = []
    for stage, (start, length, gap) in STAGE_PLAN.items():
        t, i = start, 1
        while t + length <= _LAST_END:
            # acts pull more as the evening goes on, strongest around 23:20
            pull = 0.45 + 0.55 * exp(-(((t + length / 2) - 560) / 170) ** 2)
            slots.append(dict(id=f"{stage}-set{i}", stage_id=stage, start=t, end=t + length, pull=round(pull, 2)))
            t += length + gap
            i += 1
    return slots
