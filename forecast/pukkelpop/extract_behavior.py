"""Extract crowd behaviour from the Pukkelpop 2012 Wi-Fi logs, using arrivals and moves only.

Why not exits: the raw "O" (out of range) lines are written in bulk dumps at the end of each
detector scan round (every 10-50 min), so their timestamps say when the dump ran, not when the
person left. "I" (in range) lines are logged at the real moment a device is first heard, so this
script builds everything from I lines:

  stop       a device's I at a stage detector that is not followed by an I at another detector
             within MIN_STOP_S (so it is not just someone walking past)
  departure  the device's next I at any other detector, minus the walk there
  move       two consecutive stops at different stages

From these it measures, per festival day:
  - when people arrive at and leave the festival (first / last I of each device)
  - when people arrive at a stage relative to the start of a set
  - when people leave a stage relative to the end of the set
  - a multinomial-logit stage choice model fitted on every move

Output: forecast/model/pukkelpop_behavior.json and plots in forecast/pukkelpop/plots/.
Run:    python forecast/pukkelpop/extract_behavior.py
"""
import collections
import datetime as dt
import json
import math
from pathlib import Path

import numpy as np
from scipy import optimize

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "pukkelpop" / "Raw"
OUT_JSON = ROOT / "forecast" / "model" / "pukkelpop_behavior.json"
PLOTS = Path(__file__).resolve().parent / "plots"
DAYS = ["day1", "day2", "day3"]
STAGES = ["Boiler", "Castello", "Club", "Dance", "Main", "Marquee", "Shelter", "Wablief"]
ENTRANCE = "Ingang"
WALK_MPS = 1.2
MIN_STOP_S = 5 * 60          # a stage stop needs no detection elsewhere for 5 minutes
TRACK_MIN_I = 3              # a "tracked" device has >= 3 I lines ...
TRACK_MIN_DETS = 2           # ... at >= 2 detectors; ~73% of ids are heard once and say nothing about movement
STARTS_SOON_MIN = 20         # "a set starts within 20 min of arriving"
ENDS_SOON_MIN = 15           # "the set ends within 15 min of arriving"


def clock(ts):
    """Raw stamps are local festival time when read as UTC (README: system time at GMT+2)."""
    return dt.datetime.fromtimestamp(ts, dt.timezone.utc)


def parse_local(s):
    return dt.datetime.strptime(s.strip('"'), "%Y-%m-%d %H:%M:%S").replace(tzinfo=dt.timezone.utc).timestamp()


def load_day(day):
    dets, events = {}, collections.defaultdict(list)
    for f in sorted((RAW / day).glob("*-anon")):
        parts = f.name.split("-")
        name, lat, lon = parts[0], float(parts[1]), float(parts[2])
        rows = []
        with open(f) as fh:
            for line in fh:
                p = line.split()
                if len(p) >= 3 and p[1] == "I":
                    rows.append((int(p[0]), p[2]))
        if not rows:
            continue
        dets[name] = (lat, lon)
        for t, mac in rows:
            events[mac].append((t, name))
    for v in events.values():
        v.sort()
    n_all = len(events)
    events = {m: ev for m, ev in events.items()
              if len(ev) >= TRACK_MIN_I and len({d for _, d in ev}) >= TRACK_MIN_DETS}
    sched = {}
    for s in STAGES:
        f = RAW / day / f"{s}_schedule.txt"
        if f.exists() and s in dets:
            sets = []
            for line in f.read_text().splitlines()[1:]:
                if line.strip():
                    a, b = line.split(",")
                    sets.append((parse_local(a), parse_local(b)))
            if sets:
                sched[s] = sorted(sets)
    return dets, events, sched, n_all


def dist_m(dets, a, b):
    (la1, lo1), (la2, lo2) = dets[a], dets[b]
    x = math.radians(lo2 - lo1) * math.cos(math.radians((la1 + la2) / 2)) * 6371000
    y = math.radians(la2 - la1) * 6371000
    return math.hypot(x, y)


def set_at(sets, t):
    """(start, end) of the set playing at t, else None."""
    for a, b in sets:
        if a <= t < b:
            return a, b
    return None


def next_start(sets, t):
    for a, b in sets:
        if a >= t:
            return a
    return None


