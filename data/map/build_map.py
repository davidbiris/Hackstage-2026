"""Build the Nibiru 2026 festival map as data.

Source of truth for the map. Every position below is read off the official map
(harta-oficiala-nibiru.webp, 3840x2016 px) in its own pixel coordinates, so any
entry can be checked by opening the image at that pixel. The script converts
everything to metres and writes:

  nibiru_map.json   POIs, areas, decorations and the walkway graph, in metres
  walk_times.json   walking minutes between every pair of POIs over the graph

Scale and orientation come from the georeferenced satellite image
(harta-nibiru-satellite.png + .map): a least-squares similarity fit on matched
landmarks gives ~0.25 m per official-map pixel and a 16-17 deg rotation. The
official map is an illustration, so single features can sit ~15-40 m from their
true position; the layout and distances are right to that tolerance.

Run:  python data/map/build_map.py
"""
import heapq
import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent
M_PER_PX = 0.25          # metres per official-map pixel (fit: 0.247-0.252)
WALK_SPEED = 1.2         # m/s, typical walking speed in a festival crowd
IMG_W, IMG_H = 3840, 2016

# --------------------------------------------------------------------------
# Georeference: similarity fit official px -> satellite px (1/8 scale).
# Control points matched by eye; see README in this folder.
# --------------------------------------------------------------------------
SAT_M_PER_PX_FULL = 0.053728
SAT_W, SAT_H = 22753, 15553
SAT_LON0, SAT_LON1 = 28.635994, 28.651251
SAT_LAT0, SAT_LAT1 = 43.967510, 43.960004   # top, bottom
CONTROL = [  # name, official px, satellite px at 1/8 scale
    ("stage B", (3215, 600), (1930, 655)),
    ("tree island NW of B", (3030, 690), (1680, 625)),
    ("tree island with bar", (3200, 900), (1755, 790)),
    ("Lidl", (3420, 840), (1862, 800)),
    ("space theatre plaza", (2900, 1080), (1628, 871)),
    ("round lawn 1", (2540, 1450), (1330, 995)),
    ("round lawn 2", (2636, 1450), (1383, 1015)),
    ("stage A", (2588, 1700), (1340, 1145)),
    ("dome by Hype", (2882, 1400), (1600, 1060)),
    ("dome by SE gate", (3222, 1715), (1585, 1305)),
    ("SE gate", (3300, 1765), (1720, 1345)),
]


def fit_similarity():
    pts = [complex(*p) for _, p, _ in CONTROL]
    qs = [complex(*q) for _, _, q in CONTROL]
    n = len(pts)
    mp, mq = sum(pts) / n, sum(qs) / n
    num = sum((q - mq) * (p - mp).conjugate() for p, q in zip(pts, qs))
    den = sum(abs(p - mp) ** 2 for p in pts)
    a = num / den
    b = mq - a * mp
    res = [abs(a * p + b - q) * 8 * SAT_M_PER_PX_FULL for p, q in zip(pts, qs)]
    return a, b, res


GEO_A, GEO_B, GEO_RES = fit_similarity()


def px_to_lonlat(x, y):
    s = GEO_A * complex(x, y) + GEO_B
    fx, fy = s.real * 8 / SAT_W, s.imag * 8 / SAT_H
    return (round(SAT_LON0 + fx * (SAT_LON1 - SAT_LON0), 6),
            round(SAT_LAT0 + fy * (SAT_LAT1 - SAT_LAT0), 6))


def m(v):
    return round(v * M_PER_PX, 1)


def pt(x, y):
    return [m(x), m(y)]


def poly(*xy):
    return [pt(x, y) for x, y in xy]


# --------------------------------------------------------------------------
# Categories. `type` is the shared-contract type (poi.type); `category` is
# the finer map category used for colour, filters and the hover card.
# --------------------------------------------------------------------------
CATEGORIES = {
    "stage":      {"label": "Scenă", "type": "stage", "color": "#6b0f73"},
    "experience": {"label": "Experiență", "type": "experience", "color": "#7d1a87"},
    "sport":      {"label": "Sport", "type": "experience", "color": "#7d1a87"},
    "music":      {"label": "Music spot", "type": "experience", "color": "#7d1a87"},
    "food":       {"label": "Food corner", "type": "food", "color": "#8a1f8f"},
    "cafe":       {"label": "Cafenea / bar", "type": "bar", "color": "#8a1f8f"},
    "bar":        {"label": "Bar", "type": "bar", "color": "#7a1580"},
    "fashion":    {"label": "Fashion street", "type": "shop", "color": "#e5007e"},
    "partner":    {"label": "Partener", "type": "experience", "color": "#e5007e"},
    "toilet":     {"label": "Toalete", "type": "toilet", "color": "#e5007e"},
    "medical":    {"label": "Punct medical", "type": "service", "color": "#4a1150"},
    "service":    {"label": "Servicii", "type": "service", "color": "#4a1150"},
    "gate":       {"label": "Poartă", "type": "gate", "color": "#e5007e"},
    "transport":  {"label": "Transport și parcare", "type": "outside", "color": "#5b5b6b"},
    "camping":    {"label": "Camping", "type": "outside", "color": "#5b8a3c"},
}

POIS = []


def add(id_, cat, name, x, y, code=None, capacity=None, cap_basis=None, desc=None,
        area=None, sub=None):
    POIS.append(dict(id=id_, cat=cat, name=name, px=(x, y), code=code,
                     capacity=capacity, cap_basis=cap_basis, desc=desc, area=area, sub=sub))


