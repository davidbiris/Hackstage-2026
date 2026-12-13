# Perfect Schedule API (v0)

Contract between `schedule/server` (Hono, Node 26, node:sqlite) and `schedule/web`. Change it only after saying so out loud.

## Runtime

- Server: port **8787**, binds `0.0.0.0` so phones on the same Wi-Fi reach it. Run with `npm run dev` in `schedule/server` (Node 26 runs `.ts` directly, `--watch`).
- Web: Vite `server.host: true`, port 5173, proxies `/api`, `/media` and `/team` to `http://localhost:8787`, and `/live` to Marius's Live ops server at `http://127.0.0.1:8000`. Phones open `http://<laptop-LAN-IP>:5173`.
- Storage: SQLite file `schedule/server/data/app.db` (gitignored). Deleting it resets everything; the server reseeds on start.
- Identity: no auth (demo). Each device picks or creates a profile on first open and keeps its id in `localStorage`. Every `/api/me/*` call sends header **`X-User-Id`**. Unknown or missing id → `401 {error}`.
- Errors: `4xx/5xx` with `{ "error": "message in Romanian" }`.

## Pluggable data source (the team's festival data)

Lineup, artists, POIs, walk times and the crowd forecast are NOT owned by us. The server reads them through one `DataSource` interface (`server/src/data/source.ts`). The default implementation (`server/src/data/festival.ts`) reads `schedule/contracts/festival.json`, whose paths (relative to the repo root) point at the team's files:

| festival.json key | Shape read | Served as |
| --- | --- | --- |
| `sources.map` | `pois[]` (+ `areas`, `graph`), metres | `poi[]`: id, type, name, x, y, capacity (missing capacity → 0); map geometry for `/api/map` |
| `sources.walk_times` | `{ ids, minutes[i][j] }` | walk matrix (minutes rounded to 0.1) |
| `sources.artists` | artists with `ro_listeners` / Spotify listeners | `artist[]`: id, name, genre, popularity (Romanian listeners, else 0.6% of monthly listeners, log-scaled to 1–100; unknown → 10) |
| `nights[demo_night].lineup` | `{ slots }` | `slot[]`: id, artist_id, stage_id, start, end, lineup_version |
| `sources.crowd_forecast` | `{ crowd_points }` | `crowd_point[]` for `/api/crowd` |

**Only the teammates' data at run time (Dec 12).** `schedule/contracts/festival.json` has one night (David's, `data/lineup/nibiru_day.json`) and a `users` block: the seed users are the first 12 app users of the Pukkelpop day David's simulation runs (`day2`) who chose at least 3 sets, read from `forecast/profiles/profiles.jsonl` (ids `u_p_day2_<device>`, names `Participant <device>`). Their lineup is the sets they chose, their profile what David's profile says (age band, origin, group size, taste mapped to onboarding genres), and the sets they chose are stored as that night's answered card, because in his simulation they went to them. No friendships or groups are seeded. David rebuilds the profiles whenever the lineup changes, so the server keeps the simulated attendees in step at start and when the files change (`syncSimUsers` in `server/src/seed.ts`): attendees no longer picked are removed, new ones added, and one whose chosen sets changed gets the new lineup and night; profiles made in the app and Creators approvals stay. The organizer pages (`/admin`, `/ops`) need no picked profile: with none saved on the device they run as the first user. Moments, content and footage come only from David's clips with Marius's counts. The invented nights 1 and 2, moments, attendance and placeholder clips in `schedule/contracts/fixtures/` are test data: the server reads them only with `FIXTURES_DIR=schedule/contracts/fixtures` (plus `FESTIVAL_FILE=schedule/contracts/fixtures/festival.json` and `USERS_FILE=schedule/contracts/fixtures/users.json` for the three nights and four test users), which is what the tests do.

Only the demo night's slots are served. Other nights' lineup files may be missing (`available: false` in `/api/festival`). The server watches the directories of all these files; when one changes it reloads and emits `lineup_changed`. Swapping the dataset = editing `festival.json` or writing another `DataSource`; no endpoint changes.

