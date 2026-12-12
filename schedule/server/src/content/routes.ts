// Content-layer routes: persona, Wrapped, night card, highlights, creators stand-in and clip media.
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Context, Hono } from 'hono'
import type { Hub } from '../events.ts'
import { ConfirmError, confirmAttendance, parseConfirmBody } from './attendance.ts'
import { buildFestivalWrapped, buildHighlights, buildTonight, personaFor, unlockedMoments } from './build.ts'
import { contentItems, PatchError, patchContent, withMoments } from './creators.ts'
import type { ContentData } from './data.ts'
import { serveDir } from './media.ts'

type Deps = {
  db: DatabaseSync
  cd: ContentData
  hub: Hub
  caller: (c: Context) => { id: string; name: string }
  body: (c: Context) => Promise<Record<string, unknown>>
  fail: (status: number, msg: string) => never
}

export function registerContentRoutes(app: Hono, { db, cd, hub, caller, body, fail }: Deps) {
  const nightParam = (c: Context, fallback: number | null) => {
    const raw = c.req.query('night')
    if (raw === undefined || raw === '') return fallback
    const n = Number(raw)
    if (!cd.nights().includes(n)) fail(400, 'Noaptea nu există')
    return n
  }

  app.get('/api/me/persona', (c) => c.json(personaFor(db, cd, caller(c).id)))

  app.get('/api/me/wrapped', (c) => {
    const me = caller(c)
    if (c.req.query('night')) fail(400, 'Wrapped-ul zilnic nu este încă disponibil; cere-l fără night')
    return c.json(buildFestivalWrapped(db, cd, me))
  })

  app.get('/api/me/tonight', (c) => {
    const me = caller(c)
    return c.json(buildTonight(db, cd, me.id, nightParam(c, cd.demoNight())!))
  })

  app.post('/api/me/attendance/confirm', async (c) => {
    const me = caller(c)
    const b = await body(c)
    let parsed
    try { parsed = parseConfirmBody(cd, b) } catch (e) {
      if (e instanceof ConfirmError) fail(400, e.message)
      throw e
    }
    const rows = confirmAttendance(db, cd, me.id, parsed!)
    hub.emit([me.id], 'wrapped_updated', { user_id: me.id, night: parsed!.night })
    return c.json({ ok: true, unlocked: unlockedMoments(db, cd, rows) })
  })

  app.get('/api/highlights', (c) => c.json(buildHighlights(db, cd, caller(c).id)))

  // STAND-IN for Marius's /creators/content endpoints (see content/creators.ts).
  app.get('/api/creators/content', (c) => {
    const night = nightParam(c, null)
    const items = contentItems(db, cd).filter((x) => night === null || x.night === night).map((x) => withMoments(cd, x))
    return c.json({ items })
  })
  app.patch('/api/creators/content/:id', async (c) => {
    const b = await body(c)
    try {
      const item = patchContent(db, cd, c.req.param('id'), b)
      hub.broadcast('content_updated', { content_id: item.id, status: item.status, night: item.night })
      return c.json(withMoments(cd, item))
    } catch (e) {
      if (e instanceof PatchError) fail(e.status, e.message)
      throw e
    }
  })

  // Placeholder clips and thumbnails (content JSON paths are "media/clips/<file>").
  app.get('/media/clips/*', serveDir(path.join(cd.fixturesDir, 'clips'), '/media/clips/'))
}
