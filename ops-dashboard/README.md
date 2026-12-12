# Ops dashboard

Dec 12, 2026 · Marius

The Live ops screen (`/ops` in the team plan): the festival map with every place coloured by its alert level, a clock to play or scrub through the day, the alert feed with suggested actions, and a panel with charts for the selected place.

| Folder | What it is |
| --- | --- |
| `ops-dashboard/` | this: the web page and the server behind it |
| `anomaly-detection/` | where the alerts and numbers come from (`/live` API) |
| `camera-counts/` | people counting from video; not shown here yet |

## Run it

Install once, from the repository root:

```powershell
.venv\Scripts\python -m pip install -r ops-dashboard\requirements.txt
```

Start the server, also from the repository root:

```powershell
.venv\Scripts\python -m uvicorn server:app --app-dir ops-dashboard --port 8000
```

Then open http://127.0.0.1:8000/ops/. The API documentation is at http://127.0.0.1:8000/docs.

## What is in here

| File | What it does |
| --- | --- |
| `server.py` | serves `/ops` (this page), `/live` (the API from `anomaly-detection/`) and `/map`, `/data/map` (the shared map, read only) |
| `web/index.html` | the page: the map's own left panel, a clock bar, the map, the right panel |
| `web/js/ops.js` | polls `/live/state` every second; clock, alert feed, charts, incident form |
| `web/js/zones.js` | the zones panel: people per zone, every camera, and a camera's live picture in step with its counts |
| `web/js/people.js` | the people on the map, from `/live/people`: each person a camera counts is a dot going through its doorway that fades a few steps on (nobody is tracked past a camera); a zone with a place on the map (the main stage, the toilets) is drawn as a crowd inside the bounds of that place, one dot for about 25 people. Nothing is drawn for the Promenada: its number is known, where its people stand is not |
| `web/js/mapbridge.js` | the Live ops layer on the shared map: alert colours, halos, the live line in the hover card |
| `web/css/ops.css` | layout and styles on top of `web/map/map.css`, in the look of the organizer dashboard (see below) |
| `for-the-map-owner/` | a proposed addition to the shared map, see below |

## The look

The organizer dashboard (`schedule/web/src/admin`, the Live ops tab) shows this page in a frame, so the page is styled as part of it:

- Colours come from `schedule/contracts/festival.json`. `server.py` serves that file's theme as CSS variables at `/ops/theme.css`, under the names `schedule/web/src/theme.ts` gives them; `css/ops.css` carries the same values as defaults, for when the file is missing. The shared map is recoloured from here with the theme's map colours; `web/map` is not edited.
- Type is Inter for text and Montserrat for headings, loaded from Google Fonts (the system font stands in offline).
- Panels, buttons, tags and lists follow that dashboard's: 14 px and 10 px corners, severity as a tinted tag with a shape and a name, alerts and zones as rows with dividers.
- Inside the frame the page drops its own title (the class `embedded` on `<html>`).
- It was reviewed with `schedule/.claude/skills/deslop-ui`: no accent bars, no all-caps microtext, no dot or arrow separators in copy, no boxes inside boxes. The one animation left is the halo of a critical alert that is on now.

The copy is in English; the organizer dashboard's is in Romanian.

## What it uses from other folders

**From `anomaly-detection/`:** `GET /live/pois`, `/live/state`, `/live/alerts`, `/live/series/{poi_id}`, `/live/scenarios`, and `POST /live/clock`, `/live/scenarios`. The endpoints are described in that folder's README.

**From the shared map (David's `web/map/` and `data/map/`):** the page loads `web/map/map.css`, `data/map/nibiru_map.js` and `web/map/map.js` exactly as they are and provides the elements `map.js` looks up (`#map`, `#card`, `#hud`, `#search`, `#filters` and so on). It uses what the map publishes: `window.NibiruMap.data`, `.svg`, `.extraRows` and the `mapready` event.

Nothing in `web/map/` or `data/map/` is edited from here.

## Three workarounds, and a proposal for the map

The map does not yet offer a way to select a place, hear about a selection or recolour a marker. `web/js/mapbridge.js` does those three by reaching into the map page (they are marked `WORKAROUND` in the file):

| Need | How it is done today | What would replace it |
| --- | --- | --- |
| Know which place is selected | watches the `sel` class on the markers | `NibiruMap.onSelect(fn)` |
| Select a place and fly to it | types its name into the map's search and clicks the result | `NibiruMap.select(id, { fly })` |
| Recolour a marker, add a halo | edits the marker's `<circle class="bg">` | `NibiruMap.highlight(id, { color, halo, className })` |

If the map's markup changes, these can break. `for-the-map-owner/map-select-highlight.patch` adds the three functions (plus `get`, `walk`, `selected`) to the object the map already publishes. It adds 51 lines, removes none, applies cleanly to the map as of Dec 12 and was tested on the map page. It is for David to take or change; apply it with:

```powershell
git apply ops-dashboard\for-the-map-owner\map-select-highlight.patch
```

Once it is in, `mapbridge.js` can drop the workarounds.

## Known gaps

- Light theme only.
- The left panel is hidden below 1100 px of width.
- Going back in time replays the day, which takes about two seconds.
