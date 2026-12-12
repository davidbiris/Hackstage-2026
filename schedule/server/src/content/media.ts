// Static media with HTTP Range support (browsers need 206 responses to seek in a <video>).
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import type { Context } from 'hono'

const TYPES: Record<string, string> = {
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
}

const body = (file: string, start: number, end: number) =>
  Readable.toWeb(fs.createReadStream(file, { start, end })) as unknown as ReadableStream

/** Teammates' static pages (/team/*): text assets plus the media types above. */
const PAGE_TYPES: Record<string, string> = {
  ...TYPES,
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
}

type SendOpts = { types?: Record<string, string>; cache?: string; ranges?: boolean }

/** File response with Range support. `file` must already be checked by the caller. */
function sendFile(c: Context, file: string, st: fs.Stats, opts: SendOpts = {}) {
  const size = st.size
  const ranges = opts.ranges ?? true
  const headers: Record<string, string> = {
    'Content-Type': (opts.types ?? TYPES)[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    ...(ranges ? { 'Accept-Ranges': 'bytes' } : {}),
    'Cache-Control': opts.cache ?? 'public, max-age=300',
    'Last-Modified': st.mtime.toUTCString(),
  }
  const range = ranges ? c.req.header('Range') : undefined
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
    let start = NaN, end = NaN
    if (m && (m[1] !== '' || m[2] !== '')) {
      if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1 }
      else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1) }
    }
    if (!(start <= end) || start >= size) {
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
    }
    return new Response(c.req.method === 'HEAD' ? null : body(file, start, end), {
      status: 206,
      headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
    })
  }
  if (size === 0) return new Response(null, { status: 200, headers: { ...headers, 'Content-Length': '0' } })
  return new Response(c.req.method === 'HEAD' ? null : body(file, 0, size - 1), { status: 200, headers: { ...headers, 'Content-Length': String(size) } })
}

/** Serves files from `dir` (flat, no subfolders) for routes like `/media/clips/*`. */
export function serveDir(dir: string, prefix: string) {
  return (c: Context) => {
    const notFound = () => c.json({ error: 'Fișierul nu există' }, 404)
    let name: string
    try { name = decodeURIComponent(c.req.path.slice(prefix.length)) } catch { return notFound() }
    if (!name || name.includes('/') || name.includes('\\') || name.includes('..') || name.startsWith('.')) return notFound()
    const file = path.join(dir, name)
    let st: fs.Stats
    try { st = fs.statSync(file) } catch { return notFound() }
    if (!st.isFile()) return notFound()
    return sendFile(c, file, st)
  }
}

/**
 * Serves media files (video, audio, images only) from anywhere under `dir`, for routes like `/media/ca/*`.
 * Read only. Rejects empty, dot and hidden segments, backslashes, drive letters, and anything that
 * resolves (symlinks included) outside `dir`.
 */
export function serveTree(dir: string, prefix: string) {
  return treeHandler(dir, prefix, {})
}

/**
 * Serves a teammate's static page folder read only, for routes like `/team/web/sim/*` (html, css, js,
 * json, images, fonts). A path ending in `/` serves its index.html. Same traversal rules as serveTree.
 * No Range support (the responses may be gzipped); revalidated on every load so edits show up.
 */
export function servePages(dir: string, prefix: string) {
  return treeHandler(dir, prefix, { types: PAGE_TYPES, cache: 'no-cache', ranges: false, index: true })
}

function treeHandler(dir: string, prefix: string, opts: SendOpts & { index?: boolean }) {
  const types = opts.types ?? TYPES
  return (c: Context) => {
    const notFound = () => c.json({ error: 'Fișierul nu există' }, 404)
    let rel: string
    try { rel = decodeURIComponent(c.req.path.slice(prefix.length)) } catch { return notFound() }
    if (opts.index && (rel === '' || rel.endsWith('/'))) rel += 'index.html'
    const parts = rel.split('/')
    if (!rel || rel.includes('\\') || rel.includes('\0') || rel.includes(':')
      || parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.'))) return notFound()
    if (!types[path.extname(rel).toLowerCase()]) return notFound()
    let root: string, file: string, st: fs.Stats
    try {
      root = fs.realpathSync(dir)
      file = fs.realpathSync(path.join(root, ...parts))
      st = fs.statSync(file)
    } catch { return notFound() }
    const inside = path.relative(root, file)
    if (!inside || inside.startsWith('..') || path.isAbsolute(inside) || !st.isFile()) return notFound()
    return sendFile(c, file, st, opts)
  }
}
