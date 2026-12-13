// Live ops dashboard: polls the /live API once a second and drives the map,
// the clock bar, the alert feed and the panel of the selected POI.

const API = '/live';
const SVG_NS = 'http://www.w3.org/2000/svg';
const day = { start: 15 * 60, minutes: 780 };    // the festival day; start() replaces it with what /live/clock says
const SEV_LABEL = { normal: 'Normal', info: 'Info', warning: 'Atenție', critical: 'Critic' };
const SEV_HINT = { normal: 'își păstrează culoarea', info: 'abatere mică', warning: 'trebuie verificat', critical: 'intervino acum' };
const INCIDENT_LABEL = {
  clog: 'Blocare treptată', slow_service: 'Servire la jumătate de viteză', outage: 'Scos din funcțiune',
  surge: 'Val de sosiri', exodus: 'Toată lumea fuge', show_stopped: 'Spectacolul se oprește',
};
const INCIDENT_KINDS = {
  toilet: ['clog', 'outage', 'surge', 'exodus'],
  bar: ['slow_service', 'outage', 'surge', 'exodus'],
  food: ['slow_service', 'outage', 'surge', 'exodus'],
  experience: ['slow_service', 'outage', 'surge', 'exodus'],
  gate: ['surge', 'slow_service', 'outage'],
  stage: ['surge', 'show_stopped', 'exodus'],
};

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const svgEl = (tag, attrs = {}) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};
const hhmm = (minute) => {
  const m = (day.start + minute) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const num = (v, digits = 0) => (v == null ? '–' : Number(v).toLocaleString('ro-RO', { maximumFractionDigits: digits }));

async function api(path, options) {
  const res = await fetch(API + path, options);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail ?? `HTTP ${res.status}`);
  return res.json();
}
const post = (path, body) =>
  api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const ui = {
  map: null, pois: new Map(), state: null, selected: null, scenarios: [], allAlerts: [],
  tick: 0, busy: false, scrubbing: false, hover: null, tableOpen: false, sig: {},
};

/* ------------------------------------------------------------ severity icon */

// Status is never colour alone: each level has its own shape and a text label.
function sevIcon(sev) {
  const svg = svgEl('svg', { viewBox: '0 0 14 14', class: 'sev-icon', 'aria-hidden': 'true' });
  const fill = ui.map.colors[sev];
  const shape = {
    normal: () => svgEl('circle', { cx: 7, cy: 7, r: 5.5, fill }),
    info: () => svgEl('path', { d: 'M7 1 13 7 7 13 1 7Z', fill }),
    warning: () => svgEl('path', { d: 'M7 1.5 13 12.5H1Z', fill }),
    critical: () => svgEl('path', { d: 'M4.2 1H9.8L13 4.2V9.8L9.8 13H4.2L1 9.8V4.2Z', fill }),
  }[sev]();
  svg.append(shape);
  if (sev === 'critical') {
    svg.append(svgEl('rect', { x: 6.2, y: 3.4, width: 1.6, height: 4.6, style: 'fill: var(--bg)' }),
               svgEl('rect', { x: 6.2, y: 9, width: 1.6, height: 1.6, style: 'fill: var(--bg)' }));
  }
  return svg;
}
const sevBadge = (sev, text = SEV_LABEL[sev]) => el('span', { className: 'sev' }, sevIcon(sev), text);
// the organizer dashboard's severity tag: tinted, with the level's shape and its name
const sevTag = (sev, text = SEV_LABEL[sev]) => el('span', { className: `sev-tag ${sev}` }, sevIcon(sev), text);

/* -------------------------------------------------------------------- clock */

function renderClock(clock) {
  if (!ui.scrubbing) {
    $('clock-time').textContent = hhmm(clock.minute);
    $('scrub').value = clock.minute;
  }
  $('play').textContent = clock.running ? 'Pauză' : 'Pornește';
  $('play').setAttribute('aria-label', clock.running ? 'Oprește ceasul' : 'Pornește ceasul');
  const speed = $('speed');
  if (document.activeElement !== speed && [...speed.options].some((o) => Number(o.value) === clock.speed)) {
    speed.value = String(clock.speed);
  }
}

