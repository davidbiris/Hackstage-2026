"""The festival day Live ops runs. It is David's day, read from his files, so that the forecast,
the attendee app and Live ops share one date, one clock and one lineup:

    data/lineup/nibiru_day.json           the date and the set times
    forecast/model/crowd_forecast.json    the hours of the day and how many people are on site

Times inside Live ops are festival minutes: 0 is the first minute of the day (15:00), and a
time after midnight keeps counting up. `config.ts_of` and `config.minute_of` convert to and
from the "HH:MM" festival time the three parts exchange.
"""
import json
from functools import lru_cache

from . import site

# This day's number in the festival: `demo_night` in schedule/contracts/festival.json.
NIGHT = 3

# How strongly an act pulls the crowd to its stage, by its billing in the lineup. PLACEHOLDER.
BILLING_PULL = {1: 0.5, 2: 0.75, 3: 1.0}

_SMOOTH = 15     # arrivals are the rise in people on site, averaged over this many minutes each side


def _of_day(hhmm: str) -> int:
    h, m = (int(v) for v in hhmm.split(":")[:2])
    return h * 60 + m


@lru_cache(maxsize=1)
def _load() -> dict:
    lineup = json.loads(site.LINEUP_FILE.read_text(encoding="utf-8"))
    forecast = json.loads(site.FORECAST_FILE.read_text(encoding="utf-8"))
    totals, step = forecast["totals"], forecast["bin_minutes"]
    start = _of_day(totals["ts"][0])
    minutes = len(totals["ts"]) * step

    # people on site per minute: a straight line between the forecast's steps
    known = totals["on_site"] + [totals["on_site"][-1]]
    on_site = [known[t // step] + (known[t // step + 1] - known[t // step]) * (t % step) / step for t in range(minutes)]

    # people coming in through the gates per minute: the smoothed rise in people on site,
    # scaled so the whole day adds up to the number of people through the gates
    at = lambda t: on_site[max(0, min(minutes - 1, t))]
    rise = [max(0.0, (at(t + _SMOOTH) - at(t - _SMOOTH)) / (2 * _SMOOTH)) for t in range(minutes)]
    scale = forecast["people_through_gates"] / max(sum(rise), 1.0)
    arrivals = [r * scale for r in rise]

    def minute(hhmm: str) -> int:
        m = _of_day(hhmm)
        return (m + 1440 if m < start else m) - start

    slots = [dict(id=s["id"], stage_id=s["stage_id"], start=minute(s["start"]), end=minute(s["end"]),
                  pull=BILLING_PULL.get(s.get("billing"), 0.75), artist=s.get("artist", ""))
             for s in lineup["slots"]]
    return dict(date=lineup["date"], start=start, minutes=minutes, on_site=on_site, arrivals=arrivals,
                slots=slots, lineup_version=forecast.get("lineup_version"))


DATE: str = _load()["date"]                    # "2026-07-18"
START: int = _load()["start"]                  # minute of the day the festival day starts at (15:00 -> 900)
MINUTES: int = _load()["minutes"]              # length of the festival day
LINEUP_VERSION = _load()["lineup_version"]
PEAK_ON_SITE: float = max(_load()["on_site"])


def _at(series: list[float], t: float) -> float:
    return series[max(0, min(MINUTES - 1, int(t)))]


def on_site(t: float) -> float:
    """People on site at festival minute t, from the forecast."""
    return _at(_load()["on_site"], t)


def arrivals(t: float) -> float:
    """People coming in through all gates in festival minute t."""
    return _at(_load()["arrivals"], t)


def slots() -> list[dict]:
    """The lineup's sets: id, stage_id, start and end in festival minutes, pull, artist."""
    return [dict(s) for s in _load()["slots"]]