Times are the **festival clock**: `"HH:MM"` on one night that crosses midnight (`23:20`–`00:50`). Hours before 12:00 are after midnight when comparing or sorting.

## Types

```ts
type User = { id: string; name: string; avatar_seed: string }
type FriendRequest = { id: string; from_user_id: string; to_user_id: string; status: 'pending'|'accepted'|'declined'; created_at: string }
type Group = { id: string; name: string; owner_id: string; member_ids: string[]; created_at: string } // member_ids includes owner
```

## Endpoints

### World (read-only, from DataSource; gzipped)
- `GET /api/world` → `{ lineup_version, night, date, pois, walk, artists, slots }`
  - `night`, `date`: the demo night from `festival.json` (`date` is `YYYY-MM-DD`); every slot belongs to it.
  - `walk`: `{ ids: string[], minutes: number[][], walk_speed_mps }`, the `walk_time` contract as a matrix: from `ids[i]` to `ids[j]` takes `minutes[i][j]`; `meters = minutes × 60 × walk_speed_mps`. Replaces the old `walk_times` pair list (193 POIs would be ~37k objects).
- `GET /api/festival` → `festival.json` with `stages: { id, name }[]` (names from the map) and each night flagged `available` (its lineup file exists). Includes `theme` (all app colours) and `sources`.
- `GET /api/map` → `{ width_m, height_m, roads: [x1, y1, x2, y2][], areas: { kind, polygon? | circle? }[] }`: walkway segments and on-site ground shapes (site, lawn, plaza, venue, stalls, stage, audience) in map metres, for drawing.
- `GET /api/crowd?ts=HH:MM&poi=id1,id2` → `{ ts, points: crowd_point[] }` from the crowd forecast. `ts` snaps down to the 5-minute bin (`21:02` → `21:00`); `poi` limits to those POIs; at least one of the two is required (else 400). The web app no longer calls it: crowd in the UI is live only (see Live ops below).

### Users
- `GET /api/users?q=` → `User[]` (name search, case/diacritics-insensitive; empty q = all)
- `POST /api/users` `{ name }` → `User` (device creates its own profile)
- `GET /api/users/:id` → `User`

### Friends (caller = X-User-Id)
- `GET /api/me/friends` → `{ friends: User[], incoming: (FriendRequest & {from: User})[], outgoing: (FriendRequest & {to: User})[] }`
- `POST /api/me/friend-requests` `{ to_user_id }` → `FriendRequest`. Already friends → 409. If the other user already has a pending request to the caller, it is accepted instead.
- `POST /api/me/friend-requests/:id/accept` → `{ ok }` (only the recipient)
- `POST /api/me/friend-requests/:id/decline` → `{ ok }` (only the recipient)
- `DELETE /api/me/friend-requests/:id` → `{ ok }` (sender cancels own pending request)
- `DELETE /api/me/friends/:userId` → `{ ok }` (unfriend; also removes them from groups the caller owns)

### Favorites
- `GET /api/me/favorites` → `{ slot_ids: string[] }`
- `PUT /api/me/favorites/:slotId` / `DELETE /api/me/favorites/:slotId` → `{ slot_ids }`
- `GET /api/users/:id/favorites` → `{ slot_ids }` (caller must be that user or a friend, else 403)
- `GET /api/favorites/aggregate` → `{ artist_id, count }[]` (for the lineup simulator)
- `GET /api/favorites/pairs` → `{ artist_a, artist_b, count }[]` (artist_a < artist_b)

### Groups
- `GET /api/me/groups` → `Group[]` (groups the caller is a member of)
- `POST /api/me/groups` `{ name, member_ids }` → `Group` (caller becomes owner; every member must be a friend of the caller)
- `PATCH /api/me/groups/:id` `{ name }` → `Group` (any member)
- `DELETE /api/me/groups/:id` → `{ ok }` (owner only)
- `POST /api/me/groups/:id/members` `{ user_id }` → `Group` (any member may add one of their own friends)
- `DELETE /api/me/groups/:id/members/:userId` → `Group` (owner removes anyone; a member may remove only themself = leave; if the owner leaves, ownership passes to the oldest member; empty group is deleted)
- `GET /api/me/groups/:id/lineup` → `{ members: { user: User, slot_ids: string[] }[] }`

