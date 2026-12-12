"""True 9:16 reframe: a full-height crop that follows the subject, enlarged to 1080x1920.

Replaces the 'whole widescreen frame over a blurred background' render. Steps per clip, each
cached in data/<festival>/<set>/reframe/:

  track    <folder>.track.json  where the 9:16 window sits in every output frame
  crop     <folder>.crop.mkv    that window cut out of the source, lossless, at source resolution
  upscale  <folder>.up.mkv      enlarged to 1080x1920 by Real-ESRGAN (upscale.py; optional, any GPU)
  pack     <folder>.seg.mkv + .map.json  instead of crop, to upscale on another machine: a few MB to send
  finish   clips/<folder>/clip.mp4, thumbnail.jpg, clip.json: audio, loudness, burned-in captions

Without an .up.mkv the finish step enlarges the crop with Lanczos instead.

How the window is placed (track): the clip is split into shots at hard cuts, and the window never
pans across a cut. In each shot it goes where the most "interest" fits: prominent people (DETR),
then motion and picture detail, with a pull towards the centre. A shot whose subject stays put
gets a fixed window; one whose subject walks gets a slow, speed-limited pan.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

import numpy as np

from .common import probe, read_json, run_ffmpeg, write_json

OUT_W, OUT_H, FPS = 1080, 1920, 30
LOW_W = 320            # analysis width for cuts, motion and detail
DET_FPS = 5            # people are looked for this often
DET_W = 960
TO_RGB = "scale=in_color_matrix=bt709:in_range=tv"                 # sources are BT.709 limited range
TO_YUV = "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p"
TAGS = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]

DEFAULTS = {
    "mode": "crop",                  # crop | blur
    "detector": "facebook/detr-resnet-50",   # Apache-2.0; loaded with revision no_timm
    "person_min_score": 0.8,
    "person_min_height": 0.16,       # of the frame height; smaller people don't steer the window
    "weights": {"person": 3.0, "motion": 1.0, "detail": 0.6},
    "centre_pull": 0.35,             # how strongly the window prefers the middle of the frame
    "centre_pull_wide": 2.0,         # the same for shots without a clear subject
    "dominance": 0.6,                # one person must carry this share of the people in frame to be followed
    "person_share": 0.4,             # a shot follows people when this share of its samples shows one
    "cut_ncc": 0.55,                 # frame-to-frame similarity below this (and well below its neighbours) is a cut
    "min_shot_s": 0.3,
    "deadband": 0.10,                # of the source width; subject drift below this keeps the window fixed
    "pan_smooth_s": 0.8,
    "pan_max_speed": 0.22,           # source widths per second
    "upscale_model": None,           # path to a Real-ESRGAN .pth to enlarge on this machine (needs spandrel)
    "upscale_name": "realesr-general-x4v3",
    "crf": 18,
    "preset": "slow",
}


def settings(w: dict) -> dict:
    cfg = {**DEFAULTS, **(w.get("reframe") or {})}
    cfg["weights"] = {**DEFAULTS["weights"], **((w.get("reframe") or {}).get("weights") or {})}
    return cfg


def crop_width(src_w: int, src_h: int) -> int | None:
    """Width of the 9:16 window at full source height; None when the source is not wide enough to crop."""
    cw = int(round(src_h * OUT_W / OUT_H))
    return cw if src_w >= cw * 1.15 else None


# ---------------------------------------------------------------------------------------------
# frames in, frames out

def _decode(source: Path | str, start: float, dur: float, vf: str, w: int, h: int):
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", f"{start:.3f}", "-t", f"{dur:.3f}",
           "-i", str(source), "-an", "-vf", vf, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    n = w * h * 3
    try:
        while True:
            buf = p.stdout.read(n)
            if len(buf) < n:
                break
            yield np.frombuffer(buf, np.uint8).reshape(h, w, 3)
    finally:
        p.stdout.close()
        p.wait()


def _even(v: float) -> int:
    return max(2, int(round(v / 2)) * 2)


# ---------------------------------------------------------------------------------------------
# track

_DETECTOR = None


def _detector(name: str):
    global _DETECTOR
    if _DETECTOR is None:
        import torch
        from transformers import DetrForObjectDetection, DetrImageProcessor
        dev = "cuda" if torch.cuda.is_available() else "cpu"
        proc = DetrImageProcessor.from_pretrained(name, revision="no_timm")
        model = DetrForObjectDetection.from_pretrained(name, revision="no_timm").to(dev).eval()
        _DETECTOR = (proc, model, dev)
    return _DETECTOR


def _people(frames: list[np.ndarray], cfg: dict) -> list[list[tuple[float, float, float, float, float]]]:
    """Per frame: (x0, y0, x1, y1, score) of each person, as fractions of the frame."""
    import torch
    proc, model, dev = _detector(cfg["detector"])
    out = []
    for i in range(0, len(frames), 8):
        batch = frames[i:i + 8]
        inputs = proc(images=batch, return_tensors="pt", size={"shortest_edge": 540, "longest_edge": 960}).to(dev)
        with torch.no_grad():
            res = model(**inputs)
        sizes = torch.tensor([[1, 1]] * len(batch), device=dev)
        for r in proc.post_process_object_detection(res, threshold=cfg["person_min_score"], target_sizes=sizes):
            keep = r["labels"] == 1   # COCO person
            out.append([(*map(float, b), float(s)) for b, s in zip(r["boxes"][keep].cpu(), r["scores"][keep].cpu())])
    return out


def _cuts(gray: np.ndarray, cfg: dict) -> list[int]:
    """Frame indices where a new shot starts (always including 0). gray: (N, h, w) float32."""
    n = len(gray)
    small = gray[:, ::6, ::6].reshape(n, -1)
    small = small - small.mean(1, keepdims=True)       # a strobe changes brightness, not structure
    small /= np.linalg.norm(small, axis=1, keepdims=True) + 1e-6
    ncc = np.ones(n)
    ncc[1:] = (small[1:] * small[:-1]).sum(1)
    cuts, min_len = [0], max(2, int(cfg["min_shot_s"] * FPS))
    for i in range(1, n):
        lo, hi = max(1, i - 6), min(n, i + 7)
        around = np.median(np.r_[ncc[lo:i], ncc[i + 1:hi]]) if hi - lo > 1 else 1.0
        if ncc[i] < cfg["cut_ncc"] and ncc[i] < around - 0.25 and i - cuts[-1] >= min_len:
            cuts.append(i)
    return cuts


def _best_window(profile: np.ndarray, win: int, pull: float) -> float:
    """Left edge (in profile columns) of the window holding the most mass, preferring the centre."""
    c = np.concatenate([[0.0], np.cumsum(profile)])
    span = len(profile) - win
    s = c[win:win + span + 1] - c[:span + 1]
    x0 = np.arange(span + 1)
    s = s - pull * profile.sum() * ((x0 - span / 2) / max(1, span)) ** 2
    best = np.flatnonzero(s >= s.max() - 0.01 * max(profile.sum(), 1e-9))
    return float(best.mean())


def plan_track(source: Path | str, start: float, dur: float, cfg: dict) -> dict:
    """Left edge of the 9:16 window (source pixels) for each of the clip's 30 fps output frames."""
    pr = probe(source)
    sw, sh = pr["width"], pr["height"]
    cw = crop_width(sw, sh)
    if cw is None:
        raise ValueError(f"source is {sw}x{sh}: too narrow for a 9:16 crop")
    lw, lh = LOW_W, _even(LOW_W * sh / sw)
    low = np.stack(list(_decode(source, start, dur, f"fps={FPS},scale={lw}:{lh}:flags=area,{TO_RGB}", lw, lh)))
    n = len(low)
    gray = low.astype(np.float32).mean(3)
    cuts = _cuts(gray, cfg)
    shot_of = np.searchsorted(cuts, np.arange(n), side="right") - 1

    dw, dh = min(DET_W, sw), _even(min(DET_W, sw) * sh / sw)
    det = list(_decode(source, start, dur, f"fps={DET_FPS},scale={dw}:{dh},{TO_RGB}", dw, dh))
    people = _people(det, cfg)
    step = FPS // DET_FPS
    win = cw / sw * lw
    wts = cfg["weights"]
    cols = np.arange(lw)
    samples: dict[int, list[tuple]] = {}       # shot -> [(frame, left edge px, person strength, base profile)]
    for k, boxes in enumerate(people):
        i = min(n - 1, k * step)
        j = i - 2 if i >= 2 and shot_of[i - 2] == shot_of[i] else min(n - 1, i + 2)
        if shot_of[j] != shot_of[i]:
            j = i
        motion = np.abs(gray[i] - gray[j])
        motion = np.clip(motion - np.median(motion), 0, None).sum(0)
        gx = np.abs(np.diff(gray[i], axis=1)).sum(0)
        detail = np.r_[gx, gx[-1]]
        person, strength, wgts = np.zeros(lw), 0.0, []
        for x0, y0, x1, y1, score in boxes:
            h, wd = y1 - y0, x1 - x0
            if h < cfg["person_min_height"]:
                continue
            wgt = score * wd * h * h
            wgt *= 1 - 0.6 * abs(x0 + x1 - 1)   # camera operators centre their subject
            if y1 > 0.97 and y0 > 0.45:      # cut off by the bottom edge, low in the frame: audience in front
                wgt *= 0.15
            person[(cols >= x0 * lw) & (cols <= x1 * lw)] += wgt / max(1.0, wd * lw)
            wgts.append(wgt)
        strength = float(sum(wgts))
        if wgts and max(wgts) < cfg["dominance"] * strength:
            strength = 0.0                   # a group or a crowd close-up: no single subject to follow
        profile = np.zeros(lw)
        for name, p in (("motion", motion), ("detail", detail)):
            if p.sum() > 1e-6:
                profile += wts[name] * p / p.sum()
        base = profile.copy()            # motion and detail only: summed over a shot that has no clear subject
        if strength > 0:
            profile += wts["person"] * min(1.0, strength / 0.01) * person / person.sum()
        left = _best_window(profile, int(round(win)), cfg["centre_pull"]) * sw / lw
        samples.setdefault(int(shot_of[i]), []).append((i, left, strength, base))

    xs = np.zeros(n)
    centre = (sw - cw) / 2
    prev = centre
    shots = []
    for s, a in enumerate(cuts):
        b = cuts[s + 1] if s + 1 < len(cuts) else n
        pts = samples.get(s, [])
        with_person = [p for p in pts if p[2] > 0]
        if not pts:                      # too short to hold a sample: keep the window where it was
            xs[a:b], mode = prev, "hold"
        elif len(with_person) < cfg["person_share"] * len(pts):
            # No clear subject (crowd, wide stage, fireworks): one fixed window for the whole shot.
            total = np.sum([p[3] for p in pts], axis=0)
            xs[a:b], mode = _best_window(total, int(round(win)), cfg["centre_pull_wide"]) * sw / lw, "wide"
        else:
            t = np.array([p[0] for p in with_person], float)
            v = np.array([p[1] for p in with_person], float)
            spread = np.percentile(v, 90) - np.percentile(v, 10)
            if len(v) < 4 or spread < cfg["deadband"] * sw:
                xs[a:b], mode = float(np.median(v)), "fixed"
            else:
                if len(v) >= 5:          # drop single-sample jumps before smoothing
                    pad = np.pad(v, 2, mode="edge")
                    v = np.array([np.median(pad[q:q + 5]) for q in range(len(v))])
                path = np.interp(np.arange(a, b), t, v)
                sig = cfg["pan_smooth_s"] * FPS
                k = np.exp(-0.5 * (np.arange(-int(3 * sig), int(3 * sig) + 1) / sig) ** 2)
                path = np.convolve(np.pad(path, len(k) // 2, mode="edge"), k / k.sum(), mode="valid")
                lim = cfg["pan_max_speed"] * sw / FPS
                for q in range(1, len(path)):
                    path[q] = path[q - 1] + np.clip(path[q] - path[q - 1], -lim, lim)
                xs[a:b], mode = path, "pan"
        prev = xs[b - 1]
        shots.append({"start_frame": int(a), "frames": int(b - a), "mode": mode,
                      "x": [int(round(xs[a])), int(round(xs[b - 1]))]})
    xs = np.clip(np.round(xs), 0, sw - cw).astype(int)
    return {"source_size": [sw, sh], "crop": [cw, sh], "fps": FPS, "frames": int(n), "shots": shots,
            "x": xs.tolist()}


# ---------------------------------------------------------------------------------------------
# crop, finish

def crop_clip(source: Path | str, start: float, dur: float, track: dict, out: Path) -> None:
    """The tracked window as a lossless RGB video at source resolution."""
    sw, sh = track["source_size"]
    cw = track["crop"][0]
    xs = track["x"]
    enc = subprocess.Popen(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
         "-s", f"{cw}x{sh}", "-r", str(FPS), "-i", "-", "-c:v", "libx264rgb", "-qp", "0", "-preset", "fast", str(out)],
        stdin=subprocess.PIPE)
    for i, frame in enumerate(_decode(source, start, dur, f"fps={FPS},{TO_RGB}", sw, sh)):
        x = xs[min(i, len(xs) - 1)]
        enc.stdin.write(np.ascontiguousarray(frame[:, x:x + cw]).tobytes())
    enc.stdin.close()
    if enc.wait() != 0:
        raise RuntimeError(f"ffmpeg failed writing {out}")


def pack_clip(source: Path | str, start: float, dur: float, track: dict, seg: Path, mp: Path) -> None:
    """For upscaling on another machine: a stream copy of the source around the clip (a few MB) and a
    map from every output frame to the segment frame it is, found by exact frame comparison."""
    lead = 8.0
    s0 = max(0.0, start - lead)
    run_ffmpeg(["-ss", f"{s0:.3f}", "-t", f"{start - s0 + dur + 2:.3f}", "-i", str(source), "-map", "0:v:0",
                "-c", "copy", str(seg)])
    lw, lh = 96, 54
    scale = f"scale={lw}:{lh}:flags=area,{TO_RGB}"
    ref = list(_decode(source, start, dur, f"fps={FPS},{scale}", lw, lh))
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(seg), "-an", "-vf", scale,
           "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    idx, i, j, n = [], 0, 0, lw * lh * 3
    while i < len(ref):
        buf = p.stdout.read(n)
        if len(buf) < n:
            break
        while i < len(ref) and ref[i].tobytes() == buf:     # an output frame may repeat a source frame
            idx.append(j)
            i += 1
        j += 1
    p.kill()
    p.stdout.close()
    p.wait()
    if i < len(ref):
        raise RuntimeError(f"{seg.name}: output frame {i} of {len(ref)} not found in the segment")
    write_json(mp, {"fps": FPS, "crop": track["crop"], "frame": idx, "x": track["x"][:len(idx)]})


def finish_clip(video: Path, source: Path | str, start: float, dur: float, folder: Path, has_ass: bool,
                cfg: dict, logo: str | None = None) -> str:
    """clip.mp4 from the cropped (or cropped and upscaled) video plus the source's audio. Returns the upscaler used."""
    pv = probe(video)
    if (pv["width"], pv["height"]) == (OUT_W, OUT_H):
        fc, how = "[0:v]setsar=1[v0]", "ai"
    else:   # no AI upscale: enlarge the lossless crop here
        fc = f"[0:v]{TO_RGB},scale={OUT_W}:{OUT_H}:flags=lanczos+accurate_rnd+full_chroma_int,{TO_YUV},setsar=1[v0]"
        how = "lanczos"
    inputs = ["-i", str(video.resolve()), "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", str(source)]
    if logo and Path(logo).exists():
        inputs += ["-i", str(Path(logo).resolve())]
        fc += ";[2:v]scale=220:-1[lg];[v0][lg]overlay=W-w-40:60[v1]"
    else:
        fc += ";[v0]null[v1]"
    # ffmpeg runs inside the clip folder so the subtitle path needs no escaping.
    fc += ";[v1]subtitles=captions.ass[v]" if has_ass else ";[v1]null[v]"
    af = (f"afade=t=in:d=0.3,afade=t=out:st={max(0, dur - 0.3):.2f}:d=0.3,"
          "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000")
    run_ffmpeg([*inputs, "-filter_complex", fc, "-map", "[v]", "-map", "1:a:0", "-af", af,
                "-c:v", "libx264", "-preset", cfg["preset"], "-crf", str(cfg["crf"]), "-pix_fmt", "yuv420p", *TAGS,
                "-r", str(FPS), "-t", f"{dur:.3f}", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
                "clip.mp4"], cwd=folder)
    return how


def upscale_local(crop: Path, up: Path, cfg: dict) -> bool:
    """Run upscale.py on this machine when its model file is configured and present."""
    model = cfg.get("upscale_model")
    if not model or not Path(model).exists():
        return False
    try:
        from .upscale import load_model, upscale_file
        upscale_file(crop, up, load_model(model), OUT_W, OUT_H)
    except Exception as e:      # no spandrel, no GPU memory, ...: Lanczos still gives a clip
        print(f"[reframe] AI upscale unavailable ({type(e).__name__}: {str(e)[:120]}); using Lanczos")
        return False
    return True


def reframe_clip(source: Path | str, start: float, dur: float, folder: Path, has_ass: bool, w: dict,
                 logo: str | None = None, steps: tuple[str, ...] = ("track", "crop", "upscale", "finish"),
                 force: bool = False) -> dict | None:
    """Run the named steps for one clip. Returns the clip's `render` metadata after 'finish', else None."""
    cfg = settings(w)
    tmp = folder.parent.parent / "reframe"
    tmp.mkdir(exist_ok=True)
    tj, crop, up = (tmp / f"{folder.name}.{e}" for e in ("track.json", "crop.mkv", "up.mkv"))
    if "track" in steps and (force or not tj.exists()):
        write_json(tj, plan_track(source, start, dur, cfg))
    if "crop" in steps and (force or not crop.exists()):
        crop_clip(source, start, dur, read_json(tj), crop)
        up.unlink(missing_ok=True)
    if "pack" in steps and (force or not (tmp / f"{folder.name}.map.json").exists()):
        pack_clip(source, start, dur, read_json(tj), tmp / f"{folder.name}.seg.mkv", tmp / f"{folder.name}.map.json")
    if "upscale" in steps and not up.exists() and crop.exists():
        upscale_local(crop, up, cfg)
    if "finish" not in steps:
        return None
    how = finish_clip(up if up.exists() else crop, source, start, dur, folder, has_ass, cfg, logo)
    return {"reframe": "crop_track", "upscale": cfg["upscale_name"] if how == "ai" else "lanczos",
            "lufs": -14, "size": f"{OUT_W}x{OUT_H}", "burned_captions": bool(has_ass)}


def reframe_set(set_dir: Path, w: dict, steps: tuple[str, ...], force: bool = False,
                only: set[str] | None = None) -> None:
    """Re-render the picture of a set's existing clips as tracked 9:16 crops; everything else is kept."""
    info = read_json(set_dir / "set.json")
    clips = read_json(set_dir / "clips.json")
    judged = read_json(set_dir / "judged.json")
    for c in clips:
        if only and c["folder"] not in only:
            continue
        folder = set_dir / "clips" / c["folder"]
        start, dur = c["source"]["in_s"], c["source"]["out_s"] - c["source"]["in_s"]
        has_ass = bool(c["render"].get("burned_captions")) and (folder / "captions.ass").exists()
        print(f"[reframe] {set_dir.name}/{c['folder']} ({dur:.1f}s): {', '.join(steps)}")
        render = reframe_clip(info["source"], start, dur, folder, has_ass, w, info.get("logo"), steps, force)
        if render is None:
            continue
        j = judged[int(c["folder"][:2]) - 1]["judge"]       # folder NN_ is the clip's place in judged.json
        hook = min(max(0.0, j["hook_s"] - (start - info["start"])), dur - 0.1)
        run_ffmpeg(["-ss", f"{hook:.2f}", "-i", str(folder / "clip.mp4"), "-frames:v", "1", "-q:v", "3",
                    str(folder / "thumbnail.jpg")])
        c["render"] = render
        write_json(folder / "clip.json", c)
    write_json(set_dir / "clips.json", clips)
