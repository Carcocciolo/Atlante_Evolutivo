/* ============================================================
   geo.js — globo 3D (proiezione ortografica d3-geo), luoghi
   geografici, raggruppamento dei vetrini per vicinanza sullo
   schermo, archi geodetici evolutivi.

   Regola d'oro: ogni vetrino sta sul proprio luogo. I vetrini di
   un luogo si dispongono a spirale attorno al suo perno (che
   resta sempre sulle coordinate vere) e ruotano con il globo.
   Quando due luoghi sono troppo vicini per lo schermo corrente
   non si spingono via a forza: si raccolgono in una pila unica,
   che si apre ingrandendo (tocco sulla pila o zoom).
   ============================================================ */
import { state, CONFIG, RM, clamp, markDirty, msg } from './data.js';
import { getThemeTokens, getResolvedTheme, registerThemeHook } from './theme.js';

export const GEO_HUBS = [
  { id: 'kauai',     label: 'Kauai, Hawaii',             lon: -159.52, lat: 22.09 },
  { id: 'solnhofen', label: 'Solnhofen (Baviera)',       lon: 10.99,   lat: 48.89 },
  { id: 'berlino',   label: 'Berlino (Naturkunde)',      lon: 13.38,   lat: 52.53 },
  { id: 'sassonia',  label: 'Bassa Sassonia',            lon: 9.73,    lat: 52.37 },
  { id: 'simbruini', label: 'Monti Simbruini (Italia)',  lon: 13.28,   lat: 41.91 },
  { id: 'oulu',      label: 'Oulu (Finlandia)',          lon: 25.47,   lat: 65.01 },
  { id: 'italia',    label: 'Italia (areale pettirosso)', lon: 12.50,   lat: 42.50 },
  { id: 'fujian',    label: 'Fujian (Cina)',             lon: 118.10,  lat: 26.00 },
  { id: 'broome',    label: 'Broome (Australia)',        lon: 122.23,  lat: -17.96 }
];
const HUB_BY_ID = new Map(GEO_HUBS.map(h => [h.id, h]));
const GOLDEN = 2.39996;

const GEO_ARCS = [
  ['solnhofen', 'berlino'],
  ['solnhofen', 'fujian'],
  ['fujian', 'broome'],
  ['simbruini', 'oulu'],
  ['italia', 'kauai']
];

/** Zoom oltre il quale i luoghi vicini non si raccolgono più in una pila ma si aprono insieme. */
export const K_JOIN = 22;
const K_STEPS = [1.5, 2.2, 3, 4, 5.5, 7.5, 10, 14, 18, K_JOIN];

export function assignGeoHub(r) {
  const cat = (r.category || '').toLowerCase();
  const blob = `${r.subject || ''} ${r.notes || ''} ${r.source || ''} ${r.category || ''}`.toLowerCase();
  const has = (...k) => k.some(x => blob.includes(x));
  let hubId, geoStatus = 'esatto';

  if (cat.includes('grilli') || has('grillo', 'teleogryllus', 'gryllus')) {
    hubId = 'kauai'; geoStatus = 'inferito';
  } else if (cat.includes('pettirossi') || has('pettirosso', 'erithacus')) {
    if (has('oulu')) hubId = 'oulu';
    else if (has('simbruini', 'parchilazio')) hubId = 'simbruini';
    else { hubId = 'italia'; geoStatus = 'inferito'; }
  } else if (has('fujianvenator', 'fujian')) hubId = 'fujian';
  else if (has('dinosaurcoast', 'broome')) hubId = 'broome';
  else if (has('bassa sassonia')) hubId = 'sassonia';
  else if (has('berlino', 'berlin')) hubId = 'berlino';
  else if (has('solnhofen', 'bavarica')) hubId = 'solnhofen';
  else { hubId = 'solnhofen'; geoStatus = 'inferito'; }

  const hub = HUB_BY_ID.get(hubId);
  return { hubId, siteName: hub.label, lon: hub.lon, lat: hub.lat, geoStatus };
}

