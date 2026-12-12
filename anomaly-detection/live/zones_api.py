"""The zones and cameras part of the /live API. It adds its routes to the router in api.py.

Read:   GET  /live/zones                          every zone and camera now
        GET  /live/zones/{zone_id}/series         one zone, minute by minute
        GET  /live/cameras                        every camera now
        GET  /live/people                         where everybody is now, for drawing them on the map
        GET  /live/audience                       the people at each set of a camera-counted stage (for the Wrapped)
        GET  /live/cameras/{camera_id}/series     one camera, minute by minute
Write:  POST /live/cameras/{camera_id}/crossings  a running counter reports people who crossed its line
        DELETE /live/cameras/{camera_id}/crossings   forget what was posted for that camera
        POST /live/zones/{zone_id}/count          set a zone to a known number of people
        POST /live/zones/forget                   forget everything that was posted or set by hand

Times are festival time "HH:MM", as everywhere in /live.
"""
from fastapi import HTTPException
from pydantic import BaseModel, Field

from . import config as C
from .api import _lock, _minute, _sync, clock, engine, router


class Crossings(BaseModel):
    entered: float = Field(0.0, ge=0)     # people who crossed in the camera's "in" direction since its last report
    left: float = Field(0.0, ge=0)        # people who crossed the other way
    ts: str | None = None                 # festival time they crossed at; default is now


class ZoneCount(BaseModel):
    count: float = Field(ge=0)
    ts: str | None = None                 # festival time of the head count; default is now


if engine.zones.start_minute:       # the dashboard opens at the moment the cameras start counting
    clock.jump(engine.zones.start_minute)


@router.get("/people")
def get_people():
    """How many people are in every zone, where each zone is on the map, what every camera has
    counted so far, and how the people no camera follows are spread over the other places."""
    with _lock:
        now = clock.now()
        engine.advance_to(now)
        simulated = {poi_id: rows[-1][0].count for poi_id, rows in engine.history.items() if rows}
        return dict(engine.zones.people(now, simulated),
                    seconds_per_second=clock.speed * 60.0 if clock.running else 0.0)


@router.get("/audience")
def get_audience():
    """For every set on a camera-counted stage: the people the cameras counted there during it.
    `people` is the most at one time and `others` that minus one, for "you were singing with X and
    N other people". The whole day is given at once; it does not wait for the clock."""
    with _lock:
        return dict(night=C.NIGHT, festival_date=C.FESTIVAL_DATE, sets=type(engine.zones).day_audiences())


def _zone(zone_id: str) -> str:
    if zone_id not in engine.zones.zone_by_id:
        raise HTTPException(404, f"unknown zone {zone_id}")
    return zone_id


def _camera(camera_id: str) -> str:
    if camera_id not in engine.zones.camera_by_id:
        raise HTTPException(404, f"unknown camera {camera_id}")
    return camera_id


def _target_minute(ts: str | None) -> int:
    """The minute a report belongs to. Without a time it is the minute now running, which the engine
    has not closed yet. A time in the past is allowed: the day is then replayed with it."""
    return min(engine.minute + 1, C.DAY_MINUTES - 1) if ts is None else _minute(ts)


def _took_effect(minute: int) -> None:
    if minute <= engine.minute:
        engine._replay()


@router.get("/zones")
def get_zones():
    """People in every zone, the flow in and out per minute, and what every camera counted, to the
    second. A camera fed by a clip also says which second of its video is on now (`clip.time`), so
    the dashboard can show it as the camera's live picture; `clip.video` is under /camera-clips/."""
    with _lock:
        now = clock.now()
        engine.advance_to(now)
        # how fast a live picture has to play: festival seconds per real second
        return dict(engine.zones.live(now), seconds_per_second=clock.speed * 60.0 if clock.running else 0.0)


@router.get("/zones/{zone_id}/series")
def get_zone_series(zone_id: str, start: str | None = None, end: str | None = None):
    with _lock:
        _sync()
        return engine.zones.zone_series(_zone(zone_id), _minute(start, max(0, engine.minute - 120)), _minute(end))


@router.post("/zones/{zone_id}/count")
def set_zone_count(zone_id: str, body: ZoneCount):
    """Set a zone to a known number of people, to take out the drift of hours of counting."""
    with _lock:
        _sync()
        minute = _target_minute(body.ts)
        engine.zones.store.set_count(_zone(zone_id), minute, body.count)
        _took_effect(minute)
        return dict(zone_id=zone_id, ts=C.ts_of(minute), count=body.count)


@router.post("/zones/forget")
def forget_posted():
    """Forget every posted crossing and every count set by hand. Clips are not affected."""
    with _lock:
        _sync()
        engine.zones.store.clear()
        engine._replay()
        return engine.zones.snapshot()


@router.get("/cameras")
def get_cameras():
    with _lock:
        now = clock.now()
        engine.advance_to(now)
        return engine.zones.live(now)["cameras"]


@router.get("/cameras/{camera_id}/series")
def get_camera_series(camera_id: str, start: str | None = None, end: str | None = None):
    with _lock:
        _sync()
        return engine.zones.camera_series(_camera(camera_id), _minute(start, max(0, engine.minute - 120)), _minute(end))


@router.post("/cameras/{camera_id}/crossings")
def add_crossings(camera_id: str, body: Crossings):
    """A counter reports the people who crossed its line since its last report."""
    with _lock:
        _sync()
        minute = _target_minute(body.ts)
        engine.zones.store.add(_camera(camera_id), minute, body.entered, body.left)
        _took_effect(minute)
        return dict(camera_id=camera_id, ts=C.ts_of(minute), entered=body.entered, left=body.left)


@router.delete("/cameras/{camera_id}/crossings")
def clear_crossings(camera_id: str):
    with _lock:
        _sync()
        engine.zones.store.clear(_camera(camera_id))
        engine._replay()
        return dict(cleared=camera_id)
