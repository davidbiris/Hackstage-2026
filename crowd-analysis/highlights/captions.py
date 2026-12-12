"""Fast-paced on-screen captions for the key moments of a clip, as an ASS subtitle file.

One word at a time with a pop-in, like short-form edits. Only the overlays the judge picked
(artist shouts, crowd singalongs) get captions; the rest of the clip stays clean.
"""
from __future__ import annotations

from pathlib import Path

HEADER = """[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Shout,{font},{size},&H0000F0FF,&H0000F0FF,&H00000000,&H96000000,-1,0,0,0,100,100,1,0,1,8,4,5,40,40,0,1
Style: Crowd,{font},{size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H96000000,-1,0,0,0,100,100,1,0,1,8,4,5,40,40,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""

POP = r"{\pos(540,%d)\fscx65\fscy65\t(0,70,\fscx118\fscy118)\t(70,150,\fscx100\fscy100)}"


def _ts(t: float) -> str:
    t = max(0.0, t)
    return f"{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:05.2f}"


def build_ass(overlays: list[dict], clip_in: float, clip_dur: float, cfg: dict) -> str | None:
    """overlays carry per-word set-time timings; clip_in is the clip's start in set time."""
    y = int(cfg.get("y", 1430))
    font, size = cfg.get("font", "Arial Black"), int(cfg.get("size", 112))
    min_word, max_word, hold = 0.18, 0.9, float(cfg.get("hold_s", 0.7))
    items = []  # (t0, t1, style, text) in clip time
    for o in overlays:
        style = "Shout" if o["kind"] == "artist_shout" else "Crowd"
        ws = [w for w in o.get("words", []) if w["w"].strip()]
        for i, w in enumerate(ws):
            t0 = w["t0"] - clip_in
            if i + 1 < len(ws):
                t1 = min(max(ws[i + 1]["t0"] - clip_in, t0 + min_word), t0 + max_word)
            else:
                t1 = max(w["t1"] - clip_in, t0 + min_word) + hold
            items.append([t0, t1, style, w["w"].upper().replace("{", "(").replace("}", ")")])
    # All words share one screen position: each word ends when the next one (from any overlay) starts.
    items.sort(key=lambda it: it[0])
    for k in range(len(items) - 1):
        items[k][1] = min(items[k][1], items[k + 1][0])
    events = [f"Dialogue: 0,{_ts(t0)},{_ts(min(t1, clip_dur))},{style},,0,0,0,,{POP % y}{text}"
              for t0, t1, style, text in items if t1 > max(0.0, t0) and t0 < clip_dur]
    if not events:
        return None
    return HEADER.format(font=font, size=size) + "\n".join(events) + "\n"


def write_ass(path: Path, overlays: list[dict], clip_in: float, clip_dur: float, cfg: dict) -> bool:
    ass = build_ass(overlays, clip_in, clip_dur, cfg)
    if ass is None:
        if path.exists():
            path.unlink()
        return False
    path.write_text(ass, encoding="utf-8")
    return True
