# For Marius: what the attendee app needs from live ops, and what it gives back

Dec 12, 2026 · from Iarina's workstream (attendee app, Wrapped, Creators)

Everything of ours lives in `schedule/`. There's no `live/` folder on `main` yet, so every live-ops input below is currently a **stand-in** on our side, built against the shapes in the plans. Each stand-in is a single file or endpoint, so your real one replaces it without touching our screens. This note says what each stand-in is, what we need from you to replace it, and what you can take from us.

## In one minute

1. **Five things come from you:** the festival clock, observed crowd and queues, alerts, moments, and the Creators pipeline. All five run on stand-ins today (section 1).
2. **The Creators tab UI is built** and ready to drop into your admin dashboard (section 3). Its approve endpoint is a stand-in until your `/creators` endpoints exist.
3. **David's highlight clipper overlaps your A2–A4** (footage, cutting, captions). We need to agree who does what (section 4).

## 1. What we need from you, and the stand-in until then

| # | Your part (plan) | Shape / endpoint | What we use it for | Our stand-in today |
| --- | --- | --- | --- | --- |
| 1 | **Festival clock** (base plan rule 1: "Live ops serves the current time") | Any endpoint or SSE event giving the current festival time `HH:MM`, ideally `GET /live/clock` → `{ night, ts }` | "Urmează", where friends are now, crowd levels, the end-of-night card | A constant: `FESTIVAL_NOW = '21:00'` in `schedule/web/src/lib/time.ts` |
| 2 | **Observed crowd and queues** (replay service, derived rates) | `crowd_point` with `kind: "observed"`; queue wait per bar, food stand and toilet (queue length ÷ serving rate) | Crowd level per place; breaks placed at the quietest nearby bar | David's forecast (`kind: "forecast"`) through our `GET /api/crowd?ts=`, level = count ÷ capacity; no queue numbers |
| 3 | **Alerts with a redirect** (playbook) | `alert`: `id, ts, poi_id, type, severity, message, action, redirect_poi_id` | The redirect nudge on attendees' phones ("bar X is busy, the quieter one is 2 min away"), and moving their break | One mocked alert in `schedule/web/src/mock/data.ts` (`bar-19` → `bar-20`), fired from Profil → "Simulează alertă Live ops" |
| 4 | **Moments** (A1) | `GET /live/moments?night=&poi_id=` in the `moment` shape | Wrapped "Momentul tău", clips unlocked by the night card, Creators timeline | `schedule/contracts/fixtures/moments.json` (replay moments on headliner sets), plus David's clipper output once mapped |
| 5 | **Creators pipeline** (A2–A4) | `POST /creators/footage`, `PATCH /creators/footage/{id}`, `POST /creators/build?night=`, `GET /creators/content?night=`, `PATCH /creators/content/{id}` | Drafts, clips and captions in the Creators tab; approved clips in Highlights and the Wrapped | `GET/PATCH /api/creators/content` in our server, over `schedule/contracts/fixtures/content.json`, with placeholder clips |

We also use the **nudge path** (alerts reaching phones) for the end-of-night card. The plan says that card is pushed "using the existing nudge path". Today it's a "Confirmă seara" link on Home.

### Shapes we expect (unchanged from the plans)

```json
// crowd_point (base plan)
{ "poi_id": "bar-19", "ts": "22:35", "count": 140, "inflow": 12, "outflow": 9, "kind": "observed", "lineup_version": 1 }

// alert (base plan)
{ "id": "al1", "ts": "22:35", "poi_id": "bar-19", "type": "queue", "severity": "warning",
  "message": "Coadă lungă", "action": "Mută pauza", "redirect_poi_id": "bar-20" }

// moment (content plan)
{ "id": "m_n3_0004", "night": 3, "ts": "23:50", "poi_id": "stage-A", "slot_id": "slot-05",
  "artist_id": "artist-ozuna", "type": "jump", "count": 11000, "energy": 3.4, "duration_s": 22,
  "footage_id": "f_stageA_n3", "clip_start": 1800.0, "clip_end": 1824.0, "source": "replay" }
```

For queues we show minutes, so a queue wait in minutes next to the alert (or per place) is enough. Today our mock carries `queue_min` and `alt_queue_min` beside the alert.

### How we'd like to receive live data

Either works for us:

- **Pull:** `GET /live/...` endpoints we poll every few seconds.
- **Push (preferred):** an SSE stream (we already use SSE for friend requests and Creators updates) with events like `clock`, `crowd`, `alert`.

Tell us the port and paths. Our server can proxy yours so the phones keep talking to one address.

## 2. What you can take from us

The API runs on the laptop at port 8787 (`npm --prefix schedule/server run dev`). The full contract is in `schedule/API.md`.

