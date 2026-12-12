"""Stage 6 - fusion: per-set baselines, category scores, outlier score, excitement curve, candidates.

Writes scores.parquet, candidates.json, top20.csv and excitement.png.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
from scipy.signal import find_peaks
from sklearn.ensemble import IsolationForest

from .common import HOP_S, fmt_time, read_json, robust_z, smooth, write_json


def build_scores(set_dir: Path, w: dict) -> tuple[pd.DataFrame, dict]:
    df = pd.read_parquet(set_dir / "audio_features.parquet")
    vopath = set_dir / "voice_features.parquet"
    if vopath.exists():  # CLAP prompts, talk-vs-sing on the vocal stem, cue hits
        vo = pd.read_parquet(vopath)
        n = min(len(df), len(vo))
        df = df.iloc[:n].copy()
        for c in vo.columns:
            if c != "t":
                df[c] = vo[c].to_numpy()[:n]
    vpath = set_dir / "visual_features.parquet"
    has_visual = vpath.exists()
    if has_visual:
        vf = pd.read_parquet(vpath)
        t = df["t"].to_numpy() + HOP_S / 2
        cols = ["brightness", "flash_spots", "bright_jump", "color_jump", "residual_motion",
                "vertical_ratio", "cam_motion", "black"]
        for c in cols + [c for c in ("crowd_shot", "dead_shot") if c in vf]:
            df[c] = np.interp(t, vf["t"], vf[c])
        cuts = np.interp(t, vf["t"], vf["cut"].rolling(20, center=True, min_periods=1).sum())  # cuts per 10 s
        df["cut_rate"] = cuts
    win = int(w.get("baseline_window_s", 600) / HOP_S)

    z = pd.DataFrame({"t": df["t"]})
    for c in df.columns:
        if c != "t":
            z[c] = robust_z(df[c].to_numpy(), win)

    # Gate visual features: zero on black frames / graphics; crowd detectors only on crowd shots;
    # flashlights only in dark frames.
    if has_visual:
        dead = df["black"].to_numpy() > 0.5
        if "dead_shot" in df:
            dead |= df["dead_shot"].to_numpy() > 0.5
        for c in w.get("visual_features", []):
            if c in z:
                z.loc[dead, c] = 0.0
        if "crowd_shot" in df:
            not_crowd = df["crowd_shot"].to_numpy() < 0.5
            for c in w.get("crowd_only_features", []):
                if c in z:
                    z.loc[not_crowd, c] = 0.0
        # Phone lights only count in genuinely dark frames (night, dark stage), never
        # in frames that are merely darker than this set's average (dust, shade, daylight).
        dark = df["brightness"] < w.get("flashlight_max_brightness", 55)
        z.loc[~dark, "flash_spots"] = 0.0

    scale = w.get("category_scale", {}) or {}
    cats = {}
    for cat, weights in w["categories"].items():
        avail = {f: wt for f, wt in weights.items() if f in z}
        pos = sum(wt for wt in avail.values() if wt > 0)
        if not avail or pos == 0:
            continue
        s = sum(wt * z[f].clip(lower=-2) for f, wt in avail.items()) / pos
        cats[cat] = smooth(s.to_numpy(), w["smooth_s"]) * float(scale.get(cat, 1.0))

    feat_cols = [c for c in z.columns if c not in ("t", "black", "brightness", "crowd_shot", "dead_shot")]
    X = z[feat_cols].to_numpy()
    iso = IsolationForest(n_estimators=200, random_state=0).fit(X)
    outlier = robust_z(-iso.score_samples(X), win)
    cats["other"] = smooth(outlier, w["smooth_s"]) * w["outlier_weight"]

    cat_df = pd.DataFrame(cats)
    exc = cat_df.max(axis=1).to_numpy()
    if "cut_rate" in z:
        exc = exc + w["cut_burst_bonus"] * z["cut_rate"].clip(0, 3).to_numpy()
    scores = pd.concat([z.add_prefix("z_").rename(columns={"z_t": "t"}), cat_df.add_prefix("cat_")], axis=1)
    scores["excitement"] = smooth(exc, w["smooth_s"])
    scores["category"] = cat_df.idxmax(axis=1)
    return scores, {"has_visual": has_visual, "features": feat_cols}


def _snap(t: float, grid: np.ndarray, direction: str, tol: float) -> float:
    if len(grid) == 0:
        return t
    cand = grid[grid <= t] if direction == "back" else grid[grid >= t]
    if len(cand) == 0:
        return t
    s = cand[-1] if direction == "back" else cand[0]
    return float(s) if abs(s - t) <= tol else t


def _why(row: pd.Series, cat: str, w: dict) -> tuple[str, dict]:
    feats = w["categories"].get(cat, {})
    contrib = {f: round(float(row.get(f"z_{f}", 0.0)), 2) for f in feats if f"z_{f}" in row}
    top = sorted(contrib.items(), key=lambda kv: -kv[1] * np.sign(feats.get(kv[0], 1)))[:3]
    if cat == "other":
        return "unusual moment for this set (outlier score)", contrib
    return f"{cat}: " + ", ".join(f"{f} z={v:+.1f}" for f, v in top), contrib


def pick_candidates(scores: pd.DataFrame, music: dict, n_clips: int, w: dict, set_dur: float) -> list[dict]:
    exc = scores["excitement"].to_numpy()
    peaks, props = find_peaks(exc, height=w["min_peak_z"], distance=int(w["min_peak_gap_s"] / HOP_S))
    order = peaks[np.argsort(-props["peak_heights"])]
    downbeats = np.array(music.get("downbeats", []))
    drops = np.array([d["t"] for d in music.get("drops", [])])
    tol = w["snap_tolerance_s"]
    # The per-category cap applies to the final clips (after the judge); the shortlist is
    # allowed shortlist_factor times as many per category so the judge has room to reject.
    shortlist_cap = w["per_category_cap"] * w["shortlist_factor"]
    out, per_cat = [], {}
    for p in order:
        row = scores.iloc[p]
        cat = row["category"]
        if per_cat.get(cat, 0) >= shortlist_cap:
            continue
        peak_t, peak_v = float(row["t"]), float(exc[p])
        start = peak_t - w["pre_roll_s"]
        # Drops: start at the build-up, a bit earlier.
        if cat == "drop":
            start = peak_t - w["pre_roll_s"] - 4
        # Extend the end while the moment is still hot.
        e = p + int(w["post_roll_s"] / HOP_S)
        while e < len(exc) - 1 and exc[e] > 0.5 * peak_v and (e - p) * HOP_S < w["clip_max_s"] - w["pre_roll_s"]:
            e += 1
        end = float(scores["t"].iloc[min(e, len(exc) - 1)])
        # Don't stop on a build-up: if a drop lands near or just after the end, include its payoff.
        extended = ""
        late = drops[(drops > end - w["drop_tail_s"]) & (drops <= end + w["drop_lookahead_s"])
                     & (drops > start + 5)]
        if len(late):
            end = max(end, float(late[0]) + w["drop_tail_s"])
            start = max(start, end - w["clip_max_s"])
            extended = f"; extended to include the drop at {fmt_time(late[0])[:8]}"
        start = _snap(max(0.0, start), downbeats, "back", tol)
        end = _snap(min(set_dur, end), downbeats, "fwd", tol)
        if end - start < w["clip_min_s"]:
            end = min(set_dur, start + w["clip_min_s"])
            start = max(0.0, end - w["clip_min_s"])
        end = min(end, start + w["clip_max_s"])
        if any(min(end, c["end"]) - max(start, c["start"]) > 0.3 * (end - start) for c in out):
            continue
        why, contrib = _why(row, cat, w)
        why += extended
        out.append({
            "rank": len(out) + 1, "category": cat, "peak_s": peak_t, "start": round(start, 2), "end": round(end, 2),
            "excitement": round(peak_v, 3), "detector_score": round(peak_v / (peak_v + 3.0), 3),
            "why": why, "features": contrib,
            "category_scores": {c[4:]: round(float(row[c]), 2) for c in scores.columns if c.startswith("cat_")},
        })
        per_cat[cat] = per_cat.get(cat, 0) + 1
        if len(out) >= n_clips * w["shortlist_factor"]:
            break
    return out


def _plot(scores: pd.DataFrame, cands: list[dict], path: Path, title: str) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    t = scores["t"] / 60
    fig, ax = plt.subplots(figsize=(16, 5))
    for c in [c for c in scores.columns if c.startswith("cat_")]:
        ax.plot(t, scores[c], lw=0.6, alpha=0.5, label=c[4:])
    ax.plot(t, scores["excitement"], color="black", lw=1.2, label="excitement")
    for c in cands:
        ax.axvspan(c["start"] / 60, c["end"] / 60, color="orange", alpha=0.25)
        ax.text(c["peak_s"] / 60, c["excitement"], str(c["rank"]), fontsize=8, ha="center", va="bottom")
    ax.set_xlabel("minutes into set")
    ax.set_ylabel("robust z")
    ax.set_title(title)
    ax.legend(ncol=9, fontsize=7, loc="upper left")
    fig.tight_layout()
    fig.savefig(path, dpi=110)
    plt.close(fig)


def fuse(set_dir: Path, cfg: dict, n_clips: int, force: bool = False) -> list[dict]:
    out = set_dir / "candidates.json"
    if out.exists() and not force:
        print(f"[fuse] {set_dir.name}: cached")
        return read_json(out)
    w = cfg["weights"]
    info = read_json(set_dir / "set.json")
    scores, meta = build_scores(set_dir, w)
    music = read_json(set_dir / "music.json")
    cands = pick_candidates(scores, music, n_clips, w, info["end"] - info["start"])
    scores.to_parquet(set_dir / "scores.parquet")
    write_json(out, cands)
    pd.DataFrame([{"rank": c["rank"], "time": fmt_time(c["peak_s"]), "start": fmt_time(c["start"]),
                   "end": fmt_time(c["end"]), "category": c["category"], "excitement": c["excitement"],
                   "why": c["why"]} for c in cands[:20]]).to_csv(set_dir / "top20.csv", index=False)
    _plot(scores, cands, set_dir / "excitement.png", f"{info['artist']} - excitement curve")
    print(f"[fuse] {set_dir.name}: {len(cands)} candidates (visual={'on' if meta['has_visual'] else 'off'})")
    return cands
