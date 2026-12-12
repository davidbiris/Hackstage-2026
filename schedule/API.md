# Perfect Schedule API (v0)

Contract between `schedule/server` (Hono, Node 26, node:sqlite) and `schedule/web`. Change it only after saying so out loud.

## Runtime

- Server: port **8787**, binds `0.0.0.0` so phones on the same Wi-Fi reach it. Run with `npm run dev` in `schedule/server` (Node 26 runs `.ts` directly, `--watch`).
- Web: Vite `server.host: true`, port 5173, proxies `/api` to `http://localhost:8787`. Phones open `http://<laptop-LAN-IP>:5173`.
- Storage: SQLite file `schedule/server/data/app.db` (gitignored). Deleting it resets everything; the server reseeds on start.
- Identity: no auth (demo). Each device picks or creates a profile on first open and keeps its id in `localStorage`. Every `/api/me/*` call sends header **`X-User-Id`**. Unknown or missing id → `401 {error}`.
- Errors: `4xx/5xx` with `{ "error": "message in Romanian" }`.

## Pluggable data source (the colleague's data goes here)

Lineup, artists, POIs, walk times and seed profiles are NOT owned by us. The server reads them through one `DataSource` interface (`server/src/data/source.ts`). The default implementation reads JSON files from `schedule/data/`:

| File | Shape (shared contract) |
| --- | --- |
| `pois.json` | `poi[]`: id, type, name, x, y, capacity |
| `walk_times.json` | `walk_time[]`: from_poi, to_poi, minutes, meters |
| `artists.json` | `artist[]`: id, name, genre, popularity |
| `slots.json` | `{ lineup_version, slots: slot[] }`: id, artist_id, stage_id, start, end, lineup_version |
| `users.json` | seed `user[]`: id, name, avatar_seed (optional; e.g. one per Pukkelpop device later) |

The server watches `schedule/data/`. When a file changes it reloads and emits `lineup_changed`. Swapping in the real dataset = replacing these files or writing another `DataSource`; no endpoint changes.

## Types

```ts
type User = { id: string; name: string; avatar_seed: string }
type FriendRequest = { id: string; from_user_id: string; to_user_id: string; status: 'pending'|'accepted'|'declined'; created_at: string }
type Group = { id: string; name: string; owner_id: string; member_ids: string[]; created_at: string } // member_ids includes owner
```

## Endpoints

### World (read-only, from DataSource)
- `GET /api/world` → `{ lineup_version, pois, walk_times, artists, slots }`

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
