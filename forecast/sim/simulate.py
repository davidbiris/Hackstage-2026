"""Activity-based crowd simulation of one Nibiru 2026 night on the rebuilt map.

Each agent is one attendee profile (forecast/profiles/profiles.jsonl) from one Pukkelpop day, so
arrival and leaving times and the number of stages visited come from a real Wi-Fi trace. An agent:

  1. appears at its arrival point outside (parking, bus, train, camping or Costinești town) and
     walks in through a gate along the walkway graph;
  2. goes to each set in its chosen lineup, arriving 0-20 min before it starts and leaving in the
     last 10 min (the Pukkelpop logs cannot measure this, so these are stated assumptions);
  3. fills the gaps with needs: a drink, food, toilets, or something to do (experiences, partner
     stands, shops, or Center Stage). Where to go is a choice weighted by attractiveness and walking
     distance, with the distance decay fitted on Pukkelpop moves (-0.362 per 100 m);
  4. walks back out at its leaving time.

Outputs:
  forecast/model/crowd_forecast.json  crowd_point rows (contract shape): people per POI every 5 min
  forecast/sim/out/sim_day.js         agent tracks for the playback page (web/sim/)

Run:  python forecast/sim/simulate.py [--day day2] [--people 40000]
"""
import argparse
import collections
import heapq
import json
import math
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
MAP = ROOT / "data" / "map" / "nibiru_map.json"
DAY = ROOT / "data" / "lineup" / "nibiru_day.json"
PROFILES = ROOT / "forecast" / "profiles" / "profiles.jsonl"
BEHAVIOR = ROOT / "forecast" / "model" / "pukkelpop_behavior.json"
OUT = Path(__file__).resolve().parent / "out"
FORECAST = ROOT / "forecast" / "model" / "crowd_forecast.json"

T_START, T_END = 15 * 60, 28 * 60        # 15:00 to 04:00, minutes since midnight of the day
BIN = 5
KINDS = ["walk", "stage", "bar", "food", "toilet", "leisure", "idle"]
K = {k: i for i, k in enumerate(KINDS)}

ASSUMPTIONS = {
    "set_lead_min": [0, 20],          # arrive this long before a set starts
    "set_early_leave_min": [0, 10],   # leave this long before it ends
    "dwell_min": {"bar": [6, 14], "cafe": [5, 12], "food": [12, 25], "toilet": [4, 9],
                  "experience": [10, 30], "music": [10, 25], "sport": [10, 20], "partner": [5, 12],
                  "fashion": [4, 10], "stage-B": [15, 35]},
    "leisure_weight": {"experience": 1.5, "music": 1.0, "sport": 0.5, "partner": 0.6, "fashion": 0.4,
                       "stage-B": 1.0},
    "spot_jitter_m": 4.0,
    "arrival_node": {"car": "o_parking", "train": "o_train", "bus": "o_bus", "camping": "o_camp",
                     "walk from Costinești": "o_town"},
}


def hhmm(s):
    h, m = map(int, s.split(":"))
    return h * 60 + m + (24 * 60 if h < 10 else 0)


def clock(t):
    t = int(round(t)) % 1440
    return f"{t // 60:02d}:{t % 60:02d}"


