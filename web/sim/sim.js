// Crowd simulation playback: one dot per simulated attendee, drawn on a canvas over the map.
// Tracks come from forecast/sim/simulate.py (window.NIBIRU_SIM); positions are interpolated
// along each walking path, so the playback can run at any speed and be scrubbed freely.
(() => {
  const S = window.NIBIRU_SIM;
  if (!S) {
    document.getElementById('simbox').innerHTML =
      '<p>No simulation data. Run <code>python forecast/sim/simulate.py</code> first.</p>';
    return;
  }
  const M = S.meta;
  const COLORS = { walk: '#ffffff', stage: '#e5007e', bar: '#7a1fa8', food: '#f08a3c', toilet: '#2f7de1', leisure: '#2aa876', idle: '#b9a7c2' };
  const LABELS = { walk: 'Walking', stage: 'At a stage', bar: 'Bar / café', food: 'Food', toilet: 'Toilets', leisure: 'Attractions & stands', idle: 'Waiting' };
  const STAGE_NAMES = { 'stage-A': 'Nibiru Arena', 'stage-B': 'Center Stage', 'stage-C': 'Berăria', 'stage-D': 'The Fool' };
  const kinds = M.kinds;

  // ---- decode tracks into flat typed arrays --------------------------------------------------
  // per segment: t0, t1, kind, first point index, point count, and (walks) cumulative lengths
  const nAgents = S.tracks.length;
  let nSeg = 0, nPts = 0;
  for (const tr of S.tracks) {
    for (let i = 0; i < tr.length;) { nSeg++; nPts += tr[i + 3]; i += 4 + 2 * tr[i + 3]; }
  }
  const segT0 = new Float32Array(nSeg), segT1 = new Float32Array(nSeg), segK = new Uint8Array(nSeg);
  const segP = new Uint32Array(nSeg), segN = new Uint16Array(nSeg);
  const px = new Float32Array(nPts), py = new Float32Array(nPts), cum = new Float32Array(nPts);
  const agentFirst = new Uint32Array(nAgents + 1);
  {
    let s = 0, p = 0;
    S.tracks.forEach((tr, a) => {
      agentFirst[a] = s;
      for (let i = 0; i < tr.length;) {
        const n = tr[i + 3];
        segT0[s] = tr[i] / 10; segT1[s] = tr[i + 1] / 10; segK[s] = tr[i + 2]; segP[s] = p; segN[s] = n;
        let acc = 0;
        for (let j = 0; j < n; j++) {
          px[p + j] = tr[i + 4 + 2 * j] / 10; py[p + j] = tr[i + 5 + 2 * j] / 10;
          if (j) acc += Math.hypot(px[p + j] - px[p + j - 1], py[p + j] - py[p + j - 1]);
          cum[p + j] = acc;
        }
        p += n; s++; i += 4 + 2 * n;
      }
    });
    agentFirst[nAgents] = s;
  }
  S.tracks = null; // free the raw arrays
  const cursor = new Uint32Array(nAgents); // current segment per agent (advances as time moves on)
  for (let a = 0; a < nAgents; a++) cursor[a] = agentFirst[a];

  // ---- playback state ------------------------------------------------------------------------
  let t = M.t_start, playing = false, speed = 5, lastFrame = null, lastT = -1;
  const canvas = document.getElementById('dots'), ctx = canvas.getContext('2d');
  const clockEl = document.getElementById('clock'), scrub = document.getElementById('scrub');
  scrub.min = M.t_start; scrub.max = M.t_end; scrub.value = t;
  document.getElementById('sim-day').textContent = M.day;

  const hhmm = m => { m = Math.floor(m) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  const binIndex = () => Math.max(0, Math.min(M.series.bins.length - 1, Math.floor((t - M.t_start) / 5)));

  // positions for the current time; returns counts per kind
  const xs = new Float32Array(nAgents), ys = new Float32Array(nAgents), ks = new Int8Array(nAgents);
  function locate() {
    const counts = new Array(kinds.length).fill(0);
    const back = t < lastT;
    for (let a = 0; a < nAgents; a++) {
      const lo = agentFirst[a], hi = agentFirst[a + 1];
      let s = back ? lo : cursor[a];
      while (s < hi && segT1[s] <= t) s++;
      cursor[a] = Math.min(s, hi - 1);
      if (s >= hi || segT0[s] > t) { ks[a] = -1; continue; } // not here yet / gone home
      const n = segN[s], p = segP[s];
      let x = px[p], y = py[p];
      if (n > 1) {
        const total = cum[p + n - 1];
        const d = total * (t - segT0[s]) / Math.max(segT1[s] - segT0[s], 1e-6);
        let j = 1;
        while (j < n - 1 && cum[p + j] < d) j++;
        const seg = cum[p + j] - cum[p + j - 1] || 1, f = (d - cum[p + j - 1]) / seg;
        x = px[p + j - 1] + (px[p + j] - px[p + j - 1]) * f;
        y = py[p + j - 1] + (py[p + j] - py[p + j - 1]) * f;
      }
      xs[a] = x; ys[a] = y; ks[a] = segK[s]; counts[segK[s]]++;
    }
    lastT = t;
    return counts;
  }

  function draw() {
    const view = window.NibiruMap?.view;
    if (!view) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const sx = w / view.w, sy = h / view.h;
    const r = Math.max(1.1, Math.min(3.2, 1.6 * sx)); // dot radius in px: 1.6 m, clamped
    const counts = locate();
    for (let k = 0; k < kinds.length; k++) {
      ctx.fillStyle = COLORS[kinds[k]];
      ctx.globalAlpha = kinds[k] === 'walk' ? 0.95 : 0.8;
      ctx.beginPath();
      for (let a = 0; a < nAgents; a++) {
        if (ks[a] !== k) continue;
        const X = (xs[a] - view.x) * sx, Y = (ys[a] - view.y) * sy;
        if (X < -4 || Y < -4 || X > w + 4 || Y > h + 4) continue;
        ctx.moveTo(X + r, Y);
        ctx.arc(X, Y, r, 0, 6.2832);
      }
      ctx.fill();
      if (kinds[k] === 'walk') { ctx.globalAlpha = 0.5; ctx.strokeStyle = '#6b0f73'; ctx.lineWidth = 0.6; ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
    updatePanel(counts);
  }

  // ---- side panel ----------------------------------------------------------------------------
  const ppa = M.people_per_agent;
  const legend = document.getElementById('legend'), stagesEl = document.getElementById('stages'), onsite = document.getElementById('onsite');
  legend.innerHTML = kinds.map(k => `<div class="k"><span class="d" style="background:${COLORS[k]};${k === 'walk' ? 'border:1px solid #6b0f73' : ''}"></span>${LABELS[k]}<span class="n" data-k="${k}"></span></div>`).join('');
  stagesEl.innerHTML = Object.keys(STAGE_NAMES).map(id => `<div class="stagebar" data-id="${id}"><div class="top"><b>${STAGE_NAMES[id]}</b><span class="pct"></span></div><div class="now"></div><div class="bar"><div class="fill"></div></div></div>`).join('');
  const slotsBy = {};
  for (const s of M.slots) (slotsBy[s.stage_id] ||= []).push(s);

  function updatePanel(counts) {
    clockEl.textContent = hhmm(t);
    scrub.value = t;
    const b = binIndex();
    const present = counts.reduce((x, y) => x + y, 0);
    onsite.innerHTML = `<b>${Math.round(present * ppa).toLocaleString('en')}</b> people on site · each dot ≈ ${ppa.toFixed(1)} people`;
    kinds.forEach((k, i) => { legend.querySelector(`[data-k="${k}"]`).textContent = Math.round(counts[i] * ppa).toLocaleString('en'); });
    for (const id of Object.keys(STAGE_NAMES)) {
      const el = stagesEl.querySelector(`[data-id="${id}"]`);
      const n = (M.series.poi[id] || [])[b] || 0, cap = M.stage_caps[id];
      const playing = (slotsBy[id] || []).find(s => s.t0 <= t && t < s.t1);
      const next = (slotsBy[id] || []).find(s => s.t0 > t);
      el.querySelector('.now').textContent = playing ? `▶ ${playing.artist} until ${playing.end}` : next ? `next: ${next.artist} at ${next.start}` : 'done for tonight';
      el.querySelector('.pct').textContent = `${n.toLocaleString('en')} / ${cap.toLocaleString('en')}`;
      el.querySelector('.fill').style.width = `${Math.min(100, n / cap * 100)}%`;
      el.classList.toggle('over', n > cap);
    }
  }

  // hover cards on the map show the forecast crowd at this moment
  const hook = () => {
    window.NibiruMap.extraRows = p => {
      const series = M.series.poi[p.id];
      if (!series) return [];
      const n = series[binIndex()];
      const cap = p.capacity ? ` · ${Math.round(n / p.capacity * 100)}% of capacity` : '';
      const peak = Math.max(...series), at = M.series.bins[series.indexOf(peak)];
      return [[`At ${hhmm(t)}`, `<b>${n.toLocaleString('en')}</b> people${cap}`],
              ['Tonight’s peak', `${peak.toLocaleString('en')} at ${hhmm(at)}`]];
    };
    draw();
  };
  if (window.NibiruMap) hook(); else window.addEventListener('mapready', hook);
  window.addEventListener('mapview', () => draw());
  window.addEventListener('resize', () => draw());

  // ---- controls ------------------------------------------------------------------------------
  const playBtn = document.getElementById('play');
  const setPlaying = on => { playing = on; playBtn.textContent = on ? '❚❚' : '▶'; lastFrame = null; if (on) requestAnimationFrame(tick); };
  playBtn.addEventListener('click', () => { if (t >= M.t_end) t = M.t_start; setPlaying(!playing); });
  document.getElementById('speed').addEventListener('change', e => { speed = +e.target.value; });
  scrub.addEventListener('input', () => { t = +scrub.value; draw(); });
  window.addEventListener('keydown', e => {
    if (e.code === 'Space' && e.target.tagName !== 'INPUT') { e.preventDefault(); playBtn.click(); }
  });
  function tick(now) {
    if (!playing) return;
    if (lastFrame !== null) t = Math.min(M.t_end, t + (now - lastFrame) / 1000 * speed);
    lastFrame = now;
    draw();
    if (t >= M.t_end) { setPlaying(false); return; }
    requestAnimationFrame(tick);
  }
  // start at 18:00, when the Arena opens
  t = M.t_start + 180;
  window.NibiruSim = { get t() { return t; }, set t(v) { t = v; draw(); }, play: () => setPlaying(true), pause: () => setPlaying(false) };
})();
