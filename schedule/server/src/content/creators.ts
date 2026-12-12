// ─── STAND-IN for Marius's creators endpoints (/creators/content in the content plan) ───────────
// Content items come from schedule/contracts/fixtures/content.json (never written). Organizer edits
// (captions, status) are stored as overrides in SQLite (table content_overrides). When Marius's
// live/creators service exists, replace contentItems()/patchContent() with calls to it.
// ─────────────────────────────────────────────────────────────────────────────────────────────
import type { DatabaseSync } from 'node:sqlite'
import { fillFestival } from './copy.ts'
import type { Captions, ContentData, ContentItem, ContentStatus, Moment } from './data.ts'

export const CONTENT_STATUSES: ContentStatus[] = ['draft', 'approved', 'published']
export const CAPTION_KEYS: (keyof Captions)[] = ['tiktok_ro', 'instagram_ro', 'instagram_en', 'story_ro']
export const isLive = (s: ContentStatus) => s === 'approved' || s === 'published'

type Override = { content_id: string; captions: string | null; status: string | null }

/** Every content item with organizer overrides applied and {festival_*} placeholders filled. */
export function contentItems(db: DatabaseSync, cd: ContentData): ContentItem[] {
  const ov = new Map((db.prepare('SELECT content_id, captions, status FROM content_overrides').all() as Override[]).map((o) => [o.content_id, o]))
  const f = cd.festival()
  return cd.contentBase().map((c) => {
    const o = ov.get(c.id)
    const caps = { ...c.captions, ...(o?.captions ? (JSON.parse(o.captions) as Partial<Captions>) : {}) }
    const captions = Object.fromEntries(CAPTION_KEYS.map((k) => [k, fillFestival(caps[k] ?? '', f)])) as Captions
    return { ...c, captions, status: (o?.status as ContentStatus | null) ?? c.status }
  })
}

/** Content item with its moments resolved. */
export function withMoments(cd: ContentData, c: ContentItem): ContentItem & { moments: Moment[] } {
  const byId = new Map(cd.moments().map((m) => [m.id, m]))
  return { ...c, moments: c.moment_ids.map((id) => byId.get(id)).filter((m): m is Moment => !!m) }
}

export class PatchError extends Error {
  status: number
  constructor(status: number, msg: string) { super(msg); this.status = status }
}

/** PATCH body { captions?, status? }. Captions are merged per channel. */
export function patchContent(db: DatabaseSync, cd: ContentData, id: string, b: Record<string, unknown>): ContentItem {
  const cur = contentItems(db, cd).find((c) => c.id === id)
  if (!cur) throw new PatchError(404, 'Conținutul nu există')
  let status: ContentStatus | null = null
  if (b.status !== undefined) {
    if (typeof b.status !== 'string' || !CONTENT_STATUSES.includes(b.status as ContentStatus)) throw new PatchError(400, 'status trebuie să fie draft, approved sau published')
    status = b.status as ContentStatus
  }
  let captions: Partial<Captions> | null = null
  if (b.captions !== undefined) {
    if (!b.captions || typeof b.captions !== 'object' || Array.isArray(b.captions)) throw new PatchError(400, 'captions trebuie să fie un obiect')
    captions = {}
    for (const [k, v] of Object.entries(b.captions as Record<string, unknown>)) {
      if (!CAPTION_KEYS.includes(k as keyof Captions)) throw new PatchError(400, `Canal necunoscut: ${k}`)
      if (typeof v !== 'string' || v.length > 1000) throw new PatchError(400, `Textul pentru ${k} trebuie să fie un șir de cel mult 1000 de caractere`)
      captions[k as keyof Captions] = v
    }
  }
  if (status === null && captions === null) throw new PatchError(400, 'Trimite captions sau status')
  const prev = db.prepare('SELECT content_id, captions, status FROM content_overrides WHERE content_id = ?').get(id) as Override | undefined
  const mergedCaps = captions ? { ...(prev?.captions ? (JSON.parse(prev.captions) as Partial<Captions>) : {}), ...captions } : null
  db.prepare(`INSERT INTO content_overrides (content_id, captions, status, updated_at) VALUES (?,?,?,?)
    ON CONFLICT (content_id) DO UPDATE SET captions = COALESCE(excluded.captions, content_overrides.captions),
    status = COALESCE(excluded.status, content_overrides.status), updated_at = excluded.updated_at`)
    .run(id, mergedCaps ? JSON.stringify(mergedCaps) : null, status, new Date().toISOString())
  return contentItems(db, cd).find((c) => c.id === id)!
}

/** The approved/published `clip` video of a moment, or null (the Wrapped and unlocks show video only then). */
export function approvedClipVideo(items: ContentItem[], momentId: string): string | null {
  const c = items.find((x) => x.kind === 'clip' && x.moment_ids.includes(momentId) && isLive(x.status) && x.video_path)
  return c?.video_path ?? null
}