export function assignHubRanks(items) {
  const groups = new Map();
  for (const it of items) {
    if (!groups.has(it.hubId)) groups.set(it.hubId, []);
    groups.get(it.hubId).push(it);
  }
  for (const g of groups.values()) {
    g.sort((a, b) => (a.cat < b.cat ? -1 : a.cat > b.cat ? 1 : 0));
    g.forEach((it, r) => { it.hubRank = r; it.hubSize = g.length; });
  }
  cache.key = '';
}

/* ---------- dimensioni ---------- */

/** Lato del vetrino: cresce piano con lo zoom, più piccolo sugli schermi stretti. */
export const geoThumbSize = k => {
  const base = state.W <= 760 ? 25 : 33;
  return base * (1 + 0.1 * Math.log2(clamp(k, 0.7, 40)));
};

/** Raggio del globo in pixel a zoom 1. */
export const globeR0 = () => Math.min(state.W, state.H) * (state.W <= 760 ? 0.43 : 0.38);
export const globeRadius = k => globeR0() * k;

/** Porta una longitudine alla copia (±360°) più vicina a un riferimento: niente giri a vuoto. */
export const nearestLon = (target, ref) => target + 360 * Math.round((ref - target) / 360);

/* ---------- proiezione ortografica (con cache) ---------- */
let pc = { key: '', p: null };

function projection(c) {
  const d3 = window.d3;
  if (!d3 || typeof d3.geoOrthographic !== 'function') return null;
  const { W, H } = state;
  const key = `${W}|${H}|${c.lon}|${c.lat}|${c.k}|${c.x}|${c.y}`;
  if (pc.key === key) return pc.p;
  const p = d3.geoOrthographic()
    .rotate([-c.lon, -c.lat, 0])
    .scale(globeRadius(c.k))
    .translate([W / 2 + c.x, H / 2 + c.y])
    .clipAngle(90);
  pc = { key, p };
  return p;
}

export function screenToGeo(px, py, c = state.camGeo) {
  const p = projection(c);
  if (!p || typeof p.invert !== 'function') return null;
  try {
    const pt = p.invert([px, py]);
    if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return null;
    if (Math.hypot(px - (state.W / 2 + c.x), py - (state.H / 2 + c.y)) > globeRadius(c.k)) return null;
    return { lon: pt[0], lat: pt[1] };
  } catch (_) {
    return null;
  }
}

/** Posizione a schermo di un punto: sx/sy, distanza angolare dal centro (rad) e visibilità `front` 0…1. */
export function geoToScreen(lon, lat, c = state.camGeo, out = {}) {
  const d3 = window.d3;
  const p = projection(c);
  const d = d3 && d3.geoDistance ? d3.geoDistance([c.lon, c.lat], [lon, lat]) : Math.PI;
  const pt = p && p([lon, lat]);
  if (pt && Number.isFinite(pt[0])) { out.sx = pt[0]; out.sy = pt[1]; }
  else { out.sx = out.sy = -9999; }
  out.d = d;
  // piena sul davanti, sfuma vicino all'orizzonte, nulla dietro il globo
  out.front = pt ? clamp((1.5 - d) / 0.32, 0, 1) : 0;
  return out;
}

/* ============================================================
   layout: perni, pile e ventagli di vetrini
   ============================================================ */
const slotPos = (i, size) => {
  const r = 0.76 * size * Math.sqrt(i + 1.6);
  const a = i * GOLDEN;
  return [Math.cos(a) * r, Math.sin(a) * r * 0.88];
};
const fanRadius = (n, size) => 0.76 * size * Math.sqrt(n + 0.6);

const cache = { key: '', L: null };
const mergedPrev = new Set();   // luoghi che al passo precedente stavano in un gruppo: isteresi anti-sfarfallio

/**
 * Calcola come si dispongono i luoghi per una camera. `probe` = calcolo ipotetico
 * (per sapere dove zoomare): non usa né altera la cache né l'isteresi.
 */
