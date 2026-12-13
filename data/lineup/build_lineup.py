"""Build the Nibiru 2026 artist table and the demo-day running order.

Inputs (both in this folder):
  nibiru_2026_lineup_sources.json   real 2026 lineup by festival / venue, with source links
  spotify_raw.json                  Spotify artist pages read on the date in its header: matched
                                    artist, monthly listeners, followers, top 5 cities
Outputs:
  artists.json      one row per artist: genre, venue, Spotify numbers, Romanian listeners
  nibiru_day.json   the demo day: real artists, real venues, invented set times (no official
                    per-day running order was published)

Romanian listeners: Spotify only shows an artist's top 5 cities. When a Romanian city is among
them, ro_listeners is the sum of those Romanian cities (a lower bound, "top_cities"). Otherwise it
is estimated as a share of global listeners, capped below the 5th city ("estimate").

Run:  python data/lineup/build_lineup.py
"""
import json
import re
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
RO_SHARE_UNKNOWN = 0.006            # international act: Romania ~0.6% of global listeners
RO_SHARE_ROMANIAN_EXPORT = 0.04     # Romanian act with a bigger audience abroad (top 5 cities all foreign)
ROMANIAN_EXPORTS = {"INNA", "NUSHA"}
BUCHAREST_SHARE_OF_BIG_CITIES = 0.5  # local acts: Bucharest is about half of the top-5 Romanian city total

BLOCK_GENRE = {
    "GALAXIA": "latin_global_pop", "NEBULA X": "techno_house", "RETROGRADE": "hiphop_rnb_2000s",
    "ROCK DAYS": "ro_rock", "STARDUST": "dance_90s", "K-POP DAYS": "kpop", "HOT BOYZ SUMMER": "ro_urban",
    "ASTRAL NIGHT": "techno_house", "GREEK SPIRIT & BALKAN FIRE": "greek_balkan",
    "BEACH, PLEASE! PARTY": "ro_urban", "NIBIRU CENTER STAGE": "ro_pop", "BERĂRIA NIBIRU": "manele_party",
    "THE FOOL": "comedy",
}
# artists whose sound differs from the block they were booked in
GENRE_OVERRIDE = {
    "INNA": "ro_pop", "Holograf": "ro_rock", "Vunk": "ro_rock", "Om la Lună": "ro_rock", "Speak Floyd": "ro_rock",
    "Bere Gratis": "ro_rock", "Andrei Bănuță": "ro_pop", "Alex Velea": "ro_urban", "Bobby Shmurda": "hiphop_rnb_2000s",
    "Irina Rimes": "ro_pop", "The Motans": "ro_pop", "Killa Fonic": "ro_urban", "Byron": "ro_rock",
}

# Demo day: a GALAXIA night (real artists, invented times). Times after midnight run into the next day.
#
# Nibiru Arena (stage-A) holds the seven acts the highlight clipper (crowd-analysis/) has footage of, because
# that is the stage Live ops counts with cameras. Order: the Romanian acts first, smallest to biggest
# (Babasha, Ian & Azteca, INNA), then the international ones, with NUSHA's DJ set as the bridge at midnight.
# NUSHA, A$AP Rocky and Playboi Carti keep the times of Live ops' camera-counted sets
# (anomaly-detection/cameras.json). The acts announced for the Arena that night (DJ Faby, DJ Asto,
# Clean Bandit, Ozuna, HUGEL) play the other stages, in the gaps of their existing running orders.
DEMO_DAY = {
    "label": "GALAXIA night, Saturday 18 July 2026 (constructed running order)",
    "date": "2026-07-18",
    "gates_open": "16:00",
    # (stage, artist, start, end, billing) — billing 3 = headliner, 2 = main support, 1 = opener
    # The ORDER of this list gives the slot ids (slot-01...), so move a set by editing its row in place.
    "slots": [
        ("stage-B", "DJ Faby", "18:00", "18:45", 1), ("stage-C", "DJ Asto", "20:00", "21:00", 1),
        ("stage-B", "Clean Bandit", "00:45", "01:45", 2), ("stage-A", "INNA", "21:05", "22:00", 2),
        ("stage-B", "Ozuna", "02:00", "03:30", 3), ("stage-D", "HUGEL", "23:30", "01:25", 2),
        ("stage-B", "Emaa", "19:00", "19:45", 1), ("stage-B", "Andrei Bănuță", "20:00", "20:45", 1),
        ("stage-B", "Theo Rose", "21:00", "22:00", 2), ("stage-B", "Carla's Dreams", "22:15", "23:15", 2),
        ("stage-B", "Puya", "23:30", "00:30", 2),
        ("stage-A", "Babasha", "19:00", "19:45", 2), ("stage-C", "Jador", "21:15", "22:15", 1),
        ("stage-C", "Tzancă Uraganu", "22:30", "23:45", 3), ("stage-C", "Luis Gabriel", "00:00", "01:30", 2),
        ("stage-D", "Micuțu", "20:00", "21:15", 2), ("stage-D", "Bordea", "22:00", "23:15", 2),
    ],
}

