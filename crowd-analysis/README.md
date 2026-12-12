# Concert highlight clipper (MVP)

Turns a long concert recording into ranked 9:16 clips with captions and a review page.
It implements the build plan's pipeline in a reduced form; see "MVP vs plan" below.

## Run

```powershell
cd crowd-analysis
.\.venv\Scripts\python.exe -m highlights run D:\path\to\set.mp4 --meta D:\path\to\meta.yaml --clips 10
```

Then open `data/<festival>/<set_id>/review.html` in a browser.

| Flag | What it does |
|---|---|
| `--clips N` | clips wanted per set (default 10) |
| `--judge` | send shortlisted candidates to Gemini for keep/drop, trim and RO/EN captions. Needs `GEMINI_API_KEY`, either as an environment variable or as a line `GEMINI_API_KEY=...` in `crowd-analysis/.env` (gitignored). Without it, captions come from templates. |
| `--no-tagger` | skip the AudioSet tagger (faster, weaker cheer/singalong detection) |
| `--no-visual` | audio-only scoring |
| `--until STAGE` | stop after `ingest`, `audio`, `visual`, `fuse`, `judge` or `render` |
| `--force STAGE` | recompute that stage and everything after it (`all` for everything) |

Copy `samples/meta.example.yaml` as a starting point. Tune scoring in `config/weights.yaml`, prompts and template captions in `config/prompts.yaml`.

## Outputs (per set, in `data/<festival>/<set_id>/`)

`audio16k.wav`, `audio_features.parquet`, `music.json`, `visual_features.parquet`, `scores.parquet`,
`candidates.json`, `top20.csv`, `excitement.png`, `judged.json`, `judge_log.json`, `clips.json`, `review.html`, and one
folder per clip, `clips/NN_<category>_<MMmSSs>/`:

| File | Contents |
|---|---|
| `clip.mp4` | 1080x1920 H.264, -14 LUFS |
| `thumbnail.jpg` | frame at the hook point |
| `caption_ro.txt` | ready-to-paste Romanian social caption + hashtags |
| `reasoning.md` | why the clip was chosen: what Gemini saw, strongest detector signals, score breakdown |
| `clip.json` | all metadata |

## Setup

```powershell
cd crowd-analysis
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install torch==2.5.1 --index-url https://download.pytorch.org/whl/cu121
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Needs `ffmpeg` and `ffprobe` on PATH. The Gemini key is read from `GEMINI_API_KEY`, from `crowd-analysis/.env`
(`GEMINI_API_KEY=...`), or from the file named by `judge.key_file` in `config/weights.yaml`
(default `../../gemini_api_key.txt`, i.e. outside the repo). Never commit the key.

Crowd numbers in captions ("11.200 de oameni sar la ...") come only from `crowd_size` in meta.yaml, the official
figure. Without it, captions say "mii de oameni" / "o mare de oameni"; Gemini is told never to estimate a number.

## MVP vs plan

| Plan stage | MVP |
|---|---|
| Ingest | probe, split into sets from meta.yaml, 16 kHz audio. No automatic changeover detection; no proxy file (frames are piped straight from the source). |
| Shots | Histogram cut detection at 2 fps. No TransNetV2 / SigLIP shot types; only black frames are gated. |
| Audio | Loudness, bass energy, flux, onset density, flatness; AudioSet tagger (AST) for cheer, applause, crowd, singing, speech, music, explosions. No CLAP, Demucs vocal ratio or Whisper cues. |
| Music structure | Beats, downbeats (bass-phase heuristic), drops. No rewinds or breakdowns. |
| Visual | Residual crowd motion (Farneback flow minus median camera motion), vertical-motion share, flashlight blob count in dark frames, brightness/colour spikes. |
| Fusion | Rolling 10-minute median/MAD z-scores, rule-based category scores, Isolation Forest outlier, excitement curve, peaks 45 s apart, downbeat-snapped windows, per-category cap, 3x shortlist. As specified. |
| Judge | Gemini via the File API with the plan's prompt and JSON schema, validated with one retry, cost logged, budget cap. Opt-in with `--judge`. |
| Render | Downbeat snap, 0.3 s fades, -14 LUFS, optional logo, 1080x1920 H.264, one folder per clip with reasoning and a Romanian social caption. Only the blurred-background reframe; no motion/person-tracking crop, no burned-in captions. |
| Review | Static HTML: approve / reject with reason / edit captions, saved in the browser, export `labels.json`. No SQLite store, ranker or retention importers yet. |

## Licences of components

ffmpeg (LGPL/GPL build-dependent), librosa (ISC), OpenCV (Apache-2.0), scikit-learn (BSD-3), scipy/numpy/pandas (BSD),
PyTorch (BSD-3), transformers (Apache-2.0), AST AudioSet checkpoint `MIT/ast-finetuned-audioset-10-10-0.4593` (BSD-3),
google-genai SDK (Apache-2.0). Nothing AGPL or non-commercial.
