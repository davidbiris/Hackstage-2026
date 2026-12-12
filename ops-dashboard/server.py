"""The server behind the Live ops dashboard. Run it from the repository root:

    .venv\\Scripts\\python -m uvicorn server:app --app-dir ops-dashboard --port 8000

Live ops dashboard:   http://127.0.0.1:8000/ops/
The map on its own:   http://127.0.0.1:8000/map/
Interactive API docs: http://127.0.0.1:8000/docs

It serves three things, each from the folder that owns it:
  /live       the anomaly detection API      (anomaly-detection/live/api.py)
  /ops        this dashboard                 (ops-dashboard/web)
  /map, /data/map   the shared festival map  (web/map and data/map, read only)
  /camera-clips     the cameras' demo clips  (camera-counts/data/demo, not in git; empty on a machine without them)
"""
import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "anomaly-detection"))      # where the `live` package lives

from live.api import router as live_router  # noqa: E402

app = FastAPI(title="Hackstage 2026 – Live ops")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

app.include_router(live_router, prefix="/live", tags=["live ops"])

app.mount("/data/map", StaticFiles(directory=ROOT / "data" / "map"), name="map-data")
app.mount("/map", StaticFiles(directory=ROOT / "web" / "map", html=True), name="map")
app.mount("/ops", StaticFiles(directory=HERE / "web", html=True), name="ops")
CLIPS = ROOT / "camera-counts" / "data" / "demo"
CLIPS.mkdir(parents=True, exist_ok=True)      # empty on a machine without the clips: a missing clip is then a plain 404
app.mount("/camera-clips", StaticFiles(directory=CLIPS), name="camera-clips")


@app.get("/", include_in_schema=False)
def home():
    return RedirectResponse("/ops/")
