"""Stage 'rank' - side-by-side craziness ranking of a set's finished clips (Gemini).

The judge scores each candidate on its own, so almost everything lands at 0.75-0.9. Here Gemini
watches all of a set's clips in ONE request and scores each 0-10 for how crazy the moment is
compared with the others. The score becomes the clip's `craziness`, and scores.final (the
attendee app's `energy`) is set from it. The export keeps only the craziest clips.
Writes rank.json (cached) and updates clips.json, each clip.json and reasoning.md.
"""
from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from pydantic import BaseModel, Field, ValidationError

from .common import read_json, run_ffmpeg, write_json


class ClipRank(BaseModel):
    clip: int = Field(description="clip number as labelled in the prompt")
    craziness: float = Field(ge=0, le=10)
    why: str


class Ranking(BaseModel):
    clips: list[ClipRank]
    wrapped_picks: list[int] = Field(description="the 1-2 clip numbers that should headline the set")


def _proxy(info: dict, c: dict, out: Path) -> None:
    a, b = c["source"]["in_s"], c["source"]["out_s"]
    run_ffmpeg(["-ss", f"{a:.3f}", "-t", f"{b - a:.3f}", "-i", info["source"], "-vf", "scale=-2:480",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", "-c:a", "aac", "-b:a", "96k", str(out)])


def _call_gemini(set_dir: Path, info: dict, clips: list[dict], cfg: dict) -> dict:
    from google import genai
    from google.genai import types

    from .judge import _key_from_files

    import os
    jcfg, prompts = cfg["weights"]["judge"], cfg["prompts"]
    key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or _key_from_files(jcfg.get("key_file"))
    if not key:
        raise RuntimeError("no GEMINI_API_KEY")
    client = genai.Client(api_key=key)
    tmp = set_dir / "rank_tmp"
    tmp.mkdir(exist_ok=True)
    paths = [tmp / f"clip_{i:02d}.mp4" for i in range(1, len(clips) + 1)]
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda pc: _proxy(info, pc[1], pc[0]), zip(paths, clips)))

    def upload(p: Path):
        f = client.files.upload(file=str(p))
        while f.state and f.state.name == "PROCESSING":
            time.sleep(2)
            f = client.files.get(name=f.name)
        return f

    with ThreadPoolExecutor(max_workers=4) as pool:
        files = list(pool.map(upload, paths))
    contents: list = [prompts["rank"].format(artist=info["artist"], n=len(clips))]
    for i, (f, c) in enumerate(zip(files, clips), 1):
        contents += [f"Clip {i} ({c['category']}, {c['source']['out_s'] - c['source']['in_s']:.0f} s):", f]
    model = jcfg.get("rank_model", jcfg["model"])
    ranking, usage = None, None
    try:
        for attempt in range(2):
            resp = client.models.generate_content(
                model=model, contents=contents,
                config=types.GenerateContentConfig(response_mime_type="application/json", response_schema=Ranking))
            usage = resp.usage_metadata
            try:
                ranking = Ranking.model_validate_json(resp.text)
                break
            except ValidationError as e:
                print(f"[rank] invalid JSON (attempt {attempt + 1}): {e.errors()[:1]}")
    finally:
        for f in files:
            try:
                client.files.delete(name=f.name)
            except Exception:
                pass
    if ranking is None:
        raise RuntimeError("no valid ranking")
    cost = 0.0
    if usage:
        cost = ((usage.prompt_token_count or 0) * jcfg.get("rank_usd_per_m_input", jcfg["usd_per_m_input"])
                + (usage.candidates_token_count or 0) * jcfg.get("rank_usd_per_m_output", jcfg["usd_per_m_output"])) / 1e6
    by_num = {r.clip: r for r in ranking.clips}
    out = {"model": model, "cost_usd": round(cost, 4), "clips": {}}
    for i, c in enumerate(clips, 1):
        r = by_num.get(i)
        out["clips"][c["folder"]] = {"craziness": round(r.craziness, 1) if r else None, "why": r.why if r else None,
                                     "wrapped_pick": i in ranking.wrapped_picks}
    return out


def _apply(set_dir: Path, rank: dict, w: dict) -> None:
    clips = read_json(set_dir / "clips.json")
    for c in clips:
        r = rank["clips"].get(c["folder"])
        if not r or r["craziness"] is None:
            continue
        c["craziness"] = r["craziness"]
        c["craziness_why"] = r["why"]
        c["wrapped_pick"] = r["wrapped_pick"]
        c["scores"]["final_before_rank"] = c["scores"].get("final_before_rank", c["scores"]["final"])
        c["scores"]["final"] = round(r["craziness"] / 10, 3)  # the app's `energy`
        folder = set_dir / "clips" / c["folder"]
        write_json(folder / "clip.json", c)
        md = folder / "reasoning.md"
        if md.exists():
            text = md.read_text(encoding="utf-8").split("\n## Craziness ranking")[0].rstrip()
            text += (f"\n\n## Craziness ranking\n\n**{r['craziness']:.1f} / 10** compared with the set's other clips"
                     f"{' (headline pick)' if r['wrapped_pick'] else ''}. {r['why']}\n")
            md.write_text(text, encoding="utf-8")
    clips.sort(key=lambda c: -(c.get("craziness") or 0))
    write_json(set_dir / "clips.json", clips)


def rank(set_dir: Path, cfg: dict, use_api: bool, force: bool = False) -> None:
    out = set_dir / "rank.json"
    info = read_json(set_dir / "set.json")
    clips = read_json(set_dir / "clips.json")
    stale = out.exists() and set(read_json(out)["clips"]) != {c["folder"] for c in clips}
    if force or stale or not out.exists():
        if not use_api:
            print("[rank] skipped (needs --judge)")
            return
        print(f"[rank] {set_dir.name}: ranking {len(clips)} clips side by side")
        try:
            result = _call_gemini(set_dir, info, clips, cfg)
        except Exception as e:
            print(f"[rank] skipped ({type(e).__name__}: {str(e)[:150]})")
            return
        write_json(out, result)
        print(f"[rank] {set_dir.name}: ${result['cost_usd']} with {result['model']}")
    result = read_json(out)
    _apply(set_dir, result, cfg["weights"])
    top = sorted(result["clips"].items(), key=lambda kv: -(kv[1]["craziness"] or 0))
    print(f"[rank] {set_dir.name}: " + ", ".join(f"{k} {v['craziness']}" for k, v in top))