export function layoutGeo(cam = state.camGeo, size = geoThumbSize(cam.k), opts = {}) {
  const { probe = false } = opts;
  const selIt = state.sel >= 0 ? state.items[state.sel] : null;
  const force = opts.force !== undefined ? opts.force : (selIt ? selIt.hubId : null);

  const byId = new Map();
  let sig = '';
  for (const it of state.items) {
    let h = byId.get(it.hubId);
    if (!h) byId.set(it.hubId, h = { id: it.hubId, hub: HUB_BY_ID.get(it.hubId), items: [], nVis: 0 });
    h.items.push(it);
    if (it.vis) h.nVis++;
  }
  for (const h of byId.values()) sig += `${h.id}:${h.nVis},`;

  const key = `${state.W}|${state.H}|${cam.lon.toFixed(3)}|${cam.lat.toFixed(3)}|${cam.k.toFixed(4)}|${cam.x.toFixed(1)}|${cam.y.toFixed(1)}|${size.toFixed(2)}|${force}|${sig}`;
  if (!probe && cache.L && cache.key === key) return cache.L;

  // 1. perni sul globo
  const hubs = [];
  for (const h of byId.values()) {
    if (!h.nVis) continue;
    const p = geoToScreen(h.hub.lon, h.hub.lat, cam, {});
    h.x = p.sx; h.y = p.sy; h.d = p.d; h.front = p.front;
    h.R = fanRadius(h.nVis, size) + size * 0.62;
    h.gi = -1;
    hubs.push(h);
  }

  // 2. si raccolgono i luoghi che si toccherebbero sullo schermo (union-find)
  const live = hubs.filter(h => h.front > 0.02);
  const par = live.map((_, i) => i);
  const root = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      const k = (!probe && mergedPrev.has(a.id) && mergedPrev.has(b.id)) ? 1.05 : 0.85;
      if (Math.hypot(a.x - b.x, a.y - b.y) <= (a.R + b.R) * k) par[root(i)] = root(j);
    }
  }
  const bucket = new Map();
  live.forEach((h, i) => {
    const r = root(i);
    if (!bucket.has(r)) bucket.set(r, []);
    bucket.get(r).push(h);
  });

  // 3. gruppi: aperti (ventaglio) o raccolti (pila)
  const groups = [];
  const byHub = new Map();
  const slot = new Map();
  for (const members of bucket.values()) {
    members.sort((a, b) => b.nVis - a.nVis || (a.id < b.id ? -1 : 1));
    let n = 0, sx = 0, sy = 0, front = 0;
    for (const h of members) { n += h.nVis; sx += h.x * h.nVis; sy += h.y * h.nVis; front = Math.max(front, h.front); }
    const multi = members.length > 1;
    const expanded = !multi || cam.k >= K_JOIN || (force != null && members.some(h => h.id === force));
    const g = {
      key: members.map(h => h.id).sort().join('+'),
      hubs: members, n, cx: sx / n, cy: sy / n, front, expanded,
      d: Math.min(...members.map(h => h.d)),
      R: expanded ? fanRadius(n, size) + size * 0.62 : size * 1.1,
      bottom: size * 0.78, size
    };
    if (expanded) {
      let i = 0;
      for (const h of members) {
        const vis = h.items.filter(it => it.vis).sort((a, b) => a.hubRank - b.hubRank);
        for (const it of vis) {
          const s = slotPos(i++, size);
          slot.set(it, s);
          if (s[1] + size * 0.78 > g.bottom) g.bottom = s[1] + size * 0.78;
        }
      }
      for (const h of members) for (const it of h.items) if (!it.vis) slot.set(it, slotPos(i++, size));
    }
    g.title = expanded
      ? members.slice(0, 2).map(h => h.hub.label).join(' · ') + (members.length > 2 ? ` +${members.length - 2}` : '')
      : members[0].hub.label + (multi ? ` +${members.length - 1}` : '');
    g.sub = `${n} ${n === 1 ? 'vetrino' : 'vetrini'}` + (!expanded && multi ? ` · ${members.length} luoghi` : '');
    groups.push(g);
    for (const h of members) { byHub.set(h.id, g); h.gi = groups.length - 1; }
  }

  const L = { groups, byHub, slot, size, hubs, hubById: new Map(hubs.map(h => [h.id, h])) };
  if (!probe) {
    mergedPrev.clear();
    for (const g of groups) if (g.hubs.length > 1) for (const h of g.hubs) mergedPrev.add(h.id);
    cache.key = key; cache.L = L;
  }
  return L;
}

