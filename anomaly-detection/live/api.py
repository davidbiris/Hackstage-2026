"""HTTP API for Live ops, mounted under /live.

Every request first brings the engine up to the festival clock, so the data is always
"now". Every time, in and out, is festival time "HH:MM" on the one festival day (config.NIGHT);
a time earlier than the start of the day is after midnight. A full ISO timestamp is also accepted.
"""
from threading import Lock

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from . import config as C
from .demo import demo_scenarios
from .engine import Clock, Engine

router = APIRouter()
_lock = Lock()
engine = Engine(scenarios=demo_scenarios())
clock = Clock(speed=1.0)                 # one festival minute per second
clock.jump(C.minute_of("17:45"))         # a quarter of an hour before the first scripted incident
clock.play()


def _sync() -> None:
    engine.advance_to(clock.now())


def _minute(value: str | None, default: int | None = None) -> int | None:
    if value is None:
        return default
    try:
        minute = C.minute_of(value)
    except ValueError:
        raise HTTPException(422, f"bad time {value!r}: use HH:MM")
    if not 0 <= minute < C.DAY_MINUTES:
        raise HTTPException(422, f"{value} is outside the festival day, {C.ts_of(0)} to {C.ts_of(C.DAY_MINUTES)}")
    return minute


def _poi(poi_id: str):
    if poi_id not in engine.by_id:
        raise HTTPException(404, f"unknown poi {poi_id}")
    return engine.by_id[poi_id]


def _clock() -> dict:
    return dict(night=C.NIGHT, date=C.FESTIVAL_DATE, ts=C.ts_of(engine.minute), minute=engine.minute,
                running=clock.running, speed=clock.speed, day_start=C.ts_of(0), day_end=C.ts_of(C.DAY_MINUTES),
                day_minutes=C.DAY_MINUTES, step_minutes=1)


class ClockChange(BaseModel):
    running: bool | None = None
    time: str | None = None          # jump to this festival time
    speed: float | None = None       # festival minutes per real second


class NewScenario(BaseModel):
    kind: str
    poi_id: str
    start: str | None = None         # festival time; default is the next minute
    duration: int = 30               # minutes
    params: dict = {}


class Reset(BaseModel):
    script: str = "demo"             # "demo" loads the scripted incidents, "none" a normal day
    seed: int | None = None


@router.get("/clock")
def get_clock():
    with _lock:
        _sync()
        return _clock()


@router.post("/clock")
def set_clock(change: ClockChange):
    with _lock:
        if change.speed is not None:
            clock.set_speed(change.speed)
        if change.time is not None:
            clock.jump(_minute(change.time))
        if change.running is not None:
            clock.play() if change.running else clock.pause()
        _sync()
        return _clock()


@router.get("/pois")
def get_pois():
    """The monitored POIs in the shared `poi` shape (plus the map category)."""
    return [p.public() for p in engine.pois]


@router.get("/state")
def get_state():
    """Everything the dashboard needs for the current minute: each POI's counts, its
    learned baseline and alert level, and the active alerts."""
    with _lock:
        _sync()
        return dict(clock=_clock(), **engine.snapshot())


@router.get("/crowd")
def get_crowd(poi_id: str | None = None, start: str | None = None, end: str | None = None, step: int = 5):
    """Observed `crowd_point`s, one per `step` minutes."""
    with _lock:
        _sync()
        if poi_id:
            _poi(poi_id)
        if not 1 <= step <= 60:
            raise HTTPException(422, "step must be between 1 and 60 minutes")
        return engine.crowd_points(poi_id, _minute(start, 0), _minute(end), step)


@router.get("/series/{poi_id}")
def get_series(poi_id: str, start: str | None = None, end: str | None = None):
    """Minute-by-minute history of one POI with its learned baseline, for the chart."""
    with _lock:
        _sync()
        _poi(poi_id)
        return engine.series(poi_id, _minute(start, max(0, engine.minute - 120)), _minute(end))


@router.get("/alerts")
def get_alerts(status: str = "active"):
    """Alerts in the shared `alert` shape. status=active (default) or all. An active alert also has the
    queue wait in minutes at the place (queue_wait_min) and at the place guests are sent to
    (redirect_queue_wait_min)."""
    with _lock:
        _sync()
        return engine.alerts("all" if status == "all" else "active")


@router.get("/scenarios")
def get_scenarios():
    return [dict(s.public(), start_ts=C.ts_of(s.start), end_ts=C.ts_of(s.end)) for s in engine.scenarios]


@router.post("/scenarios")
def add_scenario(new: NewScenario):
    """Inject an incident. kind: clog, slow_service, outage, surge or exodus for a toilet,
    bar, food stand, experience or gate; surge, show_stopped or exodus for a stage."""
    with _lock:
        _sync()
        try:
            sc = engine.add_scenario(new.kind, _poi(new.poi_id).id, _minute(new.start), new.duration, new.params)
        except ValueError as err:
            raise HTTPException(422, str(err))
        return dict(sc.public(), start_ts=C.ts_of(sc.start), end_ts=C.ts_of(sc.end))


@router.delete("/scenarios/{scenario_id}")
def delete_scenario(scenario_id: str):
    with _lock:
        _sync()
        if not engine.remove_scenario(scenario_id):
            raise HTTPException(404, f"unknown scenario {scenario_id}")
        return dict(removed=scenario_id)


@router.post("/reset")
def reset(body: Reset):
    """Start the day again, with the scripted incidents or without any."""
    with _lock:
        if body.seed is not None:
            engine.seed = body.seed
        engine.scenarios[:] = demo_scenarios() if body.script == "demo" else []
        engine.reset()
        _sync()
        return dict(clock=_clock(), scenarios=len(engine.scenarios))


from . import zones_api  # noqa: E402,F401  adds the /live/zones and /live/cameras routes to the router
