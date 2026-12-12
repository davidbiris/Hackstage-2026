"""Stage 'stems' - separate the artist's vocal from the mix with Demucs (MIT).

Writes vocals16k.wav (mono, 16 kHz). Speech checks, Whisper and the 'is it talking or singing'
CLAP prompt run on this stem, so the track's music no longer looks like speech.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf

BLOCK_S = 600  # process 10 minutes at a time to keep RAM flat on long sets


def separate(set_dir: Path, cfg: dict, force: bool = False) -> None:
    out = set_dir / "vocals16k.wav"
    if out.exists() and not force:
        print(f"[stems] {set_dir.name}: cached")
        return
    import librosa
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    model = get_model(cfg["weights"].get("stems", {}).get("model", "htdemucs"))
    model.eval()
    device = "cuda" if torch.cuda.is_available() else "cpu"
    voc_idx = model.sources.index("vocals")
    sr = model.samplerate
    src = set_dir / "audio44k.wav"
    assert sf.info(src).samplerate == sr, "audio44k.wav must match the Demucs sample rate"
    chunks = []
    with sf.SoundFile(src) as f:
        total = f.frames
        while True:
            x = f.read(BLOCK_S * sr, dtype="float32", always_2d=True)
            if len(x) == 0:
                break
            mix = torch.from_numpy(np.ascontiguousarray(x.T))
            if mix.shape[0] == 1:
                mix = mix.repeat(2, 1)
            ref = mix.mean(0)
            mean, std = ref.mean(), ref.std() + 1e-8
            with torch.no_grad():
                stems = apply_model(model, ((mix - mean) / std)[None], device=device, split=True,
                                    overlap=0.1, progress=False)[0]
            voc = (stems[voc_idx] * std + mean).mean(0).cpu().numpy()
            chunks.append(librosa.resample(voc, orig_sr=sr, target_sr=16000))
            print(f"[stems] {set_dir.name}: {min(f.tell(), total) / sr / 60:.1f} / {total / sr / 60:.1f} min")
    sf.write(out, np.concatenate(chunks), 16000, subtype="PCM_16")
    del model
    if device == "cuda":
        torch.cuda.empty_cache()