async function command(run) {
  ui.busy = true;
  try { await run(); } catch (err) { $('status').textContent = err.message; }
  ui.busy = false;
  ui.tick = 0;                 // refresh everything, including the resolved list and the incidents
  await poll();
  if (ui.selected) await renderPoi();      // the clock may be paused, so the minute alone would not redraw it
}

async function jump(minute) {
  const back = ui.state && minute < ui.state.clock.minute;     // going back replays the day
  document.body.classList.toggle('rewinding', back);
  await command(() => post('/clock', { time: hhmm(Math.max(0, minute)) }));
  document.body.classList.remove('rewinding');
}

function wireClock(clock) {
  // the length of the day and its hours come from the server, so the bar follows the lineup's day
  const [h, m] = clock.day_start.split(':').map(Number);
  day.start = h * 60 + m;
  day.minutes = clock.day_minutes;
  $('scrub').max = day.minutes - 1;
  const ticks = [];
  for (let t = (60 - m) % 60; t < day.minutes - 30; t += 180) {      // a label every three hours, on the hour
    const tick = el('span', {}, hhmm(t));
    tick.style.left = `${(t / (day.minutes - 1)) * 100}%`;
    ticks.push(tick);
  }
  $('ticks').replaceChildren(...ticks);
  $('play').addEventListener('click', () => command(() => post('/clock', { running: !ui.state.clock.running })));
  $('speed').addEventListener('change', (e) => command(() => post('/clock', { speed: Number(e.target.value) })));
  $('scrub').addEventListener('input', (e) => {
    ui.scrubbing = true;
    $('clock-time').textContent = hhmm(Number(e.target.value));
  });
  $('scrub').addEventListener('change', async (e) => {
    await jump(Number(e.target.value));
    ui.scrubbing = false;
  });
}

async function loadScenarios() {
  ui.scenarios = await api('/scenarios');
  const sig = JSON.stringify(ui.scenarios);
  if (sig === ui.sig.scenarios) return;
  ui.sig.scenarios = sig;
  $('incidents').replaceChildren(...ui.scenarios.map((sc) => {
    const name = ui.map.get(sc.poi_id)?.name ?? sc.poi_id;
    const label = `${hhmm(sc.start)} ${INCIDENT_LABEL[sc.kind] ?? sc.kind} la ${name}`;
    const b = el('button', { type: 'button', title: label });
    b.setAttribute('aria-label', `Mergi la ${label}`);
    b.style.left = `${(sc.start / (day.minutes - 1)) * 100}%`;
    b.style.width = `${((sc.end - sc.start) / (day.minutes - 1)) * 100}%`;
    b.addEventListener('click', async () => {
      await jump(sc.start - 3);
      ui.map.select(sc.poi_id, { focus: true });
    });
    return b;
  }));
}

/* ---------------------------------------------------------------------- map */

function renderMap(state) {
  for (const row of state.pois) {
    const sev = row.severity ?? 'normal';
    let text;
    if (row.type === 'stage') {
      const cap = ui.pois.get(row.poi_id)?.capacity;
      text = `${num(row.count)} în public` + (cap ? ` (${Math.round((row.count / cap) * 100)}% din capacitate)` : '');
    } else {
      text = `${num(row.count)} aici` + (row.queue ? `, ${num(row.queue)} la coadă` : '');
    }
    ui.map.setLive(row.poi_id, { severity: sev, text: `${SEV_LABEL[sev]}: ${text}` });
  }
}

/* --------------------------------------------------------------- alert feed */

function renderCounts(alerts) {
  const n = { critical: 0, warning: 0, info: 0 };
  for (const a of alerts) n[a.severity]++;
  const sig = JSON.stringify(n);
  if (sig === ui.sig.counts) return;
  ui.sig.counts = sig;
  $('counts').replaceChildren(...Object.entries(n).map(([sev, count]) =>
    el('span', { className: 'sev' }, sevIcon(sev), el('strong', {}, String(count)), SEV_LABEL[sev].toLowerCase())));
}