/** Pila (gruppo raccolto) sotto il puntatore, oppure null. */
export function pickGeoCluster(px, py) {
  const L = cache.L;
  if (!L || state.viewMode !== 'geo') return null;
  const touch = state.W <= 760 ? 28 : 20;
  let best = null, bd = 1e9;
  for (const g of L.groups) {
    if (g.expanded || g.front < 0.4) continue;
    const d = Math.hypot(px - g.cx, py - g.cy);
    if (d <= Math.max(g.size * 0.95, touch) && d < bd) { best = g; bd = d; }
  }
  return best;
}

/** Dove portare la camera per aprire una pila: il primo zoom in cui si divide, restando tutta in vista. */
export function clusterTarget(g) {
  const ids = g.hubs.map(h => h.id);
  // centro = media sferica pesata sul numero di vetrini: un luogo isolato e lontano non sposta la vista
  let x = 0, y = 0, z = 0;
  for (const h of g.hubs) {
    const la = h.hub.lat * Math.PI / 180, lo = h.hub.lon * Math.PI / 180;
    x += h.nVis * Math.cos(la) * Math.cos(lo);
    y += h.nVis * Math.cos(la) * Math.sin(lo);
    z += h.nVis * Math.sin(la);
  }
  const lon = Math.atan2(y, x) * 180 / Math.PI, lat = Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI;
  const cur = state.camGeo.k;
  let last = K_JOIN;
  for (const k of K_STEPS) {
    if (k <= cur * 1.2) continue;
    last = k;
    const L = layoutGeo({ lon, lat, k, x: 0, y: 0 }, geoThumbSize(k), { probe: true, force: null });
    // si ferma quando il luogo più ricco di vetrini si è staccato dagli altri
    const top = L.byHub.get(ids[0]);
    if (top && top.hubs.length === 1) break;
  }
  return { lon, lat, k: last };
}

/** Camera che inquadra un vetrino: il primo zoom in cui il suo luogo è isolato dagli altri. */
export function focusTarget(it, want) {
  const hub = HUB_BY_ID.get(it.hubId);
  const minK = state.W <= 760 ? 2.2 : 2.6;
  let kk = K_JOIN, L = null;
  for (const k of K_STEPS) {
    if (k < minK) continue;
    const l = layoutGeo({ lon: hub.lon, lat: hub.lat, k, x: 0, y: 0 }, geoThumbSize(k), { probe: true, force: it.hubId });
    const g = l.byHub.get(it.hubId);
    kk = k; L = l;
    if (g && g.hubs.length === 1) break;
  }
  const g = L.byHub.get(it.hubId);
  const s = L.slot.get(it) || [0, 0];
  const cx = (g ? g.cx : state.W / 2) + s[0], cy = (g ? g.cy : state.H / 2) + s[1];
  return { lon: hub.lon, lat: hub.lat, k: kk, x: want.x - cx, y: want.y - cy };
}

/* ============================================================
   terre emerse
   ============================================================ */
let land = null;
let graticule = null;
let landVersion = 0;

export async function loadLand() {
  try {
    const topo = await (await fetch(CONFIG.landUrl)).json();
    land = window.topojson.feature(topo, topo.objects.land);
    landVersion++;
    markDirty();
  } catch (_) {
    msg('Non riesco a caricare i contorni dei continenti: il globo mostra solo i luoghi.');
  }
}

/* ---------- globo rasterizzato (si ridisegna solo quando la camera cambia) ---------- */
let layer = null, layerKey = '';
let geoBg = null, geoBgKey = '';
let haloSprite = null;

export function invalidateGeoTheme() {
  haloSprite = null;
  geoBgKey = '';
  layerKey = '';
}
registerThemeHook(invalidateGeoTheme);