# ---- Stages (Locatii Nibiru) ---------------------------------------------
STAGE_AREAS = {
    "stage-A": poly((2455, 1370), (2725, 1370), (2790, 1650), (2420, 1650)),
    "stage-B": poly((2965, 625), (3130, 575), (3330, 785), (3235, 905), (3060, 855), (2965, 745)),
    "stage-C": poly((1695, 700), (1862, 700), (1862, 898), (1695, 898)),
    "stage-D": poly((2842, 1228), (2962, 1228), (2962, 1312), (2842, 1312)),
}
# Capacities the operator has published replace the area-based estimate (see the README).
# Both figures are from https://nibiru.net/article/everything-you-need-to-know-about-nibiru, read 2026-12-13.
# Center Stage and The Fool have no published figure and keep the estimate.
CAPACITY_SOURCE = "https://nibiru.net/article/everything-you-need-to-know-about-nibiru"
PUBLISHED_CAPACITY = {
    "stage-A": (30000, "publicat de Nibiru: capacitate de 30.000 de persoane"),
    "stage-C": (1000, "publicat de Nibiru: 1.000 de locuri"),
}
add("stage-A", "stage", "Nibiru Arena", 2590, 1510, "A", desc="Scena principală, în sudul incintei.")
add("stage-B", "stage", "Nibiru Central Stage", 3135, 735, "B", desc="A doua scenă, în nord-est, cu fața spre piața radială.")
add("stage-C", "stage", "Berăria Nibiru by Ursus", 1778, 790, "C", desc="Scena din grădina de bere, lângă poarta nord-vest.")
add("stage-D", "stage", "The Fool Stand-up Comedy", 2902, 1270, "D", desc="Amfiteatru pentru stand-up comedy.")

# ---- Experiences ---------------------------------------------------------
add("exp-E", "experience", "Hype Play", 2985, 1560, "E", 600, "estimare: suprafață x 0,5 pers./m²",
    area=poly((2850, 1372), (3120, 1372), (3120, 1760), (2850, 1760)))
add("exp-F", "experience", "Parc de distracții", 2075, 545, "F", 500, "estimare",
    desc="Parc de distracții: carusel, carusel cu lanțuri și alte atracții.",
    area=poly((1955, 440), (2210, 440), (2210, 650), (1955, 650)))
add("exp-G", "experience", "Muzeul Planetelor", 2240, 1345, "G", 1500, "estimare",
    desc="Muzeu al planetelor, întins pe peluza de vest.")
add("exp-H", "experience", "Roata panoramică", 2010, 890, "H", 120, "estimare")
add("exp-I", "experience", "Nibiru Space Theatre", 2890, 1105, "I", 800, "estimare",
    area=[[*pt(2890, 1105)], m(85)])
add("exp-J", "experience", "Tiroliana Lidl", 2367, 1168, "J", 40, "estimare după coadă",
    desc="Tiroliană. Pornește de la standul Lidl (D), de lângă peluză.")
add("exp-K", "experience", "Internet cafe: Aryo Gaming / No Name Lounge", 3035, 1045, "K", 80, "estimare")
add("exp-L", "experience", "Expo Reptile", 1977, 1102, "L", 80, "estimare")
add("exp-M", "experience", "Soundwaves Tattoo", 3101, 1083, "M", 30, "estimare")
add("exp-N", "experience", "Codițe Afro by Nazra", 2787, 974, "N", 20, "estimare")

# ---- Sport ---------------------------------------------------------------
add("sport-O", "sport", "Teren de baschet by BT", 2312, 826, "O", 40, "estimare",
    area=poly((2282, 795), (2352, 795), (2352, 870), (2282, 870)))
add("sport-P", "sport", "Terenuri de padel by Lidl", 2415, 828, "P", 40, "estimare",
    area=poly((2372, 790), (2462, 790), (2462, 870), (2372, 870)))
add("sport-Q", "sport", "Roller rink by Energy Games", 1748, 1012, "Q", 150, "estimare",
    area=[[*pt(1748, 1005)], m(48)])

# ---- Music spots ---------------------------------------------------------
add("music-R", "music", "Eclipse Music Spot", 2642, 905, "R", 300, "estimare")
add("music-S", "music", "Domeniile Mitroi", 2250, 618, "S", 200, "estimare")
add("music-T", "music", "The Bus", 2100, 1010, "T", 250, "estimare")
add("music-V", "music", "Piațeta Nibiru", 2800, 1127, "V", 400, "estimare")

# ---- Food corner (numbers 1-48, purple) -----------------------------------
FOOD = {
    1: ("American Ice Cream", [(2130, 755), (3021, 929)]),
    2: ("Eat Here Donuts", [(2155, 757), (3090, 1047)]),
    3: ("Famous Waffles", [(2183, 745), (2846, 808)]),
    4: ("Pizza Vibe", [(2350, 610)]),
    5: ("Nikos Greek Taverna", [(2395, 610)]),
    6: ("Burgr Factory", [(2445, 610)]),
    7: ("August Rumenit", [(2545, 610)]),
    8: ("Splendid Chicken", [(2592, 610)]),
    9: ("Cartofisserie", [(2642, 610), (1700, 638)]),
    10: ("La Mici", [(2690, 610)]),
    11: ("Treevi & Bao House", [(2752, 610)]),
    12: ("The Food Story", [(2808, 610)]),
    13: ("Sea You Noodles", [(2857, 610)]),
    14: ("Dominos", [(2385, 752)]),
    15: ("Trenta Pizza", [(2528, 733)]),
    16: ("Shaormeria Băneasa", [(2591, 747)]),
    17: ("Pizza Mafia", [(1700, 690), (2407, 890)]),
    18: ("Burgerini", [(2668, 848)]),
    19: ("Dabo", [(2700, 838)]),
    20: ("KFC", [(2738, 864)]),
    21: ("Taco Bell", [(2799, 857)]),
    22: ("Cannoleria", [(2888, 820)]),
    23: ("Macaroni", [(2912, 838)]),
    24: ("Reina", [(2954, 846)]),
    25: ("Bulevard Doner", [(2962, 885)]),
    26: ("Texas BBQ", [(2996, 892)]),
    27: ("Meat Inc", [(3033, 965)]),
    28: ("Panadrino", [(3056, 986)]),
    29: ("Vafe Obraznice", [(2996, 1017)]),
    30: ("Pure Vibe", [(3025, 1010)]),
    31: ("Pokka Churros", [(3080, 1010)]),
    32: ("Buzz Over", [(3037, 1093)]),
    33: ("Ruby", [(3037, 1118)]),
    34: ("Kranz", [(3058, 1075)]),
    35: ("Lotto", [(3090, 1112)]),
    36: ("Dooz", [(3068, 1172)]),
    37: ("Vitium Burgers", [(3005, 1182)]),
    38: ("Boutique Sweet", [(2970, 1200)]),
    39: ("La Balci", [(2982, 1227)]),
    40: ("Galactic Popcorn", [(2055, 620)]),
    41: ("Japanos", [(2542, 988)]),
    42: ("Gold Baklava", [(2556, 1010)]),
    43: ("Sombrero", [(2584, 996)]),
    44: ("Ikaria", [(2720, 998)]),
    45: ("Le Jambon", [(2748, 998)]),
    46: ("Transalpina", [(2773, 998)]),
    47: ("Krust", [(2798, 1010)]),
    48: ("Plescavita", [(1742, 623)]),
}
for n, (name, spots) in FOOD.items():
    for i, (x, y) in enumerate(spots):
        sfx = "" if i == 0 else "abc"[i]
        desc = "Este și music spot (Pizza Mafia)." if n == 17 and i == 0 else None
        if len(spots) > 1:
            desc = (desc + " " if desc else "") + f"Unul dintre cele {len(spots)} standuri cu acest număr pe hartă."
        add(f"food-{n}{sfx}", "food", name, x, y, str(n), 25, "estimare după coadă și locuri", desc)

