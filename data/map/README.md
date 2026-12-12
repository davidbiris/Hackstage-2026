# Nibiru 2026 map as data

`build_map.py` is the source of truth. It holds every place on the official map at its pixel position in `harta-oficiala-nibiru.webp`, so any entry can be checked against the image. Running it writes two files:

```
python data/map/build_map.py
```

| File | What it holds |
| --- | --- |
| `nibiru_map.json` | Places (`pois`), ground shapes (`areas`), decoration, and the walkway graph (`graph`). All in metres. |
| `walk_times.json` | Walking minutes between every pair of places, along the walkway graph at 1.2 m/s. `minutes[i][j]` is from `ids[i]` to `ids[j]`. |
| `nibiru_map.js` | Both files above as one script (`window.NIBIRU_MAP`, `window.NIBIRU_WALK`). The web map loads this, so it opens straight from disk without a server. |

## Coordinates

- Metres, x to the right and y down, in the official map's orientation. The origin is the official map's top-left corner, so `metres = pixels × 0.25`.
- The scale comes from the georeferenced satellite image (`harta-nibiru-satellite.png` + `.map`). A fit on 11 matched landmarks gives 0.252 m per pixel and puts map "up" 17° east of true north.
- The official map is an illustration, so a single place can sit 15–40 m from its true spot. Each place also has `lat`/`lon` at that accuracy.

## Places

Each place has `id`, `type`, `category`, `name`, `x`, `y`, and where known `code`, `capacity`, `capacity_basis`, `footprint`, and `node`, the walkway junction it connects to.

- `type` is the shared-contract type: `gate`, `stage`, `bar`, `food`, `toilet`, `experience`. The map adds `shop`, `service` and `outside`, which still has to be agreed with the team.
- Ids are unique even where the official map reuses a label. For example `food-1` and `fashion-1`, `partner-A` and `stage-A`. A stand number used twice becomes `food-17` and `food-17b`.
- Stage capacity is the figure Nibiru has published where one exists: Nibiru Arena 30,000 people and Berăria Nibiru 1,000 seats (`capacity_source` holds the link, read on 13 December 2026). Nibiru Central Stage and The Fool have no published figure and keep the estimate, audience area × 2 people/m². The Arena's drawn audience area is far too small for 30,000 people, so do not derive a density from it. All other capacities are rough estimates and are labelled as such.

The legend from the official map is not reproduced. Its names are stored on the places instead.