def analyse_day(day):
    dets, events, sched, n_all = load_day(day)
    stages = [s for s in STAGES if s in sched]
    # stages with a real running order (Boiler's schedule is one all-day slot) for set-timing statistics
    timed = {s for s in stages if len(sched[s]) > 1}
    first_set = min(a for s in stages for a, _ in sched[s])
    last_end = max(b for s in stages for _, b in sched[s])
    walk = {(a, b): dist_m(dets, a, b) / WALK_MPS for a in dets for b in dets}

    first_seen, last_seen = [], []
    arrive_rel_start, depart_rel_end = [], []
    moves = []  # (from, to, departure time)
    stops_per_device = []
    for mac, ev in events.items():
        first_seen.append(ev[0][0])
        last_seen.append(ev[-1][0])
        stops = []
        for i, (t, d) in enumerate(ev):
            if d not in sched:
                continue
            nxt = next(((t2, d2) for t2, d2 in ev[i + 1:] if d2 != d), None)
            if nxt and nxt[0] - t < MIN_STOP_S:
                continue  # walked past
            if stops and stops[-1][1] == d and nxt and stops[-1][2] == nxt:
                continue  # repeated I at the same stage within one stop
            dep = nxt[0] - walk[(d, nxt[1])] if nxt else None
            stops.append((t, d, nxt, dep))
        stops_per_device.append(len(stops))
        for t, d, nxt, dep in stops:
            if d not in timed:
                continue
            playing = set_at(sched[d], t)
            ns = next_start(sched[d], t)
            if playing:
                arrive_rel_start.append((t - playing[0]) / 60)
            elif ns is not None and ns - t <= 3600:
                arrive_rel_start.append((t - ns) / 60)
            if dep is not None and dep > t:
                # the set they came for: playing on arrival, or the next one if it starts within the hour
                target = playing or next(((a, b) for a, b in sched[d] if 0 <= a - t <= 3600), None)
                if target and dep >= target[0]:
                    depart_rel_end.append((dep - target[1]) / 60)
        for (t1, d1, _, dep1), (t2, d2, _, _) in zip(stops, stops[1:]):
            if d1 != d2 and dep1 is not None and t1 < dep1 <= t2:
                moves.append((d1, d2, dep1))
    return dict(day=day, dets=dets, sched=sched, stages=stages, walk=walk, first_set=first_set, last_end=last_end,
                first_seen=np.array(first_seen), last_seen=np.array(last_seen),
                arrive_rel_start=np.array(arrive_rel_start), depart_rel_end=np.array(depart_rel_end),
                moves=moves, stops_per_device=np.array(stops_per_device), n_devices=len(events), n_all=n_all)


def choice_rows(D):
    """One row per (move, alternative). Features are evaluated at the time the walker would arrive."""
    size = {}
    # stage attractiveness proxy: log of distinct devices that stopped there that day
    stop_counts = collections.Counter(b for _, b, _ in D["moves"]) + collections.Counter(a for a, _, _ in D["moves"])
    for s in D["stages"]:
        size[s] = math.log(max(stop_counts[s], 1))
    mean_size = np.mean(list(size.values()))
    X, chosen, group = [], [], []
    for g, (a, b, dep) in enumerate(D["moves"]):
        for c in D["stages"]:
            if c == a:
                continue
            t_arr = dep + D["walk"][(a, c)]
            playing = set_at(D["sched"][c], t_arr)
            ns = next_start(D["sched"][c], t_arr)
            starts_soon = ns is not None and ns - t_arr <= STARTS_SOON_MIN * 60 and not playing
            ends_soon = bool(playing) and playing[1] - t_arr <= ENDS_SOON_MIN * 60
            X.append([D["walk"][(a, c)] * WALK_MPS / 100, float(bool(playing) and not ends_soon),
                      float(starts_soon), float(ends_soon), size[c] - mean_size])
            chosen.append(c == b)
            group.append(g)
    return np.array(X), np.array(chosen), np.array(group)


FEATURES = ["distance_per_100m", "set_playing", "set_starts_within_20min", "set_ends_within_15min", "log_stage_size"]


def fit_mnl(X, y, g):
    n_groups = g.max() + 1

    def nll(beta):
        u = X @ beta
        m = np.full(n_groups, -np.inf)
        np.maximum.at(m, g, u)
        e = np.exp(u - m[g])
        s = np.zeros(n_groups)
        np.add.at(s, g, e)
        p = e / s[g]
        ll = np.sum(np.log(p[y]))
        resid = y - p
        grad = X.T @ resid
        return -ll, -grad

    r = optimize.minimize(nll, np.zeros(X.shape[1]), jac=True, method="BFGS")
    beta = r.x
    se = np.sqrt(np.clip(np.diag(r.hess_inv), 0, None))
    ll0 = -np.sum(np.log(np.bincount(g)))  # equal shares
    return beta, se, -r.fun, ll0