# ---- Cafenea / bar (numbers 49-56) ----------------------------------------
CAFE = {
    49: ("5 To Go", [(2623, 855), (2864, 828), (2508, 994)]),
    50: ("Pick Up Coffee", [(2996, 1044)]),
    51: ("Tanz", [(2807, 896)]),
    52: ("KAF", [(2278, 758)]),
    53: ("Daiana Dines", [(2839, 836)]),
    54: ("Book Zone + Cafenea", [(2522, 783)]),
    55: ("Domeniile Ostrov", [(2588, 965)]),
    56: ("Altos Bar", [(2623, 885)]),
}
for n, (name, spots) in CAFE.items():
    for i, (x, y) in enumerate(spots):
        sfx = "" if i == 0 else "abc"[i]
        desc = f"Unul dintre cele {len(spots)} standuri cu acest număr pe hartă." if len(spots) > 1 else None
        add(f"cafe-{n}{sfx}", "cafe", name, x, y, str(n), 25, "estimare după coadă", desc)

# ---- Bars (cup icon) ------------------------------------------------------
BARS = [
    (2136, 552, "Parc de distracții"), (2210, 590, "promenada nord, vest"),
    (2286, 618, "Domeniile Mitroi"), (1680, 738, "Berăria, lângă toalete"),
    (1835, 733, "Berăria Nibiru"), (2310, 770, "terenurile de sport"),
    (2255, 985, "peluza nord"), (2394, 1072, "Tiroliana / aleea J nord"),
    (2360, 1296, "aleea J sud"), (2426, 1426, "UVIP nord"),
    (2424, 1602, "UVIP Arena"), (2752, 1590, "VIP Arena"),
    (3013, 698, "insula cu copaci de la Central Stage"), (3194, 881, "Central Stage sud"),
    (3270, 1098, "promenada est"), (2960, 953, "inelul de mâncare"),
    (2760, 955, "Fashion street"), (3092, 1147, "inelul de mâncare sud"),
    (2847, 1252, "The Fool"), (3038, 1240, "la sud de inelul de mâncare"),
    (3222, 1288, "promenada est, sud"),
]
for i, (x, y, where) in enumerate(BARS, 1):
    vip = " (VIP)" if "VIP" in where else ""
    add(f"bar-{i:02d}", "bar", f"Bar – {where}{vip}", x, y, None, 40, "estimare după coadă")

# ---- Fashion street (pink numbers 1-27) -----------------------------------
FASHION = {
    1: ("Porc", 2432, 760), 2: ("Bogas", 2342, 895), 3: ("Neovista", 2875, 862),
    4: ("Made by Society", 3099, 1183), 5: ("Noriel", 3270, 1212),
    6: ("Young Rich White", 2532, 958), 7: ("Ice Concept", 2561, 958),
    8: ("Eau Dubai", 2610, 958), 9: ("Flash Art", 2629, 958),
    10: ("Secret Fashion Society", 2648, 958), 11: ("Signature by G", 2668, 958),
    12: ("Modish", 2690, 972), 13: ("Lainer", 2705, 948), 14: ("FDA", 2715, 972),
    15: ("Party Shop", 2732, 948), 16: ("Urban Brands", 2750, 948),
    17: ("Maws Shop", 2762, 972), 18: ("Waves", 2814, 967), 19: ("Girl Code", 2838, 967),
    20: ("Hamza", 2836, 895), 21: ("Miniso", 2760, 900), 22: ("Dahlia", 2737, 900),
    23: ("Art Area", 2713, 900), 24: ("Southside", 2691, 892), 25: ("Barner", 2669, 900),
    26: ("Grim", 2658, 920), 27: ("Miniso", 2783, 900),
}
for n, (name, x, y) in FASHION.items():
    add(f"fashion-{n}", "fashion", name, x, y, str(n), 15, "estimare")

