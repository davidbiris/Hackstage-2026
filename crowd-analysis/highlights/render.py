"""Stage 9 - render: snap to downbeats, 9:16 reframe (tracked crop, see reframe.py), -14 LUFS, export.

Each clip gets its own folder, clips/NN_<category>_<MMmSSs>/:
  clip.mp4        1080x1920 H.264, -14 LUFS
  thumbnail.jpg   frame at the hook point
  caption_ro.txt  ready-to-paste Romanian social caption + hashtags
  reasoning.md    why this clip was chosen (judge + detector signals, in plain words)
  clip.json       full metadata
The picture is a full-height 9:16 crop that follows the subject (reframe.py); if that fails, or with
reframe.mode: blur in weights.yaml, the whole frame is shown over a blurred copy of itself instead.
"""
from __future__ import annotations

import shutil
from pathlib import Path

import numpy as np
import pandas as pd

from . import reframe
from .captions import write_ass
from .common import fmt_time, read_json, run_ffmpeg, slug, write_json

# Plain-language names for the detector features shown in reasoning.md.
FEATURE_NAMES = {
    "drop_raw": "bass drop (bass jumps after a build-up)",
    "low_db": "bass energy",
    "loud_db": "overall loudness",
    "onset_density": "rhythmic density (hits per second)",
    "flatness": "noisiness (cheering is noise-like)",
    "flux": "sudden changes in the sound",
    "flash_spots": "phone lights in a dark frame",
    "bright_jump": "brightness spike (pyro, strobes, lights)",
    "color_jump": "sudden colour change",
    "residual_motion": "crowd movement (camera motion removed)",
    "vertical_ratio": "up-and-down motion (jumping)",
    "tag_cheer": "cheering / screaming sound",
    "tag_applause": "applause",
    "tag_crowd": "crowd noise",
    "tag_singing": "singing / chanting",
    "tag_speech": "speech",
    "tag_music": "music",
    "tag_explosion": "bangs / explosions",
    "clap_singalong": "sounds like a crowd singing along (CLAP)",
    "clap_cheer": "sounds like a crowd cheering (CLAP)",
    "clap_chant": "sounds like a crowd chanting (CLAP)",
    "clap_drop": "sounds like a bass drop (CLAP)",
    "mc_talk": "artist talking or shouting, not singing (vocal stem)",
    "vocal_db": "artist vocal level (vocal stem)",
    "cue_hit": "MC cue heard, e.g. 'make some noise' (Whisper)",
}
CATEGORY_NAMES = {
    "drop": "drop", "cheer": "crowd roar", "singalong": "singalong", "speech": "artist speaking",
    "flashlights": "phone lights", "spectacle": "spectacle (pyro / lights)", "crowd_motion": "crowd moving",
    "call_response": "call and response", "jumping": "jumping crowd", "pit": "mosh pit", "boo": "booing",
    "rewind": "rewind", "other": "unusual moment",
}


def _snap(t: float, grid: np.ndarray, tol: float, direction: str) -> float:
    if len(grid) == 0:
        return t
    cand = grid[grid <= t] if direction == "back" else grid[grid >= t]
    if len(cand) == 0:
        return t
    s = float(cand[-1] if direction == "back" else cand[0])
    return s if abs(s - t) <= tol else t


def _mmss(s: float) -> str:
    return f"{int(s // 60):02d}m{int(s % 60):02d}s"


def _peak_signals(scores, peak_s: float) -> dict[str, float]:
    """All detector z-scores (max over +-2 s around the peak), for features we can name."""
    if scores is None:
        return {}
    win = scores[(scores["t"] >= peak_s - 2) & (scores["t"] <= peak_s + 2)]
    return {f: round(float(win[f"z_{f}"].max()), 1) for f in FEATURE_NAMES if f"z_{f}" in win and len(win)}