function alertCard(a, resolved) {
  const sev = resolved ? a.peak_severity : a.severity;
  const when = resolved ? `${a.ts}–${a.ended_ts}` : `de la ${a.ts}`;
  const card = el('button', { type: 'button', className: `alert ${resolved ? 'resolved' : sev}` },
    el('div', { className: 'head' }, sevTag(sev, resolved ? `Rezolvat: ${SEV_LABEL[sev].toLowerCase()}` : SEV_LABEL[sev]),
      el('span', { className: 'place' }, ui.map.get(a.poi_id)?.name ?? a.poi_id), el('time', {}, when)),
    el('p', { className: 'msg' }, resolved ? a.peak_message : a.message));
  if (!resolved && a.action) card.append(el('p', { className: 'act' }, el('span', {}, 'Acțiune: '), a.action));
  card.addEventListener('click', () => ui.map.select(a.poi_id, { focus: true }));
  return el('li', {}, card);
}

function renderFeed(alerts) {
  const sig = JSON.stringify(alerts.map((a) => [a.id, a.severity, a.message, a.action]));
  if (sig === ui.sig.feed) return;
  ui.sig.feed = sig;
  $('alerts').replaceChildren(...alerts.map((a) => alertCard(a, false)));
  $('no-alerts').hidden = alerts.length > 0;
}

function renderResolved() {
  const done = ui.allAlerts.filter((a) => a.status === 'resolved').sort((a, b) => b.ended_minute - a.ended_minute);
  const sig = JSON.stringify(done.map((a) => a.id));
  if (sig === ui.sig.resolved) return;
  ui.sig.resolved = sig;
  $('earlier').hidden = done.length === 0;
  $('earlier').querySelector('summary').textContent = `Rezolvate azi (${done.length})`;
  $('resolved').replaceChildren(...done.slice(0, 30).map((a) => alertCard(a, true)));
}

/* ------------------------------------------------------------------- charts */

const trailing = (values, n) => values.map((_, i) => {
  const part = values.slice(Math.max(0, i - n + 1), i + 1);
  return part.reduce((a, b) => a + b, 0) / part.length;
});

function niceStep(raw) {
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
}

