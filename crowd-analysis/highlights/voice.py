"""Stage 'voice' - CLAP sound prompts and Whisper transcript of the artist's vocal stem.

Writes voice_features.parquet (one row per 0.5 s) and transcript.json (words with times, cue hits).
- CLAP (LAION, Apache-2.0) scores free-text prompts on the mix (crowd singing, roaring...) and on the
  vocal stem (talking/shouting into a mic vs singing a melody).
- Whisper (OpenAI, MIT) transcribes the vocal stem with word timestamps; cue phrases such as
  "make some noise" become call-and-response hits and drive the on-screen captions.
"""
from __future__ import annotations

import re
from pathlib import Path

import numpy as np
import pandas as pd
import soundfile as sf

from .common import HOP_S, read_json, write_json

SR = 16000


def _clap(y_mix: np.ndarray, y_voc: np.ndarray | None, n_rows: int, cfg: dict) -> dict[str, np.ndarray]:
    import librosa
    import torch
    from transformers import ClapModel, ClapProcessor

    device = "cuda" if torch.cuda.is_available() else "cpu"
    model_id = cfg.get("model", "laion/clap-htsat-unfused")
    local = not cfg.get("download", False)  # don't block a run on a multi-GB download
    proc = ClapProcessor.from_pretrained(model_id, local_files_only=local)
    model = ClapModel.from_pretrained(model_id, local_files_only=local).to(device).eval()
    chunk_s = float(cfg.get("chunk_s", 5.0))
    out: dict[str, np.ndarray] = {}
    grid_t = np.arange(n_rows) * HOP_S + HOP_S / 2

    def run(y: np.ndarray, prompts: dict[str, str], prefix: str) -> None:
        names = list(prompts)
        with torch.no_grad():
            t_in = proc(text=[prompts[n] for n in names], return_tensors="pt", padding=True).to(device)
            temb = model.get_text_features(**t_in)
            temb = temb / temb.norm(dim=-1, keepdim=True)
        step = int(chunk_s * SR)
        starts = list(range(0, max(1, len(y) - step // 2), step))
        sims, centres = [], []
        for b in range(0, len(starts), 16):
            segs = [librosa.resample(y[s:s + step], orig_sr=SR, target_sr=48000) for s in starts[b:b + 16]]
            with torch.no_grad():
                a_in = proc(audios=segs, sampling_rate=48000, return_tensors="pt").to(device)
                aemb = model.get_audio_features(**a_in)
                aemb = aemb / aemb.norm(dim=-1, keepdim=True)
                sims.append((aemb @ temb.T).cpu().numpy())
            centres += [(s + step / 2) / SR for s in starts[b:b + 16]]
        sims = np.concatenate(sims)
        for i, n in enumerate(names):
            out[f"{prefix}{n}"] = np.interp(grid_t, centres, sims[:, i])

    print(f"[voice] CLAP on {device}")
    run(y_mix, cfg["mix_prompts"], "clap_")
    if y_voc is not None:
        run(y_voc, cfg["vocal_prompts"], "vclap_")
    del model
    if device == "cuda":
        torch.cuda.empty_cache()
    return out


def _whisper(y: np.ndarray, cfg: dict, language: str | None) -> list[dict]:
    import torch
    from transformers import pipeline

    device = 0 if torch.cuda.is_available() else -1
    model_id = cfg.get("model", "openai/whisper-large-v3-turbo")
    print(f"[voice] Whisper {model_id} on {'cuda' if device == 0 else 'cpu'}")
    from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

    local = not cfg.get("download", False)  # don't block a run on a multi-GB download
    dtype = torch.float16 if device == 0 else torch.float32
    m = AutoModelForSpeechSeq2Seq.from_pretrained(model_id, torch_dtype=dtype, local_files_only=local)
    p = AutoProcessor.from_pretrained(model_id, local_files_only=local)
    asr = pipeline("automatic-speech-recognition", model=m, tokenizer=p.tokenizer,
                   feature_extractor=p.feature_extractor, device=device, torch_dtype=dtype)
    gen = {"task": "transcribe"}
    if language:
        gen["language"] = language
    res = asr({"raw": y, "sampling_rate": SR}, chunk_length_s=30, batch_size=int(cfg.get("batch_size", 8)),
              return_timestamps="word", generate_kwargs=gen)
    words = []
    for ch in res.get("chunks", []):
        t0, t1 = ch["timestamp"]
        if t0 is None:
            continue
        t1 = t1 if t1 is not None else t0 + 0.3
        w = ch["text"].strip()
        if w:
            words.append({"w": w, "t0": round(float(t0), 2), "t1": round(float(t1), 2)})
    del asr
    if device == 0:
        torch.cuda.empty_cache()
    return words


def _find_cues(words: list[dict], cues: list[str]) -> list[dict]:
    """Match cue phrases against the word stream (normalised, contiguous words)."""
    toks = [re.sub(r"[^\w']", "", w["w"].lower()) for w in words]
    hits = []
    for cue in cues:
        ct = cue.lower().split()
        n = len(ct)
        for i in range(len(toks) - n + 1):
            if toks[i:i + n] == ct:
                hits.append({"t": words[i]["t0"], "t_end": words[i + n - 1]["t1"], "phrase": cue,
                             "text": " ".join(w["w"] for w in words[i:i + n])})
    hits.sort(key=lambda h: h["t"])
    # De-duplicate overlapping matches (keep the longest phrase).
    out = []
    for h in hits:
        if out and h["t"] < out[-1]["t_end"]:
            if len(h["phrase"]) > len(out[-1]["phrase"]):
                out[-1] = h
            continue
        out.append(h)
    return out


def analyse_voice(set_dir: Path, cfg: dict, force: bool = False) -> None:
    out_pq, out_tr = set_dir / "voice_features.parquet", set_dir / "transcript.json"
    if out_pq.exists() and out_tr.exists() and not force:
        print(f"[voice] {set_dir.name}: cached")
        return
    vcfg = cfg["weights"]["voice"]
    info = read_json(set_dir / "set.json")
    y_mix, _ = sf.read(set_dir / "audio16k.wav", dtype="float32")
    voc_path = set_dir / "vocals16k.wav"
    y_voc = sf.read(voc_path, dtype="float32")[0] if voc_path.exists() else None
    if y_voc is not None:
        n = min(len(y_mix), len(y_voc))
        y_mix, y_voc = y_mix[:n], y_voc[:n]
    n_rows = int(len(y_mix) / SR / HOP_S)
    df = pd.DataFrame({"t": np.arange(n_rows) * HOP_S})

    # Talk vs sing on the vocal stem with the AudioSet tagger (already used by the audio stage).
    if y_voc is not None:
        from .audio import _run_tagger
        try:
            tag_cfg = {**cfg["weights"]["tagger"], "groups": vcfg["vocal_tagger_groups"]}
            for k, v in _run_tagger(y_voc, n_rows, tag_cfg).items():
                df["v" + k] = v  # vtag_talk, vtag_sing
            df["mc_talk"] = df["vtag_talk"] - df["vtag_sing"]
        except Exception as e:
            print(f"[voice] vocal-stem tagger skipped: {e}")

    # Optional big models: used when available locally (or when download: true), skipped otherwise.
    try:
        for k, v in _clap(y_mix, y_voc, n_rows, vcfg["clap"]).items():
            df[k] = v
        if "vclap_talk" in df and "vclap_sing" in df:  # CLAP's opinion refines the tagger's
            df["mc_talk"] = 0.5 * df.get("mc_talk", 0) + 0.5 * (df["vclap_talk"] - df["vclap_sing"]) * 10
    except Exception as e:
        print(f"[voice] CLAP skipped ({type(e).__name__}: {str(e)[:120]})")

    if y_voc is not None:
        hop = int(SR * HOP_S)
        frames = y_voc[: n_rows * hop].reshape(n_rows, hop)
        df["vocal_db"] = 10 * np.log10((frames ** 2).mean(axis=1) + 1e-10)

    lang = vcfg["whisper"].get("language") or info.get("language")
    try:
        words = _whisper(y_voc if y_voc is not None else y_mix, vcfg["whisper"], lang)
    except Exception as e:
        print(f"[voice] Whisper skipped ({type(e).__name__}: {str(e)[:120]}); "
              "shout captions will be timed by the judge")
        words = []
    cues = _find_cues(words, vcfg["cues"])
    cue_hit = np.zeros(n_rows)
    for h in cues:
        r = int(h["t"] / HOP_S)
        cue_hit[max(0, r - 2):r + 6] += 1  # the cue plus the crowd's answer right after it
    df["cue_hit"] = cue_hit
    wps = np.zeros(n_rows)
    for w in words:
        r = int(w["t0"] / HOP_S)
        if r < n_rows:
            wps[r] += 1
    df["words_per_s"] = pd.Series(wps).rolling(4, center=True, min_periods=1).sum().to_numpy() / 2.0

    df.to_parquet(out_pq)
    write_json(out_tr, {"language": lang, "words": words, "cues": cues})
    print(f"[voice] {set_dir.name}: {len(words)} words, {len(cues)} cue hits: "
          + ", ".join(f"{h['phrase']}@{h['t'] / 60:.1f}m" for h in cues[:12]))