def hist(values, lo, hi, step):
    edges = np.arange(lo, hi + step, step)
    h, _ = np.histogram(np.clip(values, lo, hi - 1e-9), edges)
    return edges[:-1].tolist(), (h / max(h.sum(), 1)).round(5).tolist()


def main():
    days = [analyse_day(d) for d in DAYS]
    for D in days:
        print(f"{D['day']}: {D['n_devices']} tracked of {D['n_all']} ids, stages {D['stages']}, {len(D['moves'])} moves")

    # festival arrival / leaving, relative to the first set start and the last set end of the day
    arr = np.concatenate([(D["first_seen"] - D["first_set"]) / 3600 for D in days])
    # day 3 logs stop around 22:40, long before the last set ends, so it cannot show when people leave
    lea = np.concatenate([(D["last_seen"] - D["last_end"]) / 3600 for D in days if D["day"] != "day3"])
    arr_x, arr_p = hist(arr, -3, 15, 0.25)
    lea_x, lea_p = hist(lea, -15, 3, 0.25)
    st_x, st_p = hist(np.concatenate([D["arrive_rel_start"] for D in days]), -60, 90, 5)
    de_x, de_p = hist(np.concatenate([D["depart_rel_end"] for D in days]), -90, 60, 5)

    Xs, ys, gs, off = [], [], [], 0
    for D in days:
        X, y, g = choice_rows(D)
        Xs.append(X); ys.append(y); gs.append(g + off); off += g.max() + 1
    X, y, g = np.vstack(Xs), np.concatenate(ys), np.concatenate(gs)
    beta, se, ll, ll0 = fit_mnl(X, y, g)
    print("choice model (multinomial logit):")
    for f, b, s in zip(FEATURES, beta, se):
        print(f"  {f:26s} {b:7.3f}  (se {s:.3f})")
    print(f"  moves {off}, log-lik {ll:.0f} vs equal-shares {ll0:.0f}, McFadden R² {1 - ll / ll0:.3f}")

    spd = np.concatenate([D["stops_per_device"] for D in days])
    arrive = np.concatenate([D["arrive_rel_start"] for D in days])
    depart = np.concatenate([D["depart_rel_end"] for D in days])
    out = {
        "source": "Pukkelpop 2012 Wi-Fi detector logs (Bonné et al. 2013), raw I lines only",
        "method": __doc__.strip().split("\n\n")[1].replace("\n", " "),
        "days": [{"day": D["day"], "device_ids": D["n_all"], "tracked_devices": D["n_devices"],
                  "stages": D["stages"], "moves": len(D["moves"]),
                  "first_set": clock(D["first_set"]).strftime("%H:%M"), "last_set_end": clock(D["last_end"]).strftime("%H:%M")}
                 for D in days],
        "festival_arrival": {
            "unit": "share of devices first seen per 15 min, hours relative to the first set of the day",
            "hours": arr_x, "share": arr_p,
            "median_hours": round(float(np.median(arr)), 2)},
        "festival_leaving": {
            "unit": "share of devices last seen per 15 min, hours relative to the end of the last set (days 1-2)",
            "hours": lea_x, "share": lea_p,
            "median_hours": round(float(np.median(lea)), 2)},
        "stage_arrival_vs_set_start": {
            "unit": "share of stage arrivals per 5 min, minutes relative to the set start (negative = before)",
            "minutes": st_x, "share": st_p,
            "share_before_start": round(float(np.mean(arrive < 0)), 3),
            "median_min": round(float(np.median(arrive)), 1),
            "usable": False,
            "note": ("Flat over the whole set cycle: stage arrivals in these logs do not cluster around set "
                     "starts for any time shift of the schedule (tested -3 h to +3 h). Detector range covers "
                     "walkways, and arrivals vanish for 3-5 min before every exit dump. Do not use this to "
                     "drive schedule response; use explicit assumptions instead.")},
        "stage_departure_vs_set_end": {
            "unit": "share of stage departures per 5 min, minutes relative to the set end (negative = before)",
            "minutes": de_x, "share": de_p,
            "share_before_end": round(float(np.mean(depart < 0)), 3),
            "median_min": round(float(np.median(depart)), 1),
            "usable": False,
            "note": "Same limits as stage arrivals; the spike above +60 min is people staying on for later sets."},
        "stage_stops_per_device": {
            "mean": round(float(spd.mean()), 2),
            "share_by_count": {str(k): round(float(np.mean(spd == k)), 3) for k in range(0, 8)},
            "note": "Lower bound: a device is only counted where a detector heard it."},
        "choice_model": {
            "type": "multinomial logit over the stages open that day; P(stage) ∝ exp(Σ beta·feature)",
            "features": {f: {"beta": round(float(b), 4), "se": round(float(s), 4)} for f, b, s in zip(FEATURES, beta, se)},
            "feature_notes": {
                "distance_per_100m": "walking distance from the current stage, per 100 m",
                "set_playing": "a set is playing when the walker would arrive (and not ending within 15 min)",
                "set_starts_within_20min": "no set playing on arrival, but one starts within 20 min",
                "set_ends_within_15min": "a set is playing on arrival but ends within 15 min",
                "log_stage_size": "log of moves touching that stage that day, centred; stands in for stage size / lineup pull",
            },
            "usable": {"distance_per_100m": True, "log_stage_size": True, "set_playing": False,
                       "set_starts_within_20min": False, "set_ends_within_15min": False},
            "note": ("Distance and stage size are strong and stable. The schedule terms are near zero for "
                     "the same reasons stage arrival timing is flat, so they are not evidence that set "
                     "times do not matter; the logs cannot see it."),
            "moves": int(off),
            "log_likelihood": round(float(ll), 1),
            "log_likelihood_equal_shares": round(float(ll0), 1),
            "mcfadden_r2": round(float(1 - ll / ll0), 4),
        },
        "params": {"walk_speed_mps": WALK_MPS, "min_stop_s": MIN_STOP_S},
    }
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    print("wrote", OUT_JSON.relative_to(ROOT))
    plot(days, arr, lea, arrive, depart, out)


