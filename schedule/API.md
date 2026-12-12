# Perfect Schedule API (v0)

Contract between `schedule/server` (Hono, Node 26, node:sqlite) and `schedule/web`. Change it only after saying so out loud.

## Runtime

- Server: port **8787**, binds `0.0.0.0` so phones on the same Wi-Fi reach it. Run with `npm run dev` in `schedule/server` (Node 26 runs `.ts` directly, `--watch`).
- Web: Vite `server.host: true`, port 5173, proxies `/api` to `http://localhost:8787`. Phones open `http://<laptop-LAN-IP>:5173`.
- Storage: SQLite file `schedule/server/data/app.db` (gitignored). Deleting it resets everything; the server reseeds on start.
- Identity: no auth (demo). Each device picks or creates a profile on first open and keeps its id in `localStorage`. Every `/api/me/*` call sends header **`X-User-Id`**. Unknown or missing id → `401 {error}`.
- Errors: `4xx/5xx` with `{ "error": "message in Romanian" }`.

## Pluggable data source (the team's festival data)

Lineup, artists, POIs, walk times and the crowd forecast are NOT owned by us. The server reads them through one `DataSource` interface (`server/src/data/source.ts`). The default implementation (`server/src/data/festival.ts`) reads `contracts/festival.json`, whose paths (relative to the repo root) point at the team's files:

| festival.json key | Shape read | Served as |
| --- | --- | --- |
| `sources.map` | `pois[]` (+ `areas`, `graph`), metres | `poi[]`: id, type, name, x, y, capacity (missing capacity → 0); map geometry for `/api/map` |
| `sources.walk_times` | `{ ids, minutes[i][j] }` | walk matrix (minutes rounded to 0.1) |
| `sources.artists` | artists with `ro_listeners` / Spotify listeners | `artist[]`: id, name, genre, popularity (Romanian listeners, else 0.6% of monthly listeners, log-scaled to 1–100; unknown → 10) |
| `nights[demo_night].lineup` | `{ slots }` | `slot[]`: id, artist_id, stage_id, start, end, lineup_version |
| `sources.crowd_forecast` | `{ crowd_points }` | `crowd_point[]` for `/api/crowd` |

Seed users stay ours: `schedule/data/users.json` (`user[]`: id, name, avatar_seed; e.g. one per Pukkelpop device later).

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
- `GET /api/crowd?ts=HH:MM&poi=id1,id2` → `{ ts, points: crowd_point[] }` from the crowd forecast. `ts` snaps down to the 5-minute bin (`21:02` → `21:00`); `poi` limits to those POIs; at least one of the two is required (else 400). The client computes the level as `count / poi.capacity` (< 0.4 calm, < 0.7 moderate, else busy).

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
- The client treats events as "refetch this", never as the source of truth.