# Demo additions: artists NOT in the announced 2026 lineup, added because the highlight clipper
# (crowd-analysis/) has footage of their sets for the attendee-app demo. Flagged demo_addition: true.
DEMO_ARTISTS = [
    # (name, venue, genre, why) - venue = the stage of their demo slot
    ("NUSHA", "stage-A", "techno_house", "clipper demo footage: NUSHA live at a NEBULA X night"),
    ("A$AP Rocky", "stage-A", "hiphop_rnb_2000s", "clipper demo footage; not announced for 2026"),
    ("Playboi Carti", "stage-A", "hiphop_rnb_2000s", "clipper demo footage; not announced for 2026"),
    ("Future", "stage-A", "hiphop_rnb_2000s", "clipper demo footage; not announced for 2026"),
    # A joint set. Spotify has no page for the duo, so spotify_raw.json holds Ian's page (the larger of the two).
    ("Ian & Azteca", "stage-A", "ro_urban", "joint set added for the clipper upload demo; not announced for 2026"),
]
# Their demo-day slots go after the existing ones (slot-18...), so existing slot ids never change.
DEMO_SLOTS = [
    ("stage-A", "A$AP Rocky", "00:45", "01:45", 3),
    ("stage-A", "Playboi Carti", "02:00", "03:00", 3),
    ("stage-A", "NUSHA", "23:30", "00:30", 2),
    ("stage-A", "Future", "22:15", "23:15", 3),
    ("stage-A", "Ian & Azteca", "20:00", "20:50", 2),
]
# lineup_version marks a lineup change for the attendee app, Live ops and the forecast: 1 = the first
# running order, 2 = the demo additions, 3 = the move of the filmed acts to Nibiru Arena. A slot carries
# the version of its last change.
DEMO_SLOTS_VERSION = 2
ARENA_MOVE_VERSION = 3
MOVED_IN_V3 = {"DJ Faby", "DJ Asto", "Clean Bandit", "INNA", "Ozuna", "HUGEL", "Babasha",
               "A$AP Rocky", "Playboi Carti", "NUSHA", "Future", "Ian & Azteca"}

# Stand-up comedians are not on Spotify. These are guesses on the same scale as ro_listeners, kept
# modest because a comedy set draws a seated room, not a festival crowd.
COMEDY_AUDIENCE = {"Micuțu": 40000, "Drăcea": 25000, "Bordea": 35000, "Frînculescu": 20000}


def slug(name):
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def num(s):
    return int(s.replace(",", "")) if s else None


