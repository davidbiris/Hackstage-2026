"""Give every tracked Pukkelpop device a simulated Nibiru 2026 attendee profile.

Real (observed, from the Pukkelpop 2012 Wi-Fi logs, see forecast/pukkelpop/README.md):
  device id, festival day, arrival time, leaving time, number of stage stops, stage loyalty,
  which stage sizes the device favoured. Times are mapped from the Pukkelpop day onto the
  Nibiru demo day by lining up "first set" and "last set end".
Real (Nibiru 2026): artists, the festival or venue each was announced for, Spotify monthly
  listeners, followers and top cities (data/lineup/artists.json).
Simulated, with every assumption in ASSUMPTIONS below: taste, favourite artists, the chosen
  lineup for the demo day, group, origin, arrival mode, ticket, age band, and break habits.

The chosen lineup always fits inside the device's real presence window and its size follows the
device's real number of stage stops, so a profile never contradicts the movement it is attached to.

Run:  python forecast/profiles/build_profiles.py
Out:  forecast/profiles/profiles.jsonl (one profile per line) and profiles_summary.json
"""
import collections
import datetime as dt
import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "forecast" / "pukkelpop"))
import extract_behavior as pp  # noqa: E402

ARTISTS = ROOT / "data" / "lineup" / "artists.json"
DAY = ROOT / "data" / "lineup" / "nibiru_day.json"
OUT = Path(__file__).resolve().parent
SEED = 2026

# Pukkelpop stages by crowd size (biggest first): used to read whether a device chased the
# headliner stage or hung around the small ones.
PP_STAGE_RANK = {"Main": 0, "Marquee": 1, "Dance": 2, "Boiler": 3, "Castello": 4, "Club": 5, "Shelter": 6, "Wablief": 7}

ASSUMPTIONS = {
    "taste_concentration": 1.5,       # Dirichlet α = floor + base share × genres × this; low = one-genre people
    "taste_floor": 0.25,              # every genre keeps some chance of being liked
    "favourite_popularity_power": 0.7, # P(favourite) ∝ taste[genre] × ro_listeners^power
    "favourites_min_max": [2, 8],
    "ro_listeners_when_missing": 5000,  # popularity floor for artists with no usable Spotify match
    "group_size_shares": {"1": 0.14, "2": 0.34, "3": 0.18, "4": 0.18, "5": 0.08, "6": 0.08},
    "origin_shares": {"Bucharest": 0.38, "other Romania": 0.37, "Constanța county": 0.08, "abroad": 0.17},
    "arrival_mode_shares": {"car": 0.40, "train": 0.12, "bus": 0.10, "camping": 0.10, "walk from Costinești": 0.28},
    "age_band_shares": {"16-17": 0.07, "18-24": 0.43, "25-34": 0.32, "35-44": 0.12, "45+": 0.06},
    "drinks_per_hour_range": [0.2, 1.3],
    "meals_range": [0, 2],
    "toilet_interval_min_range": [60, 150],
    "app_user_share": 0.65,
    "walk_speed_mps_range": [1.0, 1.4],
    "must_see_bonus": 3.0,             # favourite playing today gets this many times the score
    "ticketed_venue_bonus": 4.0,       # sets at a venue you paid for come first (score × billing × this)
    "arena_ticket_base": 0.40,         # share holding a ticket for the Arena festival that night
    "arena_ticket_big_stage_bonus": 0.15,  # extra if the device spent most stops at Pukkelpop's two big stages
    "arena_ticket_taste_pull": 0.4,    # ticket holders' taste moves this far towards the festival's genre
    "beraria_ticket_base": 0.06, "beraria_ticket_per_taste": 0.8,   # + 0.8 × manele/party taste
    "fool_ticket_base": 0.02, "fool_ticket_per_taste": 0.6,         # small seated room
}


def hhmm_to_min(s):
    h, m = map(int, s.split(":"))
    return h * 60 + m + (24 * 60 if h < 10 else 0)  # times before 10:00 belong to the night after


def min_to_hhmm(x):
    x = int(round(x)) % (24 * 60)
    return f"{x // 60:02d}:{x % 60:02d}"