# ---- Partners (pink letters) ----------------------------------------------
PARTNERS = [
    ("A", "Ursus Cooler", 2230, 760), ("B", "Ursus Sports Bar", 2346, 763),
    ("C", "Ursus Remix", 3270, 1045), ("D", "Lidl (plecarea tirolianei)", 2148, 960),
    ("E", "Magazin Lidl", 3342, 843), ("F", "Coca-Cola", 1845, 978),
    ("G", "Glo Hilo Join the Circle", 2402, 1508), ("H", "BT", 1993, 1003),
    ("I", "Partener I (nu apare în legenda oficială)", 1855, 905),
    ("J", "eMAG", 2005, 793), ("K", "Essence", 1987, 838), ("L", "Sprite", 2040, 828),
    ("M", "Bump App", 2108, 858), ("N", "Takis", 2080, 892), ("O", "Bumbu", 2153, 900),
    ("P", "Oppo", 2206, 907), ("Q", "Velo", 2168, 790),
    ("R", "Head & Shoulders + Old Spice", 2217, 817),
    ("S", "Jägermeister", 2413, 1135), ("T", "Stay Fit", 2425, 1180),
    ("U", "Red Bull", 2068, 773), ("U", "Red Bull", 3270, 1138), ("U", "Red Bull", 2418, 1280),
    ("V", "Kent", 2847, 1190),
    ("W", "Partener W (nu apare în legenda oficială)", 1858, 1052),
    ("Y", "Promotors", 2922, 883),
]
seen = {}
for code, name, x, y in PARTNERS:
    k = seen.get(code, 0)
    seen[code] = k + 1
    add(f"partner-{code}{'' if k == 0 else 'abc'[k]}", "partner", name, x, y, code, 40, "estimare")

# ---- Facilities -------------------------------------------------------------
add("toilet-1", "toilet", "Toalete – Berăria", 1615, 715, None, 30, "estimare după coadă")
add("toilet-2", "toilet", "Toalete – promenada nord", 2930, 600, None, 30, "estimare după coadă")
add("toilet-3", "toilet", "Toalete – Arena est", 2787, 1488, None, 30, "estimare după coadă")
add("medical-hospital", "medical", "Spital", 1622, 955, None, 40, "estimare",
    area=poly((1555, 870), (1690, 870), (1690, 1040), (1555, 1040)))
for i, (x, y) in enumerate([(3092, 598), (2418, 1338), (3240, 1402), (3237, 1570)], 1):
    add(f"medical-{i}", "medical", "Caravana cu medici (prim ajutor)", x, y, None, 10, "estimare")
for i, (x, y) in enumerate([(1860, 478), (2922, 677), (2435, 1308), (3205, 1430), (3263, 957)], 1):
    add(f"topup-{i}", "service", "Top-up (încărcare card)", x, y, "$", 20, "estimare după coadă", sub="topup")
add("atm-1", "service", "ATM", 1985, 625, "ATM", sub="atm")
add("atm-2", "service", "ATM", 3220, 1527, "ATM", sub="atm")
add("mai-1", "service", "MAI (punct de poliție)", 1810, 610, "MAI", sub="police")
add("mai-2", "service", "MAI (punct de poliție)", 3270, 1636, "MAI", sub="police")
add("help-1", "service", "Help desk", 3255, 987, "i", sub="help")
add("cups-1", "service", "Sistem de garanție (returnare pahare)", 3302, 900, None, sub="cups")
add("cups-2", "service", "Sistem de garanție (returnare pahare)", 3440, 915, None, sub="cups")
add("locker-1", "service", "Locker – Fanbox", 1690, 580, None, sub="locker")
add("locker-2", "service", "Locker – Fanbox", 3190, 1840, None, sub="locker")
add("tickets-1", "service", "Bilete", 3285, 1862, None, sub="tickets")
add("sexshop-1", "service", "Sex shop by Love Beach", 2995, 1227, None, sub="shop")
add("vip-arena", "service", "Zonă VIP – Arena", 2765, 1555, "VIP", 300, "estimare", sub="vip",
    area=poly((2728, 1500), (2805, 1500), (2805, 1612), (2728, 1612)))
add("vip-uvip", "service", "Zonă UVIP – Arena", 2405, 1560, "UVIP", 150, "estimare", sub="vip",
    area=poly((2368, 1528), (2442, 1528), (2442, 1602), (2368, 1602)))

# ---- Gates and the outside world ---------------------------------------------
add("gate-NW", "gate", "Acces rapid – poarta nord-vest", 1562, 505, None, None, None,
    "Intrare dinspre parcare, stația de autobuz, gară și camping.")
add("gate-SE", "gate", "Acces rapid – poarta sud-est", 3325, 1768, None, None, None,
    "Intrare dinspre Costinești și Str. Henri Coandă.")
add("out-parking", "transport", "Parcare", 700, 260)
add("out-bus", "transport", "Stație autobuz", 1230, 360)
add("out-heliport", "transport", "Heliport", 770, 400)
add("out-train", "transport", "Gara Costinești", 1385, 1890)
add("out-town", "transport", "Stațiunea Costinești", 2600, 1960)
add("out-camping", "camping", "Camping", 2000, 200)
add("checkin-bus", "service", "Check-in", 1300, 330, None, sub="checkin")

