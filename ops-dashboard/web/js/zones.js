// Zones panel of the Live ops dashboard: people per zone, the flow through every camera, and a
// camera's live picture. Everything comes from GET /live/zones, which answers to the second.
//
// A zone's count is the sum of what its cameras saw cross their lines. In the demo a camera is fed
// by a clip whose people were counted beforehand: the server says which second of the clip is on
// now, and the video here is kept on that second, so people cross the line as the numbers move.

import { ZONE_COLORS } from './zonecolors.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const num = (v, digits = 0) => Number(v).toLocaleString('en', { maximumFractionDigits: digits });
const MAX_RATE = 16;          // the fastest a browser plays a video

const view = { zones: new Map(), cameras: [], picked: null, src: null, signature: '', pickSignature: '' };
const side = (id) => (id ? view.zones.get(id)?.name ?? id : 'Outside');

/* -------------------------------------------------------------- zones, cameras */

function zoneTile(z, k) {
  const swatch = el('span', { className: 'swatch', title: 'The colour of its people on the map' });
  swatch.style.background = ZONE_COLORS[k % ZONE_COLORS.length];
  // one row per zone: who it is on the left, how many people and how they flow on the right
  const who = el('div', { className: 'who' }, el('div', { className: 'name' }, swatch, z.name));
  if (z.on_now) who.append(el('div', { className: 'on-now' }, `On now: ${z.on_now}`));
  if (z.place && window.OpsMap?.get(z.place)) {        // a zone that is a place on the map opens that place
    const open = el('button', { type: 'button', className: 'zone-open' }, 'Show on the map');
    open.addEventListener('click', () => window.OpsMap.select(z.place, { focus: true }));
    who.append(open);
  }
  return el('div', { className: 'zone' }, who, el('div', { className: 'how' },
    el('div', { className: 'value' }, num(z.count)),
    el('div', { className: 'note' }, `${num(z.inflow_per_min, 1)} in, ${num(z.outflow_per_min, 1)} out a minute`)));
}

function cameraRow(c) {
  const flow = c.both_ways && c.left_per_min > 0
    ? `${num(c.entered_per_min, 1)} in, ${num(c.left_per_min, 1)} back`
    : num(c.entered_per_min, 1);
  const name = el('button', { type: 'button', className: 'cam-open', title: 'Show this camera' }, c.name);
  name.addEventListener('click', () => pick(c.camera_id));
  return el('tr', {},
    el('td', {}, c.clip?.video ? name : el('strong', {}, c.name),
      el('div', { className: 'route' }, `${side(c.from_zone)} to ${side(c.to_zone)}`)),
    el('td', { className: 'n' }, flow),
    el('td', { className: 'n' }, num(c.entered_total)),
    el('td', {}, el('span', { className: `src ${c.source}` }, c.source === 'clip' ? 'Clip' : 'Live')));
}

/* ------------------------------------------------------------------ live picture */

function pick(cameraId) {
  view.picked = cameraId;
  $('cam-pick').value = cameraId;
  renderCamera(view.last);
}

function renderPicker(withVideo) {
  const sig = withVideo.map((c) => c.camera_id + c.name).join('|');
  if (sig === view.pickSignature) return;
  view.pickSignature = sig;
  $('cam-pick').replaceChildren(...withVideo.map((c) => el('option', { value: c.camera_id }, c.name)));
  if (view.picked) $('cam-pick').value = view.picked;
}

