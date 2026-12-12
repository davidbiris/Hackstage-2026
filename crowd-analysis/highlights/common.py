"""Shared helpers: config loading, time parsing, ffmpeg calls, robust statistics."""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import yaml

ROOT = Path(__file__).resolve().parent.parent
CONFIG_DIR = ROOT / "config"
HOP_S = 0.5  # analysis grid: one row every 0.5 s


def load_yaml(path: Path | str) -> dict:
    return yaml.safe_load(Path(path).read_text(encoding="utf-8")) or {}


def load_config() -> dict:
    return {
        "weights": load_yaml(CONFIG_DIR / "weights.yaml"),
        "prompts": load_yaml(CONFIG_DIR / "prompts.yaml"),
    }


def parse_time(v: Any) -> float | None:
    """Accept seconds (int/float) or 'hh:mm:ss(.f)' / 'mm:ss' strings."""
    if v is None or v == "":
        return None
    if isinstance(v, (int, float)):
        return float(v)
    parts = [float(p) for p in str(v).strip().split(":")]
    total = 0.0
    for p in parts:
        total = total * 60 + p
    return total


def fmt_time(s: float) -> str:
    s = max(0.0, float(s))
    return f"{int(s // 3600):02d}:{int(s % 3600 // 60):02d}:{s % 60:05.2f}"


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", str(s).lower()).strip("-") or "set"


def run_ffmpeg(args: list[str], cwd: Path | str | None = None) -> None:
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args]
    res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, cwd=cwd)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg failed: {' '.join(cmd)}\n{res.stderr.decode(errors='replace')[-2000:]}")


def probe(video: Path | str) -> dict:
    res = subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(video)],
        capture_output=True, check=True,
    )
    info = json.loads(res.stdout)
    v = next((s for s in info["streams"] if s["codec_type"] == "video"), None)
    a = next((s for s in info["streams"] if s["codec_type"] == "audio"), None)
    fps = None
    if v and v.get("avg_frame_rate", "0/0") != "0/0":
        n, d = v["avg_frame_rate"].split("/")
        fps = float(n) / float(d) if float(d) else None
    return {
        "duration": float(info["format"]["duration"]),
        "width": int(v["width"]) if v else None,
        "height": int(v["height"]) if v else None,
        "fps": fps,
        "has_audio": a is not None,
    }


def write_json(path: Path, obj: Any) -> None:
    path.write_text(json.dumps(obj, indent=2, ensure_ascii=False, default=_json_default), encoding="utf-8")


def read_json(path: Path) -> Any:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def _json_default(o: Any):
    if isinstance(o, (np.floating,)):
        return float(o)
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, np.ndarray):
        return o.tolist()
    raise TypeError(type(o))


def robust_z(x: np.ndarray, window: int) -> np.ndarray:
    """Robust z-score against a centred rolling window (median / MAD).

    Short series fall back to the whole-series baseline.
    """
    x = np.asarray(x, dtype=float)
    if len(x) == 0:
        return x
    s = pd.Series(x)
    if len(x) <= window:
        med = np.nanmedian(x)
        mad = np.nanmedian(np.abs(x - med))
        med_arr, mad_arr = np.full_like(x, med), np.full_like(x, mad)
    else:
        mp = max(10, window // 4)
        med_arr = s.rolling(window, center=True, min_periods=mp).median().to_numpy()
        mad_arr = (s - med_arr).abs().rolling(window, center=True, min_periods=mp).median().to_numpy()
    scale = 1.4826 * mad_arr
    # Sparse / zero-inflated features have MAD ~ 0; floor the scale with a fraction of the
    # set's std so routine flicker cannot reach the clip at z=10.
    floor = max(1e-6, 0.35 * float(np.nanstd(x)))
    z = (x - med_arr) / np.maximum(scale, floor)
    return np.clip(np.nan_to_num(z), -5, 10)


def smooth(x: np.ndarray, seconds: float) -> np.ndarray:
    n = max(1, int(round(seconds / HOP_S)))
    if n <= 1:
        return np.asarray(x, dtype=float)
    k = np.hanning(n + 2)[1:-1]
    k /= k.sum()
    return np.convolve(np.asarray(x, dtype=float), k, mode="same")
