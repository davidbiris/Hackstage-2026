"""Stages 7-8 - video-LLM judge and captions (Gemini), with a no-API fallback.

Only shortlisted candidates are sent, as 720p clips with context on each side.
Writes judged.json. Opt-in: footage leaves the machine only with --judge and GEMINI_API_KEY set.
"""
from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, ValidationError

from .common import read_json, run_ffmpeg, write_json

Category = Literal["drop", "singalong", "cheer", "boo", "flashlights", "pit", "jumping",
                   "call_response", "rewind", "spectacle", "speech", "other"]


class Overlay(BaseModel):
    """One on-screen caption moment inside the clip (times in seconds from the start of the clip sent)."""
    kind: Literal["artist_shout", "crowd_singalong"]
    start_s: float
    end_s: float
    text: str


class Verdict(BaseModel):
    keep: bool
    category: Category
    score: float = Field(ge=0, le=1)
    reason: str
    best_in_s: float
    best_out_s: float
    hook_s: float
    quality_flags: list[str]
    subject: Literal["crowd", "artist", "both"]
    caption_ro: str
    caption_en: str
    caption_social_ro: str
    hashtags: list[str]
    on_screen_text: str
    overlays: list[Overlay]


def _load_words(set_dir: Path) -> list[dict]:
    p = set_dir / "transcript.json"
    return read_json(p)["words"] if p.exists() else []


def _transcript_for(words: list[dict], a: float, b: float) -> str:
    """Words between a and b (set time) as lines with clip-relative times, split on pauses."""
    lines, cur, cur_t, last = [], [], None, None
    for w in words:
        if w["t0"] < a or w["t0"] > b:
            continue
        if cur and (w["t0"] - last > 0.8 or len(cur) >= 12):
            lines.append(f"[{cur_t - a:.1f}s] {' '.join(cur)}")
            cur = []
        if not cur:
            cur_t = w["t0"]
        cur.append(w["w"])
        last = w["t1"]
    if cur:
        lines.append(f"[{cur_t - a:.1f}s] {' '.join(cur)}")
    text = "\n".join(lines)
    return text[:1500] if text else "(no words detected on the vocal stem)"


GENERIC = {"festival", "fest", "live", "stage", "main", "the", "and"}


def banned_words(info: dict) -> set[str]:
    """Festival and brand words that must never be burned into a clip (they can't be removed later)."""
    words = {_tok(x) for x in str(info.get("festival", "")).split()}
    words |= {_tok(b) for b in info.get("brand_words", []) or []}
    return {w for w in words if len(w) >= 3 and not w.isdigit() and w not in GENERIC}


MIN_OVERLAY_WORDS = 3  # a 1-2 word caption ("YEAH", "PEACE") adds nothing


def clean_overlays(overlays: list[dict], banned: set[str], min_words: int = MIN_OVERLAY_WORDS) -> list[dict]:
    """Drop brand words, then drop overlays left with fewer than min_words words."""
    out = []
    for o in overlays:
        kept = [t for t in o["text"].split() if _tok(t) and _tok(t) not in banned]
        if len(kept) >= min_words:
            out.append({**o, "text": " ".join(kept)})
    return out


def cue_overlays(cues: list[dict], a: float, b: float) -> list[dict]:
    """Without the judge: one shout overlay per detected MC cue inside [a, b]."""
    return [{"kind": "artist_shout", "start_s": h["t"], "end_s": h["t_end"], "text": h["text"].upper()}
            for h in cues if a <= h["t"] <= b][:3]


def _tok(s: str) -> str:
    import re
    return re.sub(r"[^\w']", "", s.lower())


