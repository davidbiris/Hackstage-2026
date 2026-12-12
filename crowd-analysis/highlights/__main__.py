"""CLI: python -m highlights run <video> --meta meta.yaml [--judge] [--clips 10]

Each stage caches its output in data/<festival>/<set_id>/ and is skipped when present.
--force <stage>[,<stage>] reruns the named stages (and you usually want the later ones too).
"""
from __future__ import annotations

import argparse
import time
from pathlib import Path

from .common import ROOT, load_config, load_yaml

STAGES = ["ingest", "audio", "stems", "voice", "visual", "fuse", "judge", "render", "rank", "review"]


def main() -> None:
    ap = argparse.ArgumentParser(prog="highlights")
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run", help="run the pipeline on one recording")
    r.add_argument("video", type=Path)
    r.add_argument("--meta", type=Path, help="meta.yaml (festival, stage, sets, setlist)")
    r.add_argument("--data", type=Path, default=ROOT / "data")
    r.add_argument("--clips", type=int, default=10, help="clips wanted per set")
    r.add_argument("--judge", action="store_true", help="send shortlisted candidates to Gemini (needs GEMINI_API_KEY)")
    r.add_argument("--no-tagger", action="store_true", help="skip the AudioSet tagger (faster, weaker)")
    r.add_argument("--no-visual", action="store_true", help="audio-only scoring")
    r.add_argument("--no-voice", action="store_true",
                   help="skip Demucs vocal stem, CLAP and Whisper (no MC cues, no shout captions)")
    r.add_argument("--until", choices=STAGES, default="review", help="stop after this stage")
    r.add_argument("--force", default="", help="comma-separated stages to recompute, or 'all'")
    e = sub.add_parser("export", help="app-sized copies of the top clips, for the attendee app (committed)")
    e.add_argument("--sets", required=True, help="comma-separated set dirs, e.g. hackstage-fest-2026/nusha")
    e.add_argument("--data", type=Path, default=ROOT / "data")
    e.add_argument("--out", type=Path, default=ROOT / "app_export")
    e.add_argument("--top", type=int, default=3, help="at most this many clips per set")
    e.add_argument("--min-craziness", type=float, default=8.0,
                   help="only clips at or above this side-by-side craziness score (0-10)")
    e.add_argument("--force", action="store_true", help="re-encode and replace existing exports")
    s = sub.add_parser("serve", help="upload service for the organizer dashboard (Creators > Surse video)")
    s.add_argument("--host", default="127.0.0.1")
    s.add_argument("--port", type=int, default=8790)
    a = ap.parse_args()

    if a.cmd == "serve":
        from .service import serve
        serve(a.host, a.port)
        return
    if a.cmd == "export":
        from .export import export
        export(a.data, [s.strip() for s in a.sets.split(",") if s.strip()], a.out, a.top, force=a.force,
               min_craziness=a.min_craziness)
        return

    from . import audio, fuse, ingest, judge, render, review

    cfg = load_config()
    meta = load_yaml(a.meta) if a.meta else {}
    named = set(STAGES) if a.force == "all" else set(filter(None, a.force.split(",")))
    # Forcing a stage also recomputes everything downstream of it.
    first = min((STAGES.index(s) for s in named if s in STAGES), default=len(STAGES))
    forced = set(STAGES[first:])
    stop = STAGES.index(a.until)
    t0 = time.time()

    last = [time.time()]

    def go(stage: str) -> bool:
        now = time.time()
        if STAGES.index(stage) > 1:
            print(f"  ({now - last[0]:.1f}s)")
        last[0] = now
        return STAGES.index(stage) <= stop

    set_dirs = ingest.ingest(a.video, meta, a.data, force="ingest" in forced)
    for d in set_dirs:
        print(f"\n=== {d} ===")
        if go("audio"):
            audio.analyse_audio(d, cfg, use_tagger=not a.no_tagger, force="audio" in forced)
        if go("stems") and not a.no_voice:
            from . import stems
            stems.separate(d, cfg, force="stems" in forced)
        if go("voice") and not a.no_voice:
            from . import voice
            voice.analyse_voice(d, cfg, force="voice" in forced)
        if go("visual") and not a.no_visual:
            from . import visual
            visual.analyse_visual(d, cfg, force="visual" in forced)
        if go("fuse"):
            fuse.fuse(d, cfg, a.clips, force="fuse" in forced)
        if go("judge"):
            judge.judge(d, cfg, a.clips, use_judge=a.judge, force="judge" in forced)
        if go("render"):
            render.render(d, cfg, force="render" in forced)
        if go("rank"):
            from . import rank
            # Re-ranks only when asked by name or when the set's clips changed (one paid call per set).
            rank.rank(d, cfg, use_api=a.judge, force="rank" in named)
        if go("review"):
            review.build_review(d)
    print(f"\ndone in {(time.time() - t0) / 60:.1f} min")


if __name__ == "__main__":
    main()