# --------------------------------------------------------------------------
# Areas: the ground the map is drawn on. kind drives the style.
# --------------------------------------------------------------------------
AREAS = [
    # outside the fence
    ("beach", "beach", "Plajă", poly((3500, 0), (3660, 0), (3640, 300), (3610, 700), (3650, 1100),
                                    (3620, 1500), (3600, 1800), (3560, 2016), (3420, 2016), (3430, 1500),
                                    (3460, 900), (3480, 300))),
    ("sea", "sea", "Marea Neagră", poly((3660, 0), (3840, 0), (3840, 2016), (3560, 2016), (3600, 1800),
                                        (3620, 1500), (3650, 1100), (3610, 700), (3640, 300))),
    ("camping", "camping", "Camping", poly((1490, 0), (3500, 0), (3480, 300), (3150, 330), (2600, 345),
                                           (2000, 340), (1700, 360), (1560, 400), (1490, 430))),
    ("parking-1", "parking", "Parcare", poly((190, 20), (1320, 20), (1320, 235), (190, 235))),
    ("parking-2", "parking", "Parcare", poly((150, 290), (660, 290), (660, 490), (150, 490))),
    ("bus", "parking", "Stație autobuz", poly((1040, 240), (1390, 240), (1390, 495), (1240, 495), (1040, 330))),
    ("heliport", "helipad", "Heliport", [[*pt(770, 400)], m(65)]),
    ("dn39", "road", "DN 39", poly((10, 0), (130, 0), (130, 2016), (10, 2016))),
    ("road-parking", "road", "", poly((130, 515), (1560, 500), (1560, 560), (130, 575))),
    ("road-east", "road", "Str. Emil Costinescu", poly((3440, 320), (3500, 320), (3470, 2016), (3405, 2016))),
    ("road-south", "road", "Str. Henri Coandă", poly((1490, 1885), (3440, 1880), (3440, 1960), (1490, 1965))),
    ("station", "building", "Gara Costinești", poly((1330, 1840), (1395, 1840), (1395, 1960), (1330, 1960))),
    # inside the fence
    ("site", "site", "Nibiru festival grounds", poly(
        (1530, 600), (1560, 515), (1640, 470), (1760, 440), (1950, 425), (2215, 430), (2250, 545),
        (2950, 545), (3060, 505), (3200, 470), (3360, 520), (3460, 620), (3460, 1000), (3430, 1300),
        (3405, 1600), (3390, 1745), (3330, 1790), (3250, 1865), (2800, 1872), (2300, 1862),
        (1700, 1870), (1565, 1825), (1530, 1720))),
    ("lawn-planets-west", "lawn", "Muzeul Planetelor lawn", poly(
        (1548, 1060), (1700, 1052), (1700, 935), (1890, 935), (1915, 980), (1925, 1100), (1945, 1235),
        (1995, 1300), (2100, 1370), (2250, 1450), (2335, 1500), (2335, 1720), (2300, 1800),
        (2000, 1830), (1700, 1840), (1600, 1812), (1552, 1750))),
    ("lawn-planets-north", "lawn", "Muzeul Planetelor lawn", poly(
        (1950, 940), (2260, 935), (2318, 995), (2330, 1080), (2295, 1100), (2150, 1180), (2012, 1255),
        (1962, 1228), (1945, 1100))),
    ("lawn-planets-mid", "lawn", "Muzeul Planetelor lawn", poly(
        (2035, 1302), (2180, 1212), (2320, 1122), (2335, 1468), (2250, 1420), (2120, 1362))),
    ("lawn-central-1", "lawn", "", poly((2495, 1040), (2602, 1040), (2610, 1098), (2545, 1200), (2495, 1212))),
    ("lawn-central-2", "lawn", "", poly((2665, 1052), (2762, 1052), (2765, 1150), (2690, 1150))),
    ("lawn-central-3", "lawn", "", poly((2500, 1245), (2572, 1245), (2500, 1335))),
    ("lawn-central-4", "lawn", "", poly((2612, 1245), (2762, 1245), (2800, 1370), (2690, 1372))),
    ("lawn-ring-1", "lawn", "", poly((2930, 940), (2975, 960), (2985, 1010), (2930, 1005))),
    ("lawn-east-1", "lawn", "", poly((3160, 830), (3265, 850), (3215, 985), (3165, 1000))),
    ("lawn-east-2", "lawn", "", poly((3255, 1020), (3330, 990), (3320, 1700), (3265, 1760), (3248, 1300))),
    ("lawn-b-island", "lawn", "", poly((2980, 645), (3080, 640), (3060, 728), (2995, 730))),
    ("arena-sand", "plaza", "Arena plaza", poly((2445, 1360), (2735, 1360), (2800, 1650), (2420, 1650))),
    ("hype-floor", "venue", "Hype Play", poly((2850, 1372), (3120, 1372), (3120, 1760), (2850, 1760))),
    ("parc-floor", "venue", "Parc de distracții", poly((1955, 440), (2210, 440), (2210, 650), (1955, 650))),
    ("beraria-floor", "plaza", "Berăria Nibiru", poly((1695, 668), (1865, 668), (1865, 900), (1695, 900))),
    ("lidl-store", "building", "Magazin Lidl", poly((3362, 788), (3485, 788), (3485, 885), (3362, 885))),
    ("hospital", "building", "Spital", poly((1555, 870), (1690, 870), (1690, 1040), (1555, 1040))),
    ("stage-A-structure", "stage", "Nibiru Arena stage", poly(
        (2400, 1655), (2810, 1655), (2830, 1700), (2760, 1790), (2470, 1790), (2390, 1700))),
    ("stage-B-structure", "stage", "Nibiru Central Stage", poly((3140, 540), (3240, 492), (3432, 702), (3340, 772))),
    ("stage-C-structure", "stage", "Berăria stage", poly((1720, 672), (1840, 672), (1840, 700), (1720, 700))),
    ("stage-D-structure", "stage", "The Fool stage", poly((2870, 1290), (2935, 1290), (2935, 1318), (2870, 1318))),
    ("theatre", "venue", "Nibiru Space Theatre", [[*pt(2890, 1105)], m(85)]),
    ("food-row-north", "stalls", "Food corner – north row", poly((2325, 590), (2880, 590), (2880, 632), (2325, 632))),
    ("fashion-row-1", "stalls", "Fashion street", poly((2515, 940), (2860, 940), (2860, 985), (2515, 985))),
    ("fashion-row-2", "stalls", "Fashion street", poly((2650, 880), (2860, 880), (2860, 912), (2650, 912))),
    ("food-row-2", "stalls", "Food corner", poly((2650, 820), (2815, 820), (2815, 878), (2650, 878))),
    ("food-row-3", "stalls", "Food corner", poly((2500, 985), (2820, 985), (2820, 1020), (2500, 1020))),
    ("j-strip", "stalls", "Tiroliana strip", poly((2365, 1000), (2445, 1000), (2445, 1340), (2365, 1340))),
]
for k in ("stage-A", "stage-B", "stage-C", "stage-D"):
    AREAS.append((f"{k}-audience", "audience", f"Audience – {k[-1]}", STAGE_AREAS[k]))

