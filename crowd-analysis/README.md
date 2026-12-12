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
| `--no-voice` | skip Demucs, CLAP and Whisper (no MC cues, no timed shout captions) |
| `--until STAGE` | stop after `ingest`, `audio`, `stems`, `voice`, `visual`, `fuse`, `judge` or `render` |
| `--force STAGE` | recompute that stage and everything after it (`all` for everything) |

Copy `samples/meta.example.yaml` as a starting point. Tune scoring in `config/weights.yaml`, prompts and template captions in `config/prompts.yaml`.

## Outputs (per set, in `data/<festival>/<set_id>/`)

`audio16k.wav`, `audio44k.wav`, `vocals16k.wav`, `audio_features.parquet`, `music.json`, `voice_features.parquet`,
`transcript.json` (Whisper words + MC cue hits), `visual_features.parquet` (incl. SigLIP shot type), `scores.parquet`,
`candidates.json`, `top20.csv`, `excitement.png`, `judged.json`, `judge_log.json`, `clips.json`, `review.html`, and one
folder per clip, `clips/NN_<category>_<MMmSSs>/`:

| File | Contents |
|---|---|
| `clip.mp4` | 1080x1920 H.264, -14 LUFS, a full-screen 9:16 crop that follows the subject (see 'True 9:16'), with burned-in key-moment captions |
| `captions.ass` | the key-moment captions: artist shouts word by word (yellow, timed by Whisper), crowd singalongs as a Romanian hype line (white). Only the 0-3 moments Gemini picked, never the whole clip, and each at least 3 words (`captions.min_words`); swear words masked, slurs dropped. Absent when the clip has none. |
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

## True 9:16 (reframe)

A clip fills the whole phone screen: a full-height 9:16 window is cut out of the widescreen source and enlarged
to 1080x1920 (`highlights/reframe.py`). The window never moves across a cut. Inside a shot it sits on the one
person who dominates the frame (DETR person detection) and pans slowly if they walk; shots without a clear
subject (crowd, wide stage, fireworks) get one fixed window, near the centre. If anything fails, or with
`reframe.mode: blur` in `config/weights.yaml`, the old look is used: the whole frame over a blurred copy.

What it costs: about two thirds of the picture's width is cut away, and the window (405x720 from a 720p source,
270x480 from 480p) is enlarged 2.7x to 4x. Real-ESRGAN (`highlights/upscale.py`) hides most of that; with no
upscaler configured the crop is enlarged with Lanczos, which is softer. A 1080p or 4K source needs far less
enlarging: with a better file, re-run the set with `--force render`.

Existing clips are converted in place (picture only; captions, scores and ranking are kept):

```powershell
.\.venv\Scripts\python.exe -m highlights reframe --sets hackstage-fest-2026/inna,hackstage-fest-2026/future --exported
```

`--exported` limits it to the clips already in `app_export/` and refreshes those app copies. The AI upscale runs
on this machine when `reframe.upscale_model` points at `realesr-general-x4v3.pth` and `spandrel` is installed.
To run it on a GPU server instead (what was done for the current exports):

1. `python -m highlights reframe --sets ... --exported --steps track,pack` writes
   `data/<festival>/<set>/reframe/<clip>.seg.mkv` and `.map.json` (a few MB per clip).
2. Copy those to `IN/<set>/` on the server, with `highlights/upscale.py`, and run
   `python upscale.py --model realesr-general-x4v3.pth IN OUT` (needs torch, spandrel, numpy, ffmpeg; about 40
   frames/s on an RTX 4090).
3. Copy `OUT/<set>/<clip>.up.mkv` back into `data/<festival>/<set>/reframe/`, then
   `python -m highlights reframe --sets ... --exported --steps finish`.

## Upload from the organizer dashboard

```powershell
cd crowd-analysis
.\.venv\Scripts\python.exe -m highlights serve        # http://127.0.0.1:8790
```

With this running next to the attendee app (`npm --prefix schedule/web run dev`, which proxies `/clipper` to port
8790), **Creators → Surse video** (`/admin/creators?s=surse`) has an **Încarcă un set** panel:

1. Choose a video file and the set it shows (night, slot, artist), and tick the rights box if the footage is cleared.
2. The file uploads to `crowd-analysis/uploads/` (not in git), and a job runs the whole pipeline: detectors, Gemini
   judge, render, side-by-side craziness ranking. The panel shows the current stage and a progress bar.
3. When it finishes, the craziest clips (`service.top`, at least `service.min_craziness`) are exported to
   `app_export/` and the set is added to `schedule/contracts/crowd_analysis_map.json`. The attendee server re-reads
   the map, so the shorts appear under **Momente și drafturi** as drafts waiting for approval. Without the rights
   box they are rights-blocked test clips that can't be approved.

