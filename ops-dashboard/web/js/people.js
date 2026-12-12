// The people on the shared map (web/map, which this dashboard loads and never edits).
//
// GET /live/people says how many people are in every zone, where each zone is on the map, what
// every camera has counted so far, and how the people no camera follows are spread over the other
// places. This file draws them in two ways:
//
//   at a camera     each person it counts is one small dot going through its doorway: coming in
//                   at a gate, or changing zone (and colour) at a door between two zones. A few
//                   steps on, the dot joins the crowd and is gone.
//   everywhere else the crowd is drawn with one larger dot for about PER_DOT people, so a place
//                   looks as full as it is without a hundred thousand dots. A zone's crowd dots
//                   stand inside the bounds of its place; the people no camera follows gather at
//                   the places without a camera as the simulator spreads them over the lineup, and
//                   the others walk the grounds.
//
// The number of crowd dots follows the counts, so nobody appears or vanishes except through a
// camera. Dots walk at walking pace on the festival clock and stand still when it is paused.
import { ZONE_COLORS } from './zonecolors.js';

const NS = 'http://www.w3.org/2000/svg';
const PER_DOT = 25;               // people one crowd dot stands for
const WALK = 1.3;                 // metres per second
const NEAR = 45;                  // closer than this a dot walks straight; farther it follows the walkways
const STROLLS = 0.012;            // share of the crowd dots that start a short stroll, per festival second
const MAX_SINGLES = 1500;         // people shown one by one at the doorways at a time
const dotsFor = (people) => (people > 0 ? Math.max(1, Math.round(people / PER_DOT)) : 0);
const RADIUS = { toilet: 7, gate: 8, bar: 5, food: 5, cafe: 5 };
const rand = Math.random;
const spread = () => (rand() + rand() + rand() - 1.5) * 2;        // about normal, standard deviation 1