### Live events (Server-Sent Events)
- `GET /api/events?user=<id>` → `text/event-stream`. Each message: `event: <type>` and `data: {json}`. A `ping` comment every 20 s.
- Types and who receives them:
  - `friend_request` `{ request_id }` → recipient
  - `friend_request_updated` `{ request_id, status }` → sender and recipient
  - `friend_removed` `{ user_id }` → both users
  - `group_updated` `{ group_id }` → all current members (and a removed member)
  - `group_deleted` `{ group_id }` → all former members
  - `favorites_updated` `{ user_id }` → that user's friends
  - `lineup_changed` `{ lineup_version }` → everyone
  - `wrapped_updated` `{ user_id, night }` → that user (after a night-card confirm)
  - `content_updated` `{ content_id, status, night }` → everyone (creators edit); also `{ content_id: null, status: null, night, source: "crowd_analysis" }` when David's clips change (see Creators), and `{ content_id: null, status: null, night: null, source: "reset" }` after a demo reset
  - `demo_updated` `{ wrapped_released }` → everyone (organizer demo switch changed)
- The client treats events as "refetch this", never as the source of truth.

## Content layer: night card, persona, Wrapped, highlights, creators (v0)

Code in `server/src/content/`. Built on fixtures (`schedule/contracts/fixtures/`, read only, never written) plus answers stored in SQLite. Shapes follow `schedule/docs/hackstage_content_plan.md` and `schedule/docs/wrapped_and_creators_spec.md` §7. No location of any kind: a set is *inferred* only from the user's schedule and *confirmed* only by the user.