// One measure per chart, one y-axis. spec: { key, title, unit, observed[], normal[]?, band[]?, limits[]? }
function lineChart(rows, spec) {
  const W = 364, H = 150, m = { l: 38, r: 14, t: 12, b: 22 };
  const n = rows.length;
  const { observed, normal, band } = spec;
  const tops = [1e-9, ...observed, ...(spec.limits ?? []).map((l) => l.value)];
  if (normal) normal.forEach((v, i) => { if (v != null) tops.push(v + (band?.[i] ?? 0)); });
  const step = niceStep((Math.max(...tops) * 1.08) / 3);
  const yMax = Math.ceil((Math.max(...tops) * 1.08) / step) * step;
  const x = (i) => m.l + ((W - m.l - m.r) * i) / Math.max(1, n - 1);
  const y = (v) => H - m.b - ((H - m.t - m.b) * Math.min(v, yMax)) / yMax;
  const fmt = (v) => num(v, yMax < 10 ? 1 : 0);
  const path = (values) => {
    let d = '', pen = false;
    values.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': spec.title });

  // minutes with an active alert, shaded in the alert's colour
  let run = null;
  const spans = [];
  rows.forEach((r, i) => {
    if (run && run.level === r.level) run.end = i;
    else { if (run?.level) spans.push(run); run = { level: r.level, start: i, end: i }; }
  });
  if (run?.level) spans.push(run);
  for (const s of spans) {
    const x0 = Math.max(m.l, x(s.start - 0.5)), x1 = Math.min(W - m.r, x(s.end + 0.5));
    svg.append(svgEl('rect', { class: 'alert-span', x: x0, y: m.t, width: Math.max(1, x1 - x0), height: H - m.t - m.b,
      fill: ui.map.colors[['normal', 'info', 'warning', 'critical'][s.level]] }));
  }

  for (let v = 0; v <= yMax + 1e-9; v += step) {
    if (v > 0) svg.append(svgEl('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }));
    const t = svgEl('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end' });
    t.textContent = fmt(v);
    svg.append(t);
  }
  rows.forEach((r, i) => {
    if (Number(r.ts.slice(3, 5)) % 30 !== 0) return;     // every half hour; ts is festival time, HH:MM
    const t = svgEl('text', { x: x(i), y: H - 6, 'text-anchor': 'middle' });
    t.textContent = r.ts;
    svg.append(t);
  });
  svg.append(svgEl('line', { class: 'axis', x1: m.l, x2: W - m.r, y1: y(0), y2: y(0) }));

  if (normal && band) {
    const idx = normal.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
    if (idx.length > 1) {
      const upper = idx.map((i) => `${x(i).toFixed(1)},${y(normal[i] + band[i]).toFixed(1)}`);
      const lower = idx.reverse().map((i) => `${x(i).toFixed(1)},${y(Math.max(0, normal[i] - band[i])).toFixed(1)}`);
      svg.append(svgEl('polygon', { class: 'band', points: [...upper, ...lower].join(' ') }));
    }
  }
  for (const limit of spec.limits ?? []) {
    svg.append(svgEl('line', { class: 'limit', x1: m.l, x2: W - m.r, y1: y(limit.value), y2: y(limit.value) }));
    const t = svgEl('text', { x: m.l + 4, y: y(limit.value) - 5 });      // at the left, clear of the newest data
    t.textContent = `${limit.label} ${num(limit.value)}`;
    svg.append(t);
  }
  if (normal) svg.append(svgEl('path', { class: 'normal', d: path(normal) }));
  svg.append(svgEl('path', { class: 'observed', d: path(observed) }));
  svg.append(svgEl('circle', { class: 'end', cx: x(n - 1), cy: y(observed[n - 1]), r: 4 }));

  // hover: a crosshair that snaps to the minute, and one readout for every series
  const cross = svgEl('line', { class: 'cross', y1: m.t, y2: H - m.b, visibility: 'hidden' });
  const hit = svgEl('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent' });
  svg.append(cross, hit);
  const tip = el('div', { className: 'tip', hidden: true });
  const box = el('div', { className: 'chart' }, svg, tip);

  const show = (i) => {
    const r = rows[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    const line = (keyClass, value, label) =>
      el('div', { className: 'row' }, el('span', { className: `key ${keyClass}` }), el('strong', {}, `${fmt(value)}${spec.unit}`), label);
    tip.replaceChildren(el('div', { className: 't' }, r.ts), line('', observed[i], 'observat'));
    if (normal && normal[i] != null) tip.append(line('normal', normal[i], 'normal'));
    if (r.level) tip.append(el('div', { className: 'row' }, sevIcon(r.severity), `Alertă activă: ${SEV_LABEL[r.severity]}`));
    tip.hidden = false;
    const scale = svg.getBoundingClientRect().width / W;
    const left = x(i) * scale;
    tip.style.left = left > (W * scale) / 2 ? `${left - tip.offsetWidth - 10}px` : `${left + 10}px`;
  };
  hit.addEventListener('pointermove', (e) => {
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / (W - m.l - m.r)) * (n - 1))));
    ui.hover = { key: spec.key, ts: rows[i].ts };
    show(i);
  });
  hit.addEventListener('pointerleave', () => {
    ui.hover = null;
    tip.hidden = true;
    cross.setAttribute('visibility', 'hidden');
  });
  box.restoreHover = () => {      // the chart is redrawn every minute; keep the readout where it was
    const i = ui.hover?.key === spec.key ? rows.findIndex((r) => r.ts === ui.hover.ts) : -1;
    if (i >= 0) show(i);
  };

  const legend = el('ul', { className: 'legend' }, el('li', {}, el('span', { className: 'key' }), 'Observat'));
  if (normal) legend.append(el('li', {}, el('span', { className: 'key normal' }), 'Normal învățat'));
  if (band) legend.append(el('li', {}, el('span', { className: 'key band' }), 'Interval normal'));
  if (spans.length) {
    const key = el('span', { className: 'key span' });
    key.style.background = ui.map.colors[['normal', 'info', 'warning', 'critical'][Math.max(...spans.map((s) => s.level))]];
    legend.append(el('li', {}, key, 'Alertă activă'));
  }
  return [el('h4', {}, spec.title), legend, box];
}

/* ---------------------------------------------------------------- POI panel */

