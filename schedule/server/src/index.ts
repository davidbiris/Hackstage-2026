import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { JsonFileDataSource } from './data/json.ts'
import type { DataSource } from './data/source.ts'
import { openDb } from './db.ts'
import { Hub } from './events.ts'
import { seedIfEmpty } from './seed.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT ?? 8787)
const dbFile = process.env.DB_FILE ?? path.resolve(here, '../data/app.db')
const dataDir = process.env.DATA_DIR ?? path.resolve(here, '../../data')

// To plug in another source, construct it here instead.
const ds: DataSource = new JsonFileDataSource(dataDir)
const db = openDb(dbFile)
seedIfEmpty(db, ds)

const hub = new Hub()
ds.onChange((w) => hub.broadcast('lineup_changed', { lineup_version: w.lineup_version }))

serve({ fetch: createApp(db, ds, hub).fetch, port: PORT, hostname: '0.0.0.0' }, () => {
  console.log(`API  http://localhost:${PORT}`)
  for (const list of Object.values(os.networkInterfaces()))
    for (const i of list ?? [])
      if (i.family === 'IPv4' && !i.internal) console.log(`LAN  API http://${i.address}:${PORT}   web http://${i.address}:5173`)
})
