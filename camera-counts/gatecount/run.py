"""Count people through a gate in a video.

    python -m gatecount.run clip.mp4 --preview band.jpg                 see where the band sits, then adjust
    python -m gatecount.run clip.mp4 --weights heads.pt --out counted.mp4
    python -m gatecount.run MOT20-01/img1 --weights heads.pt --tracks MOT20-01/gt/gt.txt --tracks-boxes body
    python -m gatecount.run clip.mp4 --weights heads.pt --post http://127.0.0.1:8000/live --camera cam-live --realtime

The input is any video file (a phone clip works), or a folder of numbered frame images.
With --tracks, the true count from that annotation file is printed next to the counter's
result. With --tracks and no --weights, the annotated head positions stand in for the
model, which shows how far off the counter itself is. With --post and --camera the counts
go to the Live ops backend while the video is being counted, as a camera on site would send them.
"""
import argparse
import json
import time
from pathlib import Path

import cv2
import numpy as np

from . import truth
from .detectors import AnnotatedHeads, YoloHeads
from .flow import Band
from .publish import Publisher
from .video import STEPS_PER_SECOND, count, draw, open_source


def main(argv: list[str] | None = None) -> None:
    args = _arguments(argv)
    source = open_source(args.video, args.start, args.end, args.fps)
    band = _band(args.line, args.depth, source.width, source.height)

    if args.preview:
        _, frame = next(source.frames)
        _save_image(args.preview, draw(frame, band, np.empty((0, 2)), 0, 0))
        print(f"Band drawn on the first frame: {args.preview}")
        print(f'  line {_numbers(band.a + band.b)}   depth {band.depth:.0f} px   "in" follows the green arrow')
        return

    tracks, classes = None, (tuple(args.tracks_classes) if args.tracks_classes else None)
    if args.tracks:
        tracks = truth.load_tracks(args.tracks, args.tracks_boxes, classes)
    if args.weights:
        detector = YoloHeads(args.weights, args.boxes, args.confidence, args.image_size)
    elif args.tracks:
        detector = AnnotatedHeads(args.tracks, args.tracks_boxes, classes)
    else:
        raise SystemExit("Give a head model with --weights, or annotated tracks with --tracks. --preview needs neither.")

    writer, on_step = None, None
    if args.out:
        rate = source.fps / max(1, round(source.fps / args.rate))
        writer = cv2.VideoWriter(str(args.out), cv2.VideoWriter_fourcc(*"mp4v"), rate, (source.width, source.height))
        if not writer.isOpened():
            raise SystemExit(f"Cannot write {args.out}")
        on_step = lambda frame, heads, entered, left: writer.write(draw(frame, band, heads, entered, left))

    publisher = None
    if args.post:
        if not args.camera:
            raise SystemExit("--post needs --camera, the camera's id in the backend (anomaly-detection/cameras.json)")
        publisher = Publisher(args.post, args.camera, args.post_every)
    if publisher or args.realtime:
        on_step = _paced(on_step, publisher, args.realtime, max(1, round(source.fps / args.rate)) / source.fps)

    try:
        result = count(source, detector, band, args.rate, args.scale, args.every, on_step)
    finally:
        if writer:
            writer.release()
    if publisher:
        arrived = publisher.flush(result.entered, result.left)
        print(f"Reported to {publisher.endpoint} in {publisher.reports} reports" if arrived else
              f"The last report did not reach {publisher.endpoint}")

    print(f"Counted {result.seconds:.0f} s of video in {result.steps} steps")
    print(f"  in  {result.entered:8.1f}")
    print(f"  out {result.left:8.1f}")
    print(f"  net {result.net:+8.1f}")
    print(f"  heads followed per step: {result.heads_in_band:.1f}   motion not measured: {result.motion_lost:.1%}")
    report = dict(entered=result.entered, left=result.left, net=result.net, seconds=result.seconds,
                  timeline=[dict(seconds=s, entered=i, left=o) for s, i, o in result.timeline])
    if tracks is not None:
        first = int(args.start * source.fps) + 1
        last = first + int(result.seconds * source.fps)
        true_in, true_out = truth.crossings(tracks, band, first, last, slack=args.truth_slack)
        walked_in, walked_out = truth.shares(tracks, band, first, last)
        print(f"Truth from {args.tracks}")
        print(f"  people who crossed the line:   in {true_in:5d}   out {true_out:5d}")
        print(f"  band walked, in people:        in {walked_in:5.1f}   out {walked_out:5.1f}"
              "   (counts people part-way through at the start and end)")
        print(f"  counter against band walked:   in {_error(result.entered, walked_in)}   out {_error(result.left, walked_out)}")
        report["truth"] = dict(entered=true_in, left=true_out, walked_in=walked_in, walked_out=walked_out)
    if args.out:
        print(f"Annotated video: {args.out}")
    if args.json:
        Path(args.json).write_text(json.dumps(report, indent=2))
        print(f"Counts over time: {args.json}")