const tile = (label, value, note = '') =>
  el('div', { className: 'tile' }, el('div', { className: 'label' }, label), el('div', { className: 'value' }, value),
    el('div', { className: 'note' }, note));

function onSelect(poi) {
  ui.selected = poi;
  ui.hover = null;
  $('poi').hidden = !poi;
  if (!poi) return;
  $('poi-name').textContent = poi.name;
  $('poi-sub').replaceChildren(ui.map.categoryText(poi.id));
  const info = ui.pois.get(poi.id);
  if (!info) {
    $('poi-body').replaceChildren(el('p', { className: 'hint' }, 'Acest loc nu este monitorizat de Live ops.'));
    return;
  }
  const kind = el('select', { id: 'inject-kind' }, ...INCIDENT_KINDS[info.type].map((k) => el('option', { value: k }, INCIDENT_LABEL[k])));
  kind.setAttribute('aria-label', 'Incident');
  const minutes = el('select', { id: 'inject-minutes' }, ...[10, 20, 30, 60].map((v) => el('option', { value: v, selected: v === 30 }, `${v} min`)));
  minutes.setAttribute('aria-label', 'Durată');
  const form = el('form', { id: 'inject' }, kind, minutes, el('button', { type: 'submit', className: 'btn primary' }, 'Pornește'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    command(async () => {
      await post('/scenarios', { kind: kind.value, poi_id: poi.id, duration: Number(minutes.value) });
      await loadScenarios();
    });
  });
  $('poi-body').replaceChildren(el('div', { id: 'poi-live' }, el('p', { className: 'hint' }, 'Se încarcă…')),
    el('h4', {}, 'Simulează un incident aici'), form, el('ul', { id: 'running' }));
  $('ops').scrollTop = 0;
  renderPoi();
}