# --------------------------------------------------------------------------
# Decorations: planets, tents, zip lines, tree belts, labels. Visual only.
# --------------------------------------------------------------------------
PLANETS = [  # x, y, r(px), colour
    (1808, 1240, 85, "#f08a3c"), (1740, 1430, 50, "#d9cbb7"), (1978, 1468, 65, "#7a3a3a"),
    (2025, 1175, 35, "#cfe3dc"), (2155, 1180, 62, "#e0457b"), (2297, 1215, 58, "#a8743a"),
    (2137, 1310, 45, "#9aa6e0"), (2108, 1080, 45, "#7b4a3a"), (2210, 1068, 33, "#f0d97a"),
    (2010, 1068, 30, "#f2c9b5"), (2290, 1372, 35, "#3b45a8"),
]
DECOR = {
    "planets": [{"x": m(x), "y": m(y), "r": m(r), "color": c} for x, y, r, c in PLANETS],
    "tents": [{"x": m(1780), "y": m(1690), "r": m(85), "color": "#f6b6d6", "name": "Big top tent"},
              {"x": m(2880), "y": m(1400), "r": m(30), "color": "#e46aa8", "name": "Dome"},
              {"x": m(3222), "y": m(1715), "r": m(42), "color": "#e46aa8", "name": "Dome"},
              {"x": m(2560), "y": m(1128), "r": m(30), "color": "#d6e3a8", "name": "Dome"},
              {"x": m(2710), "y": m(1108), "r": m(30), "color": "#d6e3a8", "name": "Dome"},
              {"x": m(2540), "y": m(1450), "r": m(30), "color": "#9fd08a", "name": "Palm circle"},
              {"x": m(2636), "y": m(1450), "r": m(30), "color": "#9fd08a", "name": "Palm circle"}],
    "ziplines": [{"from": pt(2148, 960), "to": pt(2367, 1168), "name": "Tiroliana Lidl"},
                 {"from": pt(3027, 600), "to": pt(3348, 985), "name": "Zip line"}],
    "railway": [pt(1440, 0), pt(1440, 2016)],
    "tree_belts": [
        [pt(1500, 560), pt(1500, 1800), pt(1560, 1880), pt(2300, 1880)],
        [pt(1580, 460), pt(1760, 420), pt(1950, 400)],
        [pt(2230, 560), pt(2950, 560)],
        [pt(3380, 560), pt(3470, 700), pt(3470, 1200), pt(3440, 1700)],
        [pt(2330, 1880), pt(3250, 1890)],
        [pt(1480, 0), pt(1480, 470)],
    ],
    "labels": [
        {"text": "CAMPING", "x": m(1800), "y": m(80), "size": 14},
        {"text": "PARCARE", "x": m(320), "y": m(270), "size": 12},
        {"text": "STAȚIE AUTOBUZ", "x": m(1050), "y": m(270), "size": 9},
        {"text": "HELIPORT", "x": m(770), "y": m(480), "size": 9},
        {"text": "CALEA FERATĂ COSTINEȘTI – CONSTANȚA", "x": m(1380), "y": m(1150), "size": 10, "rotate": -90},
        {"text": "GARA COSTINEȘTI", "x": m(1230), "y": m(1920), "size": 10},
        {"text": "COSTINEȘTI", "x": m(2350), "y": m(1990), "size": 14},
        {"text": "STR. HENRI COANDĂ", "x": m(3000), "y": m(1940), "size": 9},
        {"text": "STR. EMIL COSTINESCU", "x": m(3455), "y": m(870), "size": 9, "rotate": -90},
        {"text": "MAREA NEAGRĂ", "x": m(3740), "y": m(880), "size": 12, "rotate": -90},
        {"text": "DN 39", "x": m(70), "y": m(1000), "size": 10, "rotate": -90},
    ],
}