- **Nights**: every night in `festival.json`. The demo night's slots come from the live lineup (`/api/world`); the other nights from their lineup files (fixture nights 1–2).
- **Attendance**: nights 1–2 come from `schedule/contracts/fixtures/attendance.json`. On the demo night the inferred sets are the slots of the user's favorited artists in our DB (the seed loads `favorites.json` and `profiles.json` for the 4 demo users). Once a user confirms a night here, the stored answers replace that night's fixture answers.
- **Media paths**: `video`, `video_path` and `thumbnail_path` are server-relative paths like `media/clips/m_n3_0004.mp4` (fixtures) or `media/ca/<set_dir>/clips/<folder>/clip.mp4` (David's clips); fetch them at `/<path>` on the API server.
- **Real clips (crowd-analysis)**: sets listed in `schedule/contracts/crowd_analysis_map.json` whose `<data_dir>/<set_dir>/clips.json` exists add one `footage` row, one `moment` (`source: "camera"`) and one draft `clip` per clip, and replace the fixture moments of that slot (plus any fixture content using them: the slot's fixture clip and the night reel). Ships with `"sets": []` = fixtures only. Mapping in `server/src/content/crowdAnalysis.ts` and `schedule/contracts/fixtures/README.md`.

### Night card
- `GET /api/me/tonight?night=N` (default: the demo night; unknown night → 400) →
  `{ night, date, sets: TonightSet[], lineup: SlotFields[], between_sets_options: { type, label }[], answered: boolean }`
  - `SlotFields` = `{ slot_id, artist_id, artist, stage_id, stage_name, start, end }`
  - `TonightSet` = `SlotFields & { inferred, confirmed: boolean|null, stayed: 'full'|'part'|null, moment: null | { moment_id, ts, count: number|null, type } }` (the user's scheduled sets, plus unplanned ones once answered; sorted by start)
  - `lineup`: every slot of that night, for "+ Am mai fost la…"
  - `between_sets_options`: the place types on the map among `bar`, `food`, `experience`, `shop`, `stage`, labels `baruri`, `mâncare`, `zone de relax`, `magazine`, `la scenă`
  - `answered`: the user already answered that night's card
- `POST /api/me/attendance/confirm` `{ night, sets: [{ slot_id, confirmed, stayed }], stayed_after_last_set, between_sets, unplanned_slot_ids }` → `{ ok: true, unlocked: [{ moment_id, slot_id, artist, ts, count: number|null, video: string|null }] }`
- `PUT /api/me/attendance/:night/:slotId` (X-User-Id) `{ confirmed: boolean, stayed?: "full" | "part" }` → the night card, as `GET /api/me/tonight` returns it. One set answered on its own, from "Am fost" / "N-am fost" in Lineup-ul meu; the rest of the night's card stays as it is (the first answer for a night keeps what was in effect, including the fixture answers of nights 1 and 2). `confirmed: false` on a set that is not in the caller's schedule removes it from the night; `true` on such a set adds it as unplanned. Unknown night or slot, bad body → 400. SSE `wrapped_updated` → the caller.
  - Replaces any earlier answer for that night. Every `slot_id` must be in that night's lineup (else 400). `confirmed: true` without `stayed` counts as `full`. An unplanned slot without an entry in `sets` counts as confirmed, `full`. `between_sets` is one of the offered types or `null`.
  - `unlocked`: every moment on a confirmed set of that night (highest count first; `count: null` = no crowd figure, see `count_source` under Creators, listed last). `video` only when the moment's `clip` content is `approved`/`published`.
  - SSE `wrapped_updated` `{ user_id, night }` → that user.

### Persona
- `GET /api/me/persona` → `{ user_id, declared, revealed, label, twist, scores }` (B4). Labels: `front_row_fan`, `partymaker`, `chill_mode`, `gasca_leader`, `explorer`, `headliner_hunter`. `label` = `revealed` with ≥ 3 confirmed sets, else `declared`. `revealed` is `null` with no confirmed set; `declared`/`label` are `null` when nothing in the profile scores (e.g. a user with no profile and no favorites). `scores` (0–1, all six labels) are from the side that picked `label`. `twist` needs ≥ 3 confirmed sets (below that the card uses the declared persona without the twist) and at least one onboarding genre.

### Festival Wrapped
- `GET /api/me/wrapped` → 403 `{ error: "Wrapped-ul nu a fost lansat încă. Revino după festival." }` while the organizer holds it back (`wrapped_released: false`, see Organizer dashboard); otherwise `{ user_id, scope: "festival", locale: "ro", cards: Card[], share: { summary_png: null } }` (`?night=` for a daily Wrapped → 400, not built yet). Crowd figures and moments come only from the counted stage (the clip map's `poi_id`, Nibiru Arena). Moment cards: first the caller's confirmed moment with the highest `count` (a moment without a crowd figure, `count: null`, ranks below every counted one; with or without a clip; when that set has several moments and the biggest has no approved clip, its biggest moment that has one); then up to two more, one per other confirmed set that has an approved clip (that set's biggest moment with a clip), real footage (`source: "camera"`, David's clips) before replay placeholders, then by `count`.
  - `Card` = `{ type, duration_ms, palette?, props }`. `palette` is a key of `festival.theme.blobs`, or `persona:<label>` (→ `festival.theme.personas[label]`) on the persona card. All text is filled (no `{festival_name}` left).
  - Cards in order (a card is left out when its data is missing):
    - `intro` (always) `{ title, subtitle: "3 nopți", name, cta: "Hai!", line, line_id }`, `duration_ms: 0` (waits for the tap), palette `intro`. `line`: one general reveal message (kind A, below), `line_id` its template id.
    - `big_number` (≥ 1 confirmed set) `{ value: hours, unit: "ore de muzică live", sub: "5 seturi în 2 nopți" }`, 6000 ms, palette `numbers`. A `part` set counts half; hours to 1 decimal.
    - `reveal` (first personal one, if any) `{ category: "personal", template_id, lines: string[1–2] }`, 5000 ms, palette `lists`
    - `moment` (a confirmed set has a moment) `{ moment_id, count, count_text: "10.400 de oameni" (both `null` when the moment has no crowd figure: the card then shows the clip, artist and time without a number), artist, verb: "au sărit la", when: "Noaptea 1, 00:05" (just "HH:MM" on a one-night festival), video: string|null, badge }`, the clip length (max 12000 ms) with a video, else 6000 ms, palette `moment`. Longer clips (crowd-analysis clips run 15–60 s) are cut by the player at 12 s with a 0.3 s audio fade-out; Highlights and Creators play the whole clip.
    - `reveal` ×0–2 festival-wide `{ category: "festival", template_id, lines }`, 5000 ms, palette `moment`. Only when the caller confirmed at least one set that has a detected moment.
    - `reveal` (second personal one, if any), as above
    - `persona` (label not null) `{ label, title: "Front-Row Fan · Latin", genre: id|null, genre_label, declared, revealed, twist, copy }`, 7000 ms. `genre` only for `front_row_fan`.
    - `summary` (≥ 1 confirmed set) `{ name, persona, persona_title, genre, numbers: [{ value, label }] ×4 (sets, hours, stages, nights), top_artists: string[≤3], moment: { artist, when } | null }`, 6000 ms, palette `persona_default`. Minor: `moment.when` is `null` (no set times, no stage names). A minor's reveal lines name no stage either.
    - `outro` (always) `{ title: "Asta a fost …", line, line_id, buttons: ["Vezi highlights", "Ne vedem data viitoare"] }`, `duration_ms: 0`, palette `outro`. `line`: one closing message (kind D). The web reads the buttons by position: the first opens the clips feed (Highlights), the second closes.
  - Reveal messages (`server/src/content/copy.ts`, `REVEAL_TEMPLATES`, 35 templates): Romanian, spoken to "tu", 5–18 words, no emoji, only numbers and names from the caller's data. Kinds: A general (intro line), B personal (stage with the most confirmed sets, top artist by confirmed time, most-seen genre, stages seen of total, distinct artists), C festival-wide with a personal reference (moments in the whole festival and how many were at the caller's sets; the festival's biggest counted moment when its set is one of the caller's; a `singalong`, `surge` or `jump` moment at a set of theirs that no moment card shows, worded "Ai fost la setul în care…"), D closing (sets and hours, first and last artist). At most 2 personal and 2 festival-wide cards. The variant is picked per user with a stable hash (`stableHash`), so the same caller always gets the same lines. Hours and sets never get their own reveal (the big-number card has them); the genre is skipped for `front_row_fan` and the stages for `explorer` (their persona copy says it). Plurals: "1 set", "2 seturi", "20 de seturi".
  - Friends appear by first name only (in the `gasca_leader` copy).

### Highlights
- `GET /api/highlights` (X-User-Id) → `{ items: (Content & { moments: Moment[], video, caption, artists: string[], been_here: boolean })[] }`: `approved`/`published` content only, newest night first (reel before clips). `caption` = `captions.instagram_ro`; `been_here` = the user confirmed one of its moments' slots.

### Creators (STAND-IN for Marius's `/creators/content`)
Temporary: content comes from `schedule/contracts/fixtures/content.json` and from David's clips (crowd-analysis, see above), organizer edits are stored as overrides in SQLite (`content_overrides`). Will be replaced by Marius's endpoints; no X-User-Id needed.
- `GET /api/creators/content?night=` → `{ items: (Content & { moments: Moment[], rights_blocked: boolean })[] }` (`{festival_hashtag}` filled). The `count` of David's clips, first that exists, with its `count_source`: `"official"` (the set's `crowd_size` in `crowd_analysis_map.json`), `"measured"` (the count at the moment's own time from the map's `counts_file`: today Marius's `anomaly-detection/wrapped/main_stage_audience.json`, people counted at the main stage per set, read as one point per minute on a straight line from `at_start` to `at_end`; the nearest point is used, at most 10 minutes away; other accepted layouts in `schedule/contracts/artist_crowd.example.json`). With neither, the moment has no crowd figure: `count: null` and no `count_source` (a forecast is never shown as a crowd number). The counts file is re-read when it appears or changes (within 2 s, SSE `content_updated`), so the Creators list, Highlights and the Wrapped follow by themselves. `rights_blocked: true` = one of David's clips with `status: "blocked_rights"` (internal testing only); it is not part of the `content` shape. It can be approved only while the demo switch `test_clips` is on (see `/api/admin/demo`), and never published.
- `PATCH /api/creators/content/:id` `{ captions?: { tiktok_ro?, instagram_ro?, instagram_en?, story_ro? }, status?: 'draft'|'approved'|'published' }` → the updated item (with `moments`, `rights_blocked`). Captions merge per channel. Unknown id 404, bad body 400, On a rights-blocked item: `published` is always 409; `approved` is 409 (`Drepturile pentru acest clip nu sunt confirmate…`) unless the demo switch `test_clips` is on. With the switch on, an approved rights-blocked item is served as `approved` and reaches Highlights (`test_only: true`, shown as "Clip de test"), the Wrapped and the night card; with it off it is served as `draft` again, whatever was stored.
  - SSE `content_updated` `{ content_id, status, night }` → everyone.
  - David's clips are re-read when the map or a mapped `clips.json` changes (checked every 2 s by mtime); then SSE `content_updated` `{ content_id: null, status: null, night, source: "crowd_analysis" }` → everyone.

### Media
- `GET /media/clips/<file>` serves `schedule/contracts/fixtures/clips/` (`video/mp4`, `image/jpeg`, …) with `Accept-Ranges: bytes` and `206` Range responses, so `<video>` can seek. Not under `/api`: proxy `/media` too in Vite.
- `GET /media/ca/<set_dir>/clips/<folder>/<file>` serves David's clipper output from the map's `data_dir` (default `crowd-analysis/data/`, override with `CROWD_ANALYSIS_DIR`), read only, same Range support. Only media extensions; empty, dot or hidden path segments, backslashes, drive letters and anything resolving outside the folder (symlinks included) → 404.

## Organizer dashboard (`/admin` in the web app)

Code in `server/src/admin.ts`. `/api/admin/*` needs no X-User-Id (demo). **Aggregates only**: no endpoint here returns a user id, name or per-user row.

### Wrapped tracking
- `POST /api/me/wrapped/event` (X-User-Id) `{ type: "opened" | "shared" }` → 201 `{ ok: true }`. Stored in SQLite (`wrapped_events`). The StoryPlayer sends `opened` once per open; `shared` is reserved for when sharing exists. Other types → 400.

### Stats
- `GET /api/admin/stats` →
  `{ users, groups, friendships, favorites_total, top_artists: [{ artist_id, name, count }], confirmations: [{ night, inferred_users, confirmed_users, rate }], personas: { <label>: count }, minors, wrapped: { opened, shared }, content: { draft, approved, published } }`
  - `friendships`: pairs (not directed rows). `favorites_total`: favorite rows (demo night slots).
  - `top_artists`: top 10 by distinct users who favorited one of the artist's demo-night slots.
  - `confirmations`, one per festival night: `inferred_users` = users with at least one set on their schedule that night; `confirmed_users` = users with at least one confirmed set (fixture answers on nights 1–2 count); `rate` = share of `inferred_users` who confirmed (0–1, 2 decimals; 0 when nobody is inferred).
  - `personas`: every label of `persona.ts` (`front_row_fan`, `partymaker`, `chill_mode`, `gasca_leader`, `explorer`, `headliner_hunter`) with how many users currently have it; users with no label are not counted.
  - `minors`: profiles with `is_minor: true`. `wrapped`: event counts. `content`: Creators items by status (as served, rights-blocked clips count as `draft`).

### Fan clashes
- `GET /api/admin/clashes?night=N` (default the demo night; unknown night → 400) → `{ night, fans_with_clash, pairs: [{ slot_a, slot_b, artist_a, artist_b, stage_a, stage_b, kind: "overlap" | "too_far", fans }] }`
  - Per user, the sets on their schedule that night (the night card's inferred sets: favorites on the demo night, fixture schedule on nights 1–2). Two sets of different artists clash when they overlap (`overlap`), or when the gap from the first one's end to the second one's start is shorter than the walk between their stages in the walk matrix (`too_far`). `slot_a` starts first. `fans` = users with that clash; `fans_with_clash` = users with at least one. Sorted by `fans`, highest first.

### Lineup of any night
- `GET /api/admin/lineup?night=N` (default the demo night; unknown night → 400 `Noaptea nu există`) → `{ night, date, source: "fixture" | "david", slots: [{ id, artist_id, artist, stage_id, stage_name, start, end, genre, genre_label }] }`
  - Same slots as the night card's `lineup`: fixture nights 1–2 from their lineup files, the demo night from David's live lineup. `source` is the night's `source` in `festival.json`. `genre` is the artist's lineup genre id, `genre_label` its name from `schedule/contracts/genre_map.json` (else the id). Sorted by start, then stage.

### Festival recap ("în cifre")
- `GET /api/admin/recap` → `{ festival_name, nights: [{ night, date, moments, peak }], total_moments, biggest_moment, top_moments, top_artists_by_crowd, peak_night, post_ro }`
  - Computed on the server from the same moments the Creators tab uses (fixture moments plus David's clips, which replace the fixture moments of their slot; rights-blocked clips count too: no video is shown here).
  - Moments without a crowd figure (`count: null`) are counted in `moments` and `total_moments` only: they are in no peak or ranking below.
  - `peak` = `{ ts, poi_id, stage_name, count }` of that night's biggest moment, or `null` with no counted moments.
  - `biggest_moment` and each of `top_moments` (top 5 by count) = `{ moment_id, night, ts, artist, stage_name, count, type }`; `biggest_moment` is `null` with no counted moments. Ties: earlier night, then earlier time.
  - `top_artists_by_crowd`: top 10 `{ artist_id, artist, peak_count, night }`, each artist's biggest moment.
  - `peak_night`: the night of `biggest_moment`, or `null`.
  - `post_ro`: short Romanian post from a deterministic template (`copy.ts` `generateRecapPost`, LLM hook, no LLM call): festival name from `festival.json`, only numbers from this payload, Romanian formatting (`11.000 de oameni`), the festival hashtag last. E.g. `Hackstage Fest 2026 în cifre: 3 nopți și 11 momente. Cel mai mare: 11.000 de oameni au sărit la Ozuna, în Noaptea 3. Cea mai plină noapte a fost Noaptea 3. #HackstageFest`

### Clip sources (David's clipper)
- `GET /api/admin/attendance` → the demo night's attendance, aggregated (Creators > În cifre, "Prezența serii"): `{ night, date, festival_name, day: { people_through_gates, peak_on_site: { ts, count }, bin_minutes }, stages: [{ stage_id, stage_name, capacity, peak, peak_ts, artist, fill }], sets: [{ slot_id, artist, stage_id, stage_name, start, end, peak, peak_ts, average }], places: [{ type, label, places, visits, busiest: { poi_id, name, visits } }], camera: { attendees, counting_since, sets: [{ artist, start, end, from, people, average }] } | null, post_ro }`. `day`, `stages`, `sets` (biggest audience first) and `places` (bar, food, toilet, experience; `visits` = arrivals summed over the day) come from David's forecast of the simulated day: a set's audience is the people at its stage while it plays. `camera` is every set at Nibiru Arena as Live ops' cameras counted it (`schedule/contracts/arena_audience.json`, written by `server/scripts/arena_audience.py` from Marius's camera model) with the size of his camera day: `people: null` for a set before the cameras start (`counting_since`), `from` = when measuring began for a set that started earlier. That day is a bigger one, so those numbers are not mixed into the rest or into `post_ro`. `post_ro` is a short Romanian post from a fixed template.
- `GET /api/admin/sources` → `[{ set_dir, night, poi_id, slot_id, artist, connected, clips, blocked, measured }]` (`measured` = clips of the set whose crowd number comes from the counts file; the rest have the set's official figure or none), one per entry of `schedule/contracts/crowd_analysis_map.json` `sets`: `connected` = its `clips.json` exists and is a list; `clips` = clips in it; `blocked` = clips with `status: "blocked_rights"`; `artist` = display name. Empty map → `[]`.

### Demo controls
- `GET /api/admin/demo` → `{ wrapped_released: boolean, test_clips: boolean }` (defaults `true`, `false`). Read by the app's Home screen too (the Wrapped card is hidden while `wrapped_released` is `false`) and by Creators. `test_clips`: clips without cleared rights (David's `clips_allowed: false`) may be approved and shown inside the attendee app, for the demo only.
- `POST /api/admin/demo` `{ wrapped_released?: boolean, test_clips?: boolean }` (at least one) → the settings. Stored in SQLite (`admin_settings`). SSE `demo_updated` → everyone; a `test_clips` change also sends `content_updated` `{ content_id: null, status: null, night: null, source: "demo" }`.
- `POST /api/admin/demo/reset` → `{ ok: true, cleared: { attendance, attendance_nights, content_overrides, wrapped_events } }` (rows deleted). Clears night-card answers, Creators overrides and Wrapped events; keeps users, friends, groups and favorites. Then SSE `wrapped_updated` `{ user_id, night: null }` → each user, and `content_updated` `{ content_id: null, status: null, night: null, source: "reset" }` → everyone.

### Teammates' pages (`/team/*`)
- Read only, gzipped, from four repo folders under the same relative layout: `/team/web/sim/`, `/team/web/map/`, `/team/data/map/`, `/team/forecast/sim/out/` (so `web/sim/index.html` finds `../map/map.css`, `../../data/map/nibiru_map.js`, `../../forecast/sim/out/sim_day.js`). A path ending in `/` serves `index.html`; the folder without the slash redirects to it. Only html, css, js, json, images, fonts and media; dot segments, hidden files, backslashes, drive letters and anything resolving outside the folder → 404. Vite proxies `/team` to the API server.
- Marius's Live ops server (port 8000) is not proxied through here: the web app proxies `/live` to it, and embeds his page at `http://<same host>:8000/ops/` (it uses absolute `/map/...` paths).

## Live ops (Marius, proxied)

Not our server: Marius's `ops-dashboard/server.py` on port 8000, reached by the web app as `/live/*` through the Vite proxy (so phones on the LAN use one origin). Client and types: `web/src/lib/live.ts`. Since Dec 12 evening his day is our night 3 (`15:00` to `04:00`) and every time is festival `HH:MM`; a server started before that still sends ISO times on a placeholder day, and we read only the `HH:MM` part either way (before 12:00 = after midnight). Active alerts now carry `queue_wait_min` and `redirect_queue_wait_min`, which the nudge uses (falling back to `/live/state`). His docs: http://127.0.0.1:8000/docs.

What the attendee app reads (`web/src/state/LiveClock.tsx`, `web/src/state/LiveFeed.tsx`):
- `GET /live/clock` every 2 s (10 s while offline) → `{ ts, minute, running, speed, day_start, day_end, step_minutes }`. `now = HH:MM of ts` drives "Urmează", where friends are now, what is on stage and crowd. One provider for the whole app; the organizer dashboard reads the same one and drives it with `POST /live/clock { time?, running?, speed? }`.
- `GET /live/state` every 5 s → `{ clock, ts, minute, pois: [{ poi_id, type, count, level, severity, queue?, queue_wait_min? }], alerts }`. Crowd level now: stages = `count ÷ our capacity` (< 0.4 calm, < 0.7 moderate, else busy); places with a queue (bars, food, toilets, gates) = `queue_wait_min` (under 2 min calm, under 6 moderate, else busy), because their live counts run well past the map capacity (toilets: capacity 30, 60 to 140 counted with no queue); `level ≥ 2` there always reads as busy. `queue_wait_min` is also shown as "Coadă acum" on the map and as queue minutes in the nudge.
- `GET /live/alerts?status=active` every 5 s → `[{ id, ts, poi_id, type, level, severity, status, redirect_poi_id, redirect_walk_min, … }]`. Attendees see only alerts with a `redirect_poi_id`, at a bar, food stand, toilet or gate, both places known to our world; most urgent (`level`) first, then newest. Worded in Romanian from our place names; his English `message` and `action` are never shown. A new alert (`id@ts`) opens the nudge sheet once per phone (remembered in `localStorage`).
- The two 5 s polls run only on attendee pages (not `/admin`, `/ops`), and only while the clock answers.

Offline (the clock request fails): there is no clock, so the app stands at the start of the night's first set (from David's lineup); and there are no crowd levels and no alerts.
