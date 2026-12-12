export type Stream = { send(type: string, data: unknown): void }

/** In-memory fan-out: userId -> open SSE streams. */
export class Hub {
  private map = new Map<string, Set<Stream>>()

  add(userId: string, s: Stream) {
    let set = this.map.get(userId)
    if (!set) this.map.set(userId, (set = new Set()))
    set.add(s)
  }
  remove(userId: string, s: Stream) {
    const set = this.map.get(userId)
    if (!set) return
    set.delete(s)
    if (set.size === 0) this.map.delete(userId)
  }
  emit(userIds: Iterable<string>, type: string, data: unknown) {
    for (const id of new Set(userIds)) {
      for (const s of this.map.get(id) ?? []) {
        try { s.send(type, data) } catch { /* dead stream, removed on abort */ }
      }
    }
  }
  broadcast(type: string, data: unknown) {
    this.emit(this.map.keys(), type, data)
  }
}