function drawGeoBg(cx) {
  const cvT = getThemeTokens().canvas;
  const { W, H } = state;
  const key = `${W}|${H}|${state.palette}|${state.themeMode}`;
  if (geoBgKey !== key) {
    geoBgKey = key;
    const w = Math.max(1, Math.ceil(W / 2)), h = Math.max(1, Math.ceil(H / 2));
    geoBg = document.createElement('canvas');
    geoBg.width = w; geoBg.height = h;
    const g = geoBg.getContext('2d');
    const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.8);
    r.addColorStop(0, cvT.geoBg0);
    r.addColorStop(0.6, cvT.geoBg1);
    r.addColorStop(1, cvT.geoBg2);
    g.fillStyle = r;
    g.fillRect(0, 0, w, h);
  }
  cx.drawImage(geoBg, 0, 0, W, H);
}

function renderGlobe(c, ls) {
  const cvT = getThemeTokens().canvas;
  const light = getResolvedTheme() === 'light';
  const { W, H } = state;
  const cw = Math.round(W * ls), ch = Math.round(H * ls);
  if (!layer) layer = document.createElement('canvas');
  if (layer.width !== cw || layer.height !== ch) { layer.width = cw; layer.height = ch; }
  const g = layer.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, cw, ch);
  g.setTransform(ls, 0, 0, ls, 0, 0);

  const p = projection(c);
  if (!p) return;
  const d3 = window.d3;
  const path = d3.geoPath(p, g);
  const ox = W / 2 + c.x, oy = H / 2 + c.y, R = globeRadius(c.k);

  // atmosfera: alone sottile attorno al limbo
  if (R < Math.max(W, H) * 3) {
    const a = g.createRadialGradient(ox, oy, R * 0.97, ox, oy, R * 1.16);
    a.addColorStop(0, cvT.geoHalo0);
    a.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = a;
    g.beginPath(); g.arc(ox, oy, R * 1.16, 0, Math.PI * 2); g.fill();
  }

  // oceano
  g.beginPath(); path({ type: 'Sphere' });
  g.fillStyle = cvT.geoBg1; g.fill();
  g.fillStyle = cvT.geoSphereFill; g.fill();

  if (!graticule) graticule = d3.geoGraticule10();
  g.beginPath(); path(graticule);
  g.strokeStyle = cvT.geoGrat; g.lineWidth = 0.8; g.stroke();

  if (land) {
    g.beginPath(); path(land);
    g.fillStyle = cvT.geoLandFill; g.fill();
    g.strokeStyle = cvT.geoLandStroke; g.lineWidth = 0.9; g.lineJoin = 'round'; g.stroke();
  }

  // luce chiave in alto a sinistra e oscuramento al limbo: dà volume alla sfera
  const sh = g.createRadialGradient(ox - R * 0.38, oy - R * 0.42, R * 0.04, ox, oy, R * 1.04);
  if (light) {
    sh.addColorStop(0, 'rgba(255, 255, 255, 0.50)');
    sh.addColorStop(0.55, 'rgba(255, 255, 255, 0.04)');
    sh.addColorStop(1, 'rgba(60, 40, 20, 0.20)');
  } else {
    sh.addColorStop(0, 'rgba(255, 255, 255, 0.07)');
    sh.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
    sh.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
  }
  g.beginPath(); path({ type: 'Sphere' });
  g.fillStyle = sh; g.fill();
  g.strokeStyle = cvT.geoSphereStroke; g.lineWidth = 1.2; g.stroke();
}

export function drawGeoBase(cx) {
  const { W, H, dpr, camGeo: c } = state;
  drawGeoBg(cx);
  const ls = Math.min(dpr, 1.5);
  const key = [W, H, ls, c.lon.toFixed(3), c.lat.toFixed(3), c.k.toFixed(4), c.x.toFixed(1), c.y.toFixed(1),
    landVersion, state.palette, state.themeMode].join('|');
  if (key !== layerKey) { renderGlobe(c, ls); layerKey = key; }
  if (layer) cx.drawImage(layer, 0, 0, W, H);
}

/* ============================================================
   perni, aloni e archi geodetici
   ============================================================ */
