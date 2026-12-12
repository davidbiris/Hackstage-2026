import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { FestivalDataSource } from './data/festival.ts'
import type { DataSource } from './data/source.ts'
import { openDb } from './db.ts'
import { Hub } from './events.ts'
import { seed, syncSimUsers } from './seed.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT ?? 8787)
const dbFile = process.env.DB_FILE ?? path.resolve(here, '../data/app.db')
const rootDir = process.env.ROOT_DIR ?? path.resolve(here, '../../..')
const festivalFile = process.env.FESTIVAL_FILE ?? path.resolve(rootDir, 'schedule/contracts/festival.json')
// Only the teammates' data by default: users from David's simulated profiles (festival.json `users`), no
// fixtures. USERS_FILE and FIXTURES_DIR (schedule/contracts/fixtures) bring the test data back.
const usersFile = process.env.USERS_FILE ?? null
const fixturesDir = process.env.FIXTURES_DIR ?? null

// To plug in another source, construct it here instead.
const ds: DataSource = new FestivalDataSource(rootDir, festivalFile, usersFile)
const db = openDb(dbFile)
seed(db, ds, fixturesDir)
syncSimUsers(db, ds)

const hub = new Hub()
ds.onChange((w) => {
  // David's profiles are rebuilt with the lineup: the simulated attendees follow.
  const changed = syncSimUsers(db, ds)
  if (changed && (changed.added || changed.removed || changed.updated)) hub.broadcast('wrapped_updated', { user_id: null, night: w.night })
  hub.broadcast('lineup_changed', { lineup_version: w.lineup_version })
})

serve({ fetch: createApp(db, ds, hub, { rootDir, fixturesDir }).fetch, port: PORT, hostname: '0.0.0.0' }, () => {
  console.log(`API  http://localhost:${PORT}`)
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list ?? [])
      if (i.family === 'IPv4' && !i.internal) console.log(`LAN  API http://${i.address}:${PORT}   web http://${i.address}:5173`)
})
