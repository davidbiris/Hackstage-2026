# Crowd analysis slice: concert highlight clipper

Dec 12, 2026 · @David

A short note on what this slice is, where it lives and what state it is in, so the rest of the team knows what landed in `crowd-analysis/` without reading the code.

## What it is

A Python pipeline that takes a long concert recording (a 30-minute set up to a full livestream) and returns the best 5 to 15 moments of each artist's set as ready-to-review vertical clips. Each clip comes with a Romanian social caption and a short explanation of why it was picked.

It is a separate slice from the three screens in "Hackstage plan 3 workstreams and how they link.md". It touches none of the shared `contracts/`, `data/`, `forecast/` or `web/` code, and nothing else depends on it yet.

## How it works

Cheap local detectors find candidate moments; only the shortlist goes to a paid video model.

1. **Ingest.** Split the recording into sets using `meta.yaml` and extract the audio.
2. **Audio** (the main detector, because cuts and camera moves don't affect it). Loudness, bass energy, beats, drops, and an AudioSet tagger for cheering, applause, singing and speech. The tagger runs on the GPU.
3. **Visual.** At 2 frames a second: camera cuts, crowd motion with camera motion removed, phone lights in dark frames, and pyro or light spikes.
4. **Fusion.** Each signal is scored against that set's own normal level, so a quiet afternoon set is not compared with the headliner. The pipeline combines these into an excitement curve, picks peaks at least 45 seconds apart and snaps them to the beat.
5. **Gemini judge** (`gemini-3.8-flash`). It watches each shortlisted clip and returns keep or drop, a category, better in and out points, a reason, and captions in Romanian and English.
6. **Render.** 1080x1920, loudness normalised to −14 LUFS, one folder per clip.
7. **Review page.** A static HTML page to approve or reject each clip and edit its captions.

## What you get per clip

`data/<festival>/<set>/clips/01_drop_48m58s/` holds `clip.mp4`, `thumbnail.jpg`, `caption_ro.txt` (for example "Când pică drop-ul la Sub Focus și mulțimea explodează! 🔥"), `reasoning.md` (what Gemini saw, the strongest detector signals in plain words, how the score was built) and `clip.json`.

## Where it stands

- **Tested on one real set:** Sub Focus, Boomtown 2026, 59 minutes. It produced 10 clips: drops, call and response, a singalong, a crowd roar and pyro moments. Gemini judged 27 candidates for $0.056.
- **Run time:** about 15 minutes per 1-hour set. Everything except judging takes about 4 minutes. Gemini judging is the slow step, most likely because of rate limits on our API tier.
- **Built in:** the MVP of the build plan, which covers audio scoring, light visual detectors, the judge, rendering and the review page. The README has a table comparing it with the full plan.

## Known issues and next steps

- The audio tagger mistakes vocals and MC hype in a track for "speech". Gemini corrects the category, but these false peaks still crowd the shortlist. The fix is to count speech only when the music drops away.
- Gemini judging should be faster. The pipeline already runs 4 calls in parallel, so the next step is to find out why they still run almost one after another.
- Not built yet: shot-type detection, vocal separation, speech-to-text cues, crop that follows the subject, burned-in captions, and a ranker that learns from review decisions.

## Rules we keep

- **Crowd numbers:** a caption like "11.200 de oameni sar la ..." uses only the official figure from `crowd_size` in `meta.yaml`. Gemini is told never to estimate a number; without a figure it writes "mii de oameni".
- **Rights:** the Sub Focus test file is a third-party upload, so its clips are marked `blocked_rights` and are for internal testing only. Anything we publish must come from our own masters, with the artist's clip rights confirmed.
- **What leaves the machine:** footage goes to Gemini only when `--judge` is passed, and only the shortlisted clips are sent.
- **What stays out of git:** the Gemini key (it lives outside the repo, in `gemini_api_key.txt` two folders up, or in `crowd-analysis/.env`), videos, the `data/` outputs and the `.venv`.

## Run it

```powershell
cd crowd-analysis
.\.venv\Scripts\python.exe -m highlights run "D:\path\to\set.mp4" --meta samples\boomtown-subfocus.yaml --clips 10 --judge
```

Then open `data\<festival>\<set>\review.html`. Setup, flags and tuning are in `crowd-analysis/README.md`. Scoring weights live in `crowd-analysis/config/weights.yaml` and prompts in `crowd-analysis/config/prompts.yaml`.

## Possible links to the three screens (ideas, not built)

- **Live ops:** the per-set excitement curve is a "crowd energy" signal that could sit next to the people counts.
- **Lineup simulator:** crowd-reaction scores per artist, taken from past sets, could feed the popularity input of the forecast.
- **Perfect Schedule:** the approved clips could serve as artist previews in the lineup grid.
