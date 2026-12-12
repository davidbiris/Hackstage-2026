"""Stage 1 - ingest: probe the source, split into sets, extract 16 kHz mono audio per set."""
from __future__ import annotations

from pathlib import Path

from .common import parse_time, probe, run_ffmpeg, slug, write_json


def plan_sets(meta: dict, video: Path, duration: float) -> list[dict]:
    sets = meta.get("sets") or [{}]
    out = []
    for i, s in enumerate(sets):
        start = parse_time(s.get("start")) or 0.0
        end = parse_time(s.get("end")) or duration
        end = min(end, duration)
        artist = s.get("artist") or meta.get("artist") or video.stem
        setlist = [
            {"title": song.get("title"), "start": parse_time(song.get("start"))}
            for song in (s.get("setlist") or [])
        ]
        out.append({
            "set_id": s.get("id") or slug(artist) or f"set{i + 1}",
            "artist": artist,
            "start": start,
            "end": end,
            "clips_allowed": bool(s.get("clips_allowed", meta.get("clips_allowed", True))),
            # Official attendance for this set, used verbatim in captions; never estimated.
            "crowd_size": s.get("crowd_size", meta.get("crowd_size")),
            "setlist": setlist,
        })
    return out


def ingest(video: Path, meta: dict, data_root: Path, force: bool = False) -> list[Path]:
    info = probe(video)
    if not info["has_audio"]:
        raise SystemExit("The recording has no audio track; audio is the main detector.")
    festival = meta.get("festival", "festival")
    set_dirs = []
    for s in plan_sets(meta, video, info["duration"]):
        d = data_root / slug(festival) / s["set_id"]
        d.mkdir(parents=True, exist_ok=True)
        set_info = {
            "source": str(video.resolve()),
            "probe": info,
            "festival": festival,
            "festival_tag": meta.get("festival_tag", "#" + slug(festival).replace("-", "")),
            "stage": meta.get("stage", ""),
            "date": str(meta.get("date", "")),
            "language": meta.get("language", "ro"),
            "logo": meta.get("logo"),
            # Names that must never be burned into a clip (real festival / venue / sponsor names).
            "brand_words": meta.get("brand_words", []),
            **s,
        }
        write_json(d / "set.json", set_info)
        wav = d / "audio16k.wav"
        if force or not wav.exists():
            print(f"[ingest] {s['set_id']}: extracting audio {s['start']:.0f}-{s['end']:.0f}s")
            run_ffmpeg([
                "-ss", f"{s['start']:.3f}", "-t", f"{s['end'] - s['start']:.3f}", "-i", str(video),
                "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(wav),
            ])
        wav44 = d / "audio44k.wav"  # stereo, for vocal separation (Demucs)
        if force or not wav44.exists():
            run_ffmpeg([
                "-ss", f"{s['start']:.3f}", "-t", f"{s['end'] - s['start']:.3f}", "-i", str(video),
                "-vn", "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le", str(wav44),
            ])
        set_dirs.append(d)
    return set_dirs
