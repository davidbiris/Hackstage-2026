// Tiny hook-based cache: keyed queries, stale-while-revalidate, refetch on invalidate.
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { errMsg } from './client'

interface Entry { data?: unknown; ready: boolean; error?: string; fn: () => Promise<unknown>; mounts: number; token: number }
const cache = new Map<string, Entry>()
const subs = new Set<() => void>()
let version = 0
const emit = () => { version++; subs.forEach((f) => f()) }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }

function run(key: string) {
  const e = cache.get(key)
  if (!e) return
  const token = ++e.token
  e.fn().then(
    (d) => { if (cache.get(key) === e && e.token === token) { e.data = d; e.ready = true; e.error = undefined; emit() } },
    (err) => { if (cache.get(key) === e && e.token === token) { e.error = errMsg(err); emit() } },
  )
}

/** Refetch mounted queries whose key starts with prefix; drop the unmounted ones. */
export function invalidate(prefix: string) {
  for (const [k, e] of [...cache]) {
    if (!k.startsWith(prefix)) continue
    if (e.mounts > 0) run(k)
    else cache.delete(k)
  }
}
export function getQueryData<T>(key: string): T | undefined { return cache.get(key)?.data as T | undefined }
export function setQueryData<T>(key: string, data: T) {
  const e = cache.get(key)
  if (!e) return
  e.data = data; e.ready = true; e.error = undefined
  emit()
}

export interface Query<T> { data: T | undefined; loading: boolean; error: string | undefined; refetch: () => void }

export function useQuery<T>(key: string | null, fn: () => Promise<T>): Query<T> {
  useSyncExternalStore(subscribe, () => version)
  const e = key ? cache.get(key) : undefined
  if (e) e.fn = fn
  useEffect(() => {
    if (!key) return
    let en = cache.get(key)
    if (!en) { en = { ready: false, fn, mounts: 0, token: 0 }; cache.set(key, en); run(key) }
    else if (en.mounts === 0 || (!en.ready && en.error)) run(key)
    en.mounts++
    return () => { const x = cache.get(key); if (x) x.mounts-- }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const refetch = useCallback(() => { if (key) run(key) }, [key])
  return { data: e?.data as T | undefined, loading: !!key && !e?.ready && !e?.error, error: e?.ready ? undefined : e?.error, refetch }
}