function renderCamera(data) {
  const withVideo = data.cameras.filter((c) => c.clip?.video);
  $('cam').hidden = withVideo.length === 0;
  if (!withVideo.length) return;
  renderPicker(withVideo);
  if (!withVideo.some((c) => c.camera_id === view.picked)) {
    view.picked = (withVideo.find((c) => c.clip.playing) ?? withVideo[0]).camera_id;   // start on one that is busy
    $('cam-pick').value = view.picked;
  }
  const c = withVideo.find((cam) => cam.camera_id === view.picked);
  const video = $('cam-video');
  const src = `/camera-clips/${c.clip.video}`;
  if (view.src !== src) {
    view.src = src;
    video.src = src;
  }

  // keep the video on the second the server says is on now
  const rate = data.seconds_per_second * c.clip.speed;        // clip seconds per real second
  const playing = c.clip.playing && rate > 0;
  if (c.clip.playing && video.readyState >= 1) {
    const off = Math.abs(video.currentTime - c.clip.time);
    if (rate > 0 && rate <= MAX_RATE) {
      video.playbackRate = Math.max(rate, 0.1);
      if (off > Math.max(0.6, rate * 0.6)) video.currentTime = c.clip.time;
      if (video.paused) video.play().catch(() => {});
    } else {                                                   // paused clock, or too fast to play: step through it
      if (!video.paused) video.pause();
      if (off > 0.05) video.currentTime = c.clip.time;
    }
  } else if (!video.paused) {
    video.pause();
  }
  $('cam-screen').classList.toggle('idle', !c.clip.playing);
  $('cam-idle').hidden = c.clip.playing;
  const badge = $('cam-badge');
  badge.textContent = !c.clip.playing ? 'Quiet' : playing && rate <= MAX_RATE ? 'Live' : rate > MAX_RATE ? 'Fast forward' : 'Paused';
  badge.className = playing && rate <= MAX_RATE ? 'on' : '';

  $('cam-route').textContent = `${side(c.from_zone)} to ${side(c.to_zone)}`;
  const zone = (id) => (id ? view.zones.get(id) : null);
  const tile = (label, value, note = '') => el('div', { className: 'tile' }, el('div', { className: 'label' }, label),
    el('div', { className: 'value' }, value), el('div', { className: 'note' }, note));
  const from = zone(c.from_zone), to = zone(c.to_zone);
  $('cam-numbers').replaceChildren(
    tile('Crossed today', num(c.entered_total), `${num(c.entered_per_min, 1)} a minute`),
    from ? tile(from.name, num(from.count), 'they leave') : tile('Outside', '–', 'they arrive from'),
    to ? tile(to.name, num(to.count), 'they enter') : tile('Outside', '–', 'they leave to'));
  $('cam-note').textContent = rate > MAX_RATE
    ? 'The clock runs faster than a video can play. Set the speed to Real time to watch people cross as they are counted.'
    : 'A recorded clip counted beforehand, standing in for the camera. Dots are the heads being followed across the band.';
}

/* -------------------------------------------------------------------------- loop */

function render(data) {
  view.last = data;
  $('zones').hidden = data.zones.length === 0;
  if (!data.zones.length) return;
  view.zones = new Map(data.zones.map((z) => [z.zone_id, z]));
  view.cameras = data.cameras;
  renderCamera(data);
  const now = JSON.stringify([data.zones, data.cameras.map((c) => [c.entered_total, c.entered_per_min, c.left_per_min, c.clip?.video])]);
  if (now === view.signature) return;
  view.signature = now;
  const started = data.zones.reduce((sum, z) => sum + z.start, 0);
  $('zones-total').textContent = started
    ? `${num(data.people)} people on site. ${num(started)} were here when the cameras started counting at ${data.counting_since}; every change since was seen by a camera.`
    : `${num(data.people)} people counted on site`;
  $('zones-tiles').replaceChildren(...data.zones.map(zoneTile));
  $('zones-cameras').replaceChildren(...data.cameras.map(cameraRow));
  $('zones-detail').querySelector('summary').textContent = `Cameras (${data.cameras.length})`;
}

async function poll() {
  let wait = 1000;
  try {
    const res = await fetch('/live/zones');
    if (res.ok) {
      const data = await res.json();
      render(data);
      if (data.seconds_per_second > 0 && data.seconds_per_second <= MAX_RATE) wait = 500;   // numbers move with the picture
    }
  } catch { /* the main dashboard script reports a server that is down */ }
  setTimeout(poll, wait);
}

$('cam-pick').addEventListener('change', (e) => pick(e.target.value));

// choosing a place on the map that a camera watches brings up that camera
function followMap() {
  window.OpsMap.onSelect((poi) => {
    if (!poi) return;
    const camera = view.cameras.find((c) => c.clip?.video && (c.poi_id === poi.id || view.zones.get(c.to_zone)?.place === poi.id));
    if (camera) pick(camera.camera_id);
  });
}
if (window.OpsMap) followMap();
else window.addEventListener('ops-map-ready', followMap, { once: true });

poll();
