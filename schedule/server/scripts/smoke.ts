// Run against a live server: node scripts/smoke.ts  (BASE=http://localhost:8787 to override)
const BASE = process.env.BASE ?? 'http://localhost:8787'
let failed = 0
const ok = (cond: unknown, msg: string) => {
  if (cond) console.log('  ok  ', msg)
  else { failed++; console.error('  FAIL', msg) }
}
async function call(method: string, p: string, uid?: string, body?: unknown) {
  const r = await fetch(BASE + p, {
    method,
    headers: { ...(uid ? { 'X-User-Id': uid } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: r.status, json: (await r.json().catch(() => null)) as any }
}

const tag = Date.now().toString(36)
const A = (await call('POST', '/api/users', undefined, { name: `Smoke Ă ${tag}` })).json
const B = (await call('POST', '/api/users', undefined, { name: `Smoke B ${tag}` })).json
const C = (await call('POST', '/api/users', undefined, { name: `Smoke C ${tag}` })).json
ok(A?.id && B?.id && C?.id, 'created 3 users')
ok((await call('GET', `/api/users?q=smoke a ${tag}`)).json.length === 1, 'diacritics-insensitive search')
ok((await call('GET', '/api/me/friends')).status === 401, '401 without header')

// SSE listener for B
const ac = new AbortController()
const events: string[] = []
const sse = await fetch(`${BASE}/api/events?user=${B.id}`, { signal: ac.signal })
ok(sse.status === 200, 'SSE connected')
;(async () => {
  const dec = new TextDecoder()
  try { for await (const chunk of sse.body as any) events.push(dec.decode(chunk)) } catch { /* aborted */ }
})()
await new Promise((r) => setTimeout(r, 200))

const fr = await call('POST', '/api/me/friend-requests', A.id, { to_user_id: B.id })
ok(fr.status === 201 && fr.json.status === 'pending', 'friend request created')
ok((await call('POST', '/api/me/friend-requests', A.id, { to_user_id: B.id })).status === 409, 'duplicate request 409')
await new Promise((r) => setTimeout(r, 300))
ok(events.join('').includes('event: friend_request'), 'SSE friend_request event received by recipient')
ok((await call('GET', '/api/me/friends', B.id)).json.incoming.length === 1, 'incoming listed')
ok((await call('POST', `/api/me/friend-requests/${fr.json.id}/accept`, A.id)).status === 403, 'sender cannot accept')
ok((await call('POST', `/api/me/friend-requests/${fr.json.id}/accept`, B.id)).json.ok, 'accepted')
ok((await call('GET', '/api/me/friends', A.id)).json.friends.some((u: any) => u.id === B.id), 'friends listed')
ok((await call('POST', '/api/me/friend-requests', B.id, { to_user_id: A.id })).status === 409, 'already friends 409')

// crossed requests auto-accept
await call('POST', '/api/me/friend-requests', A.id, { to_user_id: C.id })
const cross = await call('POST', '/api/me/friend-requests', C.id, { to_user_id: A.id })
ok(cross.status === 200 && cross.json.status === 'accepted', 'crossed request auto-accepted')

// groups
ok((await call('POST', '/api/me/groups', B.id, { name: 'x', member_ids: [C.id] })).status === 403, 'non-friend member 403')
const g = (await call('POST', '/api/me/groups', A.id, { name: 'Smoke group', member_ids: [B.id] })).json
ok(g.owner_id === A.id && g.member_ids.length === 2, 'group created')
ok((await call('POST', `/api/me/groups/${g.id}/members`, B.id, { user_id: C.id })).status === 403, 'member cannot add non-own-friend')
ok((await call('POST', `/api/me/groups/${g.id}/members`, A.id, { user_id: C.id })).json.member_ids.length === 3, 'member added')
ok((await call('DELETE', `/api/me/groups/${g.id}/members/${C.id}`, B.id)).status === 403, 'member cannot remove others')
ok((await call('DELETE', `/api/me/groups/${g.id}/members/${C.id}`, A.id)).json.member_ids.length === 2, 'owner removed member')
ok((await call('PATCH', `/api/me/groups/${g.id}`, B.id, { name: 'Renamed' })).json.name === 'Renamed', 'member renamed')
ok((await call('DELETE', `/api/me/groups/${g.id}`, B.id)).status === 403, 'non-owner cannot delete')
const left = await call('DELETE', `/api/me/groups/${g.id}/members/${A.id}`, A.id)
ok(left.json.owner_id === B.id, 'owner leaves -> ownership passes')
ok((await call('GET', '/api/me/groups', A.id)).json.length === 0, 'left group gone from list')
ok((await call('DELETE', `/api/me/groups/${g.id}`, B.id)).json.ok, 'owner deleted group')
ok((await call('GET', `/api/me/groups/${g.id}/lineup`, B.id)).status === 404, 'deleted group 404')

// world, festival, map, crowd
const world = (await call('GET', '/api/world')).json
ok(world.pois.length > 0 && world.slots.length > 0 && world.artists.length > 0, 'world has pois, slots, artists')
ok(world.walk.ids.length === world.walk.minutes.length && world.walk.minutes[0].length === world.walk.ids.length, 'walk matrix is square')
ok(world.slots.every((s: any) => /^\d\d:\d\d$/.test(s.start) && /^\d\d:\d\d$/.test(s.end)), 'slot times are HH:MM')
const fest = (await call('GET', '/api/festival')).json
ok(fest.name && fest.nights.some((n: any) => n.night === fest.demo_night && n.available), 'festival config with demo night')
ok(fest.stages.length > 0 && fest.stages.every((s: any) => s.name && s.name !== s.id), 'stage names resolved from the map')
const map = (await call('GET', '/api/map')).json
ok(map.roads.length > 0 && map.width_m > 0, 'map geometry')
const crowd = (await call('GET', '/api/crowd?ts=21:02')).json
ok(crowd.ts === '21:00' && Array.isArray(crowd.points), 'crowd snaps ts to 5-minute bin')
ok((await call('GET', '/api/crowd?ts=25:00')).status === 400, 'bad crowd ts 400')

// favorites
const [s1, s2] = world.slots.slice(0, 2).map((s: any) => s.id)
ok((await call('PUT', '/api/me/favorites/nope', A.id)).status === 404, 'unknown slot 404')
await call('PUT', `/api/me/favorites/${s1}`, A.id)
ok((await call('PUT', `/api/me/favorites/${s2}`, A.id)).json.slot_ids.length === 2, 'favorites added')
ok((await call('GET', `/api/users/${A.id}/favorites`, B.id)).json.slot_ids.length === 2, 'friend reads favorites')
const D = (await call('POST', '/api/users', undefined, { name: `Smoke D ${tag}` })).json
ok((await call('GET', `/api/users/${A.id}/favorites`, D.id)).status === 403, 'stranger 403')
const agg = (await call('GET', '/api/favorites/aggregate')).json
ok(Array.isArray(agg) && agg.every((x: any) => x.artist_id && x.count > 0), 'aggregate')
const pairs = (await call('GET', '/api/favorites/pairs')).json
ok(pairs.some((x: any) => x.artist_a < x.artist_b && x.count >= 1), 'pairs')
ok((await call('DELETE', `/api/me/favorites/${s2}`, A.id)).json.slot_ids.length === 1, 'favorite removed')

// unfriend
ok((await call('DELETE', `/api/me/friends/${B.id}`, A.id)).json.ok, 'unfriended')
await new Promise((r) => setTimeout(r, 300))
ok(events.join('').includes('event: friend_removed'), 'SSE friend_removed event received')

ac.abort()
console.log(failed ? `\n${failed} FAILED` : '\nSMOKE PASSED')
process.exit(failed ? 1 : 0)