export function drawGeoHalos(cx, L, t = performance.now()) {
  const cvT = getThemeTokens().canvas;
  const { camGeo: c } = state;

  if (!haloSprite) {
    haloSprite = document.createElement('canvas');
    haloSprite.width = haloSprite.height = 128;
    const g = haloSprite.getContext('2d');
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, cvT.geoHalo0);
    r.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
  }

  // archi geodetici tra luoghi legati dalla storia evolutiva (il globo li taglia dietro l'orizzonte)
  const p = projection(c);
  if (!state.ecoMode && p && L.hubById.size > 1) {
    cx.save();
    cx.strokeStyle = cvT.geoSphereStroke;
    cx.lineWidth = 1.1;
    cx.setLineDash([4, 7]);
    if (!RM) cx.lineDashOffset = -t * 0.025;
    const path = window.d3.geoPath(p, cx);
    for (const [idA, idB] of GEO_ARCS) {
      const a = HUB_BY_ID.get(idA), b = HUB_BY_ID.get(idB);
      if (!L.hubById.has(idA) || !L.hubById.has(idB)) continue;
      cx.beginPath();
      path({ type: 'LineString', coordinates: [[a.lon, a.lat], [b.lon, b.lat]] });
      cx.stroke();
    }
    cx.restore();
  }

  const pulse = (RM || state.ecoMode) ? 0 : (t * 0.00055) % 1;

  // alone dietro a ogni gruppo
  if (!state.ecoMode) {
    for (const g of L.groups) {
      const R = g.expanded ? g.R * 1.1 : g.size * 1.9;
      cx.globalAlpha = g.front * 0.9;
      cx.drawImage(haloSprite, g.cx - R, g.cy - R, R * 2, R * 2);
    }
    cx.globalAlpha = 1;
  }

  for (const h of L.hubs) {
    if (h.front < 0.02) continue;
    const g = L.groups[h.gi];

    // filo dal perno vero al centro del gruppo, se non coincidono
    if (g && Math.hypot(h.x - g.cx, h.y - g.cy) > 7) {
      cx.save();
      cx.globalAlpha = h.front * 0.85;
      cx.strokeStyle = cvT.geoLandStroke;
      cx.lineWidth = 1;
      cx.setLineDash([3, 4]);
      cx.beginPath(); cx.moveTo(h.x, h.y); cx.lineTo(g.cx, g.cy); cx.stroke();
      cx.restore();
    }

    if (!RM && !state.ecoMode) {
      cx.save();
      cx.strokeStyle = cvT.geoPin;
      cx.lineWidth = 1;
      cx.globalAlpha = Math.pow(1 - pulse, 2) * 0.65 * h.front;
      cx.beginPath();
      cx.arc(h.x, h.y, 5 + pulse * 20, 0, Math.PI * 2);
      cx.stroke();
      cx.restore();
    }

    cx.globalAlpha = h.front;
    cx.fillStyle = cvT.geoHalo0;
    cx.beginPath(); cx.arc(h.x, h.y, 9, 0, Math.PI * 2); cx.fill();
    cx.fillStyle = cvT.geoPin;
    cx.beginPath(); cx.arc(h.x, h.y, 3.4, 0, Math.PI * 2); cx.fill();
    cx.globalAlpha = 1;
  }
}

export function drawGeoLabels(cx, L) {
  const cvT = getThemeTokens().canvas;
  cx.save();
  cx.textAlign = 'center';
  cx.lineJoin = 'round';
  cx.lineWidth = 3.5;
  cx.strokeStyle = cvT.labelStroke;
  const small = state.W <= 760;
  const f1 = small ? 12.5 : 14.5, f2 = small ? 9.5 : 10.5;
  for (const g of L.groups) {
    if (g.front < 0.3) continue;
    cx.globalAlpha = clamp((g.front - 0.3) / 0.5, 0, 1);
    const y = g.cy + (g.expanded ? g.bottom + 12 : g.size * 0.95 + 14);
    cx.font = `italic 600 ${f1}px Fraunces, Georgia, serif`;
    cx.strokeText(g.title, g.cx, y);
    cx.fillStyle = cvT.geoLabelInk;
    cx.fillText(g.title, g.cx, y);
    cx.font = `500 ${f2}px "JetBrains Mono", monospace`;
    cx.strokeText(g.sub, g.cx, y + f1 + 1);
    cx.fillStyle = cvT.geoLabelSub;
    cx.fillText(g.sub, g.cx, y + f1 + 1);
  }
  cx.restore();
}
