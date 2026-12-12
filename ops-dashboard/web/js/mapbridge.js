// The Live ops layer on the shared map (web/map, which this dashboard loads and never edits).
//
// It uses what the map publishes: window.NibiruMap { data, svg, extraRows } and the "mapready"
// event. The map has no way yet to select a place, hear about a selection or recolour a marker,
// so for those three this file reaches into the map page itself: a <g class="poi" data-id> per
// place with a <circle class="bg">, the class "sel" on the selected place, and the search list.
// They are marked WORKAROUND below; README.md lists what would replace them.
//
// It publishes  window.OpsMap = { pois, get, categoryText, colors, select, onSelect, setLive, clearLive }
// and fires "ops-map-ready" on window.
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  // the severity colours are the organizer dashboard's (css/ops.css, /ops/theme.css)
  const theme = getComputedStyle(document.documentElement);
  const color = (name, fallback) => theme.getPropertyValue(name).trim() || fallback;
  const COLORS = { normal: color('--green', '#2dd4bf'), info: color('--text-sub', '#c8cbd2'),
    warning: color('--amber', '#f5c26b'), critical: color('--red', '#ff7a7a') };
  const HALO = { info: 4, warning: 6, critical: 8 };          // screen px beyond the marker
  const SEVERITIES = ['info', 'warning', 'critical'];

  function start() {
    const map = window.NibiruMap;
    const D = map.data, svg = map.svg;
    const card = document.getElementById('card');
    const byId = new Map(D.pois.map((p) => [p.id, p]));
    const els = new Map([...svg.querySelectorAll('#pois .poi')].map((g) => [g.dataset.id, g]));
    const live = new Map();           // id -> { severity, text }
    const listeners = [];
    let selectedId = null;
    let shown = null;                 // the place the hover card shows

    /* -------------------------------------------------------------- selection */

    const currentSelection = () => svg.querySelector('#pois .poi.sel')?.dataset.id ?? null;

    // WORKAROUND (no onSelect): every way of selecting on the map ends in the "sel" class.
    new MutationObserver(() => {
      const id = currentSelection();
      if (id === selectedId) return;
      selectedId = id;
      // a selected place has its details in the right panel, so its pinned card stays small (ops.css)
      document.getElementById('stage').classList.toggle('has-selection', Boolean(id));
      for (const fn of listeners) fn(id ? byId.get(id) : null);
    }).observe(svg.querySelector('#pois'), { attributes: true, attributeFilter: ['class'], subtree: true });

    // WORKAROUND (no select): the map's "fly to" is only reachable through its search list.
    function flyTo(p) {
      const search = document.getElementById('search');
      const results = document.getElementById('results');
      const typed = search.value;
      search.value = p.name;
      search.dispatchEvent(new Event('input'));
      for (const li of results.children) {            // several stands can share a name
        if (!li.textContent.includes(p.name)) continue;
        li.click();
        if (currentSelection() === p.id) break;
      }
      search.value = typed;
      search.dispatchEvent(new Event('input'));
      return currentSelection() === p.id;
    }

    function select(id, { focus = false } = {}) {
      const p = id ? byId.get(id) : null;
      if (!p) {                                        // the map clears its selection on Escape
        if (currentSelection()) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        return;
      }
      if (focus && flyTo(p)) return;
      if (currentSelection() !== p.id) els.get(p.id)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }

    /* ------------------------------------------------------------- live layer */

    // WORKAROUND (no highlight): recolour the marker, add a halo, tint a stage's audience area.
    function paint(id, severity) {
      const g = els.get(id);
      const bg = g?.querySelector('circle.bg');
      if (!bg) return;
      g.classList.remove(...SEVERITIES.map((s) => `sev-${s}`));
      g.querySelector('.halo')?.remove();
      const area = svg.querySelector(`[data-stage="${id}"]`);
      if (severity === 'normal') {
        bg.setAttribute('fill', D.categories[byId.get(id).category].color);
        if (area) { area.style.fill = ''; area.style.opacity = ''; }
        return;
      }
      const shade = COLORS[severity];
      const r = Number(bg.getAttribute('r'));
      bg.setAttribute('fill', shade);
      g.classList.add(`sev-${severity}`);
      g.classList.toggle('small', r < 9);              // stands, bars and toilets also grow (ops.css)
      const halo = document.createElementNS(NS, 'circle');
      halo.setAttribute('class', 'halo');
      halo.setAttribute('r', r + HALO[severity]);
      halo.setAttribute('fill', shade);
      bg.before(halo);                                 // inside the marker, so it scales with it
      if (area) { area.style.fill = shade; area.style.opacity = '.3'; }
      g.parentNode.appendChild(g);                     // on top of its neighbours
    }

    // The live line in the hover card. The map asks extraRows for a place each time it draws
    // the card; that tells us which place it shows, and the line is added once the card is drawn.
    function liveLine() {
      const info = shown && live.get(shown.id);
      let line = card.querySelector('.live-line');
      if (!info) { line?.remove(); return; }
      if (!line) {
        line = document.createElement('div');
        line.className = 'live-line';
        line.append(document.createElement('span'), document.createElement('span'));
        line.firstChild.className = 'dot';
        card.querySelector('.hd')?.after(line);
      }
      line.firstChild.style.background = COLORS[info.severity];
      if (line.lastChild.textContent !== info.text) line.lastChild.textContent = info.text;
    }
    map.extraRows = (p) => { shown = p; queueMicrotask(liveLine); return []; };

    function setLive(id, info) {
      const before = live.get(id)?.severity ?? 'normal';
      const severity = info.severity ?? 'normal';
      live.set(id, { severity, text: info.text ?? '' });
      if (before !== severity) paint(id, severity);
      if (shown?.id === id && !card.hidden) liveLine();
    }

    function clearLive() {
      for (const [id, info] of live) if (info.severity !== 'normal') paint(id, 'normal');
      live.clear();
      liveLine();
    }

    function categoryText(id) {
      const p = byId.get(id);
      return p ? D.categories[p.category].label + (p.code ? `, ${p.code}` : '') : '';
    }

    window.OpsMap = {
      pois: D.pois, get: (id) => byId.get(id), categoryText, colors: COLORS,
      select, onSelect: (fn) => listeners.push(fn), setLive, clearLive,
    };
    window.dispatchEvent(new Event('ops-map-ready'));
  }

  if (window.NibiruMap) start();
  else window.addEventListener('mapready', start, { once: true });
})();
