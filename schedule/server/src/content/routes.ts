// Content-layer routes: persona, Wrapped, night card, highlights, creators stand-in and clip media.
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Context, Hono } from 'hono'
import { getDemo, WRAPPED_LOCKED_MSG } from '../admin.ts'
import type { Hub } from '../events.ts'
import { ConfirmError, confirmAttendance, parseConfirmBody, setSetAttendance } from './attendance.ts'
import { buildFestivalWrapped, buildHighlights, buildTonight, personaFor, unlockedMoments } from './build.ts'
import { contentItems, creatorsItem, PatchError, patchContent } from './creators.ts'
import type { ContentData } from './data.ts'
import { serveDir, serveTree } from './media.ts'

/** How often David's mapped clips.json files are checked for changes (stat only). */
const CA_POLL_MS = 2000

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
    if (!getDemo(db).wrapped_released) fail(403, WRAPPED_LOCKED_MSG)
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

  // One set answered on its own, from Lineup-ul meu. Returns the night card as GET /api/me/tonight does.
  app.put('/api/me/attendance/:night/:slotId', async (c) => {
    const me = caller(c)
    const b = await body(c)
    const night = Number(c.req.param('night'))
    if (typeof b.confirmed !== 'boolean') fail(400, 'confirmed trebuie să fie true sau false')
    if (b.stayed !== undefined && b.stayed !== null && b.stayed !== 'full' && b.stayed !== 'part') fail(400, 'stayed trebuie să fie "full", "part" sau null')
    try { setSetAttendance(db, cd, me.id, night, c.req.param('slotId'), b.confirmed as boolean, (b.stayed as 'full' | 'part' | null | undefined) ?? null) } catch (e) {
      if (e instanceof ConfirmError) fail(400, e.message)
      throw e
    }
    hub.emit([me.id], 'wrapped_updated', { user_id: me.id, night })
    return c.json(buildTonight(db, cd, me.id, night))
  })

  app.get('/api/highlights', (c) => c.json(buildHighlights(db, cd, caller(c).id)))

  // STAND-IN for Marius's /creators/content endpoints (see content/creators.ts).
  app.get('/api/creators/content', (c) => {
    const night = nightParam(c, null)
    const items = contentItems(db, cd).filter((x) => night === null || x.night === night).map((x) => creatorsItem(cd, x))
    return c.json({ items })
  })
  app.patch('/api/creators/content/:id', async (c) => {
    const b = await body(c)
    try {
      const item = patchContent(db, cd, c.req.param('id'), b)
      hub.broadcast('content_updated', { content_id: item.id, status: item.status, night: item.night })
      return c.json(creatorsItem(cd, item))
    } catch (e) {
      if (e instanceof PatchError) fail(e.status, e.message)
      throw e
    }
  })

  // Placeholder clips and thumbnails (content JSON paths are "media/clips/<file>").
  if (cd.fixturesDir) app.get('/media/clips/*', serveDir(path.join(cd.fixturesDir, 'clips'), '/media/clips/'))
  // David's rendered clips (content paths "media/ca/<set_dir>/clips/<folder>/clip.mp4"), read only.
  app.get('/media/ca/*', (c) => serveTree(cd.caDataDir(), '/media/ca/')(c))

  // Re-read David's clips when the map or a clips.json changes, and tell every client (same event as a PATCH).
  let caSig = cd.caSignature()
  const timer = setInterval(() => {
    let sig: string
    try { sig = cd.caSignature() } catch { return }
    if (sig === caSig) return
    caSig = sig
    const ca = cd.crowdAnalysis()
    const nights = [...new Set(ca.moments.map((m) => m.night))]
    hub.broadcast('content_updated', { content_id: null, status: null, night: nights.length === 1 ? nights[0] : null, source: 'crowd_analysis' })
  }, CA_POLL_MS)
  timer.unref()
}
