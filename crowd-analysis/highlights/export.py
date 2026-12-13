"""Export app-sized copies of the best clips into a folder that is committed to git.

The full outputs in data/ are ~100 MB of 1080x1920 video per set and stay out of git. The attendee
app (schedule/, Creators / Highlights / Wrapped) only needs a few clips per set, so this writes the
top N clips of each set at 540x960 (the size of the app's own placeholder clips) with the same
clips.json layout, under app_export/<festival>/<set>/. schedule/contracts/crowd_analysis_map.json
points its data_dir at this folder.
"""
from __future__ import annotations

import shutil
from pathlib import Path

from .common import read_json, run_ffmpeg, write_json

APP_CRF = 26   # 540x960; full-frame clips carry about three times the picture of the old letterboxed ones


def _profane(c: dict) -> bool:
    """Burned-in captions with (masked) swear words or slurs: the attendee app has under-18 users."""
    from .captions import SLURS, SWEAR, _bare
    words = " ".join(o.get("text", "") for o in c.get("on_screen_captions", [])).split()
    return any(_bare(w) in SWEAR | SLURS for w in words)


def _score(c: dict) -> float:
    """Side-by-side craziness (0-10) when the set was ranked, else the judge's final score x 10."""
    return c["craziness"] if c.get("craziness") is not None else (c["scores"].get("final") or 0) * 10


def _pick(clips: list[dict], top: int, per_category: int, min_craziness: float) -> list[dict]:
    """Only the craziest: clips at or above min_craziness (the single best if none is), best first,
    at most per_category of one kind; clips with profane captions only if nothing else is left."""
    ranked = any(c.get("craziness") is not None for c in clips)
    pool = [c for c in clips if not ranked or _score(c) >= min_craziness] or [max(clips, key=_score)]
    order = sorted(pool, key=lambda c: (_profane(c), -_score(c), not c.get("on_screen_captions")))
    out, per = [], {}
    for c in order:
        if per.get(c["category"], 0) >= per_category:
            continue
        out.append(c)
        per[c["category"]] = per.get(c["category"], 0) + 1
        if len(out) >= top:
            break
    for c in order:  # top up if the per-category cap left us short
        if len(out) >= top:
            break
        if c not in out:
            out.append(c)
    return sorted(out, key=lambda c: -_score(c))


def _encode(s: Path, d: Path) -> None:
    """App-sized copy of one clip folder's video and thumbnail."""
    run_ffmpeg(["-i", str(s / "clip.mp4"), "-vf", "scale=540:960:flags=lanczos", "-c:v", "libx264", "-preset", "slow",
                "-crf", str(APP_CRF), "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k",
                "-movflags", "+faststart", str(d / "clip.mp4")])
    run_ffmpeg(["-i", str(s / "thumbnail.jpg"), "-vf", "scale=540:-2", "-q:v", "5", str(d / "thumbnail.jpg")])


def refresh(data_root: Path, set_dirs: list[str], out_root: Path) -> None:
    """Re-encode the clips that are already exported (same selection, same order) from data/, e.g. after a reframe."""
    for sd in set_dirs:
        src, dst = data_root / sd, out_root / sd
        by_folder = {c["folder"]: c for c in read_json(src / "clips.json")}
        sel = [by_folder.get(c["folder"], c) for c in read_json(dst / "clips.json")]
        for c in sel:
            s, d = src / "clips" / c["folder"], dst / "clips" / c["folder"]
            _encode(s, d)
            for f in ("caption_ro.txt", "reasoning.md", "clip.json"):
                if (s / f).exists():
                    shutil.copy2(s / f, d / f)
        write_json(dst / "clips.json", sel)
        print(f"[export] {sd}: refreshed {len(sel)} clips")


def export(data_root: Path, set_dirs: list[str], out_root: Path, top: int = 3, per_category: int = 2,
           force: bool = False, min_craziness: float = 8.0) -> None:
    out_root.mkdir(parents=True, exist_ok=True)
    total = 0
    for sd in set_dirs:
        src = data_root / sd
        clips = read_json(src / "clips.json")
        sel = _pick(clips, top, per_category, min_craziness)
        dst = out_root / sd
        if dst.exists() and force:
            shutil.rmtree(dst)
        (dst / "clips").mkdir(parents=True, exist_ok=True)
        for c in sel:
            folder = c["folder"]
            s, d = src / "clips" / folder, dst / "clips" / folder
            d.mkdir(parents=True, exist_ok=True)
            if force or not (d / "clip.mp4").exists():
                _encode(s, d)
            for f in ("caption_ro.txt", "reasoning.md", "clip.json"):
                if (s / f).exists():
                    shutil.copy2(s / f, d / f)
        write_json(dst / "clips.json", sel)
        mb = sum(f.stat().st_size for f in dst.rglob("*") if f.is_file()) / 1e6
        total += mb
        print(f"[export] {sd}: {len(sel)} of {len(clips)} clips ("
              + ", ".join(f"{c['folder']} {_score(c):.1f}" for c in sel) + f"), {mb:.1f} MB")
    print(f"[export] total {total:.1f} MB in {out_root}")