One job runs at a time (the GPU is shared); more uploads queue. Endpoints are documented in `highlights/service.py`.

## Rules from the attendee app (schedule/docs/FOR_DAVID.md)

The clips feed the attendee app's Creators tab, Highlights and the Wrapped story (`schedule/server/src/content/crowdAnalysis.ts`).

- **Neutral festival name** in meta.yaml (e.g. "Hackstage Fest 2026"): it ends up in clip ids and folder names.
- **No brand names burned in.** Burned-in captions can't be removed later, so the festival name and every word in
  meta.yaml `brand_words` are filtered out of them, and Gemini is told never to write one.
- **Payoff in the first 8 s.** The Wrapped card plays only the first 12 s of a clip, so a clip never starts more
  than `captions.max_hook_offset_s` (8 s) before its hook.
- **No logo** option for app clips.
- **Export for the app.** `data/` stays out of git, so the app reads `app_export/` instead (the map's
  `data_dir`): the top clips per set at 540x960, preferring clips whose burned-in captions are clean.
  Refresh it after a run with
  `.\.venv\Scripts\python.exe -m highlights export --sets hackstage-fest-2026/nusha,hackstage-fest-2026/asap-rocky --force`.
- **Map entry.** Each set needs one entry in `schedule/contracts/crowd_analysis_map.json` (night, stage, slot,
  artist id, festival-clock time at second 0 of the recording) before the app shows its clips.

## MVP vs plan

| Plan stage | MVP |
|---|---|
| Ingest | probe, split into sets from meta.yaml, 16 kHz audio. No automatic changeover detection; no proxy file (frames are piped straight from the source). |
| Shots | Histogram cut detection at 2 fps plus SigLIP zero-shot shot type once a second (crowd wide/close, aerial, stage, artist, graphics, black). Crowd detectors count only on crowd/aerial shots; graphics and black frames zero all visual scores. No TransNetV2. |
| Audio | Loudness, bass energy, flux, onset density, flatness; AudioSet tagger (AST) for cheer, applause, crowd, singing, music, explosions. Demucs vocal stem; on it, CLAP talk-vs-sing (replaces the tagger's speech score, which fired on track vocals) and Whisper word timestamps with an MC cue list ("make some noise", "hands up", ...). CLAP prompts on the mix for crowd singing, cheering, chanting and drops. |
| Music structure | Beats, downbeats (bass-phase heuristic), drops. No rewinds or breakdowns. |
| Visual | Residual crowd motion (Farneback flow minus median camera motion), vertical-motion share, flashlight blob count in dark frames, brightness/colour spikes. |
| Fusion | Rolling 10-minute median/MAD z-scores, rule-based category scores, Isolation Forest outlier, excitement curve, peaks 45 s apart, downbeat-snapped windows, per-category cap, 3x shortlist. As specified. |
| Judge | Gemini via the File API with the plan's prompt and JSON schema, validated with one retry, cost logged, budget cap. Opt-in with `--judge`. |
| Render | Downbeat snap, 0.3 s fades, -14 LUFS, optional logo, 1080x1920 H.264, one folder per clip with reasoning and a Romanian social caption. Fast-paced burned-in captions for the 0-3 key moments Gemini picks (artist shouts timed word by word to Whisper; crowd singalongs as a Romanian hype line, never lyrics). Reframe: a 9:16 crop that follows the dominant person per shot, AI-upscaled when configured; the blurred-background frame is the fallback. |
| Review | Static HTML: approve / reject with reason / edit captions, saved in the browser, export `labels.json`. No SQLite store, ranker or retention importers yet. |

## Licences of components

ffmpeg (LGPL/GPL build-dependent), librosa (ISC), OpenCV (Apache-2.0), scikit-learn (BSD-3), scipy/numpy/pandas (BSD),
PyTorch (BSD-3), transformers (Apache-2.0), AST AudioSet checkpoint `MIT/ast-finetuned-audioset-10-10-0.4593` (BSD-3),
Demucs `htdemucs` (MIT), Whisper `openai/whisper-large-v3-turbo` (MIT), LAION CLAP `laion/clap-htsat-unfused` (Apache-2.0),
SigLIP `google/siglip-base-patch16-224` (Apache-2.0), DETR `facebook/detr-resnet-50` (Apache-2.0), Real-ESRGAN
`realesr-general-x4v3` (BSD-3) loaded with spandrel (MIT),
google-genai SDK (Apache-2.0). Nothing AGPL or non-commercial.
