"""Constants for Live ops. Numbers marked PLACEHOLDER are guesses to replace with real ones."""
from datetime import datetime, timedelta

# --- the one simulated festival day ---------------------------------------
FESTIVAL_DATE = "2026-08-15"   # PLACEHOLDER date; only the time of day matters
DAY_START_HOUR = 14            # the day runs 14:00 -> 02:00
DAY_MINUTES = 12 * 60
PEAK_ATTENDANCE = 20_000       # PLACEHOLDER
SEED = 2026

_DAY_START = datetime.fromisoformat(f"{FESTIVAL_DATE}T{DAY_START_HOUR:02d}:00")


def ts_of(minute: int) -> str:
    """Festival minute (0 = day start) -> ISO timestamp."""
    return (_DAY_START + timedelta(minutes=int(minute))).isoformat(timespec="minutes")


def minute_of(ts: str) -> int:
    """ISO timestamp or "HH:MM" -> festival minute."""
    if len(ts) <= 5:
        h, m = (int(v) for v in ts.split(":"))
        if h < DAY_START_HOUR:
            h += 24
        return (h - DAY_START_HOUR) * 60 + m
    return int((datetime.fromisoformat(ts) - _DAY_START).total_seconds() // 60)


# --- baseline learner -----------------------------------------------------
REF_LEN = 45        # minutes of accepted samples the baseline is learned from
MIN_REF = 20        # samples needed before a POI can alert (warm-up)
FAST = 3            # minutes averaged for sudden changes
SLOW = 12           # minutes averaged for small sustained changes
FREEZE_BACK = 12    # samples dropped from the baseline when an alert opens (at most SLOW)
HOLD_AHEAD = 6      # the trend is followed this far past the newest learned sample, so a frozen baseline holds still

# --- detector -------------------------------------------------------------
MIN_RATE = 3.0         # people/min; below this a rate is too noisy to judge
BUSY_RATE = 10.0       # people/min; from here a POI can be judged on three minutes, or without a queue
BACKLOG_MINUTES = 1.0  # a queue this many minutes long (at the normal rate) counts as people waiting
SEVERITY = {1: "info", 2: "warning", 3: "critical"}

# flow drop: outflow below its baseline, as (share of baseline, z-score)
DROP_INFO = (-0.12, -3.0)
DROP_WARNING = (-0.30, -3.5)
DROP_CRITICAL = -0.55
DROP_CRITICAL_FAST = (-0.55, -4.0)
# with people queuing, a smaller drop is already evidence of a fault
DROP_INFO_QUEUE = (-0.10, -1.5)
DROP_WARNING_QUEUE = (-0.25, -2.5)
# A queue that has not cleared for this many minutes, while no more people than normal get through,
# is a small alert on its own. It catches a modest slowdown where the learned rate is too noisy to.
QUEUE_MINUTES = 5

# rush: inflow above its baseline, as (share for the lower level, share for the higher level)
RUSH_Z = 4.0
RUSH = (0.5, 1.0)
RUSH_GATE = (0.6, 1.0)

# exodus: the place empties within two minutes and nobody goes back in
EXODUS_MIN_CROWD = 30
EXODUS_REMAINING = 0.4
EXODUS_INFLOW = 0.2

# stages
STAGE_MIN_CROWD = 200
EVAC_LEAVE_RATE = 0.15          # share of the crowd leaving per minute
LEAVING_INFO = (0.8, 3.5)       # leave rate above its baseline, as (share, z-score)
LEAVING_WARNING = (2.0, 4.0)
OCCUPANCY_WARNING = 0.90
OCCUPANCY_CRITICAL = 1.00

# alert lifecycle (minutes)
OPEN_AFTER = {1: 4, 2: 3, 3: 2}   # how long a level must hold before the alert opens
CLOSE_AFTER = 6                   # quiet minutes before an alert resolves
SETTLE_AFTER = 15                 # after an alert ends, nothing new opens on that POI for this long
MAX_UNCONFIRMED = 15              # odd minutes kept out of the baseline before it is allowed to catch up
