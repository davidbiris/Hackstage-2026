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


def _profane(c: dict) -> bool:
    """Burned-in captions with (masked) swear words or slurs: the attendee app has under-18 users."""
    from .captions import SLURS, SWEAR, _bare
    words = " ".join(o.get("text", "") for o in c.get("on_screen_captions", [])).split()
    return any(_bare(w) in SWEAR | SLURS for w in words)


def _pick(clips: list[dict], top: int, per_category: int) -> list[dict]:
    """Best clips by final score, at most per_category of one kind; clean captions first, then
    captioned clips first on ties. Clips with profane captions are used only if nothing else is left."""
    order = sorted(clips, key=lambda c: (_profane(c), -(c["scores"].get("final") or 0), not c.get("on_screen_captions")))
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
    return sorted(out, key=lambda c: c["rank"])


def export(data_root: Path, set_dirs: list[str], out_root: Path, top: int = 5, per_category: int = 2,
           force: bool = False) -> None:
    out_root.mkdir(parents=True, exist_ok=True)
    total = 0
    for sd in set_dirs:
        src = data_root / sd
        clips = read_json(src / "clips.json")
        sel = _pick(clips, top, per_category)
        dst = out_root / sd
        if dst.exists() and force:
            shutil.rmtree(dst)
        (dst / "clips").mkdir(parents=True, exist_ok=True)
        for c in sel:
            folder = c["folder"]
            s, d = src / "clips" / folder, dst / "clips" / folder
            d.mkdir(parents=True, exist_ok=True)
            if force or not (d / "clip.mp4").exists():
                run_ffmpeg(["-i", str(s / "clip.mp4"), "-vf", "scale=540:960", "-c:v", "libx264", "-preset", "slow",
                            "-crf", "28", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k",
                            "-movflags", "+faststart", str(d / "clip.mp4")])
                run_ffmpeg(["-i", str(s / "thumbnail.jpg"), "-vf", "scale=540:-2", "-q:v", "5", str(d / "thumbnail.jpg")])
            for f in ("caption_ro.txt", "reasoning.md", "clip.json"):
                if (s / f).exists():
                    shutil.copy2(s / f, d / f)
        write_json(dst / "clips.json", sel)
        mb = sum(f.stat().st_size for f in dst.rglob("*") if f.is_file()) / 1e6
        total += mb
        print(f"[export] {sd}: {len(sel)} of {len(clips)} clips, {mb:.1f} MB -> {dst}")
    print(f"[export] total {total:.1f} MB in {out_root}")
