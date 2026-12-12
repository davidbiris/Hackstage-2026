"""Loads the festival map (data/map, built by build_map.py) and picks the places Live ops monitors."""
import json
import zlib
from dataclasses import dataclass, field
from functools import lru_cache

from . import site

# How a throughput POI behaves. per_capita = visits per person on site per minute.
# All PLACEHOLDER values, sized so a toilet block sees about 20 people a minute at peak
# with 30,000 people on site.
TYPE_PARAMS = {
    "gate": dict(dwell=1.0, headroom=1.6, patience=None),
    "toilet": dict(per_capita=0.00093, dwell=4.0, headroom=1.6, patience=40),
    "bar": dict(per_capita=0.00037, dwell=2.0, headroom=1.5, patience=30),
    "cafe": dict(per_capita=0.00015, dwell=2.0, headroom=1.5, patience=20),
    "food": dict(per_capita=0.000067, dwell=3.0, headroom=1.6, patience=15),
    "experience": dict(per_capita=0.00010, dwell=10.0, headroom=1.5, patience=25),
}


@dataclass
class Poi:
    id: str
    name: str
    type: str            # gate, stage, bar, food, toilet, experience (the contract types)
    kind: str            # finer grain used for parameters: adds "cafe"
    category: str        # category id on the map (stage, cafe, partner, ...)
    x: float             # metres, as on the map
    y: float
    capacity: int = 0    # from the map; 0 where the map gives none
    params: dict = field(default_factory=dict)
    popularity: float = 1.0

    def public(self) -> dict:
        return dict(id=self.id, type=self.type, name=self.name, x=self.x, y=self.y,
                    capacity=self.capacity, category=self.category)


def load_pois() -> list[Poi]:
    raw = json.loads(site.MAP_FILE.read_text(encoding="utf-8"))["pois"]
    site.check({r["id"] for r in raw},
               {r["id"] for r in raw if r["type"] == "stage"}, {r["id"] for r in raw if r["type"] == "gate"})
    pois = []
    for r in raw:
        if r["type"] not in site.MONITORED_TYPES:
            continue          # shops, services, places outside the fence
        kind = "cafe" if r["category"] == "cafe" else r["type"]
        p = Poi(id=r["id"], name=r["name"], type=r["type"], kind=kind, category=r["category"],
                x=r["x"], y=r["y"], capacity=int(r.get("capacity") or 0))
        # stable per-POI popularity between 0.7 and 1.3
        p.popularity = 0.7 + 0.6 * (zlib.crc32(p.id.encode()) % 1000) / 1000
        p.params = dict(draw=site.STAGE_DRAW[p.id]) if kind == "stage" else dict(TYPE_PARAMS[kind])
        pois.append(p)
    return pois


@lru_cache(maxsize=1)
def _walk() -> tuple[dict, list]:
    w = json.loads(site.WALK_FILE.read_text(encoding="utf-8"))
    return {poi_id: i for i, poi_id in enumerate(w["ids"])}, w["minutes"]


def walk_minutes(a: Poi, b: Poi) -> float:
    """Walking minutes from a to b along the walkways."""
    index, minutes = _walk()
    return minutes[index[a.id]][index[b.id]]