def _reasoning(rank: int, n_kept: int, n_cands: int | None, c: dict, j: dict, meta: dict, dw: float,
               signals: dict | None = None) -> str:
    src = meta["source"]
    cat = meta["category"]
    lines = [
        f"# #{rank} - {CATEGORY_NAMES.get(cat, cat)} - {fmt_time(src['in_s'])[:8]} to {fmt_time(src['out_s'])[:8]}"
        f" ({src['out_s'] - src['in_s']:.0f} s)",
        "",
        f"**Social caption (RO):** {meta['captions']['social_ro']}",
        "",
        "## Why this clip was chosen",
        "",
    ]
    if j.get("score") is not None:
        lines += [f"**What the video judge saw** (Gemini, score {j['score']:.2f} / 1):", "", j.get("reason", ""), ""]
    else:
        lines += ["**Video judge:** not run for this clip; ranked by the detectors only.", ""]
    lines += [
        f"**What the detectors measured:** the moment peaks at {fmt_time(c['peak_s'])[:8]} in the set with an "
        f"excitement score of {c['excitement']:.1f}. Every signal is compared with this set's own normal level, "
        f"so +3 means clearly above normal and +10 is the maximum.",
        "",
    ]
    det_cat = c["category"]
    if det_cat != cat:
        lines += [f"The detectors' first guess was *{CATEGORY_NAMES.get(det_cat, det_cat)}*; the video judge, "
                  f"which watched the clip, labelled it *{CATEGORY_NAMES.get(cat, cat)}*.", ""]
    lines += ["Strongest signals at the peak:", ""]
    feats = sorted((signals or c.get("features", {})).items(), key=lambda kv: -kv[1])
    strong = [(f, v) for f, v in feats if v > 1.0]
    if strong:
        lines += [f"- {FEATURE_NAMES.get(f, f)}: {v:+.1f}" for f, v in strong[:6]]
    else:
        lines += [f"- {c['why']}"]
    other_cats = sorted(((k, v) for k, v in c.get("category_scores", {}).items() if k != c["category"] and v > 2),
                        key=lambda kv: -kv[1])[:3]
    if other_cats:
        lines += ["", "Also high at the same moment: "
                  + ", ".join(f"{CATEGORY_NAMES.get(k, k)} ({v:+.1f})" for k, v in other_cats)]
    lines += [""]
    s = meta["scores"]
    if s["judge"] is not None:
        lines += [f"**Ranking:** final score {s['final']:.2f} = {dw:.0%} detectors ({s['detector']:.2f}) + "
                  f"{1 - dw:.0%} video judge ({s['judge']:.2f}). Rank {rank} of {n_kept} clips kept"
                  + (f" from {n_cands} candidates judged." if n_cands else ".")]
    else:
        lines += [f"**Ranking:** detector score {s['detector']:.2f}. Rank {rank} of {n_kept}."]
    caps = meta.get("on_screen_captions", [])
    lines += ["", "## On-screen captions", ""]
    if caps:
        lines += [f"- {o['at_s']:.1f} s into the clip: **{o['text']}** "
                  f"({'artist shout, timed to the words' if o['kind'] == 'artist_shout' and o['synced_to_audio'] else o['kind'].replace('_', ' ')})"
                  for o in caps]
    else:
        lines += ["- none: no shout or singalong worth highlighting in this clip"]
    lines += ["", f"**Quality flags:** {', '.join(meta['quality_flags']) or 'none'}"]
    if meta["status"] == "blocked_rights":
        lines += ["", "**Rights:** clips are NOT cleared for this set (clips_allowed: false). Internal use only."]
    lines += [
        "", "## Other captions", "",
        f"- RO: {meta['captions']['ro']}",
        f"- EN: {meta['captions']['en']}",
        f"- Hashtags: {' '.join(meta['hashtags'])}",
        "", "## Source", "",
        f"{src['file']}, {fmt_time(src['in_s'])} to {fmt_time(src['out_s'])} "
        f"({src['in_s']:.1f} s to {src['out_s']:.1f} s)",
        "",
    ]
    return "\n".join(lines)


def _render_blur(info: dict, a: float, dur: float, folder: Path, has_ass: bool, logo: str | None) -> None:
    """The fallback reframe: the whole frame, full width, over a blurred copy of itself."""
    fc = ("[0:v]split[a][b];"
          # Blur at quarter resolution, then upscale: same look, ~15x cheaper.
          "[a]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=10:2,"
          "eq=brightness=-0.08,scale=1080:1920[bg];"
          "[b]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v0]")
    inputs = ["-ss", f"{info['start'] + a:.3f}", "-t", f"{dur:.3f}", "-i", info["source"]]
    if logo and Path(logo).exists():
        inputs += ["-i", str(Path(logo).resolve())]
        fc += ";[1:v]scale=220:-1[lg];[v0][lg]overlay=W-w-40:60[v1]"
    else:
        fc += ";[v0]null[v1]"
    # Burned-in key-moment captions; ffmpeg runs inside the clip folder so the path needs no escaping.
    fc += ";[v1]subtitles=captions.ass[v]" if has_ass else ";[v1]null[v]"
    af = (f"afade=t=in:d=0.3,afade=t=out:st={max(0, dur - 0.3):.2f}:d=0.3,"
          "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000")
    run_ffmpeg([*inputs, "-filter_complex", fc, "-map", "[v]", "-map", "0:a:0", "-af", af,
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
                "-r", "30", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "clip.mp4"],
               cwd=folder)