class World:
    def __init__(self, rng):
        self.rng = rng
        m = json.loads(MAP.read_text(encoding="utf-8-sig"))
        self.pois = {p["id"]: p for p in m["pois"]}
        self.node_xy = {n["id"]: (n["x"], n["y"]) for n in m["graph"]["nodes"]}
        adj = collections.defaultdict(list)
        for e in m["graph"]["edges"]:
            adj[e["a"]].append((e["b"], e["length_m"]))
            adj[e["b"]].append((e["a"], e["length_m"]))
        self.ids = list(self.node_xy)
        self.dist, self.prev = {}, {}
        for s in self.ids:  # Dijkstra from every node (76 nodes: cheap)
            d, pv, pq = {s: 0.0}, {s: None}, [(0.0, s)]
            while pq:
                du, u = heapq.heappop(pq)
                if du > d[u]:
                    continue
                for v, w in adj[u]:
                    if du + w < d.get(v, 1e18):
                        d[v], pv[v] = du + w, u
                        heapq.heappush(pq, (du + w, v))
            self.dist[s], self.prev[s] = d, pv
        beh = json.loads(BEHAVIOR.read_text(encoding="utf-8-sig"))
        self.beta_dist = beh["choice_model"]["features"]["distance_per_100m"]["beta"]  # per 100 m
        cats = lambda *c: [p for p in self.pois.values() if p["category"] in c and "VIP" not in p["name"]]
        self.choice_sets = {
            "bar": cats("bar", "cafe"), "food": cats("food"), "toilet": cats("toilet"),
            "leisure": cats("experience", "music", "sport", "partner", "fashion") + [self.pois["stage-B"]],
        }

    def path(self, a, b):
        out, n = [], b
        while n is not None:
            out.append(n)
            n = self.prev[a][n]
        return out[::-1]

    def spot(self, poi):
        """A standing point for one visitor: inside the footprint if there is one, else near the stand."""
        r = self.rng
        fp = poi.get("footprint")
        if fp:
            xs, ys = [p[0] for p in fp], [p[1] for p in fp]
            for _ in range(30):
                x, y = r.uniform(min(xs), max(xs)), r.uniform(min(ys), max(ys))
                if inside(fp, x, y):
                    return x, y
        fc = poi.get("footprint_circle")
        if fc:
            a, rad = r.uniform(0, 2 * math.pi), fc["r"] * math.sqrt(r.random())
            return fc["x"] + rad * math.cos(a), fc["y"] + rad * math.sin(a)
        j = ASSUMPTIONS["spot_jitter_m"]
        return poi["x"] + r.normal(0, j / 2), poi["y"] + r.normal(0, j / 2)


def inside(poly, x, y):
    c = False
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1 + 1e-12) + x1:
            c = not c
    return c


