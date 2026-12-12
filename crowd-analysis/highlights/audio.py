"""Stages 3-4 - audio features on a 0.5 s grid, AudioSet tagger, and music structure.

Writes audio_features.parquet (one row per 0.5 s) and music.json (beats, downbeats, drops).
"""
from __future__ import annotations

import os
from pathlib import Path

import librosa
import numpy as np
import pandas as pd
import soundfile as sf
from scipy.signal import find_peaks

from .common import HOP_S, robust_z, write_json

SR = 16000
FRAME_HOP = 400          # 25 ms analysis frames
N_FFT = 2048
CHUNK_S = 60             # STFT processed in chunks to keep memory flat on long sets


def _frame_features(y: np.ndarray) -> dict[str, np.ndarray]:
    """Per-25ms-frame features, computed chunk by chunk."""
    freqs = librosa.fft_frequencies(sr=SR, n_fft=N_FFT)
    low_mask = freqs < 150
    mel_fb = librosa.filters.mel(sr=SR, n_fft=N_FFT, n_mels=64)
    chunk = CHUNK_S * SR
    feats: dict[str, list] = {"power": [], "low": [], "flat": [], "mel_db": []}
    for i in range(0, len(y), chunk):
        seg = y[i:i + chunk]
        if len(seg) < N_FFT:
            seg = np.pad(seg, (0, N_FFT - len(seg)))
        S = np.abs(librosa.stft(seg, n_fft=N_FFT, hop_length=FRAME_HOP, center=True)) ** 2
        n = int(np.ceil(len(y[i:i + chunk]) / FRAME_HOP))
        S = S[:, :max(1, n)]
        feats["power"].append(S.mean(axis=0))
        feats["low"].append(S[low_mask].sum(axis=0))
        feats["flat"].append(librosa.feature.spectral_flatness(S=np.sqrt(S))[0])
        feats["mel_db"].append(librosa.power_to_db(mel_fb @ S, ref=1.0))
    out = {k: np.concatenate(v, axis=-1) for k, v in feats.items()}
    out["onset_env"] = librosa.onset.onset_strength(S=out.pop("mel_db"), sr=SR, hop_length=FRAME_HOP)
    return out


def _to_grid(x: np.ndarray, n_rows: int, reduce: str = "mean") -> np.ndarray:
    """Aggregate per-frame values into 1 s windows centred on each 0.5 s grid point."""
    fps = SR / FRAME_HOP
    half = int(fps * 0.5)
    out = np.zeros(n_rows)
    for r in range(n_rows):
        c = int((r * HOP_S + HOP_S / 2) * fps)
        w = x[max(0, c - half):c + half]
        out[r] = (w.mean() if reduce == "mean" else w.sum()) if len(w) else 0.0
    return out


