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
| `tests/test_gatecount.py` | 21 checks, including a rendered test video |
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

- The 21 tests pass. They cover the counter on synthetic walks and crowds, the truth code, and a rendered video where the count must match the truth within 3%.
- Counted videos and JSON results for the MOT20 and Jülich clips are in `data/*/counted/`. No accuracy figures against ground truth are written down here yet.
- Not done: a run on our own gate footage, calibration against a hand count (`--scale`), and the link to `anomaly-detection/`.
