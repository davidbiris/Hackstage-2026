"""Clipper service: upload a long set from the organizer dashboard and get the craziest shorts in Creators.

    python -m highlights serve            # http://127.0.0.1:8790

The attendee web app proxies /clipper to this port (schedule/web/vite.config.ts), and its Creators
"Surse video" section has the upload panel (schedule/web/src/admin/creators/ClipperUpload.tsx).

A job runs the full pipeline on the uploaded file (detectors, Gemini judge, render, craziness
ranking), exports the craziest clips to app_export/ and adds the set to
schedule/contracts/crowd_analysis_map.json. The attendee server re-reads that map on change, so
the shorts appear in Creators as drafts waiting for approval. One job runs at a time (GPU).

Endpoints (JSON):
  GET  /clipper/api/health
  GET  /clipper/api/slots                every night's slots, for the "which set is this" picker
  PUT  /clipper/api/upload?name=<file>   raw file body; returns {upload_id, file, size_mb, duration_s}
  POST /clipper/api/jobs                 {upload_id, slot_id, night, rights_confirmed, brand_words?}
  GET  /clipper/api/jobs                 newest first, with stage, progress, log tail and result
"""
from __future__ import annotations

import json
import os
import queue
import re
import subprocess
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import yaml

from .common import ROOT, load_config, probe, read_json, slug, write_json

REPO = ROOT.parent
UPLOADS = ROOT / "uploads"
FESTIVAL = REPO / "schedule" / "contracts" / "festival.json"
MAP = REPO / "schedule" / "contracts" / "crowd_analysis_map.json"
STAGE_MAP = REPO / "data" / "map" / "nibiru_map.json"
# Pipeline stages in the order they print, with a rough share of the run time (for the progress bar).
STAGE_WEIGHTS = [("ingest", 2), ("audio", 6), ("stems", 22), ("voice", 8), ("visual", 12), ("fuse", 1),
                 ("judge", 35), ("render", 10), ("rank", 3), ("export", 1)]
STAGE_LABELS = {"queued": "În coadă", "ingest": "Pregătire audio", "audio": "Analiză audio",
                "stems": "Separare voce", "voice": "Voce și strigăte", "visual": "Analiză video",
                "fuse": "Momente candidate", "judge": "Evaluare video (Gemini)", "render": "Randare clipuri",
                "rank": "Clasament: cele mai tari", "export": "Trimitere în Creators", "done": "Gata",
                "error": "Eroare", "interrupted": "Întrerupt"}

_lock = threading.Lock()
_jobs: dict[str, dict] = {}
_queue: "queue.Queue[str]" = queue.Queue()


# ---------- persistence ----------

def _save() -> None:
    with _lock:
        write_json(UPLOADS / "jobs.json", list(_jobs.values()))


def _load() -> None:
    p = UPLOADS / "jobs.json"
    if not p.exists():
        return
    for j in read_json(p):
        if j["status"] in ("queued", "running"):
            j["status"], j["stage"] = "interrupted", "interrupted"
            j["stage_label"] = STAGE_LABELS["interrupted"]
        _jobs[j["id"]] = j


# ---------- lineup ----------

def _festival() -> dict:
    return read_json(FESTIVAL) if FESTIVAL.exists() else {"name": "Hackstage Fest 2026", "nights": []}


def _stage_names() -> dict[str, str]:
    try:
        return {p["id"]: p["name"] for p in read_json(STAGE_MAP)["pois"] if p["type"] == "stage"}
    except Exception:
        return {}


def slots() -> list[dict]:
    fest, names = _festival(), _stage_names()
    mapped = {s.get("slot_id") for s in (read_json(MAP).get("sets", []) if MAP.exists() else [])}
    out = []
    for n in fest.get("nights", []):
        f = REPO / n["lineup"]
        if not f.exists():
            continue
        for s in read_json(f).get("slots", []):
            out.append({"night": n["night"], "slot_id": s["id"], "artist_id": s["artist_id"], "artist": s["artist"],
                        "stage_id": s["stage_id"], "stage": names.get(s["stage_id"], s["stage_id"]),
                        "start": s["start"], "end": s["end"], "has_clips": s["id"] in mapped})
    return out


# ---------- the job ----------