def render(set_dir: Path, cfg: dict, force: bool = False) -> list[dict]:
    w = cfg["weights"]
    info = read_json(set_dir / "set.json")
    judged = read_json(set_dir / "judged.json")
    log_path = set_dir / "judge_log.json"
    n_cands = len(read_json(log_path)["all"]) if log_path.exists() else None
    downbeats = np.array(read_json(set_dir / "music.json").get("downbeats", []))
    scores = pd.read_parquet(set_dir / "scores.parquet") if (set_dir / "scores.parquet").exists() else None
    clips_dir = set_dir / "clips"
    clips_dir.mkdir(exist_ok=True)
    set_dur = info["end"] - info["start"]
    base_id = f"{slug(info['festival'])}-{slug(info.get('stage') or 'stage')}-{slug(info['artist'])}"
    logo = info.get("logo")
    out = []
    for i, c in enumerate(judged, 1):
        j = c["judge"]
        a = _snap(max(0.0, j["best_in_s"]), downbeats, w["snap_tolerance_s"], "back")
        b = _snap(min(set_dur, j["best_out_s"]), downbeats, w["snap_tolerance_s"], "fwd")
        # The attendee app's story card plays only the first 12 s: the payoff must land early.
        max_hook = w.get("captions", {}).get("max_hook_offset_s", 8)
        if j["hook_s"] - a > max_hook:
            a = max(0.0, j["hook_s"] - max_hook)
        if b - a < w["clip_min_s"]:
            b = min(set_dur, a + w["clip_min_s"])
        b = min(b, a + w["clip_max_s"])
        dur = b - a
        category = j.get("category", c["category"])
        clip_id = f"{base_id}-{int(a):05d}"
        folder = clips_dir / f"{i:02d}_{slug(category)}_{_mmss(info['start'] + a)}"
        folder.mkdir(exist_ok=True)
        mp4, jpg = folder / "clip.mp4", folder / "thumbnail.jpg"
        overlays = [o for o in j.get("overlays", []) if o.get("words")]
        has_ass = w.get("captions", {}).get("burn", True) and write_ass(
            folder / "captions.ass", overlays, a, dur, w.get("captions", {}))
        prev = folder / "clip.json"
        how = read_json(prev).get("render") if prev.exists() else None
        if force or not mp4.exists():
            print(f"[render] {i}/{len(judged)} {folder.name} ({dur:.1f}s)")
            how = None
            if reframe.settings(w)["mode"] == "crop":
                # True 9:16: a crop that follows the subject. Any failure falls back to the blurred background.
                try:
                    how = reframe.reframe_clip(info["source"], info["start"] + a, dur, folder, bool(has_ass), w,
                                               logo, force=True)
                except Exception as e:
                    print(f"[render] reframe failed ({type(e).__name__}: {str(e)[:200]}); blurred background instead")
            if how is None:
                _render_blur(info, a, dur, folder, bool(has_ass), logo)
                how = {"reframe": "blur_fallback", "lufs": -14, "size": "1080x1920", "burned_captions": bool(has_ass)}
            hook = min(max(0.0, j["hook_s"] - a), dur - 0.1)
            run_ffmpeg(["-ss", f"{hook:.2f}", "-i", str(mp4), "-frames:v", "1", "-q:v", "3", str(jpg)])
        social = j.get("caption_social_ro") or j["caption_ro"]
        meta = {
            "clip_id": clip_id,
            "rank": i,
            "folder": folder.name,
            "source": {"file": Path(info["source"]).name, "in_s": round(info["start"] + a, 2),
                       "out_s": round(info["start"] + b, 2)},
            "set": {"festival": info["festival"], "stage": info["stage"], "artist": info["artist"],
                    "song": None},
            "category": category,
            "scores": {"detector": c["detector_score"], "judge": j.get("score"), "final": c["final_score"]},
            "why": c["why"],
            "judge_reason": j.get("reason"),
            "detector_signals": c.get("features", {}),
            "quality_flags": j.get("quality_flags", []),
            "captions": {"social_ro": social, "ro": j["caption_ro"], "en": j["caption_en"]},
            "hashtags": j.get("hashtags", []),
            "on_screen_captions": [
                {"kind": o["kind"], "text": o["text"], "at_s": round(o["words"][0]["t0"] - a, 2),
                 "synced_to_audio": o.get("synced_to_audio", False)} for o in overlays],
            "render": how or {"reframe": "blur_fallback", "lufs": -14, "size": "1080x1920",
                              "burned_captions": bool(has_ass)},
            "status": "pending_review" if info.get("clips_allowed", True) else "blocked_rights",
            "files": {"mp4": f"{folder.name}/clip.mp4", "thumb": f"{folder.name}/thumbnail.jpg"},
        }
        write_json(folder / "clip.json", meta)
        (folder / "caption_ro.txt").write_text(f"{social}\n\n{' '.join(meta['hashtags'])}\n", encoding="utf-8")
        (folder / "reasoning.md").write_text(
            _reasoning(i, len(judged), n_cands, c, j, meta, w["judge"]["detector_weight"],
                       _peak_signals(scores, c["peak_s"])), encoding="utf-8")
        out.append(meta)
    # Remove clips from earlier runs (old folders and the earlier flat layout).
    current = {m["folder"] for m in out}
    for f in clips_dir.iterdir():
        if f.is_dir() and f.name not in current:
            shutil.rmtree(f)
        elif f.is_file():
            f.unlink()
    write_json(set_dir / "clips.json", out)
    print(f"[render] {set_dir.name}: {len(out)} clips in {clips_dir}")
    return out