def choice(rng, shares):
    keys = list(shares)
    p = np.array([shares[k] for k in keys], float)
    return keys[rng.choice(len(keys), p=p / p.sum())]


def device_traces():
    """Tracked devices with their real timing, per Pukkelpop day."""
    out = []
    for day in pp.DAYS:
        dets, events, sched, _ = pp.load_day(day)
        stages = [s for s in pp.STAGES if s in sched]
        first_set = min(a for s in stages for a, _ in sched[s])
        last_end = max(b for s in stages for _, b in sched[s])
        for mac, ev in events.items():
            stops = []
            for i, (t, d) in enumerate(ev):
                if d not in sched:
                    continue
                nxt = next((t2 for t2, d2 in ev[i + 1:] if d2 != d), None)
                if nxt is not None and nxt - t < pp.MIN_STOP_S:
                    continue
                if stops and stops[-1][1] == d:
                    continue
                stops.append((t, d))
            stage_names = [d for _, d in stops]
            loyalty = (max(collections.Counter(stage_names).values()) / len(stage_names)) if stage_names else None
            big = np.mean([PP_STAGE_RANK[d] <= 1 for d in stage_names]) if stage_names else None
            out.append(dict(device_id=mac, pp_day=day, first=ev[0][0], last=ev[-1][0], first_set=first_set,
                            last_end=last_end, n_stops=len(stops), loyalty=loyalty, big_stage_share=big))
    return out