def main():
    src = json.loads((HERE / "nibiru_2026_lineup_sources.json").read_text(encoding="utf-8-sig"))
    raw = json.loads((HERE / "spotify_raw.json").read_text(encoding="utf-8-sig"))
    sp = raw["artists"]
    rows = {}
    for b in src["blocks"]:
        for name in b["artists"]:
            r = rows.setdefault(name, {"id": "artist-" + slug(name), "name": name, "blocks": [], "venues": [],
                                       "genre": GENRE_OVERRIDE.get(name, BLOCK_GENRE[b["name"]])})
            r["blocks"].append(b["name"])
            if b["venue"] not in r["venues"]:
                r["venues"].append(b["venue"])
    for name, venue, genre, why in DEMO_ARTISTS:
        r = rows.setdefault(name, {"id": "artist-" + slug(name), "name": name, "blocks": [], "venues": [],
                                   "genre": genre})
        r.update(demo_addition=True, demo_note=why)
        if venue not in r["venues"]:
            r["venues"].append(venue)
    out = []
    for name, r in rows.items():
        s = sp.get(name)
        if r["genre"] == "comedy":
            r.update(spotify=None, ro_listeners=COMEDY_AUDIENCE.get(name), ro_listeners_source="guess (not on Spotify)")
        elif not s or s.get("rejected") or not s.get("monthly"):
            r.update(spotify=None, ro_listeners=None, ro_listeners_source="missing")
        else:
            cities = [{"city": c.rsplit(", ", 1)[0], "country": c.rsplit(", ", 1)[1], "listeners": num(n)}
                      for c, n in s.get("cities", [])]
            monthly = num(s["monthly"])
            ro = sum(c["listeners"] for c in cities if c["country"] == "RO")
            if ro:
                ro_src = "top_cities"
            else:
                # Bucharest is below the 5th city; big Romanian cities hold ~ BIG_CITY_SHARE of Romanian
                # listening for local acts, so the Romanian total stays below this cap
                cap = min((c["listeners"] for c in cities), default=monthly) / BUCHAREST_SHARE_OF_BIG_CITIES
                share = RO_SHARE_ROMANIAN_EXPORT if name in ROMANIAN_EXPORTS else RO_SHARE_UNKNOWN
                ro, ro_src = int(min(monthly * share, cap)), "estimate"
            r.update(spotify={"artist_url": "https://open.spotify.com" + s["href"], "matched_name": s["found"],
                              "monthly_listeners": monthly, "followers": num(s.get("followers")),
                              "top_cities": cities},
                     ro_listeners=ro, ro_listeners_source=ro_src)
        out.append(r)
    (HERE / "artists.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")

    by_name = {r["name"]: r for r in out}
    slots = []
    for i, (stage, name, a, b, billing) in enumerate(DEMO_DAY["slots"], 1):
        slots.append({"id": f"slot-{i:02d}", "stage_id": stage, "artist_id": by_name[name]["id"], "artist": name,
                      "start": a, "end": b, "billing": billing,
                      "lineup_version": ARENA_MOVE_VERSION if name in MOVED_IN_V3 else 1})
    for stage, name, a, b, billing in DEMO_SLOTS:
        slots.append({"id": f"slot-{len(slots) + 1:02d}", "stage_id": stage, "artist_id": by_name[name]["id"],
                      "artist": name, "start": a, "end": b, "billing": billing,
                      "lineup_version": ARENA_MOVE_VERSION if name in MOVED_IN_V3 else DEMO_SLOTS_VERSION,
                      "demo_addition": True})
    day = {k: v for k, v in DEMO_DAY.items() if k != "slots"}
    day["note"] = ("Artists are from the real 2026 lineup plus five demo additions; set times are invented for the "
                   "simulation. Nibiru Arena holds the seven acts with clipper footage, the stage Live ops counts; "
                   "the acts announced for the Arena that night play the other stages.")
    day["slots"] = slots
    (HERE / "nibiru_day.json").write_text(json.dumps(day, ensure_ascii=False, indent=1), encoding="utf-8")
    srcs = {}
    for r in out:
        srcs[r["ro_listeners_source"]] = srcs.get(r["ro_listeners_source"], 0) + 1
    print(f"{len(out)} artists -> artists.json; Romanian listeners from: {srcs}; {len(slots)} slots -> nibiru_day.json")


if __name__ == "__main__":
    main()
