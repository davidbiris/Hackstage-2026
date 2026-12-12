# Crowd analysis slice: concert highlight clipper

Dec 12, 2026 · @David

A short note on what this slice is, where it lives and what state it is in, so the rest of the team knows what landed in `crowd-analysis/` without reading the code.

## What it is

A Python pipeline that takes a long concert recording (a 30-minute set up to a full livestream) and returns the best 5 to 15 moments of each artist's set as ready-to-review vertical clips. Each clip comes with:
- a Romanian social caption;
- fast on-screen captions burned in at its key moments only;
- a short explanation of why it was picked.

The clips feed Iarina's attendee app (Creators, Highlights and the Wrapped story) through `schedule/contracts/crowd_analysis_map.json`. See "Connection to the attendee app" below.

## How it works

Cheap local detectors find candidate moments; only the shortlist goes to a paid video model.

1. **Ingest.** Split the recording into sets using `meta.yaml` and extract the audio.
2. **Audio** (the main detector, because cuts and camera moves don't affect it). Loudness, bass energy, beats, drops, and an AudioSet tagger for cheering, applause and singing. Runs on the GPU.
3. **Vocal stem.** Demucs separates the artist's vocal from the mix. Running the tagger on the vocal stem tells talking from singing, which stopped track vocals from passing as "speech".
4. **Visual.** At 2 frames a second: camera cuts, crowd motion with camera motion removed, phone lights in genuinely dark frames, and pyro or light spikes inside a shot (cuts no longer count).
5. **Fusion.** Each signal is scored against that set's own normal level, so a quiet afternoon set is not compared with the headliner. The pipeline builds an excitement curve, picks peaks at least 45 seconds apart, snaps them to the beat, and extends a window when a drop lands just after it.
6. **Gemini judge** (`gemini-3.8-flash`). It watches each shortlisted clip and returns:
   - keep or drop, a category and better in and out points;
   - a reason, and captions in Romanian and English;
   - 0–3 **key moments** for on-screen captions: an artist shout (the artist's words, e.g. "HANDS IN THE AIR") or a crowd singalong (a Romanian hype line such as "TOATĂ LUMEA CÂNTĂ", never lyrics).
7. **Render.** 1080×1920, −14 LUFS, captions burned in one word at a time (shouts in yellow, crowd moments in white), one folder per clip.
8. **Review page.** A static HTML page to approve or reject each clip and edit its captions.

Optional, used automatically once downloaded (they were too slow to fetch today): Whisper (shout captions synced to the exact words, plus an MC cue list), CLAP (sound prompts such as "crowd singing") and SigLIP (shot types, so crowd detectors only count on crowd shots).

## What you get per clip

`data/<festival>/<set>/clips/01_drop_48m58s/` holds:
- `clip.mp4`
- `thumbnail.jpg`
- `caption_ro.txt` (for example "Când pică drop-ul la Sub Focus și mulțimea explodează! 🔥")
- `captions.ass` (the burned-in key-moment captions; absent when the clip has none)
- `reasoning.md` (what Gemini saw, the strongest detector signals, the score breakdown and the on-screen captions)
- `clip.json`

## Where it stands

| Set | Clips | Burned-in captions | Gemini cost | Run time |
| --- | --- | --- | --- | --- |
| Sub Focus (test only, not in our lineup) | 10 | 5 clips, e.g. "HANDS IN THE AIR", "ONE TWO THREE", "TOATĂ LUMEA CÂNTĂ" | $0.068 | ~10 min |
| NUSHA (night 3, slot-20) | 10: 7 drops, 3 stage spectacles | none: a techno DJ set with no MC or crowd singing | $0.068 | ~13 min |
| A$AP Rocky (night 3, slot-18) | 10 | 6 clips, e.g. "3 2 1 LET'S GO", "EVERYBODY GET HOME SAFE" | $0.071 | ~16 min |
| Playboi Carti (night 3, slot-19) | 10 | 5 clips, e.g. "MII DE VOCI ÎMPREUNĂ", "OPEN IT UP" | $0.069 | ~11 min |
| INNA (night 3, slot-04; a 17-minute excerpt) | 10 | firework finale, pyro drops | $0.044 | ~7 min |
| Future (night 3, slot-21, demo addition) | 10 | "THREE TWO ONE GO", "TOATĂ LUMEA CÂNTĂ" | $0.081 | ~12 min |
| Babasha (night 3, slot-12) | 10 | "LA TREI TOATĂ LUMEA GĂLĂGIE", "DIN PARTEA STÂNGĂ" | $0.065 | ~9 min |

Creators gets only the craziest of these (craziness ≥ 8, at most 3 per set): 16 clips across the 6 sets.

On-screen captions are at least 3 words. Captions not timed to the artist's actual words (all of them until Whisper is downloaded) show the whole phrase at once. Only Whisper-timed shouts appear word by word. The top 5 clips of NUSHA, A$AP Rocky and Playboi Carti are exported at 540×960 to `crowd-analysis/app_export/`, which is what the Creators tab reads.

## Upload from the dashboard

Creators → Surse video (`/admin/creators?s=surse`) has an **Încarcă un set** panel: pick a long video and the set it shows, and the clipper processes it in the background. That means the detectors, the Gemini judge, rendering and a side-by-side craziness ranking. When it's done, only the craziest shorts (craziness ≥ 8, at most 3) land under Momente as drafts for approval. Run `python -m highlights serve` in `crowd-analysis/` next to the attendee app; the web app proxies `/clipper` to it. Tested end to end with a 4-minute excerpt: about 5 minutes, and 2 of 4 clips reached Creators.

## Connection to the attendee app (for Iarina)

- **Lineup.** NUSHA, A$AP Rocky and Playboi Carti were added to `data/lineup/` as **demo additions**. They are not in the announced 2026 lineup; we have footage of their sets. Each is flagged `demo_addition: true` in `artists.json` and `nibiru_day.json`, and their Spotify numbers were read the same way as the others.
  - **New slots on night 3, `lineup_version: 2`:**
    - slot-18: A$AP Rocky, stage-B, 00:45–01:45
    - slot-19: Playboi Carti, stage-B, 02:00–03:00
    - slot-20: NUSHA, stage-D, 23:30–00:30
  - Existing slot ids and times are unchanged.
- **Forecast.** Profiles and the crowd forecast were rebuilt with the new slots. The forecast now writes the real `lineup_version` (it was hardcoded to 1). It gives about 5,200 people for A$AP Rocky, 2,200 for Carti and 270 for NUSHA.
- **Map entries.** All three sets are in `schedule/contracts/crowd_analysis_map.json`, with `recording_start_ts` set to the slot start. Your adapter, run directly on our output, maps NUSHA to 10 moments in slot-20 with forecast counts of about 270.
- **Rules followed from FOR_DAVID.md:**
  - a neutral festival name ("Hackstage Fest 2026");
  - no festival or brand names in burned-in text (filtered in code, and Gemini is told never to write one);
  - the payoff lands within the first 8 seconds, because the Wrapped card plays only 12;
  - no logo.
- **Rights.** All these test sets are third-party uploads, so their clips are `blocked_rights`. Your app then shows them in Creators only, never in Highlights or the Wrapped. Unblocking needs real masters or confirmed rights.
- **Two things for you:**
  1. `schedule/server/.gitignore` contains `data/`, which also ignores `schedule/server/src/data/`, so `src/data/festival.ts` and its neighbours were never pushed. The server and `crowdAnalysis.test.ts` fail with `ERR_MODULE_NOT_FOUND` on a fresh clone. Changing the rule to `/data/` should fix it.
  2. Our clip outputs (`crowd-analysis/data/`) are not in git (about 100 MB of video per set). To show them on your machine, we need to agree on how to share them: copy the folder over, or we render small 540×960 copies that can go into git.

## Known issues and next steps

- Whisper, CLAP and SigLIP are wired in but not downloaded yet (the connection was giving ~100 KB/s). Until then, shout captions are timed by Gemini rather than to the exact words.
- Gemini still lets a few weak clips through. A side-by-side final ranking of the top candidates would separate them better.
- Not built yet: a crop that follows the subject, and a ranker that learns from review decisions.

## Rules we keep

- **Crowd numbers:** a caption like "11.200 de oameni sar la ..." uses only the official figure from `crowd_size` in `meta.yaml`. Gemini is told never to estimate a number; without a figure it writes "mii de oameni".
- **Rights:** test files are third-party uploads, so their clips are marked `blocked_rights` and are for internal testing only. Anything we publish must come from our own masters, with the artist's clip rights confirmed.
- **What leaves the machine:** footage goes to Gemini only when `--judge` is passed, and only the shortlisted clips are sent (480p).
- **What stays out of git:** the Gemini key (it lives outside the repo, in `gemini_api_key.txt` two folders up, or in `crowd-analysis/.env`), videos, the `data/` outputs and the `.venv`.

## Run it

```powershell
cd crowd-analysis
.\.venv\Scripts\python.exe -m highlights run "D:\path\to\set.mp4" --meta samples\nusha-nibiru.yaml --clips 10 --judge
```

Then open `data\<festival>\<set>\review.html`. Setup, flags and tuning are in `crowd-analysis/README.md`. Scoring weights live in `crowd-analysis/config/weights.yaml` and prompts in `crowd-analysis/config/prompts.yaml`.
