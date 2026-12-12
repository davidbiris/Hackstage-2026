// Run against a THROWAWAY server on the test data, never the demo one (it creates users and rewrites answers):
//   PORT=8799 DB_FILE=/tmp/smoke.db FIXTURES_DIR=../contracts/fixtures FESTIVAL_FILE=../contracts/fixtures/festival.json USERS_FILE=../contracts/fixtures/users.json node src/index.ts
//   BASE=http://localhost:8799 node scripts/smoke.ts
const BASE = process.env.BASE
if (!BASE) { console.error('Set BASE to a throwaway server (see the top of this file).'); process.exit(1) }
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

// ---------- content layer (demo users from schedule/contracts/fixtures; run against a throwaway DB) ----------
const anaEvents: string[] = []
const ac2 = new AbortController()
const sse2 = await fetch(`${BASE}/api/events?user=u_ana`, { signal: ac2.signal })
;(async () => {
  const dec = new TextDecoder()
  try { for await (const chunk of sse2.body as any) anaEvents.push(dec.decode(chunk)) } catch { /* aborted */ }
})()
await new Promise((r) => setTimeout(r, 200))
// Start from a known state: the night-3 clip is a draft.
ok((await call('PATCH', '/api/creators/content/c_m_n3_0004', undefined, { status: 'draft' })).json?.status === 'draft', 'clip reset to draft')

const persona = (await call('GET', '/api/me/persona', 'u_mihai')).json
ok(persona.label === 'front_row_fan' && persona.declared === 'partymaker' && persona.twist === true, 'u_mihai persona: front_row_fan, declared partymaker, twist')
ok((await call('GET', '/api/me/persona')).status === 401, 'persona 401 without header')
const wm = (await call('GET', '/api/me/wrapped', 'u_mihai')).json
ok(wm.scope === 'festival' && wm.locale === 'ro' && wm.share?.summary_png === null, 'wrapped envelope')
ok(wm.cards.some((c: any) => c.type === 'persona' && c.props.twist === true && c.palette === 'persona:front_row_fan'), 'wrapped persona card with twist')
ok(wm.cards.some((c: any) => c.type === 'moment' && c.props.moment_id && (c.props.count === null || c.props.count > 0)), 'wrapped moment card')
ok(!JSON.stringify(wm).includes('{festival_'), 'wrapped placeholders filled')

const tonight = (await call('GET', '/api/me/tonight?night=3', 'u_ana')).json
ok(tonight.night === 3 && tonight.sets.length > 0 && tonight.lineup.length >= tonight.sets.length, 'tonight: scheduled sets and lineup')
ok(tonight.sets.some((s: any) => s.moment?.moment_id === 'm_n3_0004'), 'tonight: Ozuna set carries its moment')
ok(tonight.between_sets_options.some((o: any) => o.type === 'bar' && o.label), 'tonight: between-sets options from the map')
ok((await call('GET', '/api/me/tonight?night=9', 'u_ana')).status === 400, 'tonight: unknown night 400')

const confirmBody = (sets: any[]) => ({ night: 3, sets, stayed_after_last_set: true, between_sets: 'bar', unplanned_slot_ids: [] })
ok((await call('POST', '/api/me/attendance/confirm', 'u_ana', confirmBody([{ slot_id: 'nope', confirmed: true, stayed: 'full' }]))).status === 400, 'confirm: unknown slot 400')
const conf = await call('POST', '/api/me/attendance/confirm', 'u_ana', confirmBody(tonight.sets.map((s: any) => ({ slot_id: s.slot_id, confirmed: true, stayed: 'full' }))))
const unlock = conf.json?.unlocked?.find((u: any) => u.moment_id === 'm_n3_0004')
ok(conf.json?.ok && unlock && unlock.video === null, 'confirm night 3 unlocks m_n3_0004 (no video while draft)')
ok((await call('GET', '/api/me/tonight?night=3', 'u_ana')).json.answered === true, 'tonight: answered after confirm')
await new Promise((r) => setTimeout(r, 300))
ok(anaEvents.join('').includes('event: wrapped_updated'), 'SSE wrapped_updated to that user')

const content = (await call('GET', '/api/creators/content?night=3')).json
ok(content.items.length > 0 && content.items.every((c: any) => c.night === 3 && Array.isArray(c.moments)), 'creators content with moments')
ok(content.items.every((c: any) => !c.captions.instagram_ro.includes('{festival_hashtag}')), 'captions hashtag filled')
ok((await call('PATCH', '/api/creators/content/c_m_n3_0004', undefined, { status: 'nope' })).status === 400, 'patch: bad status 400')
ok((await call('PATCH', '/api/creators/content/nope', undefined, { status: 'approved' })).status === 404, 'patch: unknown content 404')
const patched = (await call('PATCH', '/api/creators/content/c_m_n3_0004', undefined, { status: 'approved', captions: { story_ro: 'Smoke story' } })).json
ok(patched.status === 'approved' && patched.captions.story_ro === 'Smoke story' && patched.captions.tiktok_ro.length > 0, 'patch: approved, captions merged')
await new Promise((r) => setTimeout(r, 300))
ok(events.join('').includes('event: content_updated'), 'SSE content_updated to everyone')
const wa = (await call('GET', '/api/me/wrapped', 'u_ana')).json
ok(wa.cards.some((c: any) => c.type === 'moment' && c.props.moment_id === 'm_n3_0004' && c.props.video), 'approved clip: video in the Wrapped')
const hl = (await call('GET', '/api/highlights', 'u_ana')).json
const hlItem = hl.items.find((i: any) => i.id === 'c_m_n3_0004')
ok(hlItem && hlItem.been_here === true && hlItem.video && hlItem.caption, 'highlights: approved clip, been_here, caption')
ok(hl.items.every((i: any) => i.status === 'approved' || i.status === 'published'), 'highlights: only approved/published')

const clip = await fetch(`${BASE}/media/clips/m_n3_0004.mp4`, { headers: { Range: 'bytes=0-99' } })
ok(clip.status === 206 && clip.headers.get('content-type') === 'video/mp4' && /^bytes 0-99\/\d+$/.test(clip.headers.get('content-range') ?? '') && (await clip.arrayBuffer()).byteLength === 100, 'media: Range request 206')
const whole = await fetch(`${BASE}/media/clips/m_n3_0004.jpg`)
ok(whole.status === 200 && whole.headers.get('content-type') === 'image/jpeg' && (await whole.arrayBuffer()).byteLength > 0, 'media: thumbnail 200')
ok((await fetch(`${BASE}/media/clips/nope.mp4`)).status === 404, 'media: unknown file 404')
ok((await call('PATCH', '/api/creators/content/c_m_n3_0004', undefined, { status: 'draft' })).json?.status === 'draft', 'clip back to draft')
ac2.abort()

ac.abort()
console.log(failed ? `\n${failed} FAILED` : '\nSMOKE PASSED')
process.exit(failed ? 1 : 0)