def plot(days, arr, lea, arrive, depart, out):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    PLOTS.mkdir(exist_ok=True)
    ink, pink, purple = "#2a1030", "#e5007e", "#6b0f73"
    fig, ax = plt.subplots(2, 2, figsize=(13, 8))
    for D, c in zip(days, ["#e5007e", "#6b0f73", "#c08ad0"]):
        h = (D["first_seen"] - D["first_set"]) / 3600
        ax[0, 0].hist(h, bins=np.arange(-3, 15.25, .25), histtype="step", lw=1.6, color=c,
                      label=f"{D['day']} (first set {clock(D['first_set']):%H:%M})", density=True)
        h2 = (D["last_seen"] - D["last_end"]) / 3600
        if D["day"] == "day3":
            continue  # logs stop before the end of the day
        ax[0, 1].hist(h2, bins=np.arange(-15, 3.25, .25), histtype="step", lw=1.6, color=c, label=D["day"], density=True)
    ax[0, 0].set_title("Arriving at the festival (device first heard)", loc="left")
    ax[0, 0].set_xlabel("hours after the first set of the day"); ax[0, 0].legend(fontsize=8)
    ax[0, 1].set_title("Leaving the festival (device last heard)", loc="left")
    ax[0, 1].set_xlabel("hours relative to the end of the last set"); ax[0, 1].legend(fontsize=8)
    ax[1, 0].hist(np.clip(arrive, -60, 89.9), bins=np.arange(-60, 95, 5), color=purple, alpha=.85)
    ax[1, 0].axvline(0, color=pink, lw=1.5)
    ax[1, 0].set_title("Arriving at a stage vs the set start · flat: schedule not visible in the logs",
                       loc="left")
    ax[1, 0].set_xlabel("minutes relative to set start")
    ax[1, 1].hist(np.clip(depart, -90, 59.9), bins=np.arange(-90, 65, 5), color=purple, alpha=.85)
    ax[1, 1].axvline(0, color=pink, lw=1.5)
    ax[1, 1].set_title("Leaving a stage vs the set end · same limits (spike: stays for later sets)",
                       loc="left")
    ax[1, 1].set_xlabel("minutes relative to set end")
    for a in ax.flat:
        a.grid(alpha=.2); a.tick_params(colors=ink)
    fig.suptitle("Pukkelpop 2012 · behaviour from arrivals and moves (exit dumps ignored)", x=.01, ha="left")
    fig.tight_layout()
    fig.savefig(PLOTS / "behavior.png", dpi=110)
    print("wrote", (PLOTS / "behavior.png").relative_to(ROOT))


if __name__ == "__main__":
    main()