async function renderPoi() {
  const poi = ui.selected;
  const info = poi && ui.pois.get(poi.id);
  if (!info || !ui.state) return;
  const rows = await api(`/series/${encodeURIComponent(poi.id)}`);
  if (ui.selected !== poi || !rows.length) return;       // the selection changed while loading
  const now = rows[rows.length - 1];
  const sev = now.severity ?? 'normal';
  $('poi-sub').replaceChildren(ui.map.categoryText(poi.id), sevBadge(sev));

  const parts = [];
  let charts;
  let columns;
  if (info.type === 'stage') {
    const leave = trailing(rows.map((r) => r.leave_rate), 3);
    parts.push(el('div', { className: 'tiles' },
      tile('Public', num(now.count)),
      tile('Capacitate folosită', `${Math.round((now.count / info.capacity) * 100)}%`, `din ${num(info.capacity)}`),
      tile('Plecări pe minut', `${num(leave.at(-1), 1)}%`, now.expected_leave_rate == null ? '' : `normal ${num(now.expected_leave_rate, 1)}%`)));
    charts = [
      lineChart(rows, { key: 'crowd', title: 'Oameni la scenă', unit: '', observed: rows.map((r) => r.count),
        limits: [{ value: info.capacity, label: 'Capacitate' }] }),
      lineChart(rows, { key: 'leave', title: 'Procentul din public care pleacă pe minut (%), medie pe 3 minute', unit: '%',
        observed: leave, normal: rows.map((r) => r.expected_leave_rate) }),
    ];
    columns = [['Public', (r) => num(r.count)], ['Intrări', (r) => num(r.inflow)], ['Ieșiri', (r) => num(r.outflow)],
      ['Plecări %', (r) => num(r.leave_rate, 1)]];
  } else {
    const out = trailing(rows.map((r) => r.outflow), 5);
    const inn = trailing(rows.map((r) => r.inflow), 5);
    const normalNote = (v) => (v == null ? 'se învață…' : `normal ${num(v)}`);
    parts.push(el('div', { className: 'tiles' },
      tile('Ieșiri pe minut', num(out.at(-1)), normalNote(now.expected_out)),
      tile('Intrări pe minut', num(inn.at(-1)), normalNote(now.expected_in)),
      tile('Coadă', num(now.queue), now.queue ? `așteptare ${num(now.queue_wait_min, 1)} min` : 'fără așteptare')));
    charts = [
      lineChart(rows, { key: 'out', title: 'Ieșiri pe minut, medie pe 5 minute', unit: '/min', observed: out,
        normal: rows.map((r) => r.expected_out),
        band: rows.map((r) => (r.sigma_out == null ? 0 : (2 * r.sigma_out) / Math.sqrt(5))) }),
      lineChart(rows, { key: 'in', title: 'Intrări pe minut, medie pe 5 minute', unit: '/min', observed: inn,
        normal: rows.map((r) => r.expected_in) }),
    ];
    columns = [['Ieșiri', (r) => num(r.outflow)], ['Ieșiri normale', (r) => num(r.expected_out)], ['Intrări', (r) => num(r.inflow)],
      ['Aici', (r) => num(r.count)], ['Coadă', (r) => num(r.queue)]];
  }
  for (const c of charts) parts.push(...c);

  // the same numbers as a table, so nothing depends on hovering
  const table = el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Ora'), ...columns.map(([h]) => el('th', {}, h)), el('th', {}, 'Stare'))));
  const body = el('tbody');
  for (const r of rows.slice(-30).reverse()) {
    body.append(el('tr', {}, el('td', {}, r.ts), ...columns.map(([, f]) => el('td', {}, f(r))),
      el('td', {}, SEV_LABEL[r.severity ?? 'normal'])));
  }
  table.append(body);
  const details = el('details', { className: 'table-view', open: ui.tableOpen },
    el('summary', {}, 'Cifrele minut cu minut (ultimele 30 de minute)'), el('div', { className: 'scroll' }, table));
  details.addEventListener('toggle', () => { ui.tableOpen = details.open; });
  parts.push(details);

  $('poi-live').replaceChildren(...parts);
  for (const c of charts) c[2].restoreHover();

  const minute = ui.state.clock.minute;
  $('running').replaceChildren(...ui.scenarios.filter((s) => s.poi_id === poi.id && s.end > minute).map((s) => {
    const stop = el('button', { type: 'button' }, 'Elimină');
    stop.addEventListener('click', () => command(async () => {
      await api(`/scenarios/${encodeURIComponent(s.id)}`, { method: 'DELETE' });
      await loadScenarios();
    }));
    const state = s.start > minute ? 'începe la' : 'în desfășurare de la';
    return el('li', {}, `${INCIDENT_LABEL[s.kind]}: ${state} ${hhmm(s.start)}, se termină la ${hhmm(s.end)}`, stop);
  }));
}

/* --------------------------------------------------------------------- loop */

async function poll() {
  if (ui.busy) return;
  try {
    const state = await api('/state');
    const newMinute = state.clock.minute !== ui.state?.clock.minute;
    ui.state = state;
    renderClock(state.clock);
    renderMap(state);
    renderCounts(state.alerts);
    renderFeed(state.alerts);
    if (ui.tick % 3 === 0) { ui.allAlerts = await api('/alerts?status=all'); renderResolved(); }
    if (ui.tick % 10 === 0) await loadScenarios();
    if (ui.selected && newMinute) await renderPoi();
    ui.tick++;
    if (ui.offline) { ui.offline = false; $('status').textContent = ''; }
  } catch (err) {
    ui.offline = true;
    $('status').textContent = `Datele live nu sunt disponibile (${err.message}). Serverul rulează?`;
  }
}

async function loop() {
  await poll();
  setTimeout(loop, 1000);
}

async function start() {
  ui.map = window.OpsMap;
  ui.pois = new Map((await api('/pois')).map((p) => [p.id, p]));
  $('legend').replaceChildren(...Object.keys(SEV_LABEL).map((sev) =>
    el('li', {}, sevIcon(sev), el('strong', {}, SEV_LABEL[sev]), el('span', { className: 'hint', style: 'margin:0' }, SEV_HINT[sev]))));
  $('monitored').textContent = `Locuri monitorizate: ${ui.pois.size} din ${ui.map.pois.length}.`;
  ui.map.onSelect(onSelect);
  $('poi-close').addEventListener('click', () => ui.map.select(null));
  wireClock(await api('/clock'));
  loop();
}

if (window.OpsMap) start();
else window.addEventListener('ops-map-ready', start, { once: true });
