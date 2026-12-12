"""Stages 2+5 (lite) - cuts, camera vs crowd motion, flashlights and spectacle spikes.

Samples 2 frames per second at 320 px wide straight from the source via an ffmpeg pipe.
Writes visual_features.parquet (one row per sampled frame).
MVP: no SigLIP shot typing; black/static frames are gated out instead.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

import cv2
import numpy as np
import pandas as pd

from .common import read_json

FPS = 2
WIDTH = 320


def _frames(src: str, start: float, dur: float, w: int, h: int):
    H = int(round(h * WIDTH / w / 2) * 2)
    cmd = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-hwaccel", "auto",
        "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", src,
        "-vf", f"fps={FPS},scale={WIDTH}:{H}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-",
    ]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    size = WIDTH * H * 3
    i = 0
    while True:
        buf = proc.stdout.read(size)
        if len(buf) < size:
            break
        yield i / FPS, np.frombuffer(buf, np.uint8).reshape(H, WIDTH, 3)
        i += 1
    proc.wait()


def _bright_spots(gray: np.ndarray) -> int:
    """Count small bright blobs (phone lights) - only meaningful in dark frames."""
    _, th = cv2.threshold(gray, 200, 255, cv2.THRESH_BINARY)
    n, _, stats, _ = cv2.connectedComponentsWithStats(th, connectivity=8)
    areas = stats[1:, cv2.CC_STAT_AREA]
    return int(((areas >= 1) & (areas <= 25)).sum())


class ShotTyper:
    """Zero-shot shot type with SigLIP (Apache-2.0): crowd, aerial, stage, artist, graphics, black."""

    def __init__(self, vcfg: dict):
        import torch
        from transformers import AutoModel, AutoProcessor

        self.torch = torch
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.names = list(vcfg["shot_prompts"])
        local = not vcfg.get("download", False)
        self.proc = AutoProcessor.from_pretrained(vcfg["shot_model"], local_files_only=local)
        self.model = AutoModel.from_pretrained(vcfg["shot_model"], local_files_only=local).to(self.device).eval()
        with torch.no_grad():
            t = self.proc(text=[vcfg["shot_prompts"][n] for n in self.names], padding="max_length",
                          return_tensors="pt").to(self.device)
            e = self.model.get_text_features(**t)
            self.temb = e / e.norm(dim=-1, keepdim=True)
        self.buf: list[tuple[int, np.ndarray]] = []
        self.labels: dict[int, tuple[str, float]] = {}

    def add(self, row_idx: int, frame_bgr: np.ndarray) -> None:
        self.buf.append((row_idx, cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)))
        if len(self.buf) >= 64:
            self.flush()

    def flush(self) -> None:
        if not self.buf:
            return
        with self.torch.no_grad():
            x = self.proc(images=[f for _, f in self.buf], return_tensors="pt").to(self.device)
            e = self.model.get_image_features(**x)
            e = e / e.norm(dim=-1, keepdim=True)
            p = (100.0 * e @ self.temb.T).softmax(dim=-1).cpu().numpy()
        for (i, _), row in zip(self.buf, p):
            k = int(row.argmax())
            self.labels[i] = (self.names[k], float(row[k]))
        self.buf = []

    def close(self) -> None:
        self.flush()
        del self.model
        if self.device == "cuda":
            self.torch.cuda.empty_cache()


def analyse_visual(set_dir: Path, cfg: dict | None = None, force: bool = False) -> None:
    out = set_dir / "visual_features.parquet"
    if out.exists() and not force:
        print(f"[visual] {set_dir.name}: cached")
        return
    info = read_json(set_dir / "set.json")
    p = info["probe"]
    if not p.get("width"):
        print("[visual] no video stream; skipping")
        return
    vcfg = (cfg or {}).get("weights", {}).get("visual", {})
    typer = None
    if vcfg.get("shot_model"):
        try:
            typer = ShotTyper(vcfg)
            print(f"[visual] shot types with {vcfg['shot_model']} on {typer.device}")
        except Exception as e:
            print(f"[visual] shot typing skipped ({type(e).__name__}: {str(e)[:120]})")
    every = int(vcfg.get("shot_every_n_frames", 2))
    rows = []
    prev_gray, prev_hist, prev_b, prev_sat = None, None, None, None
    for t, frame in _frames(info["source"], info["start"], info["end"] - info["start"], p["width"], p["height"]):
        hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        hist = cv2.calcHist([hsv], [0, 1], None, [16, 16], [0, 180, 0, 256])
        cv2.normalize(hist, hist)
        b, sat = float(hsv[..., 2].mean()), float(hsv[..., 1].mean())
        r = {"t": t, "brightness": b, "saturation": sat, "cut": 0, "cam_motion": 0.0,
             "residual_motion": 0.0, "vertical_ratio": 0.0, "bright_jump": 0.0, "color_jump": 0.0,
             "flash_spots": _bright_spots(gray) if b < 90 else 0}
        if prev_gray is not None:
            r["cut"] = int(cv2.compareHist(prev_hist, hist, cv2.HISTCMP_CORREL) < 0.55)
            if not r["cut"]:
                # Brightness/colour jumps only count within a shot: a camera cut is not pyro.
                r["bright_jump"] = max(0.0, b - prev_b)
                r["color_jump"] = abs(sat - prev_sat)
                flow = cv2.calcOpticalFlowFarneback(prev_gray, gray, None, 0.5, 3, 15, 3, 5, 1.2, 0)
                cam = np.median(flow.reshape(-1, 2), axis=0)   # global (camera) motion
                res = flow - cam                               # what the crowd does on its own
                mag = np.linalg.norm(res, axis=2)
                r["cam_motion"] = float(np.linalg.norm(cam))
                r["residual_motion"] = float(mag.mean())
                r["vertical_ratio"] = float(np.abs(res[..., 1]).mean() / (np.abs(res).mean() * 2 + 1e-6))
        if typer is not None and (len(rows) % every == 0 or r["cut"]):
            typer.add(len(rows), frame)
        rows.append(r)
        prev_gray, prev_hist, prev_b, prev_sat = gray, hist, b, sat
        if len(rows) % 600 == 0:
            print(f"[visual] {set_dir.name}: {t / 60:.1f} min")
    df = pd.DataFrame(rows)
    df["black"] = (df["brightness"] < 12).astype(int)
    if typer is not None:
        typer.close()
        # Carry each label forward until the next labelled frame (labels are taken at every cut too).
        shot = pd.Series([typer.labels.get(i, (None, 0.0))[0] for i in range(len(df))]).ffill().bfill()
        df["shot"] = shot.fillna("unknown")
        crowd, dead = set(vcfg.get("crowd_shots", [])), set(vcfg.get("dead_shots", []))
        df["crowd_shot"] = df["shot"].isin(crowd).astype(int)
        df["dead_shot"] = (df["shot"].isin(dead) | (df["black"] > 0)).astype(int)
        print(f"[visual] shots: " + ", ".join(f"{k} {v:.0%}" for k, v in df["shot"].value_counts(normalize=True).items()))
    df.to_parquet(out)
    print(f"[visual] {set_dir.name}: {len(df)} frames, {int(df['cut'].sum())} cuts")
