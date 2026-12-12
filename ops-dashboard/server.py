"""The server behind the Live ops dashboard. Run it from the repository root:

    .venv\\Scripts\\python -m uvicorn server:app --app-dir ops-dashboard --port 8000

Live ops dashboard:   http://127.0.0.1:8000/ops/
The map on its own:   http://127.0.0.1:8000/map/
Interactive API docs: http://127.0.0.1:8000/docs

It serves three things, each from the folder that owns it:
  /live       the anomaly detection API      (anomaly-detection/live/api.py)
  /ops        this dashboard                 (ops-dashboard/web)
  /map, /data/map   the shared festival map  (web/map and data/map, read only)
  /camera-clips     the cameras' demo clips  (camera-counts/data/demo)
  /ops/theme.css    the organizer dashboard's colours (schedule/contracts/festival.json, read only)
"""
import json
import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "anomaly-detection"))      # where the `live` package lives

from live.api import router as live_router  # noqa: E402

app = FastAPI(title="Hackstage 2026 – Live ops")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

app.include_router(live_router, prefix="/live", tags=["live ops"])

THEME = ROOT / "schedule" / "contracts" / "festival.json"


@app.get("/ops/theme.css", include_in_schema=False)
def theme_css():
    """The colours of the organizer dashboard, which shows this page in a frame, as CSS variables.
    They are named as schedule/web/src/theme.ts names them: nested keys joined with '-', '_' as '-'.
    Without that file the answer is empty and the dashboard keeps the defaults in css/ops.css."""
    def flatten(value, name):
        if isinstance(value, str):
            if not set(value) & set(";{}<>"):
                yield name, value
        elif isinstance(value, list):
            for i, item in enumerate(value):
                yield from flatten(item, f"{name}-{i}")
        elif isinstance(value, dict):
            for key, item in value.items():
                key = key.replace("_", "-")
                yield from flatten(item, f"{name}-{key}" if name else f"--{key}")

    try:
        theme = json.loads(THEME.read_text(encoding="utf-8"))["theme"]
    except (OSError, ValueError, KeyError):
        theme = {}
    rules = "".join(f"  {name}: {value};\n" for name, value in flatten(theme, ""))
    return Response(":root {\n" + rules + "}\n", media_type="text/css", headers={"Cache-Control": "no-cache"})


app.mount("/data/map", StaticFiles(directory=ROOT / "data" / "map"), name="map-data")
app.mount("/map", StaticFiles(directory=ROOT / "web" / "map", html=True), name="map")
app.mount("/ops", StaticFiles(directory=HERE / "web", html=True), name="ops")
CLIPS = ROOT / "camera-counts" / "data" / "demo"
CLIPS.mkdir(parents=True, exist_ok=True)      # empty on a machine without the clips: a missing clip is then a plain 404
app.mount("/camera-clips", StaticFiles(directory=CLIPS), name="camera-clips")


@app.get("/", include_in_schema=False)
def home():
    return RedirectResponse("/ops/")
