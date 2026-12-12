// Nibiru 2026 interactive map. Everything is drawn from data/map/nibiru_map.json
// (metres, official-map orientation); the official image is only an optional underlay.
(() => {
  const DATA_URL = '../../data/map/nibiru_map.json';
  const WALK_URL = '../../data/map/walk_times.json';
  const IMG_URL = '../../data/map/harta-oficiala-nibiru.webp';
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.getElementById('map');
  const card = document.getElementById('card');
  const coords = document.getElementById('coords');

  // marker look per category: radius in screen px, glyph
  const STYLE = {
    stage: { r: 13, fs: 13 }, experience: { r: 9 }, sport: { r: 9 }, music: { r: 9 },
    food: { r: 6.2 }, cafe: { r: 6.2 }, bar: { r: 7, glyph: 'cup' }, fashion: { r: 5.6 },
    partner: { r: 7 }, toilet: { r: 8, text: 'WC' }, medical: { r: 6.5, text: '+' },
    service: { r: 5.5 }, gate: { r: 11, text: '➜' }, transport: { r: 9 }, camping: { r: 9, text: '⛺' },
  };
  const SUBTEXT = { topup: '$', atm: '€', police: 'M', help: 'i', cups: '♻', locker: '🔒', tickets: 'T',
    shop: '♥', vip: 'V', checkin: '✓' };
  const OUT_TEXT = { 'out-parking': 'P', 'out-bus': 'Bus', 'out-heliport': 'H', 'out-train': 'Tren', 'out-town': '⌂' };
  const GROUPS = [
    ['Stages', ['stage']], ['Experiences', ['experience', 'sport', 'music']], ['Food', ['food']],
    ['Cafés', ['cafe']], ['Bars', ['bar']], ['Fashion', ['fashion']], ['Partners', ['partner']],
    ['Toilets', ['toilet']], ['Medical', ['medical']], ['Services', ['service']], ['Gates', ['gate']],
    ['Outside', ['transport', 'camping']],
  ];
  const NAMED = new Set(['stage', 'gate', 'experience', 'sport', 'music', 'transport', 'camping']);

  let D, W, vb, full, poiEls = new Map(), selected = null, overlayImg;

  const el = (tag, attrs = {}, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  };
  const ptsAttr = pts => pts.map(p => p.join(',')).join(' ');
  const rng = (seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(42);

  // Data comes from data/map/nibiru_map.js (works from file://); fetch the JSON only if it is missing.
  const load = window.NIBIRU_MAP && window.NIBIRU_WALK
    ? Promise.resolve([window.NIBIRU_MAP, window.NIBIRU_WALK])
    : Promise.all([fetch(DATA_URL).then(r => r.json()), fetch(WALK_URL).then(r => r.json())]);
  load
    .then(([d, w]) => { D = d; W = w; W.index = new Map(w.ids.map((id, i) => [id, i])); build(); })
    .catch(err => {
      document.getElementById('stage').innerHTML =
        `<p style="padding:24px">Could not load the map data (${err}). Run <code>python data/map/build_map.py</code> to generate <code>data/map/nibiru_map.js</code>.</p>`;
    });

  function build() {
    const { width_m: Wm, height_m: Hm } = D.meta;
    full = { x: 0, y: 0, w: Wm, h: Hm };
    const defs = el('defs', {}, svg);
    // clip that hides the official map's legend when the underlay is on
    const clip = el('clipPath', { id: 'no-legend' }, defs);
    el('path', { d: `M0 0H${Wm}V${Hm}H0Z M45 152.5V497.5H330V152.5Z`, 'clip-rule': 'evenodd' }, clip);
    const pat = el('pattern', { id: 'stripes', width: 6, height: 6, patternUnits: 'userSpaceOnUse' }, defs);
    el('rect', { width: 6, height: 6, fill: '#d7d4cf' }, pat);
    el('rect', { width: 1, height: 3, x: 2.5, y: 1.5, fill: '#fff', opacity: .8 }, pat);

    const gGround = el('g', { id: 'ground' }, svg);
    el('rect', { class: 'a-field', x: -200, y: -200, width: Wm + 400, height: Hm + 400 }, gGround);
    const order = ['sea', 'beach', 'camping', 'road', 'parking', 'helipad', 'site', 'lawn', 'plaza', 'venue',
      'stalls', 'audience', 'building', 'stage'];
    const areas = [...D.areas].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
    for (const a of areas) {
      const cls = `a-${a.kind}`;
      const node = a.circle
        ? el('circle', { cx: a.circle.x, cy: a.circle.y, r: a.circle.r, class: cls }, gGround)
        : el('polygon', { points: ptsAttr(a.polygon), class: cls }, gGround);
      if (a.kind === 'parking') node.setAttribute('fill', 'url(#stripes)');
      if (a.kind === 'audience') node.dataset.stage = a.id.replace('-audience', '');
      if (a.kind === 'helipad') {
        el('text', { x: a.circle.x, y: a.circle.y + 4, 'font-size': 12, 'text-anchor': 'middle',
          fill: '#b9b4ad', 'font-weight': 800 }, gGround).textContent = 'H';
      }
    }
    // railway
    const [r0, r1] = D.decor.railway;
    el('line', { x1: r0[0], y1: r0[1], x2: r1[0], y2: r1[1], class: 'rail' }, gGround);
    el('line', { x1: r0[0], y1: r0[1], x2: r1[0], y2: r1[1], class: 'rail-ties' }, gGround);
    // camping tents (decorative grid)
    for (let y = 18; y < 80; y += 9) for (let x = 400; x < 640; x += 7.5) {
      if (rng() < .82) el('rect', { x, y, width: 4.6, height: 3.4, rx: .8, class: 'camp-tent' }, gGround);
    }
    // planets, tents, domes
    for (const p of D.decor.planets) el('circle', { cx: p.x, cy: p.y, r: p.r, fill: p.color, class: 'planet' }, gGround);
    for (const t of D.decor.tents) el('circle', { cx: t.x, cy: t.y, r: t.r, fill: t.color, class: 'planet' }, gGround);
    // tree belts
    for (const belt of D.decor.tree_belts) {
      for (let i = 0; i < belt.length - 1; i++) {
        const [x1, y1] = belt[i], [x2, y2] = belt[i + 1];
        const len = Math.hypot(x2 - x1, y2 - y1);
        for (let s = 0; s < len; s += 4.2) {
          const t = s / len, j = () => (rng() - .5) * 5;
          el('circle', { cx: x1 + (x2 - x1) * t + j(), cy: y1 + (y2 - y1) * t + j(), r: 1.8 + rng() * 1.8,
            class: rng() < .35 ? 'tree d' : 'tree' }, gGround);
        }
      }
    }
    for (const z of D.decor.ziplines) {
      el('line', { x1: z.from[0], y1: z.from[1], x2: z.to[0], y2: z.to[1], class: 'zip' }, gGround);
    }
    for (const l of D.decor.labels) {
      const t = el('text', { x: l.x, y: l.y, class: 'lbl-place', 'font-size': l.size * .9 }, gGround);
      if (l.rotate) t.setAttribute('transform', `rotate(${l.rotate} ${l.x} ${l.y})`);
      t.textContent = l.text;
    }

    // official map underlay (legend clipped away)
    overlayImg = el('image', { href: IMG_URL, x: 0, y: 0, width: Wm, height: Hm, opacity: 0,
      'clip-path': 'url(#no-legend)', preserveAspectRatio: 'none', style: 'pointer-events:none' }, svg);

    // walkway graph
    const gWalk = el('g', { class: 'walk' }, svg);
    const N = new Map(D.graph.nodes.map(n => [n.id, n]));
    for (const e of D.graph.edges) {
      const a = N.get(e.a), b = N.get(e.b);
      el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, gWalk);
    }
    for (const p of D.pois) {
      const n = N.get(p.node);
      if (n && p.node !== p.id) el('line', { x1: p.x, y1: p.y, x2: n.x, y2: n.y, class: 'link' }, gWalk);
    }
    for (const n of D.graph.nodes) el('circle', { cx: n.x, cy: n.y, r: 1 }, gWalk);

    // POI markers, small ones first so stages sit on top
    const gPoi = el('g', { id: 'pois' }, svg);
    const pois = [...D.pois].sort((a, b) => (STYLE[a.category].r) - (STYLE[b.category].r));
    for (const p of pois) drawPoi(p, gPoi);

    buildPanel();
    setView({ x: 330, y: 70, w: 600, h: 440 });
    bindView();
    // small API for pages layered on top of the map (e.g. the crowd simulation)
    window.NibiruMap = { data: D, get view() { return vb; }, svg, extraRows: null };
    window.dispatchEvent(new CustomEvent('mapready'));
  }

  function drawPoi(p, parent) {
    const st = STYLE[p.category];
    const color = D.categories[p.category].color;
    const g = el('g', { class: 'poi', transform: `translate(${p.x} ${p.y})` }, parent);
    g.dataset.id = p.id;
    const m = el('g', { class: 'm' }, g);
    el('circle', { r: st.r, fill: color, class: 'bg' }, m);
    let txt = st.text || p.code || '';
    if (p.subcategory) txt = SUBTEXT[p.subcategory] ?? txt;
    if (OUT_TEXT[p.id]) txt = OUT_TEXT[p.id];
    if (st.glyph === 'cup') {
      el('path', { d: 'M-3.4-3.6H3.4L2.2 3.4H-2.2Z M-2.6-1.2H2.6', fill: 'none', stroke: '#fff',
        'stroke-width': 1.3, 'stroke-linejoin': 'round' }, m);
    } else if (txt) {
      const fs = st.fs || Math.min(st.r * (txt.length > 2 ? .78 : txt.length > 1 ? 1.0 : 1.25), 12);
      el('text', { 'font-size': fs }, m).textContent = txt;
    }
    if (NAMED.has(p.category)) {
      const short = p.name.replace(/^Acces rapid – /, 'Acces rapid ').replace(/ \(.*\)$/, '');
      const major = p.category === 'stage' || p.category === 'gate' || p.type === 'outside';
      const t = el('text', { class: major ? 'name' : 'name minor', y: st.r + 9,
        'font-size': p.category === 'stage' ? 12 : 10 }, m);
      t.textContent = short;
    }
    g.addEventListener('mouseenter', ev => { if (!selected) showCard(p, ev); hlStage(p, true); });
    g.addEventListener('mousemove', ev => { if (!selected) placeCard(ev.clientX, ev.clientY); });
    g.addEventListener('mouseleave', () => { if (!selected) hideCard(); hlStage(p, false); });
    g.addEventListener('click', ev => { ev.stopPropagation(); select(p); });
    poiEls.set(p.id, g);
  }

  function hlStage(p, on) {
    const a = svg.querySelector(`[data-stage="${p.id}"]`);
    if (a) a.classList.toggle('hl', on);
  }

  // ---- hover card --------------------------------------------------------
  const walk = (a, b) => W.minutes[W.index.get(a)][W.index.get(b)];
  function nearest(fromId, cat) {
    let best = null;
    for (const q of D.pois) {
      if (q.category !== cat || q.id === fromId || /VIP/.test(q.name)) continue;
      const t = walk(fromId, q.id);
      if (!best || t < best.t) best = { t, q };
    }
    return best;
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtMin = t => t < 1 ? '< 1 min' : `${Math.round(t)} min`;

  function showCard(p, ev) {
    const cat = D.categories[p.category];
    const rows = [];
    if (p.capacity != null) {
      rows.push(['Capacity', `~${p.capacity.toLocaleString('en')} people <span class="est">(${esc(p.capacity_basis || 'estimate')})</span>`]);
    }
    if (p.area_m2) rows.push(['Audience area', `${p.area_m2.toLocaleString('en')} m²`]);
    if (p.type !== 'outside') {
      rows.push(['Walk from gates', `NW ${fmtMin(walk('gate-NW', p.id))} · SE ${fmtMin(walk('gate-SE', p.id))}`]);
      if (p.category !== 'toilet') {
        const t = nearest(p.id, 'toilet');
        if (t) rows.push(['Nearest toilets', fmtMin(t.t)]);
      }
      if (p.category !== 'bar') {
        const b = nearest(p.id, 'bar');
        if (b) rows.push(['Nearest bar', `${fmtMin(b.t)} · ${esc(b.q.name.replace('Bar – ', ''))}`]);
      }
    }
    if (window.NibiruMap?.extraRows) rows.unshift(...window.NibiruMap.extraRows(p));
    rows.push(['Position', `${p.x.toFixed(0)} m, ${p.y.toFixed(0)} m · ${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`]);
    const badge = p.code || (STYLE[p.category].text ?? '');
    card.innerHTML = `
      <div class="hd"><div class="badge" style="background:${cat.color}">${esc(badge)}</div>
      <div><div class="cat">${esc(cat.label)}${p.code ? ' · ' + esc(p.code) : ''}</div><h3>${esc(p.name)}</h3></div></div>
      ${p.description ? `<p class="desc">${esc(p.description)}</p>` : ''}
      <dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      <div class="est" style="margin-top:6px">id <code>${esc(p.id)}</code></div>`;
    card.hidden = false;
    if (ev) placeCard(ev.clientX, ev.clientY);
  }
  function placeCard(cx, cy) {
    const host = svg.getBoundingClientRect();
    const w = card.offsetWidth, h = card.offsetHeight;
    let x = cx - host.left + 16, y = cy - host.top + 16;
    if (x + w > host.width - 8) x = cx - host.left - w - 16;
    if (y + h > host.height - 8) y = Math.max(8, cy - host.top - h - 16);
    card.style.left = `${x}px`; card.style.top = `${y}px`;
  }
  function hideCard() { card.hidden = true; }

  function select(p) {
    if (selected) poiEls.get(selected.id)?.classList.remove('sel');
    selected = p;
    if (!p) { hideCard(); return; }
    poiEls.get(p.id).classList.add('sel');
    showCard(p);
    placeAtPoi(p);
  }
  function placeAtPoi(p) {
    const r = svg.getBoundingClientRect();
    const sx = r.left + (p.x - vb.x) / vb.w * r.width, sy = r.top + (p.y - vb.y) / vb.h * r.height;
    placeCard(sx, sy);
  }

  // ---- panel ---------------------------------------------------------------
  function buildPanel() {
    const box = document.getElementById('filters');
    for (const [label, cats] of GROUPS) {
      const n = D.pois.filter(p => cats.includes(p.category)).length;
      const color = D.categories[cats[0]].color;
      const lab = document.createElement('label');
      lab.className = 'chip';
      lab.style.color = color;
      lab.innerHTML = `<input type="checkbox" checked><span class="sw"></span><span class="lbl">${label}</span><span class="n">${n}</span>`;
      lab.querySelector('input').addEventListener('change', e => {
        for (const p of D.pois) if (cats.includes(p.category)) poiEls.get(p.id).classList.toggle('off', !e.target.checked);
      });
      box.appendChild(lab);
    }
    const tog = (id, cls, invert) => document.getElementById(id).addEventListener('change', e =>
      svg.classList.toggle(cls, invert ? !e.target.checked : e.target.checked));
    tog('t-walk', 'show-walk'); tog('t-cap', 'show-cap'); tog('t-labels', 'hide-labels', true);
    const op = document.getElementById('overlay-op');
    document.getElementById('t-overlay').addEventListener('change', e => {
      op.disabled = !e.target.checked;
      overlayImg.setAttribute('opacity', e.target.checked ? op.value / 100 : 0);
    });
    op.addEventListener('input', () => overlayImg.setAttribute('opacity', op.value / 100));

    const search = document.getElementById('search'), results = document.getElementById('results');
    search.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      results.innerHTML = '';
      for (const g of poiEls.values()) g.classList.remove('dim');
      if (!q) return;
      const hits = D.pois.filter(p => p.name.toLowerCase().includes(q) || (p.code || '').toLowerCase() === q
        || D.categories[p.category].label.toLowerCase().includes(q));
      const hitIds = new Set(hits.map(h => h.id));
      for (const [id, g] of poiEls) g.classList.toggle('dim', !hitIds.has(id));
      for (const p of hits.slice(0, 40)) {
        const li = document.createElement('li');
        li.innerHTML = `<span class="dot" style="background:${D.categories[p.category].color}"></span>${esc(p.name)}<small>${esc(p.code || '')}</small>`;
        li.addEventListener('click', () => flyTo(p));
        results.appendChild(li);
      }
    });
    search.addEventListener('keydown', e => {
      if (e.key === 'Enter') results.firstChild?.click();
      if (e.key === 'Escape') { search.value = ''; search.dispatchEvent(new Event('input')); }
    });
    const g = D.meta.georef;
    document.getElementById('meta').innerHTML =
      `${D.pois.length} places · ${D.graph.edges.length} walkway segments<br>
       Scale ${D.meta.m_per_official_px} m per official-map pixel, from the satellite image
       (fit ${g.fit_scale_m_per_px}). Map "up" points ${g.map_up_bearing_deg}° east of north.<br>
       Capacities are estimates.`;
  }

  function flyTo(p) {
    const w = 140, h = w * svg.clientHeight / svg.clientWidth;
    setView({ x: p.x - w / 2, y: p.y - h / 2, w, h });
    select(p);
  }

  // ---- pan & zoom ----------------------------------------------------------
  function setView(v) {
    const aspect = svg.clientHeight / svg.clientWidth || .7;
    const fitW = v.h != null ? Math.max(v.w, v.h / aspect) : v.w;
    const w = Math.min(Math.max(fitW, 35), 1300);
    const h = w * aspect;
    const cx = v.x + v.w / 2, cy = v.y + (v.h ?? v.w * aspect) / 2;
    vb = { x: cx - w / 2, y: cy - h / 2, w, h };
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    const k = vb.w / svg.clientWidth; // metres per screen pixel
    svg.style.setProperty('--k', k);
    svg.classList.toggle('zoomed', k < 0.42);
    if (selected) placeAtPoi(selected);
    window.dispatchEvent(new CustomEvent('mapview', { detail: vb }));
  }
  function toMap(cx, cy) {
    const r = svg.getBoundingClientRect();
    return [vb.x + (cx - r.left) / r.width * vb.w, vb.y + (cy - r.top) / r.height * vb.h];
  }
  function zoomAt(f, cx, cy) {
    const [mx, my] = toMap(cx, cy);
    const w = Math.min(Math.max(vb.w * f, 35), 1300);
    const s = w / vb.w;
    setView({ x: mx - (mx - vb.x) * s, y: my - (my - vb.y) * s, w, h: vb.h * s });
  }
  function bindView() {
    svg.addEventListener('wheel', e => { e.preventDefault(); zoomAt(Math.pow(1.0015, e.deltaY), e.clientX, e.clientY); }, { passive: false });
    let drag = null;
    svg.addEventListener('pointerdown', e => {
      if (e.target.closest('.poi')) return;
      drag = { x: e.clientX, y: e.clientY, vb: { ...vb }, moved: false };
      svg.setPointerCapture(e.pointerId);
    });
    svg.addEventListener('pointermove', e => {
      const [mx, my] = toMap(e.clientX, e.clientY);
      coords.textContent = `${mx.toFixed(0)} m, ${my.toFixed(0)} m · view ${vb.w.toFixed(0)} m wide`;
      if (!drag) return;
      const r = svg.getBoundingClientRect();
      const dx = (e.clientX - drag.x) / r.width * vb.w, dy = (e.clientY - drag.y) / r.height * vb.h;
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 3) { drag.moved = true; svg.classList.add('dragging'); }
      setView({ ...drag.vb, x: drag.vb.x - dx, y: drag.vb.y - dy });
    });
    svg.addEventListener('pointerup', () => {
      if (drag && !drag.moved) select(null);
      drag = null; svg.classList.remove('dragging');
    });
    document.getElementById('hud').addEventListener('click', e => {
      const z = e.target.dataset.zoom;
      const r = svg.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (z === 'in') zoomAt(1 / 1.5, cx, cy);
      if (z === 'out') zoomAt(1.5, cx, cy);
      if (z === 'reset') setView({ x: 330, y: 70, w: 600, h: 440 });
    });
    window.addEventListener('resize', () => setView(vb));
    window.addEventListener('keydown', e => { if (e.key === 'Escape') select(null); });
  }
})();