| Endpoint | What it gives you |
| --- | --- |
| `GET /api/creators/content?night=` / `PATCH /api/creators/content/:id` | Our stand-in for your Creators store: content items with their moments, editable captions, status `draft` → `approved` → `published`. Copy the request and response shapes if useful; we switch to your endpoints when they exist. |
| `POST /api/me/attendance/confirm` (night card) | Confirmed attendance per user and set, stored in our SQLite. It's the "actual" side of forecast vs actual (David's C1) and could feed your night story (A6). We can expose an aggregate endpoint if you want it. |
| `GET /api/highlights` | What attendees see after you approve: approved clips, newest night first |
| SSE `content_updated` | Sent whenever a content item's captions or status change |
| `GET /api/festival` | Festival name, hashtag, nights, stage names (from David's map) and theme colours. Use the name and hashtag from here in your overlays and captions, not typed in. |

## 3. The Creators tab for your admin dashboard

The plan puts Creators at `/ops/creators` next to your live ops view. It's built in our app:

- **Full page:** http://localhost:5173/ops/creators (desktop layout, outside the phone frame)
- **Embeddable:** http://localhost:5173/embed/ops/creators (no app chrome, for an iframe or WebView in your dashboard)

What it does today:
- a night switch;
- moments per stage, with time, artist and crowd count;
- drafts for the night reel and each moment clip, with the video;
- editable captions for TikTok RO, Instagram RO/EN and Story RO;
- **Aprobă / Respinge / Salvează textele**;
- a "Drepturi blocate" label on clips that aren't cleared for publishing.

Approving publishes the clip to Highlights and to the Wrapped of everyone who confirmed that set.

Not built yet (spec section 10):
- the footage upload with the ±60 s sync slider;
- the "Tonight" timeline with markers sized by crowd;
- the festival recap preview;
- Wrapped stats.

The footage upload and sync slider belong with your `/creators/footage` endpoints, so we'll build those screens against your API once it exists. If you'd rather host the whole tab in your dashboard code, the component is `schedule/web/src/screens/Creators.tsx`.

## 4. Overlap with David's highlight clipper: please agree who does what

David merged `crowd-analysis/`, a pipeline that turns a concert recording into ranked 9:16 clips (15–60 s) with Romanian and English captions and its own review page. That covers most of your A2–A4 (footage, cutting, captions) and part of A1 (finding peaks), though from audio and video rather than from crowd counts.

How it connects today: our adapter (`schedule/server/src/content/crowdAnalysis.ts`) reads David's output through a map file (`schedule/contracts/crowd_analysis_map.json`) and turns each clip into our `moment` and `content` shapes. Details are in `schedule/docs/FOR_DAVID.md`.

**Options:**
- **Split it:** your A1 keeps detecting moments from counts and energy on the replay, and David's clipper does the cutting and captions. Moments then need the clip's time window, which the map file already gives.
- **Clipper only:** David's clipper is the Creators backend, and your `/creators` endpoints wrap it (upload a recording, run it, list clips, approve).

Either way, two of the plan's rules apply to the clips:
- No logos or wordmarks: the festival name is plain text from `festival.json`.
- Crowd numbers in captions come only from real counts, never estimated.

## 5. Shared conventions

- **Festival clock:** `HH:MM` in 5-minute steps on one night; times before 12:00 count as after midnight. The live demo night is **night 3**, David's real lineup (`data/lineup/nibiru_day.json`). Nights 1–2 are our fixtures.
- **Ids:** David's, unchanged: places `stage-A`…`stage-D`, `bar-19`, `food-1`, `toilet-…`, gates; slots `slot-01`…`slot-17`; artists `artist-…`. Places and capacities come from `data/map/nibiru_map.json`. Gates have no capacity yet (asked David).
- **Shapes:** the 7 base shapes and 6 content shapes are unchanged; please keep the field names exactly.
- **Generic festival:** no festival, venue or brand names or logos in code, overlays or captions. The name and hashtag come from `schedule/contracts/festival.json`.
- **No location tracking:** attendee positions are never sent anywhere. Where a friend "is now" comes from their schedule. Crowd numbers are aggregate counts only, with no faces or identities.

## 6. Please answer or decide

| # | Question | What we do until then |
| --- | --- | --- |
| 1 | Where does your service run (port, paths), and is it pull or SSE? | Stand-ins in section 1 |
| 2 | Will you serve the festival clock, and can the demo control it (play, pause, jump to the end of the night)? | Fixed 21:00 |
| 3 | Which alert types will reach attendees, and do they carry a queue time in minutes? | One mocked queue alert |
| 4 | Moments: your A1 detector, David's clipper, or both (section 4)? | Fixture moments plus David's clips once mapped |
| 5 | Creators: will you host the tab in your dashboard (iframe our embed or move the component), or link out to ours? | Ours at `/ops/creators` |
| 6 | Can the end-of-night card ride your nudge path, for example an alert-like event `night_card` at the end of the night? | Home link "Confirmă seara" |

## 7. Try it

1. From the repo root, run `npm --prefix schedule/server run dev`, then `npm --prefix schedule/web run dev`.
2. Open http://localhost:5173 for the attendee app, and http://localhost:5173/ops/creators for Creators.
3. To see the alert nudge an attendee gets today, go to Profil → "Simulează alertă Live ops".

The demo users are Ana, Mihai, Teodora and Ioana; switch between them in Profil → "Schimbă profilul".