def _run_tagger(y: np.ndarray, n_rows: int, cfg: dict) -> dict[str, np.ndarray]:
    """AudioSet tagger (AST, BSD-3) on fixed chunks, interpolated to the grid."""
    import torch
    from transformers import ASTFeatureExtractor, ASTForAudioClassification

    model_id = cfg.get("model", "MIT/ast-finetuned-audioset-10-10-0.4593")
    chunk_s = float(cfg.get("chunk_s", 5.0))
    groups: dict[str, list[str]] = cfg["groups"]
    torch.set_num_threads(max(1, (os.cpu_count() or 4) - 1))
    device = "cuda" if torch.cuda.is_available() else "cpu"
    fe = ASTFeatureExtractor.from_pretrained(model_id)
    model = ASTForAudioClassification.from_pretrained(model_id).to(device).eval()
    label2id = {v: int(k) for k, v in model.config.id2label.items()}
    idx = {}
    for g, labels in groups.items():
        found = [label2id[l] for l in labels if l in label2id]
        missing = [l for l in labels if l not in label2id]
        if missing:
            print(f"[audio] tagger: labels not in model, ignored: {missing}")
        idx[g] = found

    step = int(chunk_s * SR)
    starts = list(range(0, max(1, len(y) - step // 2), step))
    centres, probs = [], {g: [] for g in groups}
    batch = 8
    print(f"[audio] tagger: {len(starts)} chunks of {chunk_s:.0f}s on {device}")
    for b in range(0, len(starts), batch):
        segs = [y[s:s + step] for s in starts[b:b + batch]]
        inputs = fe(segs, sampling_rate=SR, return_tensors="pt").to(device)
        with torch.no_grad():
            p = torch.sigmoid(model(**inputs).logits).cpu().numpy()
        for j, s in enumerate(starts[b:b + batch]):
            centres.append((s + len(segs[j]) / 2) / SR)
            for g, ids in idx.items():
                probs[g].append(float(p[j, ids].max()) if ids else 0.0)
    grid_t = np.arange(n_rows) * HOP_S + HOP_S / 2
    return {f"tag_{g}": np.interp(grid_t, centres, v) for g, v in probs.items()}


def _music_structure(df: pd.DataFrame, onset_env: np.ndarray) -> dict:
    tempo, beat_frames = librosa.beat.beat_track(onset_envelope=onset_env, sr=SR, hop_length=FRAME_HOP)
    beats = librosa.frames_to_time(beat_frames, sr=SR, hop_length=FRAME_HOP)
    # Downbeats: every 4th beat, phase chosen where bass energy is strongest.
    downbeats = beats
    if len(beats) >= 8:
        low = df["low_db"].to_numpy()
        rows = np.clip((beats / HOP_S).astype(int), 0, len(low) - 1)
        phase = int(np.argmax([low[rows[p::4]].mean() for p in range(4)]))
        downbeats = beats[phase::4]

    # Drops: bass jumps after a build-up, ideally preceded by a short gap.
    low, rms, ons = df["low_db"].to_numpy(), df["loud_db"].to_numpy(), df["onset_density"].to_numpy()
    n = len(low)
    k = lambda s: int(s / HOP_S)  # noqa: E731
    raw = np.zeros(n)
    for t in range(k(8), n - k(4)):
        before = low[t - k(8):t - k(1)].mean()
        after = low[t:t + k(4)].mean()
        gap = rms[t - k(8):t - k(2)].mean() - rms[t - k(2):t].min()
        build = ons[t - k(8):t].mean() - ons[t - k(16):t - k(8)].mean() if t >= k(16) else 0.0
        raw[t] = (after - before) + 0.5 * max(0.0, gap - 3) + 0.3 * max(0.0, build)
    df["drop_raw"] = raw
    dz = robust_z(raw, window=k(600))
    peaks, _ = find_peaks(dz, height=3.0, distance=k(30))
    drops = [{"t": float(p * HOP_S), "z": float(dz[p])} for p in peaks]
    return {
        "tempo": float(np.atleast_1d(tempo)[0]),
        "beats": beats.round(3).tolist(),
        "downbeats": np.asarray(downbeats).round(3).tolist(),
        "drops": drops,
    }


def analyse_audio(set_dir: Path, cfg: dict, use_tagger: bool = True, force: bool = False) -> None:
    out_pq, out_music = set_dir / "audio_features.parquet", set_dir / "music.json"
    if out_pq.exists() and out_music.exists() and not force:
        print(f"[audio] {set_dir.name}: cached")
        return
    y, sr = sf.read(set_dir / "audio16k.wav", dtype="float32")
    assert sr == SR, sr
    n_rows = int(len(y) / SR / HOP_S)
    print(f"[audio] {set_dir.name}: {len(y) / SR / 60:.1f} min, {n_rows} rows")
    ff = _frame_features(y)
    onset_frames = librosa.onset.onset_detect(onset_envelope=ff["onset_env"], sr=SR, hop_length=FRAME_HOP)
    onset_mask = np.zeros_like(ff["onset_env"])
    onset_mask[onset_frames] = 1

    df = pd.DataFrame({"t": np.arange(n_rows) * HOP_S})
    df["loud_db"] = 10 * np.log10(_to_grid(ff["power"], n_rows) + 1e-10)
    df["low_db"] = 10 * np.log10(_to_grid(ff["low"], n_rows) + 1e-10)
    df["flux"] = _to_grid(ff["onset_env"], n_rows)
    df["onset_density"] = _to_grid(onset_mask, n_rows, reduce="sum")
    df["flatness"] = _to_grid(ff["flat"], n_rows)

    if use_tagger:
        try:
            for k, v in _run_tagger(y, n_rows, cfg["weights"]["tagger"]).items():
                df[k] = v
        except Exception as e:  # tagger is optional; audio scoring still works without it
            print(f"[audio] tagger skipped: {e}")

    music = _music_structure(df, ff["onset_env"])
    df.to_parquet(out_pq)
    write_json(out_music, music)
    print(f"[audio] tempo {music['tempo']:.0f} bpm, {len(music['beats'])} beats, {len(music['drops'])} drops")