function inside(poly, x, y) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function start() {
  const map = window.NibiruMap;
  const D = map.data, svg = map.svg;
  const poiById = new Map(D.pois.map((p) => [p.id, p]));

  /* ----------------------------------------------------------------- the grounds */

  const site = D.areas.find((a) => a.kind === 'site').polygon;
  // nobody strolls through a building, a stage or the audience area of a stage
  const blocked = [...D.areas.filter((a) => a.polygon && (a.kind === 'building' || a.kind === 'stage')).map((a) => a.polygon),
    ...D.pois.filter((p) => p.footprint).map((p) => p.footprint)];
  const nodes = D.graph.nodes.filter((n) => inside(site, n.x, n.y));
  const nodeIndex = new Map(nodes.map((n, i) => [n.id, i]));
  const edges = D.graph.edges.filter((e) => nodeIndex.has(e.a) && nodeIndex.has(e.b))
    .map((e) => ({ a: nodes[nodeIndex.get(e.a)], b: nodes[nodeIndex.get(e.b)] }));
  let walkwayLength = 0;
  for (const e of edges) { e.len = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y); walkwayLength += e.len; e.upTo = walkwayLength; }

  // shortest way between any two walkway nodes: hop[i][j] is the node to go to next
  const N = nodes.length;
  const dist = Array.from({ length: N }, () => new Float64Array(N).fill(Infinity));
  const hop = Array.from({ length: N }, () => new Int16Array(N).fill(-1));
  for (let i = 0; i < N; i++) { dist[i][i] = 0; hop[i][i] = i; }
  for (const e of edges) {
    const i = nodeIndex.get(e.a.id), j = nodeIndex.get(e.b.id);
    dist[i][j] = dist[j][i] = e.len; hop[i][j] = j; hop[j][i] = i;
  }
  for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    if (dist[i][k] + dist[k][j] < dist[i][j]) { dist[i][j] = dist[i][k] + dist[k][j]; hop[i][j] = hop[i][k]; }
  }
  function nearestNode(x, y) {
    let best = 0, bd = Infinity;
    for (let i = 0; i < N; i++) {
      const d = (nodes[i].x - x) ** 2 + (nodes[i].y - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  /** Points to walk through from one spot to another: straight when close, else along the walkways. */
  function route(x0, y0, x1, y1) {
    if (Math.hypot(x1 - x0, y1 - y0) < NEAR || !N) return [[x1, y1]];
    const pts = [];
    const end = nearestNode(x1, y1);
    const side = spread() * 2.5;                               // each walker keeps to their own line
    for (let i = nearestNode(x0, y0); i !== end && hop[i][end] >= 0; i = hop[i][end]) pts.push([nodes[i].x + side, nodes[i].y + side]);
    pts.push([nodes[end].x + side, nodes[end].y + side], [x1, y1]);
    return pts;
  }

  /** A spot on the grounds: mostly on a walkway, sometimes on the open ground between them. */
  function roamPoint() {
    for (let tries = 0; tries < 30; tries++) {
      let x, y;
      if (rand() < 0.7 && edges.length) {
        const at = rand() * walkwayLength;
        const e = edges.find((edge) => edge.upTo >= at);
        const t = rand();
        x = e.a.x + (e.b.x - e.a.x) * t + spread() * 4.5;
        y = e.a.y + (e.b.y - e.a.y) * t + spread() * 4.5;
      } else {
        x = 380 + rand() * 490; y = 105 + rand() * 365;
      }
      if (inside(site, x, y) && !blocked.some((poly) => inside(poly, x, y))) return [x, y];
    }
    return [nodes[0]?.x ?? 600, nodes[0]?.y ?? 300];
  }
  function roamNear(x, y, tries = 5) {
    let best = null, bd = Infinity;
    for (let k = 0; k < tries; k++) {
      const p = roamPoint();
      const d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /** Where the people of a place stand: its footprint on the map, or a small circle round its marker. */
  function shapeOf(poiId) {
    const p = poiById.get(poiId);
    if (!p) return null;
    if (!p.footprint) return { x: p.x, y: p.y, r: RADIUS[p.category] ?? RADIUS[p.type] ?? 6 };
    const xs = p.footprint.map((q) => q[0]), ys = p.footprint.map((q) => q[1]);
    return { x: p.x, y: p.y, poly: p.footprint, x0: Math.min(...xs), y0: Math.min(...ys),
      w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  function pointIn(shape) {
    if (shape.poly) {
      for (let k = 0; k < 40; k++) {
        const x = shape.x0 + rand() * shape.w, y = shape.y0 + rand() * shape.h;
        if (inside(shape.poly, x, y)) return [x, y];
      }
      return [shape.x, shape.y];
    }
    const a = rand() * 2 * Math.PI, r = shape.r * Math.sqrt(rand());
    return [shape.x + Math.cos(a) * r, shape.y + Math.sin(a) * r];
  }

  /* ------------------------------------------------------------------- the dots */

  let X = new Float32Array(0), Y = new Float32Array(0), group = new Int16Array(0), slot = new Int32Array(0);
  let used = 0;
  const free = [];
  const walking = new Map();          // dot -> { pts, k }
  let groups = [];                    // { ids, n, color, shape }; group 0 walks the grounds
  const ROAM = 0;

  function room(dots) {
    if (dots <= X.length) return;
    const size = Math.ceil(dots * 1.25) + 1000;
    const grow = (old, Type) => { const next = new Type(size); next.set(old); return next; };
    X = grow(X, Float32Array); Y = grow(Y, Float32Array); group = grow(group, Int16Array); slot = grow(slot, Int32Array);
  }
  function newGroup(color, shape) {
    groups.push({ ids: new Int32Array(256), n: 0, color, shape });
    return groups.length - 1;
  }
  function join(g, i) {
    const G = groups[g];
    if (G.n === G.ids.length) { const next = new Int32Array(G.n * 2); next.set(G.ids); G.ids = next; }
    G.ids[G.n] = i; slot[i] = G.n++; group[i] = g;
  }
  function quit(i) {
    const G = groups[group[i]];
    const last = G.ids[--G.n];
    G.ids[slot[i]] = last; slot[last] = slot[i];
  }
  function spawn(g, x, y) {
    const i = free.length ? free.pop() : used++;
    room(used);
    X[i] = x; Y[i] = y;
    join(g, i);
    return i;
  }
  function remove(i) { quit(i); walking.delete(i); group[i] = -1; free.push(i); }
  /** A dot of this group close to a spot: the closest of a sample, preferring one that stands still. */
  function pick(g, x, y, sample) {
    const G = groups[g];
    let best = -1, bd = Infinity;
    for (let s = 0; s < sample && G.n; s++) {
      const i = G.ids[(rand() * G.n) | 0];
      const d = (X[i] - x) ** 2 + (Y[i] - y) ** 2 + (walking.has(i) ? 1e6 : 0);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  const walk = (i, pts) => walking.set(i, { pts, k: 0 });

  /* ------------------------------------------------------- what the server says */

  let last = null, zoneGroup = new Map(), placeGroup = new Map(), restColor = ZONE_COLORS[0], restId = null;
  let zoneColor = new Map(), doorInto = new Map(), doorOutOf = new Map();
  let pace = 0;                        // festival seconds per real second
  const singles = [];                  // people shown one by one: { x, y, pts, k, colors }
  const centre = [620, 290];           // about the middle of the grounds

  const doorOf = (c) => c.at ?? (poiById.get(c.poi_id) ? [poiById.get(c.poi_id).x, poiById.get(c.poi_id).y] : null);
  const restDots = () => groups.reduce((sum, G, g) => sum + (g === ROAM || G.rest ? G.n : 0), 0);
  const groupOfZone = (zoneId) => (zoneId === restId ? ROAM : zoneGroup.get(zoneId) ?? -1);

  function groupOfPlace(poiId) {
    if (placeGroup.has(poiId)) return placeGroup.get(poiId);
    const shape = shapeOf(poiId);
    const g = shape ? newGroup(restColor, shape) : -1;
    if (g >= 0) groups[g].rest = true;
    placeGroup.set(poiId, g);
    return g;
  }

  /** How many of the rest's people are at each place without a camera: group -> people. */
  function shareOut(data, restCount) {
    const total = data.places.reduce((sum, p) => sum + p.people, 0);
    const fit = total > 0.92 * restCount ? 0.92 * restCount / total : 1;       // some people are always on their way
    const wanted = new Map();
    for (const p of data.places) {
      const g = groupOfPlace(p.poi_id);
      if (g >= 0) wanted.set(g, p.people * fit);
    }
    for (const g of placeGroup.values()) if (g >= 0 && !wanted.has(g)) wanted.set(g, 0);
    return wanted;
  }

  /** The crowd put where it belongs at once: on loading, and after the clock was moved by hand. */
  function seed(data) {
    used = 0; free.length = 0; walking.clear(); singles.length = 0;
    groups = []; zoneGroup = new Map(); placeGroup = new Map(); zoneColor = new Map(); doorInto = new Map(); doorOutOf = new Map();
    const rest = data.zones.find((z) => z.rest) ?? data.zones.find((z) => !z.place);
    restId = rest?.zone_id ?? null;
    data.zones.forEach((z, k) => zoneColor.set(z.zone_id, ZONE_COLORS[k % ZONE_COLORS.length]));
    restColor = zoneColor.get(restId) ?? ZONE_COLORS[0];
    newGroup(restColor, null);                                    // ROAM
    for (const c of data.cameras) {                               // the doorways people come in and go out by
      const door = doorOf(c);
      if (!door) continue;
      if (c.to_zone && !doorInto.has(c.to_zone)) doorInto.set(c.to_zone, door);
      if (c.from_zone && !doorOutOf.has(c.from_zone)) doorOutOf.set(c.from_zone, door);
    }
    for (const z of data.zones) {
      const shape = z === rest ? null : shapeOf(z.place);
      if (!shape) continue;
      const g = newGroup(zoneColor.get(z.zone_id), shape);
      zoneGroup.set(z.zone_id, g);
      for (let n = dotsFor(z.count); n > 0; n--) spawn(g, ...pointIn(shape));
    }
    if (rest) {
      for (const [g, people] of shareOut(data, rest.count)) for (let n = dotsFor(people); n > 0; n--) spawn(g, ...pointIn(groups[g].shape));
      for (let n = dotsFor(rest.count) - restDots(); n > 0; n--) spawn(ROAM, ...roamPoint());
    }
  }

  /** One person counted by a camera: a small dot that walks through its doorway and joins the crowd. */
  function single(camera, fromZone, toZone) {
    const door = doorOf(camera);
    if (!door || singles.length >= MAX_SINGLES) return;
    const place = groups[zoneGroup.get(toZone)]?.shape ?? groups[zoneGroup.get(fromZone)]?.shape;
    const into = zoneGroup.has(toZone);                            // into a place, or out of one (or in at a gate)
    // which way is "in": towards the place the door belongs to, or towards the middle of the grounds at a gate
    const target = place ? [place.x, place.y] : centre;
    const far = Math.hypot(target[0] - door[0], target[1] - door[1]) || 1;
    let ux = (target[0] - door[0]) / far, uy = (target[1] - door[1]) / far;
    if (place && !into) { ux = -ux; uy = -uy; }                    // leaving the place: "ahead" points away from it
    const side = spread() * 3;
    const before = 5 + rand() * 9, after = 8 + rand() * 14;
    const startAt = [door[0] - ux * before - uy * side, door[1] - uy * before + ux * side];
    let goal = [door[0] + ux * after + uy * spread() * 5, door[1] + uy * after - ux * spread() * 5];
    const crowd = groupOfZone(toZone);
    if (crowd >= 0) {                                              // walk up to a nearby dot of the crowd and join it
      const i = pick(crowd, goal[0], goal[1], 40);
      if (i >= 0 && Math.hypot(X[i] - goal[0], Y[i] - goal[1]) < 25) goal = [X[i], Y[i]];
    }
    const here = zoneColor.get(fromZone) ?? zoneColor.get(toZone), there = zoneColor.get(toZone) ?? here;
    singles.push({ x: startAt[0], y: startAt[1], k: 0, pts: [[door[0] + spread(), door[1] + spread()], goal], colors: [here, there] });
  }

  function apply(data) {
    pace = data.seconds_per_second;
    const jumped = !last || data.minute < last.minute || data.minute - last.minute > 20
      || data.cameras.length !== last.cameras.length || data.zones.length !== last.zones.length
      || data.cameras.some((c, k) => c.entered_total < last.cameras[k].entered_total || c.left_total < last.cameras[k].left_total);
    if (jumped) { seed(data); last = data; return; }

    data.cameras.forEach((c, k) => {
      const before = last.cameras[k];
      for (let n = Math.min(c.entered_total - before.entered_total, 120); n > 0; n--) single(c, c.from_zone, c.to_zone);
      for (let n = Math.min(c.left_total - before.left_total, 120); n > 0; n--) single(c, c.to_zone, c.from_zone);
    });

    // The crowd dots follow the counts: a place gains a dot where its people come in, loses one where they go out.
    for (const z of data.zones) {
      const g = zoneGroup.get(z.zone_id);
      if (g === undefined) continue;
      const G = groups[g], want = dotsFor(z.count);
      const inAt = doorInto.get(z.zone_id) ?? [G.shape.x, G.shape.y], outAt = doorOutOf.get(z.zone_id) ?? inAt;
      for (let d = want - G.n; d > 0; d--) {
        let best = pointIn(G.shape);
        for (let k = 0; k < 8; k++) { const p = pointIn(G.shape); if (Math.hypot(p[0] - inAt[0], p[1] - inAt[1]) < Math.hypot(best[0] - inAt[0], best[1] - inAt[1])) best = p; }
        walk(spawn(g, best[0], best[1]), [pointIn(G.shape)]);
      }
      for (let d = G.n - want; d > 0 && G.n; d--) remove(pick(g, outAt[0], outAt[1], 30));
    }
    const rest = data.zones.find((z) => z.zone_id === restId);
    if (rest) {
      const want = dotsFor(rest.count);
      if (Math.abs(want - restDots()) > 400) { seed(data); last = data; return; }
      const gate = doorInto.get(restId) ?? centre;
      for (let d = want - restDots(); d > 0; d--) { const [x, y] = roamNear(gate[0], gate[1], 8); walk(spawn(ROAM, x, y), route(x, y, ...roamPoint())); }
      for (let d = restDots() - want; d > 0 && groups[ROAM].n; d--) remove(groups[ROAM].ids[(rand() * groups[ROAM].n) | 0]);

      // the people no camera follows drift to where the lineup draws them
      for (const [g, people] of shareOut(data, rest.count)) {
        const G = groups[g], wanted = dotsFor(people);
        const slack = Math.max(1, 0.03 * wanted);
        if (wanted - G.n > slack) {
          for (let d = wanted - G.n; d > 0; d--) {
            const i = pick(ROAM, G.shape.x, G.shape.y, 4);
            if (i < 0) break;
            quit(i); join(g, i);
            walk(i, route(X[i], Y[i], ...pointIn(G.shape)));
          }
        } else if (G.n - wanted > slack) {
          for (let d = G.n - wanted; d > 0 && G.n; d--) {
            const i = G.ids[(rand() * G.n) | 0];
            quit(i); join(ROAM, i);
            walk(i, route(X[i], Y[i], ...roamNear(G.shape.x, G.shape.y, 2)));
          }
        }
      }
    }
    last = data;
  }

  /* -------------------------------------------------------------------- movement */

  function move(seconds) {                       // festival seconds since the last frame
    for (const [i, w] of walking) {
      let step = WALK * (0.8 + ((i * 37) % 41) / 100) * seconds;
      while (step > 0) {
        const [tx, ty] = w.pts[w.k];
        const dx = tx - X[i], dy = ty - Y[i];
        const d = Math.hypot(dx, dy);
        if (d > step) { X[i] += dx / d * step; Y[i] += dy / d * step; break; }
        X[i] = tx; Y[i] = ty; step -= d;
        if (++w.k >= w.pts.length) {
          walking.delete(i);
          break;
        }
      }
    }
    for (let n = singles.length - 1; n >= 0; n--) {                // the people at the doorways
      const p = singles[n];
      let step = WALK * (0.85 + (n % 7) * 0.05) * seconds;
      while (step > 0 && p.k < p.pts.length) {
        const [tx, ty] = p.pts[p.k];
        const d = Math.hypot(tx - p.x, ty - p.y);
        if (d > step) { p.x += (tx - p.x) / d * step; p.y += (ty - p.y) / d * step; break; }
        p.x = tx; p.y = ty; step -= d; p.k++;
      }
      if (p.k >= p.pts.length) { singles[n] = singles[singles.length - 1]; singles.pop(); }    // joined the crowd
    }
    // a few dots at a time wander off a little way: on the grounds, or within the crowd they stand in
    for (let n = Math.min(400, used * STROLLS * seconds + rand()) | 0; n > 0; n--) {
      const i = (rand() * used) | 0;
      const g = group[i];
      if (g < 0 || walking.has(i)) continue;
      if (g === ROAM) {
        const [x, y] = roamNear(X[i], Y[i], 4);
        if (Math.hypot(x - X[i], y - Y[i]) < 70) walk(i, [[x, y]]);
      } else {
        const shape = groups[g].shape;
        const x = X[i] + spread() * 3, y = Y[i] + spread() * 3;
        if (shape.poly ? inside(shape.poly, x, y) : Math.hypot(x - shape.x, y - shape.y) <= shape.r) walk(i, [[x, y]]);
      }
    }
  }

  /* --------------------------------------------------------------------- drawing */

  // A canvas inside the map's own drawing, under the markers, covering exactly what is in view.
  const holder = document.createElementNS(NS, 'foreignObject');
  holder.setAttribute('id', 'people');
  const canvas = document.createElement('canvas');
  holder.appendChild(canvas);
  svg.insertBefore(holder, svg.querySelector('#pois'));
  const ctx = canvas.getContext('2d');
  const toggle = document.getElementById('people-on');
  let stale = true;

  function fit() {
    const v = map.view;
    for (const [k, val] of [['x', v.x], ['y', v.y], ['width', v.w], ['height', v.h]]) holder.setAttribute(k, val);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(svg.clientWidth * ratio), h = Math.round(svg.clientHeight * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    stale = true;
  }

  function draw() {
    const v = map.view, W = canvas.width, H = canvas.height;
    if (!W || !H) return;
    const scale = W / v.w;                                          // canvas pixels per metre
    const ratio = W / Math.max(svg.clientWidth, 1);
    ctx.clearRect(0, 0, W, H);
    const dots = (radius, each) => {
      ctx.beginPath();
      each((mx, my) => {
        const x = (mx - v.x) * scale, y = (my - v.y) * scale;
        if (x < -radius || y < -radius || x > W + radius || y > H + radius) return;
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, 6.2832);
      });
      ctx.fill();
    };
    const crowd = Math.max(1.5 * ratio, 0.9 * scale);               // a crowd dot: a small group of people
    ctx.globalAlpha = 0.85;
    for (const G of groups) {
      if (!G.n) continue;
      ctx.fillStyle = G.color;
      dots(crowd, (plot) => { for (let k = 0; k < G.n; k++) plot(X[G.ids[k]], Y[G.ids[k]]); });
    }
    const one = Math.max(1.1 * ratio, 0.4 * scale);                 // one person
    ctx.globalAlpha = 1;
    for (const color of new Set(singles.map((p) => p.colors[Math.min(p.k, 1)]))) {
      ctx.fillStyle = color;
      dots(one, (plot) => { for (const p of singles) if (p.colors[Math.min(p.k, 1)] === color) plot(p.x, p.y); });
    }
  }

  let then = performance.now();
  function frame(now) {
    const seconds = Math.min(now - then, 250) / 1000 * pace;
    then = now;
    if (toggle?.checked !== false && last) {
      if (seconds > 0) { move(seconds); stale = true; }
      if (stale) { draw(); stale = false; }
    }
    requestAnimationFrame(frame);
  }

  async function poll() {
    try {
      const res = await fetch('/live/people');
      if (res.ok) { apply(await res.json()); stale = true; }
    } catch { /* the main dashboard script reports a server that is down */ }
    setTimeout(poll, pace > 0 && pace <= 16 ? 500 : 1000);
  }

  toggle?.addEventListener('change', () => { holder.style.display = toggle.checked ? '' : 'none'; stale = true; });
  window.addEventListener('mapview', fit);
  window.addEventListener('resize', () => setTimeout(fit));
  fit();
  poll();
  requestAnimationFrame(frame);

  // for checking by hand: how many crowd dots stand where, and how many people are shown one by one
  window.OpsPeople = {
    perDot: PER_DOT,
    counts: () => ({ dots: groups.reduce((sum, G) => sum + G.n, 0), singles: singles.length, walking: walking.size,
      roaming: groups[ROAM]?.n ?? 0, rest: restDots(),
      zones: Object.fromEntries([...zoneGroup].map(([id, g]) => [id, groups[g].n])),
      places: Object.fromEntries([...placeGroup].filter(([, g]) => g >= 0 && groups[g].n).map(([id, g]) => [id, groups[g].n])) }),
    dotsIn: (poiId) => { const sh = shapeOf(poiId); let n = 0; for (let i = 0; i < used; i++) if (group[i] >= 0 && (sh.poly ? inside(sh.poly, X[i], Y[i]) : Math.hypot(X[i] - sh.x, Y[i] - sh.y) <= sh.r)) n++; return n; },
  };
}

if (window.NibiruMap) start();
else window.addEventListener('mapready', start, { once: true });
