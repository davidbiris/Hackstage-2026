# Schedule server

Hono + `node:sqlite`, TypeScript run natively by Node 26. Contract: `../API.md`.

```
npm install
npm run dev        # node --watch src/index.ts, http://0.0.0.0:8787 (logs LAN URLs)
npm run typecheck  # tsc
npm test           # node --test: persona, Wrapped builder, plurals (in-memory DB, real fixtures)
npm run smoke      # integration smoke test against a running server (BASE=... to override)
                   # It creates "Smoke ..." users. Keep them out of the demo DB by using a throwaway server:
                   #   PORT=8788 DB_FILE=data/smoke.db npm start   (then)   BASE=http://localhost:8788 npm run smoke
```

Env: `PORT` (8787), `DB_FILE` (`server/data/app.db`), `DATA_DIR` (`schedule/data`, seed `users.json`), `ROOT_DIR` (repo root), `FESTIVAL_FILE` (`schedule/contracts/festival.json`), `FIXTURES_DIR` (`schedule/contracts/fixtures`, Wrapped fixtures and clips).

## Reset the DB
Stop the server, delete `server/data/app.db*` (db, `-wal`, `-shm`), start again: it reseeds (`src/seed.ts`, the only place with demo seeding; replace it freely). Bumping `SEED_VERSION` in `src/seed.ts` wipes every row and reseeds on the next start, without deleting files.

## Different DataSource
Implement `DataSource` from `src/data/source.ts` (`getWorld`, `getFestival`, `getMap`, `getCrowd`, `getSeedUsers`, `onChange`, `close`) and construct it in `src/index.ts` instead of `FestivalDataSource`. Call the `onChange` listeners when the data changes; the server then emits `lineup_changed` to all clients. The default source reads the files named in `schedule/contracts/festival.json`, watches their directories and reloads on change.