class Agent:
    def __init__(self, W, prof, slots):
        self.W, self.p, self.r = W, prof, W.rng
        self.speed = prof["walk_speed_mps"] * 60  # m per minute
        self.t = float(hhmm(prof["arrive"]))
        self.leave = float(hhmm(prof["leave"]))
        self.home = ASSUMPTIONS["arrival_node"][prof["arrival_mode"]]
        self.node = self.home
        self.xy = W.node_xy[self.home]
        self.segs, self.visits = [], []
        self.sets = sorted((slots[s] for s in prof["chosen_lineup"]), key=lambda s: s["t0"])
        self.next_drink = self.t + self.r.exponential(60 / max(prof["drinks_per_hour"], 0.05))
        self.next_toilet = self.t + prof["toilet_interval_min"] * self.r.uniform(0.6, 1.2)
        span = max(self.leave - self.t, 60)
        self.meals = sorted(self.t + self.r.uniform(0.15, 0.85) * span for _ in range(prof["meals"]))

    # --- movement ---------------------------------------------------------
    def walk_to(self, node, xy):
        nodes = self.W.path(self.node, node)
        pts = [self.xy] + [self.W.node_xy[n] for n in nodes] + [xy]
        length = sum(math.dist(a, b) for a, b in zip(pts, pts[1:]))
        dur = length / self.speed
        if dur > 0.05:
            self.segs.append((self.t, self.t + dur, K["walk"], pts))
        self.t += dur
        self.node, self.xy = node, xy

    def stay(self, until, kind, poi_id=None):
        if until <= self.t:
            return
        self.segs.append((self.t, until, K[kind], [self.xy]))
        if poi_id:
            self.visits.append((poi_id, self.t, until))
        self.t = until

    # --- choices ----------------------------------------------------------
    def pick(self, need):
        cands = self.W.choice_sets[need]
        d = np.array([self.W.dist[self.node][c["node"]] + c["node_dist_m"] for c in cands])
        if need == "leisure":
            # bigger attractions pull more people: weight × sqrt(capacity / 100)
            w = np.array([ASSUMPTIONS["leisure_weight"].get(c["id"] if c["id"] == "stage-B" else c["category"], 0.5)
                          * math.sqrt((c.get("capacity") or 30) / 100) for c in cands])
        else:
            w = np.ones(len(cands))
        u = self.W.beta_dist * d / 100 + np.log(w)
        pr = np.exp(u - u.max())
        return cands[self.r.choice(len(cands), p=pr / pr.sum())]

    def do(self, need, until):
        poi = self.pick(need)
        key = "stage-B" if poi["id"] == "stage-B" else poi["category"]
        lo, hi = ASSUMPTIONS["dwell_min"][key]
        xy = self.W.spot(poi)
        walk = (self.W.dist[self.node][poi["node"]] + poi["node_dist_m"]) / self.speed
        dwell = min(self.r.uniform(lo, hi), until - self.t - walk)
        if dwell < 2:
            return False
        self.walk_to(poi["node"], xy)
        kind = {"bar": "bar", "food": "food", "toilet": "toilet"}.get(need, "leisure")
        self.stay(self.t + dwell, kind, poi["id"])
        if need == "bar":
            self.next_drink = self.t + self.r.exponential(60 / max(self.p["drinks_per_hour"], 0.05))
            self.next_toilet = min(self.next_toilet, self.t + self.r.uniform(20, 60))
        elif need == "toilet":
            self.next_toilet = self.t + self.p["toilet_interval_min"] * self.r.uniform(0.7, 1.3)
        elif need == "food":
            self.meals.pop(0)
        return True

    def fill(self, until):
        """Spend the time until `until` on needs and things to do, then wait where you are."""
        while until - self.t > 6:
            if self.t >= self.next_toilet:
                need = "toilet"
            elif self.meals and self.t >= self.meals[0]:
                need = "food"
            elif self.t >= self.next_drink:
                need = "bar"
            else:
                need = "leisure"
            if not self.do(need, until):
                break
        self.stay(until, "idle")

    # --- the night ----------------------------------------------------------
    def run(self):
        for s in self.sets:
            if s["t1"] <= self.t + 5 or s["t0"] >= self.leave:
                continue
            stage = self.W.pois[s["stage_id"]]
            xy = self.W.spot(stage)
            walk = (self.W.dist[self.node][stage["node"]] + stage["node_dist_m"]) / self.speed
            target = s["t0"] - self.r.uniform(*ASSUMPTIONS["set_lead_min"])
            self.fill(min(target - walk, self.leave))
            self.walk_to(stage["node"], xy)
            end = min(s["t1"] - self.r.uniform(*ASSUMPTIONS["set_early_leave_min"]), self.leave)
            self.stay(max(end, self.t + 5), "stage", stage["id"])
        home_walk = self.W.dist[self.node][self.home] / self.speed
        self.fill(self.leave - home_walk)
        self.walk_to(self.home, self.W.node_xy[self.home])
        return self


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--day", default="day2", help="which Pukkelpop day's devices become tonight's crowd")
    ap.add_argument("--people", type=int, default=40000, help="people through the gates tonight (sets the scale)")
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    rng = np.random.default_rng(a.seed)
    W = World(rng)
    day = json.loads(DAY.read_text(encoding="utf-8-sig"))
    slots = {s["id"]: dict(s, t0=hhmm(s["start"]), t1=hhmm(s["end"])) for s in day["slots"]}
    profiles = [json.loads(l) for l in open(PROFILES, encoding="utf-8") if f'"day": "{a.day}"' in l]
    agents = [Agent(W, p, slots).run() for p in profiles]
    scale = a.people / len(agents)
    print(f"{len(agents)} agents from Pukkelpop {a.day}; 1 agent = {scale:.2f} people")

    # ---- crowd forecast: people per POI at the middle of every 5-min bin -----------------------
    bins = np.arange(T_START, T_END, BIN)
    occ = collections.defaultdict(lambda: np.zeros(len(bins)))
    inflow = collections.defaultdict(lambda: np.zeros(len(bins)))
    outflow = collections.defaultdict(lambda: np.zeros(len(bins)))
    for ag in agents:
        for poi, t0, t1 in ag.visits:
            i0 = np.searchsorted(bins + BIN / 2, t0)
            i1 = np.searchsorted(bins + BIN / 2, t1)
            occ[poi][i0:i1] += 1
            if T_START <= t0 < T_END:
                inflow[poi][int((t0 - T_START) // BIN)] += 1
            if T_START <= t1 < T_END:
                outflow[poi][int((t1 - T_START) // BIN)] += 1
    on_site = np.zeros(len(bins))
    walking = np.zeros(len(bins))
    for ag in agents:
        for t0, t1, k, _ in ag.segs:
            i0, i1 = np.searchsorted(bins + BIN / 2, t0), np.searchsorted(bins + BIN / 2, t1)
            on_site[i0:i1] += 1
            if k == K["walk"]:
                walking[i0:i1] += 1
    lineup_version = max((s.get("lineup_version", 1) for s in day["slots"]), default=1)
    rows = []
    for poi in sorted(occ):
        for i, b in enumerate(bins):
            c = occ[poi][i] * scale
            if c or inflow[poi][i] or outflow[poi][i]:
                rows.append({"poi_id": poi, "ts": clock(b), "count": int(round(c)),
                             "inflow": int(round(inflow[poi][i] * scale)), "outflow": int(round(outflow[poi][i] * scale)),
                             "kind": "forecast", "lineup_version": lineup_version})
    caps = {pid: W.pois[pid].get("capacity") for pid in occ}
    peaks = sorted(((occ[p].max() * scale, p) for p in occ), reverse=True)
    forecast = {
        "about": "Forecast people per POI every 5 minutes for the demo day, from the agent simulation.",
        "day": day["label"], "lineup_version": lineup_version, "bin_minutes": BIN,
        "people_through_gates": a.people, "agents": len(agents), "people_per_agent": round(scale, 3),
        "source_pukkelpop_day": a.day, "assumptions": ASSUMPTIONS,
        "totals": {"ts": [clock(b) for b in bins], "on_site": (on_site * scale).round().astype(int).tolist(),
                   "walking": (walking * scale).round().astype(int).tolist()},
        "crowd_points": rows,
    }
    FORECAST.write_text(json.dumps(forecast, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # ---- playback tracks: times ×10 (0.1 min), coordinates ×10 (decimetres) ------------------
    tracks = []
    for ag in agents:
        flat = []
        for t0, t1, k, pts in ag.segs:
            flat += [round(t0 * 10), round(t1 * 10), k, len(pts)]
            for x, y in pts:
                flat += [round(x * 10), round(y * 10)]
        tracks.append(flat)
    sim = {"meta": {"day": day["label"], "t_start": T_START, "t_end": T_END, "kinds": KINDS,
                    "people_per_agent": round(scale, 3), "agents": len(agents), "source_pukkelpop_day": a.day,
                    "slots": [{k: s[k] for k in ("id", "stage_id", "artist", "start", "end", "t0", "t1")} for s in slots.values()],
                    "stage_caps": {p: W.pois[p]["capacity"] for p in ("stage-A", "stage-B", "stage-C", "stage-D")},
                    "series": {"bins": bins.tolist(),
                               "poi": {p: (occ[p] * scale).round().astype(int).tolist() for p in sorted(occ)},
                               "on_site": (on_site * scale).round().astype(int).tolist(),
                               "walking": (walking * scale).round().astype(int).tolist()}},
           "tracks": tracks}
    OUT.mkdir(parents=True, exist_ok=True)
    txt = json.dumps(sim, separators=(",", ":"))
    (OUT / "sim_day.js").write_text("window.NIBIRU_SIM = " + txt + ";\n", encoding="utf-8")

    print(f"peak on site {int(on_site.max() * scale)} people at {clock(bins[on_site.argmax()])}; "
          f"peak walking {int(walking.max() * scale)}")
    print("busiest POIs (peak people / capacity):")
    for c, p in peaks[:14]:
        cap = caps.get(p)
        print(f"  {p:22s} {W.pois[p]['name'][:30]:30s} peak {int(c):6d} at {clock(bins[occ[p].argmax()])}"
              + (f"  cap {cap}  ({c / cap:.0%})" if cap else ""))
    print(f"wrote {FORECAST.relative_to(ROOT)} ({len(rows)} crowd_points) and {OUT.relative_to(ROOT)}/sim_day.js "
          f"({len(txt) / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