def main():
    rng = np.random.default_rng(SEED)
    artists = json.loads(ARTISTS.read_text(encoding="utf-8"))
    day = json.loads(DAY.read_text(encoding="utf-8"))
    A = {a["id"]: a for a in artists}
    genres = sorted({a["genre"] for a in artists})
    gi = {g: i for i, g in enumerate(genres)}

    # genre base weights: Romanian listening across the whole 2026 roster
    for a in artists:  # artists with no usable Spotify match get a small floor
        a["ro_index"] = a["ro_listeners"] if a["ro_listeners"] else ASSUMPTIONS["ro_listeners_when_missing"]
    ro = np.array([a["ro_index"] for a in artists], float)
    base = np.zeros(len(genres))
    for a, r in zip(artists, ro):
        base[gi[a["genre"]]] += r
    base = base / base.sum()
    pop = ro ** ASSUMPTIONS["favourite_popularity_power"]
    art_genre = np.array([gi[a["genre"]] for a in artists])

    slots = day["slots"]
    for s in slots:
        s["t0"], s["t1"] = hhmm_to_min(s["start"]), hhmm_to_min(s["end"])
    nib_first = min(s["t0"] for s in slots)
    nib_last = max(s["t1"] for s in slots)
    arena_genres = {A[s["artist_id"]]["genre"] for s in slots if s["stage_id"] == "stage-A"}

    traces = device_traces()
    profiles = []
    for tr in traces:
        # map the device's real day onto the Nibiru day: first set -> first set, last end -> last end
        scale = (nib_last - nib_first) / ((tr["last_end"] - tr["first_set"]) / 60)
        arrive = nib_first + (tr["first"] - tr["first_set"]) / 60 * scale
        leave = nib_first + (tr["last"] - tr["first_set"]) / 60 * scale
        arrive = round(max(arrive, nib_first - 180))
        leave = round(min(max(leave, arrive + 30), nib_last + 30))

        # taste: Dirichlet around Romanian listening; devices that chased the biggest stage lean to Arena genres
        alpha = ASSUMPTIONS["taste_floor"] + base * ASSUMPTIONS["taste_concentration"] * len(genres)
        if tr["big_stage_share"] is not None and tr["big_stage_share"] > 0.5:
            for g in arena_genres:
                alpha[gi[g]] *= 1.8
        taste = rng.dirichlet(np.maximum(alpha, 1e-3))

        # tickets: the Arena, Berăria and The Fool are ticketed; Center Stage on the promenade is free.
        # Someone holding an Arena ticket on a GALAXIA night bought it for that festival's sound.
        tickets = []
        p_arena = ASSUMPTIONS["arena_ticket_base"] + (ASSUMPTIONS["arena_ticket_big_stage_bonus"]
                                                      if (tr["big_stage_share"] or 0) > 0.5 else 0)
        if rng.random() < p_arena:
            tickets.append("stage-A")
            pull = np.zeros(len(genres))
            for g in arena_genres:
                pull[gi[g]] = 1 / len(arena_genres)
            taste = (1 - ASSUMPTIONS["arena_ticket_taste_pull"]) * taste + ASSUMPTIONS["arena_ticket_taste_pull"] * pull
        if rng.random() < ASSUMPTIONS["beraria_ticket_base"] + ASSUMPTIONS["beraria_ticket_per_taste"] * taste[gi["manele_party"]]:
            tickets.append("stage-C")
        if rng.random() < ASSUMPTIONS["fool_ticket_base"] + ASSUMPTIONS["fool_ticket_per_taste"] * taste[gi["comedy"]]:
            tickets.append("stage-D")
        open_stages = {"stage-B", *tickets}

        # favourite artists across the season roster
        n_fav = int(np.clip(2 + tr["n_stops"] + rng.integers(-1, 3), *ASSUMPTIONS["favourites_min_max"]))
        w = taste[art_genre] * pop + 1e-12   # floor: a genre drawn at ~0 taste must not break sampling
        w = w / w.sum()
        fav_idx = rng.choice(len(artists), size=min(n_fav, len(artists)), replace=False, p=w)
        favs = [artists[i]["id"] for i in fav_idx]

        # chosen lineup for today: favourites first, then best-scoring sets, inside the presence window
        want = max(1, tr["n_stops"] + int(rng.integers(0, 2)))
        scored = []
        for s in slots:
            a = A[s["artist_id"]]
            if s["stage_id"] not in open_stages or s["t1"] <= arrive + 10 or s["t0"] >= leave - 10:
                continue
            score = taste[gi[a["genre"]]] * (a["ro_index"] ** 0.35) * s.get("billing", 1)
            if s["artist_id"] in favs:
                score *= ASSUMPTIONS["must_see_bonus"]
            if s["stage_id"] in tickets:
                score *= ASSUMPTIONS["ticketed_venue_bonus"]
            scored.append((score * rng.uniform(0.7, 1.3), s))
        scored.sort(key=lambda x: -x[0])
        fits = lambda s, others: all(s["t1"] + 10 <= c["t0"] or c["t1"] + 10 <= s["t0"] for c in others)
        chosen = []
        for _, s in scored:
            if len(chosen) >= want:
                break
            if fits(s, chosen):
                chosen.append(s)
        # a paid ticket means at least one set at that venue: add its best set, dropping clashing ones
        for venue in tickets:
            if any(c["stage_id"] == venue for c in chosen):
                continue
            best = next((s for _, s in scored if s["stage_id"] == venue), None)
            if best is not None:
                chosen = [c for c in chosen if fits(best, [c])] + [best]
        chosen.sort(key=lambda s: s["t0"])

        group_size = int(choice(rng, ASSUMPTIONS["group_size_shares"]))
        mode = choice(rng, ASSUMPTIONS["arrival_mode_shares"])
        profiles.append({
            "profile_id": f"p-{tr['pp_day']}-{tr['device_id']}",
            "pukkelpop": {"device_id": tr["device_id"], "day": tr["pp_day"],
                          "first_seen": dt.datetime.fromtimestamp(tr["first"], dt.timezone.utc).strftime("%H:%M"),
                          "last_seen": dt.datetime.fromtimestamp(tr["last"], dt.timezone.utc).strftime("%H:%M"),
                          "stage_stops": tr["n_stops"],
                          "stage_loyalty": None if tr["loyalty"] is None else round(tr["loyalty"], 2),
                          "big_stage_share": None if tr["big_stage_share"] is None else round(float(tr["big_stage_share"]), 2)},
            "arrive": min_to_hhmm(arrive),
            "leave": min_to_hhmm(leave),
            "taste": {g: round(float(taste[gi[g]]), 3) for g in genres if taste[gi[g]] >= 0.02},
            "favourite_artists": favs,
            "chosen_lineup": [s["id"] for s in chosen],
            "tickets": tickets,
            "group_size": group_size,
            "origin": choice(rng, ASSUMPTIONS["origin_shares"]),
            "arrival_mode": mode,
            "gate": "gate-SE" if mode == "walk from Costinești" else "gate-NW",
            "age_band": choice(rng, ASSUMPTIONS["age_band_shares"]),
            "drinks_per_hour": round(float(rng.uniform(*ASSUMPTIONS["drinks_per_hour_range"])), 2),
            "meals": int(rng.integers(ASSUMPTIONS["meals_range"][0], ASSUMPTIONS["meals_range"][1] + 1)),
            "toilet_interval_min": int(rng.integers(*ASSUMPTIONS["toilet_interval_min_range"])),
            "walk_speed_mps": round(float(rng.uniform(*ASSUMPTIONS["walk_speed_mps_range"])), 2),
            "app_user": bool(rng.random() < ASSUMPTIONS["app_user_share"]),
        })

    with open(OUT / "profiles.jsonl", "w", encoding="utf-8") as f:
        for p in profiles:
            f.write(json.dumps(p, ensure_ascii=False) + "\n")

    # checks: every chosen set inside the real presence window, no overlaps
    S = {s["id"]: s for s in slots}
    bad_window = bad_overlap = 0
    for p in profiles:
        a, l = hhmm_to_min(p["arrive"]), hhmm_to_min(p["leave"])
        ch = [S[i] for i in p["chosen_lineup"]]
        bad_window += any(s["t1"] <= a + 10 or s["t0"] >= l - 10 for s in ch)
        bad_overlap += any(x["t1"] + 10 > y["t0"] for x, y in zip(ch, ch[1:]))
    stops = np.array([p["pukkelpop"]["stage_stops"] for p in profiles])
    nchosen = np.array([len(p["chosen_lineup"]) for p in profiles])
    checks = {"chosen_outside_presence_window": int(bad_window), "chosen_overlapping": int(bad_overlap),
              "corr_real_stage_stops_vs_chosen_sets": round(float(np.corrcoef(stops, nchosen)[0, 1]), 3)}
    print("checks:", checks)

    # summary: does the simulated crowd look sane?
    slot_demand = collections.Counter(s for p in profiles for s in p["chosen_lineup"])
    fav_count = collections.Counter(a for p in profiles for a in p["favourite_artists"])
    summary = {
        "profiles": len(profiles),
        "by_pukkelpop_day": dict(collections.Counter(p["pukkelpop"]["day"] for p in profiles)),
        "demo_day": day["label"],
        "assumptions": ASSUMPTIONS,
        "checks": checks,
        "chosen_sets_per_profile": round(float(np.mean([len(p["chosen_lineup"]) for p in profiles])), 2),
        "ticket_shares": {v: round(float(np.mean([v in p["tickets"] for p in profiles])), 3)
                          for v in ["stage-A", "stage-C", "stage-D"]},
        "demand_note": "Counts below are over all three Pukkelpop days (~11k profiles each); one simulated day uses one day's profiles.",
        "demand_per_slot": {s["id"]: {"artist": A[s["artist_id"]]["name"], "stage": s["stage_id"], "start": s["start"],
                                      "profiles": slot_demand.get(s["id"], 0)} for s in slots},
        "top_favourites": [(A[a]["name"], n) for a, n in fav_count.most_common(20)],
    }
    (OUT / "profiles_summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(profiles)} profiles -> {(OUT / 'profiles.jsonl').relative_to(ROOT)}")
    print("chosen sets per profile", summary["chosen_sets_per_profile"], "| tickets", summary["ticket_shares"])
    for sid, v in summary["demand_per_slot"].items():
        print(f"  {v['stage']}  {v['start']}  {v['artist']:28s} {v['profiles']:6d}")
    print("top favourites:", summary["top_favourites"][:10])


if __name__ == "__main__":
    main()