def time_overlays(overlays: list[dict], words: list[dict]) -> list[dict]:
    """Give every overlay per-word timings (set time).

    Artist shouts are matched to Whisper's word timestamps so each word pops exactly when it is
    said; anything unmatched (singalong hype text) is spread evenly over the overlay's span.
    """
    out = []
    for o in overlays:
        toks = [t for t in o["text"].split() if _tok(t)]
        if not toks:
            continue
        timed = [None] * len(toks)
        if o["kind"] == "artist_shout":
            pool = [w for w in words if o["start_s"] - 3 <= w["t0"] <= o["end_s"] + 3]
            j = 0
            for i, t in enumerate(toks):
                for k in range(j, len(pool)):
                    if _tok(pool[k]["w"]) == _tok(t):
                        timed[i] = (pool[k]["t0"], pool[k]["t1"])
                        j = k + 1
                        break
        matched = sum(x is not None for x in timed)
        if matched >= max(1, len(toks) // 2):
            # Fill gaps between matched words by interpolation.
            for i in range(len(toks)):
                if timed[i] is None:
                    prev = next((timed[k][1] for k in range(i - 1, -1, -1) if timed[k]), None)
                    nxt = next((timed[k][0] for k in range(i + 1, len(toks)) if timed[k]), None)
                    t0 = prev if prev is not None else (nxt - 0.3 if nxt is not None else o["start_s"])
                    timed[i] = (t0, t0 + 0.3)
            synced = True
        else:
            span = max(o["end_s"] - o["start_s"], 0.35 * len(toks))
            step = span / len(toks)
            timed = [(o["start_s"] + i * step, o["start_s"] + (i + 1) * step) for i in range(len(toks))]
            synced = False
        out.append({**o, "synced_to_audio": synced,
                    "words": [{"w": t, "t0": round(a, 2), "t1": round(b, 2)} for t, (a, b) in zip(toks, timed)]})
    return out


def _key_from_files(key_file: str | None) -> str | None:
    """Read the key from judge.key_file (config) or crowd-analysis/.env.

    Accepts either a bare key or GEMINI_API_KEY=... lines. Never printed.
    """
    from .common import ROOT

    paths = [ROOT / ".env"]
    if key_file:
        p = Path(key_file)
        paths.insert(0, p if p.is_absolute() else (ROOT / p).resolve())
    for path in paths:
        if not path.exists():
            continue
        lines = [l.strip() for l in path.read_text(encoding="utf-8-sig").splitlines() if l.strip()]
        for line in lines:
            k, sep, v = line.partition("=")
            if sep and k.strip() in ("GEMINI_API_KEY", "GOOGLE_API_KEY") and v.strip():
                return v.strip().strip('"').strip("'")
        if len(lines) == 1 and "=" not in lines[0]:
            return lines[0].strip('"').strip("'")
    return None


def song_at(info: dict, t_set: float) -> str:
    song = "unknown"
    for s in info.get("setlist", []):
        if s.get("start") is not None and s["start"] <= t_set:
            song = s["title"]
    return song


def crowd_phrase(info: dict) -> str:
    """Romanian crowd wording: the official number from meta.yaml if given, never an invented one."""
    n = info.get("crowd_size")
    if isinstance(n, (int, float)) and n > 0:
        return f"{int(n):,}".replace(",", ".") + " de oameni"
    return "Mii de oameni"


def fallback(cand: dict, info: dict, prompts: dict) -> dict:
    tpl = prompts["fallback_captions"].get(cand["category"], prompts["fallback_captions"]["other"])
    ctx = {"festival": info["festival"], "artist": info["artist"], "crowd": crowd_phrase(info)}
    return {
        "keep": True, "category": cand["category"], "score": None, "reason": cand["why"],
        "best_in_s": cand["start"], "best_out_s": cand["end"], "hook_s": cand["peak_s"],
        "quality_flags": [], "subject": "crowd",
        "caption_en": tpl["en"].format(**ctx), "caption_ro": tpl["ro"].format(**ctx),
        "caption_social_ro": tpl.get("social_ro", tpl["ro"]).format(**ctx),
        "hashtags": [info["festival_tag"]], "on_screen_text": "", "judged_by": "fallback",
    }


def _cut_context(info: dict, cand: dict, ctx_s: float, out: Path) -> tuple[float, float]:
    """Cut a 720p proxy of the candidate plus context. Returns (clip_start_set_time, duration)."""
    a = max(0.0, cand["start"] - ctx_s)
    b = min(info["end"] - info["start"], cand["end"] + ctx_s)
    run_ffmpeg([
        "-ss", f"{info['start'] + a:.3f}", "-t", f"{b - a:.3f}", "-i", info["source"],
        # 480p is plenty for the judge (it samples ~1 frame/s) and uploads ~3x faster than 720p.
        "-vf", "scale=-2:480", "-c:v", "libx264", "-preset", "veryfast", "-crf", "30",
        "-c:a", "aac", "-b:a", "96k", str(out),
    ])
    return a, b - a


def judge(set_dir: Path, cfg: dict, n_clips: int, use_judge: bool, force: bool = False) -> list[dict]:
    out = set_dir / "judged.json"
    if out.exists() and not force:
        print(f"[judge] {set_dir.name}: cached")
        return read_json(out)
    info = read_json(set_dir / "set.json")
    cands = read_json(set_dir / "candidates.json")
    jcfg, prompts = cfg["weights"]["judge"], cfg["prompts"]
    key = (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
           or _key_from_files(jcfg.get("key_file")))

    words = _load_words(set_dir)
    banned = banned_words(info)
    cues =read_json(set_dir / "transcript.json")["cues"] if (set_dir / "transcript.json").exists() else []
    results = []
    if not use_judge or not key:
        if use_judge:
            print("[judge] no GEMINI_API_KEY set - using detector ranking + template captions")
        for c in cands[:n_clips]:
            j = fallback(c, info, prompts)
            j["overlays"] = time_overlays(clean_overlays(cue_overlays(cues, c["start"], c["end"]), banned), words)
            results.append({**c, "judge": j, "final_score": c["detector_score"]})
        write_json(out, results)
        return results

    from google import genai
    from google.genai import types

    client = genai.Client(api_key=key)
    tmp = set_dir / "judge_tmp"
    tmp.mkdir(exist_ok=True)
    from concurrent.futures import ThreadPoolExecutor
    from threading import Lock

    from google.genai import errors as gerrors

    state = {"cost": 0.0, "calls": 0, "dead": None}  # dead: billing/auth error or budget cap
    lock = Lock()

    def judge_one(c: dict) -> dict:
        """Judge one candidate; retry dropped connections, then fall back instead of crashing the run."""
        for attempt in range(3):
            try:
                return _judge_once(c)
            except Exception as e:  # network errors (API errors are handled inside _judge_once)
                print(f"[judge] cand {c['rank']}: {type(e).__name__}: {str(e)[:100]} (attempt {attempt + 1}/3)")
                time.sleep(5 * (attempt + 1))
        j = {**fallback(c, info, prompts), "judged_by": "fallback_after_network_errors", "cost_usd": 0.0}
        j["overlays"] = time_overlays(clean_overlays(cue_overlays(cues, c["start"], c["end"]), banned), words)
        return {**c, "judge": j, "final_score": c["detector_score"]}

    def _judge_once(c: dict) -> dict:
        verdict, usage, f = None, None, None
        clip_a = max(0.0, c["start"] - jcfg["context_s"])
        with lock:
            if state["dead"] is None and state["cost"] >= jcfg.get("max_usd_per_set", 1.0):
                state["dead"] = f"budget cap ${jcfg.get('max_usd_per_set', 1.0)} per set reached"
                print(f"[judge] {state['dead']} - falling back for remaining candidates")
            api_dead = state["dead"]
        if api_dead is None:
            clip = tmp / f"cand_{c['rank']:02d}.mp4"
            clip_a, clip_dur = _cut_context(info, c, jcfg["context_s"], clip)
            prompt = prompts["judge"].format(
                transcript=_transcript_for(words, clip_a, clip_a + clip_dur),
                festival=info["festival"], stage=info["stage"], date=info["date"], artist=info["artist"],
                song=song_at(info, c["peak_s"]), feature_summary=c["why"], festival_tag=info["festival_tag"],
                cand_in=c["start"] - clip_a, cand_out=c["end"] - clip_a,
                crowd_size=(crowd_phrase(info) if info.get("crowd_size")
                            else "not given - do not state any number of people"),
            )
            try:
                f = client.files.upload(file=str(clip))
                while f.state and f.state.name == "PROCESSING":
                    time.sleep(2)
                    f = client.files.get(name=f.name)
                for attempt in range(2):  # validate, retry once
                    resp = client.models.generate_content(
                        model=jcfg["model"], contents=[f, prompt],
                        config=types.GenerateContentConfig(response_mime_type="application/json",
                                                           response_schema=Verdict),
                    )
                    with lock:
                        state["calls"] += 1
                    usage = resp.usage_metadata
                    try:
                        verdict = Verdict.model_validate_json(resp.text)
                        break
                    except ValidationError as e:
                        print(f"[judge] cand {c['rank']}: invalid JSON (attempt {attempt + 1}): {e.errors()[:1]}")
            except gerrors.APIError as e:
                msg = getattr(e, "message", None) or str(e)
                if e.code in (401, 402, 403) or "credits" in str(msg).lower():
                    with lock:
                        state["dead"] = f"{e.code} {msg}"
                    print(f"[judge] Gemini unavailable ({e.code} {msg}) - falling back for remaining candidates")
                else:
                    print(f"[judge] cand {c['rank']}: API error {e.code}: {msg}")
            finally:
                if f is not None:
                    try:
                        client.files.delete(name=f.name)
                    except Exception:
                        pass
        cost = 0.0
        if usage:
            cost = ((usage.prompt_token_count or 0) * jcfg["usd_per_m_input"]
                    + (usage.candidates_token_count or 0) * jcfg["usd_per_m_output"]) / 1e6
        with lock:
            state["cost"] += cost
        if verdict is None:
            j = {**fallback(c, info, prompts), "judged_by": "fallback_after_error"}
            j["overlays"] = time_overlays(clean_overlays(cue_overlays(cues, c["start"], c["end"]), banned), words)
        else:
            j = verdict.model_dump()
            # Convert clip-relative times back to set time.
            for k in ("best_in_s", "best_out_s", "hook_s"):
                j[k] = round(clip_a + j[k], 2)
            for o in j["overlays"]:
                o["start_s"], o["end_s"] = round(clip_a + o["start_s"], 2), round(clip_a + o["end_s"], 2)
            j["overlays"] = time_overlays(clean_overlays(j["overlays"], banned)[: jcfg.get("max_overlays", 3)], words)
            j["judged_by"] = jcfg["model"]
        j["cost_usd"] = round(cost, 5)
        dw = jcfg["detector_weight"]
        final = c["detector_score"] if j.get("score") is None else dw * c["detector_score"] + (1 - dw) * j["score"]
        print(f"[judge] cand {c['rank']:>2} {c['category']:<12} keep={j['keep']} score={j.get('score')} ${cost:.4f}")
        return {**c, "judge": j, "final_score": round(final, 3)}

    with ThreadPoolExecutor(max_workers=int(jcfg.get("workers", 4))) as pool:
        results = list(pool.map(judge_one, cands[: jcfg["max_calls_per_set"]]))
    total_cost, calls, api_dead = state["cost"], state["calls"], state["dead"]

    kept, per_cat = [], {}
    for r in sorted([r for r in results if r["judge"]["keep"]], key=lambda r: -r["final_score"]):
        cat = r["judge"].get("category") or r["category"]
        if per_cat.get(cat, 0) >= cfg["weights"]["per_category_cap"] or len(kept) >= n_clips:
            continue
        per_cat[cat] = per_cat.get(cat, 0) + 1
        kept.append(r)
    # If the caps leave us short, top up with the best remaining kept clips.
    for r in sorted([r for r in results if r["judge"]["keep"] and r not in kept], key=lambda r: -r["final_score"]):
        if len(kept) >= n_clips:
            break
        kept.append(r)
    kept.sort(key=lambda r: -r["final_score"])
    if not kept and results:  # judge rejected everything: still render the top picks for inspection
        print("[judge] WARNING: judge kept nothing; rendering the top candidates anyway (marked rejected)")
        kept = sorted(results, key=lambda r: -r["final_score"])[:n_clips]
    write_json(out, kept)
    write_json(set_dir / "judge_log.json", {"calls": calls, "cost_usd": round(total_cost, 4),
                                             "model": jcfg["model"], "api_error": api_dead, "all": results})
    print(f"[judge] {set_dir.name}: kept {len(kept)}/{len(results)}, {calls} calls, ${total_cost:.3f}")
    return kept