# --------------------------------------------------------------------------
# Walkway graph. Nodes are junctions on the walkable ground (official px);
# edges are walkable straight segments. Every POI is linked to its nearest node.
# --------------------------------------------------------------------------
NODES = {
    # outside
    "o_parking": (700, 545), "o_bus": (1250, 500), "o_cross": (1440, 530), "o_gate_nw": (1505, 515),
    "o_camp": (1700, 380), "o_camp_e": (2400, 360), "o_train": (1400, 1890), "o_rail_s": (1480, 1910),
    "o_town": (2600, 1920), "o_south_e": (3250, 1905), "o_gate_se": (3360, 1830),
    # north-west
    "nw_in": (1610, 570), "nw_c": (1700, 640), "c_n": (1780, 650), "c_e": (1890, 720),
    "f_s": (1960, 690), "f_in": (2080, 560), "prom_w": (2230, 660), "prom_1": (2450, 665),
    "prom_2": (2700, 665), "prom_3": (2900, 650), "b_w": (3020, 780), "b_c": (3135, 735),
    "b_e": (3300, 830), "lidl": (3320, 900),
    "c_s": (1880, 840), "rb_nw": (1910, 920), "q_n": (1760, 935), "west_n": (1525, 1080),
    "partners": (2090, 830), "sport_s": (2290, 900), "padel_e": (2480, 820), "r_w": (2490, 905),
    "lawn_n": (2120, 935), "lawn_ne": (2310, 950), "nw_top": (1850, 525), "fc_n": (2740, 790),
    # lawn
    "lawn_nw": (1930, 1100), "rb_lawn": (1968, 1280), "lawn_mid_n": (2150, 1185),
    "lawn_mid_s": (2180, 1420), "west_s": (1540, 1780), "south_w": (1900, 1855),
    "south_c": (2320, 1845),
    # J strip
    "j_n": (2350, 1000), "j_c": (2350, 1160), "j_s": (2350, 1320), "j_end": (2350, 1500),
    "uvip": (2400, 1630),
    # centre
    "c_w": (2470, 1030), "c_mid": (2640, 1025), "c_e2": (2820, 1030), "ring_n": (2880, 930),
    "ring_c": (2960, 1000), "ring_s": (3000, 1150), "x_c": (2620, 1215), "v_s": (2790, 1215),
    "d_w": (2800, 1280), "d_s": (2930, 1345), "a_nw": (2470, 1350), "a_ne": (2760, 1350),
    "a_c": (2590, 1510), "a_w": (2445, 1560), "a_e": (2790, 1560),
    # east
    "e_1": (3150, 960), "e_2": (3200, 1150), "e_3": (3200, 1350), "e_4": (3205, 1550),
    "e_5": (3230, 1680), "gate_in": (3300, 1745), "hype_n": (2960, 1440), "hype_c": (2985, 1600),
    "hype_s": (2985, 1800), "se_lockers": (3200, 1830),
}
EDGES = """
o_parking-o_bus o_bus-o_cross o_parking-o_cross o_cross-o_gate_nw o_camp-o_gate_nw o_camp-o_camp_e
o_train-o_cross o_train-o_rail_s o_rail_s-o_town o_town-o_south_e o_south_e-o_gate_se
o_gate_nw-gate-NW gate-NW-nw_in o_gate_se-gate-SE gate-SE-gate_in
nw_in-nw_c nw_c-c_n c_n-c_e c_e-f_s f_s-f_in f_s-prom_w prom_w-prom_1 prom_1-prom_2 prom_2-prom_3
prom_3-b_w b_w-b_c b_c-b_e b_e-lidl prom_3-ring_n nw_in-nw_top nw_top-f_in nw_top-c_n
prom_2-fc_n fc_n-ring_n fc_n-padel_e
nw_c-west_n c_e-c_s c_s-rb_nw rb_nw-q_n q_n-west_n c_s-partners partners-f_s partners-lawn_n
rb_nw-lawn_n lawn_n-lawn_ne lawn_ne-sport_s sport_s-partners sport_s-r_w prom_1-padel_e padel_e-r_w
padel_e-prom_2 r_w-c_w r_w-ring_n lawn_ne-j_n
rb_nw-lawn_nw lawn_nw-rb_lawn rb_lawn-lawn_mid_n lawn_mid_n-j_c rb_lawn-lawn_mid_s lawn_mid_s-j_end
west_n-west_s west_s-south_w south_w-south_c south_c-uvip south_w-rb_lawn
j_n-j_c j_c-j_s j_s-j_end j_end-uvip j_n-c_w c_w-c_mid c_mid-c_e2 c_e2-ring_n c_e2-ring_c
ring_n-ring_c ring_c-ring_s ring_n-b_w ring_c-e_1 b_w-e_1 b_e-e_1 lidl-e_1 e_1-e_2 e_2-e_3 e_3-e_4
e_4-e_5 e_5-gate_in ring_s-e_2 ring_s-d_s
c_w-x_c c_mid-x_c x_c-a_nw x_c-a_ne c_e2-v_s v_s-x_c v_s-d_w d_w-a_ne d_w-d_s d_s-e_3 d_s-hype_n
j_s-a_nw j_end-a_nw a_nw-a_ne a_nw-a_c a_ne-a_c a_c-a_w a_c-a_e a_w-uvip a_e-hype_c a_ne-hype_n
hype_n-hype_c hype_c-hype_s hype_n-e_3 hype_c-e_4 e_5-se_lockers se_lockers-hype_s se_lockers-o_south_e
gate_in-se_lockers
"""


def build_graph():
    nodes = {k: v for k, v in NODES.items()}
    for p in POIS:
        if p["cat"] == "gate":
            nodes[p["id"]] = p["px"]
    edges = []
    for tok in EDGES.split():
        # split on the first '-' that leaves both sides as known nodes
        for i, ch in enumerate(tok):
            if ch == "-" and tok[:i] in nodes and tok[i + 1:] in nodes:
                edges.append((tok[:i], tok[i + 1:]))
                break
        else:
            raise ValueError(f"bad edge {tok}")
    return nodes, edges


