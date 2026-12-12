# Schedule server

Hono + `node:sqlite`, TypeScript run natively by Node 26. Contract: `../API.md`.

```
npm install
npm run dev        # node --watch src/index.ts, http://0.0.0.0:8787 (logs LAN URLs)
npm run typecheck  # tsc
npm run smoke      # integration smoke test against a running server (BASE=... to override)
                   # It creates "Smoke ..." users. Keep them out of the demo DB by using a throwaway server:
                   #   PORT=8788 DB_FILE=data/smoke.db npm start   (then)   BASE=http://localhost:8788 npm run smoke
```

Env: `PORT` (8787), `DB_FILE` (`server/data/app.db`), `DATA_DIR` (`schedule/data`).

## Reset the DB
Stop the server, delete `server/data/app.db*` (db, `-wal`, `-shm`), start again: it reseeds (`src/seed.ts`, the only place with demo seeding; replace it freely).

## Different DataSource
Implement `DataSource` from `src/data/source.ts` (`getWorld`, `getSeedUsers`, `onChange`, `close`) and construct it in `src/index.ts` instead of `JsonFileDataSource`. Call the `onChange` listeners when the lineup changes; the server then emits `lineup_changed` to all clients. The default source watches `schedule/data/*.json` and reloads on change.
