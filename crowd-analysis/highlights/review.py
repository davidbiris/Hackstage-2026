"""Stage 10 - review queue as a static HTML page (MVP stand-in for Streamlit).

Approve / reject (with reason) / edit captions; decisions persist in the browser and can be
exported to labels.json, which becomes training data for the ranker later.
"""
from __future__ import annotations

import html
import json
from pathlib import Path

from .common import fmt_time, read_json

PAGE = """<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<title>Review - {title}</title>
<style>
body{{font:14px/1.45 system-ui,sans-serif;margin:0;background:#f4f4f2;color:#1d1d1b}}
header{{padding:16px 24px;background:#fff;border-bottom:1px solid #ddd;position:sticky;top:0;z-index:2;display:flex;gap:16px;align-items:center}}
header h1{{font-size:18px;margin:0;flex:1}} button{{font:inherit;padding:6px 12px;border-radius:6px;border:1px solid #bbb;background:#fff;cursor:pointer}}
.curve{{padding:16px 24px}} .curve img{{width:100%;border:1px solid #ddd;background:#fff}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:16px;padding:0 24px 40px}}
.card{{background:#fff;border:1px solid #ddd;border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:6px}}
.card.approved{{outline:3px solid #2e8b57}} .card.rejected{{outline:3px solid #c0392b;opacity:.6}}
video{{width:100%;aspect-ratio:9/16;background:#000;border-radius:6px}}
.tag{{display:inline-block;background:#eee;border-radius:4px;padding:1px 6px;font-size:12px;margin-right:4px}}
.why{{color:#555;font-size:12px}} textarea{{width:100%;box-sizing:border-box;font:inherit;font-size:13px;min-height:44px}}
.row{{display:flex;gap:6px}} .row button{{flex:1}} .meta{{font-size:12px;color:#666}}
</style></head><body>
<header><h1>{title}</h1><span id="count"></span><button onclick="exportLabels()">Export labels.json</button></header>
<div class="curve"><img src="excitement.png" alt="excitement curve"></div>
<div class="grid">{cards}</div>
<script>
const CLIPS = {clips_json};
const KEY = "review:" + {key_json};
const state = JSON.parse(localStorage.getItem(KEY) || "{{}}");
function save(){{ localStorage.setItem(KEY, JSON.stringify(state)); paint(); }}
function decide(id, d){{
  const s = state[id] || (state[id] = {{}});
  if (d === "rejected") {{ const r = prompt("Reason for rejecting?", s.reason || ""); if (r === null) return; s.reason = r; }}
  s.decision = d; s.at = new Date().toISOString(); save();
}}
function edit(id, lang, v){{ (state[id] || (state[id] = {{}}))["caption_" + lang] = v; save(); }}
function paint(){{
  let done = 0;
  for (const c of CLIPS) {{
    const el = document.getElementById(c.clip_id), s = state[c.clip_id] || {{}};
    el.classList.toggle("approved", s.decision === "approved");
    el.classList.toggle("rejected", s.decision === "rejected");
    if (s.decision) done++;
  }}
  document.getElementById("count").textContent = done + " / " + CLIPS.length + " reviewed";
}}
function exportLabels(){{
  const labels = CLIPS.map(c => ({{clip_id: c.clip_id, category: c.category, scores: c.scores, why: c.why,
    source: c.source, ...(state[c.clip_id] || {{decision: "unreviewed"}})}}));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(labels, null, 2)], {{type: "application/json"}}));
  a.download = "labels.json"; a.click();
}}
for (const c of CLIPS) for (const lang of ["social","ro","en"]) {{
  const s = state[c.clip_id]; const ta = document.querySelector(`#${{c.clip_id}} textarea[data-lang=${{lang}}]`);
  if (s && s["caption_" + lang] !== undefined) ta.value = s["caption_" + lang];
}}
paint();
</script></body></html>"""

CARD = """<div class="card" id="{id}">
<video src="clips/{mp4}" poster="clips/{thumb}" controls preload="none" playsinline></video>
<div><span class="tag">#{rank}</span><span class="tag">{category}</span><span class="tag">final {final}</span>
<span class="tag">det {det}</span>{judge_tag}{status_tag}</div>
<div class="meta">{t_in} - {t_out} ({dur:.0f}s) in source</div>
<div class="why"><b>Why:</b> {why}</div>{reason}{flags}
<label class="meta"><b>Social caption (RO)</b> - folder clips/{folder}</label><textarea data-lang="social" onchange="edit('{id}','social',this.value)">{social}</textarea>
<label class="meta">RO</label><textarea data-lang="ro" onchange="edit('{id}','ro',this.value)">{ro}</textarea>
<label class="meta">EN</label><textarea data-lang="en" onchange="edit('{id}','en',this.value)">{en}</textarea>
<div class="meta">{tags}</div>
<div class="row"><button onclick="decide('{id}','approved')">Approve</button><button onclick="decide('{id}','rejected')">Reject</button></div>
</div>"""


def build_review(set_dir: Path) -> Path:
    info = read_json(set_dir / "set.json")
    clips = read_json(set_dir / "clips.json")
    e = html.escape
    cards = []
    for i, c in enumerate(clips, 1):
        s = c["scores"]
        cards.append(CARD.format(
            id=c["clip_id"], mp4=c["files"]["mp4"], thumb=c["files"]["thumb"], rank=i, category=e(c["category"]),
            final=s["final"], det=s["detector"],
            judge_tag=f'<span class="tag">judge {s["judge"]}</span>' if s["judge"] is not None else "",
            status_tag='<span class="tag" style="background:#f5c6c6">rights blocked</span>'
            if c["status"] == "blocked_rights" else "",
            t_in=fmt_time(c["source"]["in_s"]), t_out=fmt_time(c["source"]["out_s"]),
            dur=c["source"]["out_s"] - c["source"]["in_s"], why=e(c["why"]),
            reason=f'<div class="why"><b>Judge:</b> {e(c["judge_reason"])}</div>'
            if c.get("judge_reason") and c["judge_reason"] != c["why"] else "",
            flags=f'<div class="why"><b>Flags:</b> {e(", ".join(c["quality_flags"]))}</div>' if c["quality_flags"] else "",
            ro=e(c["captions"]["ro"]), en=e(c["captions"]["en"]), tags=e(" ".join(c["hashtags"])),
            social=e(c["captions"].get("social_ro", c["captions"]["ro"])), folder=e(c.get("folder", "")),
        ))
    title = f"{info['festival']} · {info.get('stage') or ''} · {info['artist']}"
    page = PAGE.format(title=e(title), cards="\n".join(cards),
                       clips_json=json.dumps(clips, ensure_ascii=False).replace("</", "<\\/"),
                       key_json=json.dumps(str(set_dir.resolve())))
    out = set_dir / "review.html"
    out.write_text(page, encoding="utf-8")
    print(f"[review] {out}")
    return out