def dist_px(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def main():
    nodes, edges = build_graph()
    adj = {k: [] for k in nodes}
    for a, b in edges:
        d = dist_px(nodes[a], nodes[b]) * M_PER_PX
        adj[a].append((b, d))
        adj[b].append((a, d))

    # connectivity check
    start = next(iter(nodes))
    seen_n, stack = {start}, [start]
    while stack:
        for nb, _ in adj[stack.pop()]:
            if nb not in seen_n:
                seen_n.add(nb)
                stack.append(nb)
    missing = set(nodes) - seen_n
    if missing:
        raise SystemExit(f"walk graph not connected: {sorted(missing)}")

    # link every POI to its nearest graph node (gates are nodes themselves)
    plain_nodes = {k: v for k, v in nodes.items() if not k.startswith("gate-")}
    links = {}
    for p in POIS:
        if p["id"] in nodes:
            links[p["id"]] = (p["id"], 0.0)
            continue
        best = min(plain_nodes, key=lambda k: dist_px(plain_nodes[k], p["px"]))
        links[p["id"]] = (best, dist_px(plain_nodes[best], p["px"]) * M_PER_PX)

    # Dijkstra from every node
    def dijkstra(src):
        dist = {src: 0.0}
        pq = [(0.0, src)]
        while pq:
            d, u = heapq.heappop(pq)
            if d > dist[u]:
                continue
            for v, w in adj[u]:
                nd = d + w
                if nd < dist.get(v, 1e18):
                    dist[v] = nd
                    heapq.heappush(pq, (nd, v))
        return dist

    node_dist = {k: dijkstra(k) for k in nodes}

    # areas: stage audience capacity is the published figure, else the area at 2 people per m²
    def area_m2(pts):
        s = 0.0
        for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1]):
            s += x1 * y2 - x2 * y1
        return abs(s) / 2

    out_pois = []
    for p in POIS:
        x, y = p["px"]
        cat = CATEGORIES[p["cat"]]
        lon, lat = px_to_lonlat(x, y)
        rec = {
            "id": p["id"], "type": cat["type"], "category": p["cat"], "name": p["name"],
            "x": m(x), "y": m(y), "lon": lon, "lat": lat,
        }
        if p["code"]:
            rec["code"] = p["code"]
        if p["sub"]:
            rec["subcategory"] = p["sub"]
        cap, basis = p["capacity"], p["cap_basis"]
        if p["id"] in STAGE_AREAS:
            a = area_m2(STAGE_AREAS[p["id"]])
            rec["area_m2"] = round(a)
            cap, basis = int(round(a * 2, -2)), "estimare: suprafața publicului x 2 persoane/m² (fără cifră publicată)"
            if p["id"] in PUBLISHED_CAPACITY:
                cap, basis = PUBLISHED_CAPACITY[p["id"]]
                rec["capacity_source"] = CAPACITY_SOURCE
            rec["footprint"] = STAGE_AREAS[p["id"]]
        elif p["area"] is not None:
            if isinstance(p["area"][1], (int, float)):
                (cx, cy), r = p["area"]
                rec["footprint_circle"] = {"x": cx, "y": cy, "r": r}
            else:
                rec["footprint"] = p["area"]
        if cap is not None:
            rec["capacity"] = cap
            rec["capacity_basis"] = basis
        if p["desc"]:
            rec["description"] = p["desc"]
        node, d = links[p["id"]]
        rec["node"] = node
        rec["node_dist_m"] = round(d, 1)
        out_pois.append(rec)

    # walk times between all POIs: last-mile + graph + last-mile
    ids = [p["id"] for p in out_pois]
    minutes = []
    for a in ids:
        na, da = links[a]
        row = []
        for b in ids:
            nb, db = links[b]
            if a == b:
                row.append(0)
                continue
            dm = da + node_dist[na][nb] + db
            row.append(round(dm / WALK_SPEED / 60, 1))
        minutes.append(row)

    areas_out = []
    for id_, kind, name, geom in AREAS:
        rec = {"id": id_, "kind": kind, "name": name}
        if isinstance(geom[1], (int, float)):  # circle: [[cx, cy], r]
            rec["circle"] = {"x": geom[0][0], "y": geom[0][1], "r": geom[1]}
        else:
            rec["polygon"] = geom
        areas_out.append(rec)

    rot = math.degrees(math.atan2(GEO_A.imag, GEO_A.real))
    data = {
        "meta": {
            "name": "Nibiru 2026 – festival map",
            "version": 1,
            "units": "metres",
            "frame": "x to the right, y down, as on the official map; origin at its top-left corner",
            "width_m": m(IMG_W), "height_m": m(IMG_H),
            "m_per_official_px": M_PER_PX,
            "walk_speed_mps": WALK_SPEED,
            "official_map": {"file": "harta-oficiala-nibiru.webp", "width_px": IMG_W, "height_px": IMG_H},
            "georef": {
                "method": "similarity fit to the georeferenced satellite image on matched landmarks",
                "satellite": "harta-nibiru-satellite.png (+ .map, WGS84)",
                "map_up_bearing_deg": round(rot, 1),
                "fit_scale_m_per_px": round(abs(GEO_A) * 8 * SAT_M_PER_PX_FULL, 4),
                "residual_m": {n: round(r, 1) for (n, _, _), r in zip(CONTROL, GEO_RES)},
                "note": "The official map is an illustration; lon/lat are good to ~15-40 m.",
            },
            "legend_removed": True,
        },
        "categories": CATEGORIES,
        "pois": out_pois,
        "areas": areas_out,
        "decor": DECOR,
        "graph": {
            "nodes": [{"id": k, "x": m(v[0]), "y": m(v[1])} for k, v in nodes.items()],
            "edges": [{"a": a, "b": b, "length_m": round(dist_px(nodes[a], nodes[b]) * M_PER_PX, 1)}
                      for a, b in edges],
        },
    }
    (HERE / "nibiru_map.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    walk = {"unit": "minutes", "walk_speed_mps": WALK_SPEED, "ids": ids, "minutes": minutes}
    (HERE / "walk_times.json").write_text(json.dumps(walk, ensure_ascii=False, separators=(",", ":")),
                                          encoding="utf-8")
    # Same data as a script, so web pages work when opened straight from disk (file://),
    # where browsers block fetch() of local JSON.
    (HERE / "nibiru_map.js").write_text(
        "// Generated by build_map.py; do not edit. Same content as nibiru_map.json + walk_times.json.\n"
        f"window.NIBIRU_MAP = {json.dumps(data, ensure_ascii=False, separators=(',', ':'))};\n"
        f"window.NIBIRU_WALK = {json.dumps(walk, ensure_ascii=False, separators=(',', ':'))};\n",
        encoding="utf-8")

    far = sorted(((r["node_dist_m"], r["id"]) for r in out_pois), reverse=True)[:5]
    print(f"POIs: {len(out_pois)}  areas: {len(areas_out)}  nodes: {len(nodes)}  edges: {len(edges)}")
    print(f"scale fit {abs(GEO_A) * 8 * SAT_M_PER_PX_FULL:.4f} m/px, map-up bearing {rot:.1f} deg, "
          f"residual rms {math.sqrt(sum(r * r for r in GEO_RES) / len(GEO_RES)):.1f} m")
    print("farthest POI->node links (m):", far)
    i, j = ids.index("gate-NW"), ids.index("gate-SE")
    print(f"gate NW -> gate SE: {minutes[i][j]} min; gate NW -> stage A: {minutes[i][ids.index('stage-A')]} min")


if __name__ == "__main__":
    main()
