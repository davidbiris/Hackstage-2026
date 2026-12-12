// The people the cameras have counted, on the shared map (web/map, which this dashboard loads and
// never edits). Only what a camera proves is drawn:
//
//   inside a counted place   a zone that stands in a place on the map (the main stage, the toilets)
//                            is drawn as a crowd inside the bounds of that place: one dot for about
//                            PER_DOT people, as many dots as its count calls for.
//   at a camera              each person it counts is one small dot going through its doorway. It
//                            fades away a few steps on: nobody is tracked past the camera.
//                            Zoomed out, that walk is drawn longer and quicker so it can be seen,
//                            and a ring opens at the doorway as each person goes through.
//
// Nothing is drawn for the people on the Promenada. Their number is known (everyone who came in and
// is in no counted place) but where they stand is not.
//
// GET /live/people gives each zone's count and place and what every camera has counted so far.
// Dots move at walking pace on the festival clock and stand still when it is paused.
import { ZONE_COLORS } from './zonecolors.js';

const NS = 'http://www.w3.org/2000/svg';
const PER_DOT = 25;               // people one crowd dot stands for
const WALK = 1.3;                 // metres per second
const SHUFFLES = 0.012;           // share of the crowd dots that shift a little, per festival second
const MAX_SINGLES = 1500;         // people shown one by one at the doorways at a time
const RADIUS = { toilet: 7, gate: 8, bar: 5, food: 5, cafe: 5 };
const rand = Math.random;
const spread = () => (rand() + rand() + rand() - 1.5) * 2;        // about normal, standard deviation 1
const dotsFor = (people) => (people > 0 ? Math.max(1, Math.round(people / PER_DOT)) : 0);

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
  const centre = [620, 290];           // about the middle of the grounds: "in" at a gate points there

  /** Where the people of a place stand: its footprint on the map, or a small circle round its marker. */
  function shapeOf(poiId) {
    const p = poiById.get(poiId);
    if (!p) return null;
    if (!p.footprint) return { x: p.x, y: p.y, r: RADIUS[p.category] ?? RADIUS[p.type] ?? 6 };
    const xs = p.footprint.map((q) => q[0]), ys = p.footprint.map((q) => q[1]);
    return { x: p.x, y: p.y, poly: p.footprint, x0: Math.min(...xs), y0: Math.min(...ys),
      w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  const within = (shape, x, y) => (shape.poly ? inside(shape.poly, x, y) : Math.hypot(x - shape.x, y - shape.y) <= shape.r);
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
  /** A spot inside a place close to a point: the closest of a few tries. */
  function pointNear(shape, at, tries = 8) {
    let best = pointIn(shape);
    for (let k = 1; k < tries; k++) {
      const p = pointIn(shape);
      if (Math.hypot(p[0] - at[0], p[1] - at[1]) < Math.hypot(best[0] - at[0], best[1] - at[1])) best = p;
    }
    return best;
  }

  /* -------------------------------------------------------------------- the dots */

  let crowds = new Map();              // zone id -> { shape, color, dots: [{ x, y, to }], inAt, outAt }
  let zoneColor = new Map();
  const singles = [];                  // people at the doorways: { x, y, pts, k, colors, fade }
  const pulses = [];                   // a ring at a doorway each time a person goes through: { x, y, at, color }
  const PULSE = 900;                   // how long a ring shows, in real milliseconds
  let last = null;
  let pace = 0;                        // festival seconds per real second

  const doorOf = (c) => c.at ?? (poiById.get(c.poi_id) ? [poiById.get(c.poi_id).x, poiById.get(c.poi_id).y] : null);

  /** The crowds put in their places at once: on loading, and after the clock was moved by hand. */
  function seed(data) {
    crowds = new Map(); zoneColor = new Map(); singles.length = 0; pulses.length = 0;
    data.zones.forEach((z, k) => zoneColor.set(z.zone_id, ZONE_COLORS[k % ZONE_COLORS.length]));
    for (const z of data.zones) {
      const shape = z.rest ? null : shapeOf(z.place);
      if (!shape) continue;
      const crowd = { shape, color: zoneColor.get(z.zone_id), dots: [], inAt: [shape.x, shape.y], outAt: [shape.x, shape.y] };
      for (let n = dotsFor(z.count); n > 0; n--) { const [x, y] = pointIn(shape); crowd.dots.push({ x, y, to: null }); }
      crowds.set(z.zone_id, crowd);
    }
    for (const c of [...data.cameras].reverse()) {                // the doorways people come in and go out by
      const door = doorOf(c);
      if (!door) continue;
      if (crowds.has(c.to_zone)) crowds.get(c.to_zone).inAt = door;
      if (crowds.has(c.from_zone)) crowds.get(c.from_zone).outAt = door;
    }
  }

  /** One person counted by a camera: a small dot that walks through its doorway and fades away. */
  function single(camera, fromZone, toZone) {
    const door = doorOf(camera);
    if (!door || singles.length >= MAX_SINGLES) return;
    const place = crowds.get(toZone)?.shape ?? crowds.get(fromZone)?.shape;
    const into = crowds.has(toZone);                               // into a counted place, or out of one (or in at a gate)
    const target = place ? [place.x, place.y] : centre;
    const far = Math.hypot(target[0] - door[0], target[1] - door[1]) || 1;
    let ux = (target[0] - door[0]) / far, uy = (target[1] - door[1]) / far;
    if (place && !into) { ux = -ux; uy = -uy; }                    // leaving the place: "ahead" points away from it
    // Zoomed out, a few metres at walking pace cannot be seen. The walk is then drawn longer and
    // quicker: on screen always some 30 pixels each side of the doorway, at 8 pixels a second or more.
    const px = Math.max(svg.clientWidth, 1) / map.view.w;          // screen pixels per metre
    const wide = Math.max(1, 1.4 / px);
    const side = spread() * 2.5 * wide;
    const before = Math.max(5 + rand() * 8, (26 + rand() * 14) / px), after = Math.max(5 + rand() * 5, (22 + rand() * 10) / px);
    const here = zoneColor.get(fromZone) ?? zoneColor.get(toZone), there = zoneColor.get(toZone) ?? here;
    singles.push({ x: door[0] - ux * before - uy * side, y: door[1] - uy * before + ux * side, k: 0, fade: after, colors: [here, there],
      v: WALK * Math.max(1, 8 / px) * (0.85 + rand() * 0.3),
      pts: [[door[0] + spread() * 0.8, door[1] + spread() * 0.8], [door[0] + ux * after + uy * spread() * 2 * wide, door[1] + uy * after - ux * spread() * 2 * wide]] });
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

    // A crowd has as many dots as its count calls for: it gains one where people come in, loses one where they go out.
    for (const z of data.zones) {
      const crowd = crowds.get(z.zone_id);
      if (!crowd) continue;
      const want = dotsFor(z.count);
      if (Math.abs(want - crowd.dots.length) > 200) { seed(data); break; }
      while (crowd.dots.length < want) {
        const [x, y] = pointNear(crowd.shape, crowd.inAt);
        crowd.dots.push({ x, y, to: pointIn(crowd.shape) });
      }
      while (crowd.dots.length > want) {
        let pick = 0, bd = Infinity;
        for (let k = 0; k < 30; k++) {
          const i = (rand() * crowd.dots.length) | 0;
          const d = Math.hypot(crowd.dots[i].x - crowd.outAt[0], crowd.dots[i].y - crowd.outAt[1]);
          if (d < bd) { bd = d; pick = i; }
        }
        crowd.dots[pick] = crowd.dots[crowd.dots.length - 1];
        crowd.dots.pop();
      }
    }
    last = data;
  }

  /* -------------------------------------------------------------------- movement */

  function towards(p, goal, step) {              // true once the goal is reached
    const d = Math.hypot(goal[0] - p.x, goal[1] - p.y);
    if (d <= step) { p.x = goal[0]; p.y = goal[1]; return true; }
    p.x += (goal[0] - p.x) / d * step; p.y += (goal[1] - p.y) / d * step;
    return false;
  }

  function move(seconds) {                       // festival seconds since the last frame
    for (let n = singles.length - 1; n >= 0; n--) {                // the people at the doorways
      const p = singles[n];
      if (!towards(p, p.pts[p.k], p.v * seconds)) continue;
      if (++p.k === 1 && pulses.length < 300) pulses.push({ x: p.x, y: p.y, at: performance.now(), color: p.colors[1] });
      if (p.k >= p.pts.length) {
        singles[n] = singles[singles.length - 1];
        singles.pop();
      }
    }
    for (const crowd of crowds.values()) {                         // the crowd shifts about a little where it stands
      for (const dot of crowd.dots) if (dot.to && towards(dot, dot.to, WALK * 0.6 * seconds)) dot.to = null;
      for (let n = Math.min(60, crowd.dots.length * SHUFFLES * seconds + rand()) | 0; n > 0; n--) {
        const dot = crowd.dots[(rand() * crowd.dots.length) | 0];
        if (!dot || dot.to) continue;
        const x = dot.x + spread() * 3, y = dot.y + spread() * 3;
        if (within(crowd.shape, x, y)) dot.to = [x, y];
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
    const crowdDot = Math.max(1.5 * ratio, 0.9 * scale);            // a small group of people
    ctx.globalAlpha = 0.85;
    for (const crowd of crowds.values()) {
      ctx.fillStyle = crowd.color;
      ctx.beginPath();
      for (const dot of crowd.dots) {
        const x = (dot.x - v.x) * scale, y = (dot.y - v.y) * scale;
        if (x < -crowdDot || y < -crowdDot || x > W + crowdDot || y > H + crowdDot) continue;
        ctx.moveTo(x + crowdDot, y);
        ctx.arc(x, y, crowdDot, 0, 6.2832);
      }
      ctx.fill();
    }
    const one = Math.max(3.5 * ratio, 0.45 * scale);                // one person: outlined, to be seen at any zoom
    ctx.strokeStyle = '#07090d';                                    // a dark rim, so a dot stands clear of the crowd behind it
    ctx.lineWidth = 0.9 * ratio;
    for (const p of singles) {
      const x = (p.x - v.x) * scale, y = (p.y - v.y) * scale;
      if (x < -one || y < -one || x > W + one || y > H + one) continue;
      // past the doorway the dot fades out over the few steps it still walks
      ctx.globalAlpha = p.k === 0 ? 1 : Math.max(0, Math.min(1, Math.hypot(p.pts[1][0] - p.x, p.pts[1][1] - p.y) / p.fade));
      ctx.fillStyle = p.colors[Math.min(p.k, 1)];
      ctx.beginPath();
      ctx.arc(x, y, one, 0, 6.2832);
      ctx.fill();
      ctx.stroke();
    }
    const now = performance.now();                                  // the rings: they open up and fade in under a second
    ctx.lineWidth = 2 * ratio;
    for (let n = pulses.length - 1; n >= 0; n--) {
      const age = (now - pulses[n].at) / PULSE;
      if (age >= 1) { pulses[n] = pulses[pulses.length - 1]; pulses.pop(); continue; }
      ctx.globalAlpha = 1 - age;
      ctx.strokeStyle = pulses[n].color;
      ctx.beginPath();
      ctx.arc((pulses[n].x - v.x) * scale, (pulses[n].y - v.y) * scale, one + (3 + 11 * age) * ratio, 0, 6.2832);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  let then = performance.now();
  function frame(now) {
    const seconds = Math.min(now - then, 2000) / 1000 * pace;      // keeps walking pace when frames come slowly
    then = now;
    if (toggle?.checked !== false && last) {
      if (seconds > 0) { move(seconds); stale = true; }
      if (stale || pulses.length) { draw(); stale = false; }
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

  // for checking by hand: how many crowd dots stand where, and how many people are at the doorways
  window.OpsPeople = {
    perDot: PER_DOT,
    counts: () => ({ singles: singles.length, pulses: pulses.length, fading: singles.filter((p) => p.k > 0).length,
      zones: Object.fromEntries([...crowds].map(([id, crowd]) => [id, crowd.dots.length])),
      outside: Object.fromEntries([...crowds].map(([id, crowd]) => [id, crowd.dots.filter((d) => !within(crowd.shape, d.x, d.y)).length])) }),
  };
}

if (window.NibiruMap) start();
else window.addEventListener('mapready', start, { once: true });