def _paced(on_step, publisher, realtime: bool, step_seconds: float):
    """Wraps the per-step callback: reports the totals as they grow, and with `realtime` holds
    the run back to the video's own speed, so a file behaves like a camera."""
    started, steps = time.monotonic(), 0

    def step(frame, heads, entered, left):
        nonlocal steps
        steps += 1
        seconds = steps * step_seconds
        if on_step:
            on_step(frame, heads, entered, left)
        if realtime:
            time.sleep(max(0.0, seconds - (time.monotonic() - started)))
        if publisher:
            publisher.update(seconds, entered, left)

    return step


def _arguments(argv):
    parser = argparse.ArgumentParser(prog="python -m gatecount.run", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("video", help="video file, or folder of frame images")
    where = parser.add_argument_group("the band")
    where.add_argument("--line", default="0.05,0.5,0.95,0.5", metavar="X1,Y1,X2,Y2",
                       help='ends of the band\'s centre line, in pixels, or as shares of the frame when all are '
                            'at most 1. "In" is to the left of the first point looking at the second. '
                            "Default: across the middle, with in pointing up")
    where.add_argument("--depth", type=float, default=0.08, metavar="D",
                       help="thickness of the band in pixels, or as a share of the frame height when at most 1. "
                            "About three head widths works well. Default 0.08")
    where.add_argument("--preview", metavar="IMAGE", help="only save the first frame with the band drawn, then stop")
    heads = parser.add_argument_group("head positions")
    heads.add_argument("--weights", help="YOLO weights file (needs the ultralytics package)")
    heads.add_argument("--boxes", choices=["head", "body"], default="head",
                       help="what the model outlines; body for an ordinary person model. Default head")
    heads.add_argument("--confidence", type=float, default=0.25, help="detection threshold. Default 0.25")
    heads.add_argument("--image-size", type=int, default=960, help="model input size in pixels. Default 960")
    heads.add_argument("--tracks", metavar="GT.TXT",
                       help="annotated tracks (MOTChallenge format): the truth to compare with, "
                            "and the head positions when no --weights is given")
    heads.add_argument("--tracks-boxes", choices=["head", "body"], default="head",
                       help="what the annotation boxes outline. Default head")
    heads.add_argument("--tracks-classes", type=int, nargs="*", metavar="N",
                       help="keep only these class numbers from the annotation file (MOT20 pedestrians are 1)")
    heads.add_argument("--truth-slack", type=float, default=0.0, metavar="PIXELS",
                       help="for the truth, a person has crossed once this far past the line; "
                            "stops wobbly annotations of people standing on it from counting. Default 0")
    run = parser.add_argument_group("the run")
    run.add_argument("--start", type=float, default=0.0, help="start this many seconds in")
    run.add_argument("--end", type=float, help="stop at this many seconds")
    run.add_argument("--fps", type=float, help="frame rate, when the file's own is missing or wrong")
    run.add_argument("--rate", type=float, default=STEPS_PER_SECOND,
                     help=f"detections per second of video. Default {STEPS_PER_SECOND:g}")
    run.add_argument("--scale", type=float, default=1.0,
                     help="multiply the counts by this; the calibration factor from a hand count. Default 1")
    run.add_argument("--every", type=float, default=60.0, help="seconds between entries of the --json timeline. Default 60")
    run.add_argument("--out", metavar="VIDEO.mp4", help="save the video with the band, heads and running counts drawn")
    run.add_argument("--json", metavar="FILE", help="save the totals and the counts over time")
    live = parser.add_argument_group("reporting to the Live ops backend")
    live.add_argument("--post", metavar="URL", help="the Live ops API to report to, for example http://127.0.0.1:8000/live")
    live.add_argument("--camera", metavar="ID", help="this camera's id in the backend, for example cam-live")
    live.add_argument("--post-every", type=float, default=5.0, metavar="SECONDS",
                      help="seconds of video between reports. Default 5")
    live.add_argument("--realtime", action="store_true",
                      help="count no faster than the video plays, so a file behaves like a camera")
    return parser.parse_args(argv)


def _band(line: str, depth: float, width: int, height: int) -> Band:
    try:
        x1, y1, x2, y2 = (float(v) for v in line.split(","))
    except ValueError:
        raise SystemExit("--line takes four numbers: X1,Y1,X2,Y2") from None
    if max(x1, y1, x2, y2) <= 1:
        x1, y1, x2, y2 = x1 * width, y1 * height, x2 * width, y2 * height
    return Band((x1, y1), (x2, y2), depth * height if depth <= 1 else depth)


def _save_image(path: str, image) -> None:
    if not cv2.imwrite(str(path), image):
        raise SystemExit(f"Cannot write {path}")


def _numbers(values) -> str:
    return ",".join(f"{v:.0f}" for v in values)


def _error(counted: float, true: float) -> str:
    return f"{counted - true:+.1f}" + (f" ({(counted - true) / true:+.1%})" if true else "")


if __name__ == "__main__":
    main()
