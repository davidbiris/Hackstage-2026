"""AI upscale of cropped clips to 1080x1920 (Real-ESRGAN via spandrel). Standalone: needs only
torch, spandrel, numpy and ffmpeg, so it can be copied to a GPU server and run there.

    python upscale.py --model weights/realesr-general-x4v3.pth IN_DIR OUT_DIR

Every IN_DIR/**/<name>.crop.mkv, or <name>.seg.mkv with its <name>.map.json (the small form that
`python -m highlights reframe --steps track,pack` writes for sending over a slow connection),
becomes OUT_DIR/**/<name>.up.mkv (near-lossless H.264, BT.709). The model enlarges 4x; the result
is then scaled to exactly 1080x1920, so 720p sources are supersampled.
Licences: Real-ESRGAN code and weights BSD-3, spandrel MIT.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import time
from pathlib import Path

import numpy as np


def load_model(path: str | Path, blend: str | Path | None = None, blend_weight: float = 0.0):
    """Load the upscaler. `blend` mixes in a second checkpoint of the same architecture (for
    realesr-general-x4v3 the 'wdn' weights, which keep more of the source's grain)."""
    import torch
    from spandrel import ModelLoader
    desc = ModelLoader().load_from_file(str(path))
    if blend and blend_weight > 0:
        other = ModelLoader().load_from_file(str(blend)).model.state_dict()
        sd = desc.model.state_dict()
        desc.model.load_state_dict({k: (1 - blend_weight) * v + blend_weight * other[k] for k, v in sd.items()})
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    desc.to(dev).eval()
    if dev == "cuda" and desc.supports_half:
        desc.half()
    return desc


def _probe(path: Path) -> tuple[int, int, str]:
    res = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=width,height,r_frame_rate", "-of", "json", str(path)], capture_output=True, check=True)
    s = json.loads(res.stdout)["streams"][0]
    return int(s["width"]), int(s["height"]), s["r_frame_rate"]


def _read(cmd: list[str], w: int, h: int):
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    n = w * h * 3
    try:
        while True:
            b = p.stdout.read(n)
            if len(b) < n:
                break
            yield np.frombuffer(b, np.uint8).reshape(h, w, 3)
    finally:
        p.kill()            # the caller may stop before the end of the file
        p.stdout.close()
        p.wait()


def _frames(src: Path):
    """(width, height, frame rate, frames) of the cropped picture.

    <name>.crop.mkv is the crop itself. <name>.seg.mkv is a stream copy of the source around the
    clip, with <name>.map.json saying, for every output frame, which decoded frame of the segment
    it is and where the window sits in it: a few MB to send instead of a lossless crop.
    """
    if src.name.endswith(".seg.mkv"):
        m = json.loads(src.with_name(src.name.replace(".seg.mkv", ".map.json")).read_text(encoding="utf-8"))
        sw, sh = _probe(src)[:2]
        cw, ch = m["crop"]

        def gen():
            want, i = m["frame"], 0
            dec = _read(["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(src), "-an",
                         "-vf", "scale=in_color_matrix=bt709:in_range=tv", "-fps_mode", "passthrough",
                         "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], sw, sh)
            for j, frame in enumerate(dec):
                while i < len(want) and want[i] == j:
                    x = m["x"][i]
                    yield frame[:, x:x + cw]
                    i += 1
                if i >= len(want):
                    break
            if i < len(want):
                raise RuntimeError(f"{src.name}: segment ended at output frame {i} of {len(want)}")
        return cw, ch, str(m["fps"]), gen()
    w, h, rate = _probe(src)
    return w, h, rate, _read(["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(src), "-f", "rawvideo",
                              "-pix_fmt", "rgb24", "-"], w, h)


def upscale_file(src: Path, dst: Path, model, out_w: int = 1080, out_h: int = 1920, batch: int = 4,
                 crf: int = 12) -> float:
    """Returns frames per second achieved."""
    import torch
    import torch.nn.functional as F
    w, h, rate, source = _frames(src)
    dev = next(model.model.parameters()).device
    dtype = next(model.model.parameters()).dtype
    tmp = dst.with_suffix(".part.mkv")
    enc = subprocess.Popen(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
         "-s", f"{out_w}x{out_h}", "-r", rate, "-i", "-",
         "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
         "-c:v", "libx264", "-preset", "fast", "-crf", str(crf), "-threads", "6",
         "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", str(tmp)],
        stdin=subprocess.PIPE)
    frames, t0 = 0, time.time()
    while True:
        bufs = []
        for frame in source:
            bufs.append(frame)
            if len(bufs) == batch:
                break
        if not bufs:
            break
        x = torch.from_numpy(np.stack(bufs)).to(dev).permute(0, 3, 1, 2).to(dtype) / 255.0
        with torch.no_grad():
            y = model(x).float().clamp(0, 1)
            if y.shape[-2:] != (out_h, out_w):
                y = F.interpolate(y, size=(out_h, out_w), mode="bicubic", antialias=True, align_corners=False)
            y = (y.clamp(0, 1) * 255.0 + 0.5).to(torch.uint8).permute(0, 2, 3, 1).contiguous().cpu().numpy()
        enc.stdin.write(y.tobytes())
        frames += len(bufs)
    enc.stdin.close()
    if enc.wait() != 0:
        raise RuntimeError(f"ffmpeg failed writing {dst}")
    tmp.replace(dst)
    return frames / max(1e-6, time.time() - t0)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("in_dir", type=Path)
    ap.add_argument("out_dir", type=Path)
    ap.add_argument("--model", required=True)
    ap.add_argument("--blend", help="second checkpoint to mix in (same architecture)")
    ap.add_argument("--blend-weight", type=float, default=0.0)
    ap.add_argument("--batch", type=int, default=4)
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    model = load_model(a.model, a.blend, a.blend_weight)
    a.out_dir.mkdir(parents=True, exist_ok=True)
    files = sorted([*a.in_dir.rglob("*.crop.mkv"), *a.in_dir.rglob("*.seg.mkv")])
    for i, src in enumerate(files, 1):
        name = src.name.replace(".crop.mkv", ".up.mkv").replace(".seg.mkv", ".up.mkv")
        dst = a.out_dir / src.relative_to(a.in_dir).with_name(name)
        dst.parent.mkdir(parents=True, exist_ok=True)
        if dst.exists() and not a.force:
            continue
        fps = upscale_file(src, dst, model, batch=a.batch)
        print(f"[upscale] {i}/{len(files)} {dst.name}: {fps:.1f} frames/s", flush=True)
    print("UPSCALE_DONE", flush=True)


if __name__ == "__main__":
    main()
