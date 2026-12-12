# Camera counts

Dec 12, 2026 · Marius · still under testing

Counts people going in and out through a gate from a camera that looks down on it. This is the real-data source for Live ops: its counts are meant to replace the simulated ones in `anomaly-detection/`.

| Folder | What it is |
| --- | --- |
| `camera-counts/` | this: people in and out per gate, from video |
| `anomaly-detection/` | turns per-minute counts into alerts |
| `ops-dashboard/` | shows the alerts on the map |

## How it counts

A band is drawn across the gate. Every head inside it is followed from one step to the next and adds the share of the band's depth it has walked. Someone who walks all the way through adds up to exactly 1; someone who steps in and backs out adds up to 0. Heads are linked between steps only by position, and that link is allowed to be wrong, so the count holds up in a packed crowd where a tracker would lose identities.

## What is in here

| File | What it does |
| --- | --- |
| `gatecount/flow.py` | the counter (`Band`, `FlowCounter`) |
| `gatecount/detectors.py` | where head positions come from: a YOLO model, or annotated tracks |
| `gatecount/video.py` | runs a detector and the counter over a video, draws the result |
| `gatecount/truth.py` | ground truth from annotated tracks (MOTChallenge format) |
| `gatecount/run.py` | the command line |
| `gatecount/publish.py` | reports the counts to the Live ops backend while a video is counted |
| `feeds/` | second-by-second counts of five benchmark clips, replayed by the dashboard |
| `tests/test_gatecount.py` | 24 checks, including a rendered test video |
| `weights/` | model weights, **not in git** |
| `data/` | benchmark footage and results, **not in git** |

## Run it

Install once, from the repository root:

```powershell
.venv\Scripts\python -m pip install -r camera-counts\requirements.txt
```

Then from this folder:

```powershell
..\.venv\Scripts\python -m unittest discover -s tests
```

```powershell
..\.venv\Scripts\python -m gatecount.run clip.mp4 --preview band.jpg
```

```powershell
..\.venv\Scripts\python -m gatecount.run clip.mp4 --weights weights\yolo11m_merged.torchscript --out counted.mp4 --json counts.json
```

The first command draws the band on the first frame so it can be placed with `--line` and `--depth`. With `--tracks gt.txt` the true count from an annotation file is printed next to the counter's result. `python -m gatecount.run --help` lists every option.

## What it gives to other folders

`--json` writes the totals and a timeline: `entered`, `left`, `net`, `seconds`, and `timeline` rows of `seconds, entered, left` (cumulative, one row every `--every` seconds, 60 by default).

`anomaly-detection/` needs, per place and per minute, people in and people out. The difference between two timeline rows is exactly that for one gate. The adapter that feeds it in under a place id (for example `gate-NW`) is not built yet.

## Reporting to the dashboard

The backend (`anomaly-detection/live/zones.py`) keeps a list of zones and of cameras, each camera standing between two zones. A person crossing a camera's line in its "in" direction is moved from one zone to the other, so each zone's count and the flow through each camera are known at every minute. The list is `anomaly-detection/cameras.json`.

A counter can feed a camera in two ways:

- **While it counts.** `--post URL --camera ID` reports every few seconds how many people crossed since the last report; `--realtime` holds a file back to its own speed so it behaves like a camera.

```powershell
..\.venv\Scripts\python -m gatecount.run clip.mp4 --weights weights\yolo11m_merged.torchscript --post http://127.0.0.1:8000/live --camera cam-live --realtime
```

- **From a clip counted beforehand.** This is what the demo uses. `feeds/` holds, for five benchmark clips, the people in and out so far at every second (counts only, in git). The matching videos, cropped to the gate with the band and the followed heads drawn, are in `data/demo/` (75 MB, in git). `cameras.json` replays each clip in a loop on the festival clock, optionally slowed down and with a pause between two plays, and the dashboard plays the video in step with the counts as that camera's live picture.

| Feed and video | Clip | Head model | Counted |
| --- | --- | --- | --- |
| `gate-crowd` | MOT20-03, crowd leaving a stadium, 96 s | Idiap `yolo11m_merged` | 254 people |
| `corridor-a`, `turnstiles-a` | Jülich entrance corridor, run 3, 341 s, two lines in one recording | RPEE-Heads YOLOv11x | 172 and 164 people |
| `corridor-b`, `turnstiles-b` | Jülich entrance corridor, run 2, 137 s, two lines in one recording | RPEE-Heads YOLOv11x | 80 and 79 people |

Each camera has its own clip, and no place has the same recording going in and coming out: south-east gate `gate-crowd`, main stage entrance `corridor-a` and exit `turnstiles-b`, toilets entrance `corridor-b` and exit `turnstiles-a`.

The clips are cut from public benchmark footage and keep its licences: `gate-crowd.mp4` is from MOT20-03 (MOTChallenge, non-commercial use only), the other four are from the Jülich pedestrian experiments, entrance corridor (Forschungszentrum Jülich, CC BY 4.0). They are for the demo in this private repository only; they must not go into a public repository or a commercial product.

## Data and weights on this machine

Neither is committed (see `.gitignore`); another machine has to fetch its own.

| What | Where | Licence |
| --- | --- | --- |
| MOT20 sequences 01 and 03 | `data/mot20/` | non-commercial use only |
| Jülich pedestrian experiments, entrance corridor | `data/juelich/` | CC BY 4.0 |
| Head model `yolo11m_merged.torchscript` (Idiap) | `weights/` | CC BY-NC 4.0 |
| `ultralytics`, used to run the model | pip | AGPL-3.0 |

The model and `ultralytics` are fine for the hackathon and have to be replaced before this ships in a product. `gatecount/detectors.py` is the only file that would change.

## Where it stands

- The 24 tests pass. They cover the counter on synthetic walks and crowds, the truth code, and a rendered video where the count must match the truth within 3%.
- Counted videos and JSON results for the MOT20 and Jülich clips are in `data/*/counted/`. No accuracy figures against ground truth are written down here yet.
- Not done: a run on our own gate footage, calibration against a hand count (`--scale`), and the link to `anomaly-detection/`.