def _set(job: dict, **kw) -> None:
    with _lock:
        job.update(kw)
        if "stage" in kw:
            job["stage_label"] = STAGE_LABELS.get(kw["stage"], kw["stage"])
            done = sum(w for s, w in STAGE_WEIGHTS[: [s for s, _ in STAGE_WEIGHTS].index(kw["stage"])]) \
                if kw["stage"] in dict(STAGE_WEIGHTS) else (100 if kw["stage"] == "done" else job.get("progress", 0))
            job["progress"] = max(job.get("progress", 0), round(done * 100 / sum(w for _, w in STAGE_WEIGHTS)))
    _save()


def _upsert_map(entry: dict) -> None:
    m = read_json(MAP)
    sets = [s for s in m.get("sets", []) if s.get("set_dir") != entry["set_dir"]]
    sets.append(entry)
    m["sets"] = sets
    MAP.write_text(json.dumps(m, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _run(job: dict) -> None:
    cfg = load_config()
    fest = _festival()
    slot = next(s for s in slots() if s["slot_id"] == job["slot_id"] and s["night"] == job["night"])
    set_id = f"{slug(slot['artist'])}-{job['id'][:6]}"
    set_dir = f"{slug(fest['name'])}/{set_id}"
    jdir = Path(job["path"]).parent  # the upload's own folder: uploads/<upload_id>/
    meta = {
        "festival": fest["name"], "festival_tag": "#" + fest.get("hashtag", slug(fest["name"]).replace("-", "")),
        "stage": "", "date": str(n["date"]) if (n := next((x for x in fest.get("nights", []) if x["night"] == job["night"]), None)) else "",
        "language": "ro",
        "brand_words": sorted(set(cfg["weights"].get("service", {}).get("brand_words", []) + job.get("brand_words", []))),
        "sets": [{"id": set_id, "artist": slot["artist"], "clips_allowed": bool(job["rights_confirmed"])}],
    }
    (jdir / "meta.yaml").write_text(yaml.safe_dump(meta, allow_unicode=True, sort_keys=False), encoding="utf-8")
    _set(job, status="running", stage="ingest", set_dir=set_dir, started_at=time.time())

    cmd = [sys.executable, "-u", "-m", "highlights", "run", job["path"], "--meta", str(jdir / "meta.yaml"),
           "--clips", "10", "--judge"]
    env = {**os.environ, "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8"}
    log = []
    with subprocess.Popen(cmd, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                          encoding="utf-8", errors="replace", env=env) as p:
        for line in p.stdout:
            line = line.rstrip()
            if not line or "Warning" in line or "warn(" in line:
                continue
            log.append(line)
            m = re.match(r"^\[(\w+)\]", line)
            if m and m.group(1) in dict(STAGE_WEIGHTS) and m.group(1) != job.get("stage"):
                _set(job, stage=m.group(1))
            with _lock:
                job["log"] = log[-12:]
        code = p.wait()
    (jdir / "run.log").write_text("\n".join(log), encoding="utf-8")
    if code != 0:
        raise RuntimeError(next((l for l in reversed(log) if "Error" in l), f"pipeline exited with {code}"))

    _set(job, stage="export")
    from .export import export
    svc = cfg["weights"].get("service", {})
    export(ROOT / "data", [set_dir], ROOT / "app_export", top=svc.get("top", 3), force=True,
           min_craziness=svc.get("min_craziness", 8.0))
    _upsert_map({"set_dir": set_dir, "night": job["night"], "poi_id": slot["stage_id"], "slot_id": slot["slot_id"],
                 "artist_id": slot["artist_id"], "recording_start_ts": f"{slot['start']}:00", "crowd_size": None})
    exported = read_json(ROOT / "app_export" / set_dir / "clips.json")
    log_path = ROOT / "data" / set_dir / "judge_log.json"
    rank_path = ROOT / "data" / set_dir / "rank.json"
    cost = (read_json(log_path)["cost_usd"] if log_path.exists() else 0) + \
           (read_json(rank_path)["cost_usd"] if rank_path.exists() else 0)
    _set(job, status="done", stage="done", finished_at=time.time(), result={
        "clips_total": len(read_json(ROOT / "data" / set_dir / "clips.json")),
        "exported": [{"folder": c["folder"], "craziness": c.get("craziness"), "why": c.get("craziness_why"),
                      "caption": c["captions"]["social_ro"]} for c in exported],
        "rights_blocked": not job["rights_confirmed"], "cost_usd": round(cost, 3)})


def _worker() -> None:
    while True:
        jid = _queue.get()
        job = _jobs.get(jid)
        if not job:
            continue
        try:
            _run(job)
        except Exception as e:  # keep the service alive; show the error in the panel
            _set(job, status="error", stage="error", error=f"{type(e).__name__}: {str(e)[:300]}", finished_at=time.time())


# ---------- HTTP ----------

class Handler(BaseHTTPRequestHandler):
    server_version = "clipper/1"

    def log_message(self, fmt, *args):  # quieter console
        if "/jobs" not in self.path:
            sys.stderr.write("[serve] " + fmt % args + "\n")

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _err(self, code, msg):
        self._json({"error": msg}, code)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/clipper/api/health":
            from .judge import _key_from_files
            cfg = load_config()
            key = os.environ.get("GEMINI_API_KEY") or _key_from_files(cfg["weights"]["judge"].get("key_file"))
            busy = any(j["status"] == "running" for j in _jobs.values())
            return self._json({"ok": True, "judge_key": bool(key), "busy": busy})
        if path == "/clipper/api/slots":
            return self._json(slots())
        if path == "/clipper/api/jobs":
            with _lock:
                jobs = sorted(_jobs.values(), key=lambda j: -j["created_at"])
            return self._json([{k: v for k, v in j.items() if k != "path"} for j in jobs])
        return self._err(404, "not found")

    def do_PUT(self):
        u = urlparse(self.path)
        if u.path != "/clipper/api/upload":
            return self._err(404, "not found")
        name = (parse_qs(u.query).get("name") or ["video.mp4"])[0]
        ext = Path(name).suffix.lower() or ".mp4"
        if ext not in {".mp4", ".mov", ".mkv", ".webm", ".m4v"}:
            return self._err(400, "Format nesuportat: folosește mp4, mov, mkv sau webm.")
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0:
            return self._err(400, "Fișier gol.")
        uid = uuid.uuid4().hex[:12]
        d = UPLOADS / uid
        d.mkdir(parents=True, exist_ok=True)
        dst = d / f"source{ext}"
        with open(dst, "wb") as f:
            left = n
            while left > 0:
                chunk = self.rfile.read(min(1 << 20, left))
                if not chunk:
                    break
                f.write(chunk)
                left -= len(chunk)
        if left:
            return self._err(400, "Încărcarea s-a întrerupt.")
        try:
            info = probe(dst)
        except Exception:
            return self._err(400, "Fișierul nu pare să fie un video.")
        if not info["has_audio"]:
            return self._err(400, "Video-ul nu are sunet: detectorul se bazează pe audio.")
        write_json(d / "upload.json", {"upload_id": uid, "file": name, "path": str(dst), "probe": info})
        return self._json({"upload_id": uid, "file": name, "size_mb": round(n / 1e6, 1),
                           "duration_s": round(info["duration"], 1)})

    def do_POST(self):
        if urlparse(self.path).path != "/clipper/api/jobs":
            return self._err(404, "not found")
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        except json.JSONDecodeError:
            return self._err(400, "JSON invalid.")
        up = UPLOADS / str(body.get("upload_id", "")) / "upload.json"
        if not body.get("upload_id") or not up.exists():
            return self._err(400, "Încarcă întâi video-ul.")
        night, slot_id = body.get("night"), body.get("slot_id")
        slot = next((s for s in slots() if s["slot_id"] == slot_id and s["night"] == night), None)
        if not slot:
            return self._err(400, "Alege setul (noaptea și slotul) filmat în video.")
        u = read_json(up)
        job = {"id": uuid.uuid4().hex[:10], "created_at": time.time(), "file": u["file"], "path": u["path"],
               "duration_s": round(u["probe"]["duration"], 1), "night": night, "slot_id": slot_id,
               "artist": slot["artist"], "stage_id": slot["stage_id"], "rights_confirmed": bool(body.get("rights_confirmed")),
               "brand_words": [w.strip() for w in body.get("brand_words", []) if str(w).strip()],
               "status": "queued", "stage": "queued", "stage_label": STAGE_LABELS["queued"], "progress": 0, "log": []}
        with _lock:
            _jobs[job["id"]] = job
        _save()
        _queue.put(job["id"])
        return self._json({k: v for k, v in job.items() if k != "path"}, 201)


def serve(host: str = "127.0.0.1", port: int = 8790) -> None:
    UPLOADS.mkdir(exist_ok=True)
    _load()
    threading.Thread(target=_worker, daemon=True).start()
    print(f"[serve] clipper service on http://{host}:{port}  (uploads in {UPLOADS})")
    ThreadingHTTPServer((host, port), Handler).serve_forever()
