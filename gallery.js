/* ============================================================
   gallery.js — vista «Galleria»: schede in colonne, carosello
   degli archetipi e sezioni per categoria. Pensata per il
   pollice (mobile first) ma valida anche su tablet e desktop.
   Non tocca il canvas: usa lo stesso stato, gli stessi filtri e
   lo stesso cassetto di dettaglio delle altre viste.
   ============================================================ */
import { state, esc } from './data.js';
import { SPECIMENS } from './specimens.js';
import { holo } from './fx.js';

const $ = s => document.querySelector(s);
const pad2 = n => String(n).padStart(2, '0');

/** Immagine di copertina preferita per ogni archetipo (ripiego: la prima della categoria). */
const COVERS = { archaeopteryx: 'IMG_0034', pettirosso: 'IMG_0060', grillo: 'IMG_0051' };

let host = null;
let handlers = { openPlate() {}, openSpecimen() {}, openOrbit() {}, close() {} };
let builtSig = '';
const tiles = new Map();     // indice item -> <button>
const sections = [];         // { cat, el, count, ids:[indici] }
const specCards = [];        // { spec, el }
let els = {};

const thumbURL = it => {
  if (it.src) return it.src;
  try { return it.th.toDataURL('image/jpeg', 0.85); } catch (_) { return ''; }
};

/* ---------- costruzione ---------- */
function specFor(cat) {
  return SPECIMENS.find(s => s.catKey === cat) || null;
}

function buildArchetypes() {
  els.track.innerHTML = '';
  specCards.length = 0;
  SPECIMENS.forEach((spec, idx) => {
    const wanted = COVERS[spec.id];
    const cover =
      state.items.find(it => it.ready && it.r.id === wanted) ||
      state.items.find(it => it.ready && it.cat === spec.catKey);
    const col = state.col[spec.catKey] || '#e5c58e';

    const card = document.createElement('article');
    card.className = 'gal-spec';
    card.style.setProperty('--c', col);
    card.innerHTML = `
      ${cover ? `<img class="gal-spec-img" src="${esc(thumbURL(cover))}" alt="" loading="lazy" decoding="async">` : ''}
      <span class="gal-spec-shade" aria-hidden="true"></span>
      <button type="button" class="gal-spec-hit" data-spec="${idx}" aria-label="Apri il dossier di ${esc(spec.name)}"></button>
      <span class="gal-spec-code">${esc(spec.code)}</span>
      <div class="gal-spec-body">
        <span class="gal-spec-era"><i></i>${esc(spec.era)}</span>
        <strong>${esc(spec.name)}</strong>
        <em>${esc(spec.scientificName)}</em>
        <span class="gal-spec-row">
          <span class="gal-spec-open">Dossier</span>
          <button type="button" class="gal-spec-orbit" data-orbit="${idx}">
            <svg class="ic"><use href="#i-orbit"/></svg>Orbita 3D
          </button>
        </span>
      </div>`;
    els.track.appendChild(card);
    holo(card.querySelector('.gal-spec-img'), card, { fill: 1, lift: .5 });
    specCards.push({ spec, el: card });
  });
}

function buildSections() {
  els.sections.innerHTML = '';
  tiles.clear();
  sections.length = 0;

  const cats = Object.keys(state.col);
  for (const cat of cats) {
    const ids = [];
    state.items.forEach((it, i) => { if (it.ready && it.cat === cat) ids.push(i); });
    if (!ids.length) continue;

    const spec = specFor(cat);
    const sec = document.createElement('section');
    sec.className = 'gal-sec';
    sec.style.setProperty('--c', state.col[cat]);
    sec.dataset.cat = cat;
    sec.innerHTML = `
      <header class="gal-sec-head">
        <i aria-hidden="true"></i>
        <div class="gal-sec-title">
          <h2>${esc(cat)}</h2>
          ${spec ? `<span>${esc(spec.scientificName)} · ${esc(spec.era)}</span>` : ''}
        </div>
        <span class="gal-sec-count"></span>
      </header>
      <div class="gal-grid"></div>`;
    const grid = sec.querySelector('.gal-grid');

    ids.forEach((i, k) => {
      const it = state.items[i];
      const r = it.r;
      const ar = it.ar || 1;
      const num = pad2((it.cardIdx ?? i) + 1);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'gal-tile';
      b.dataset.i = String(i);
      b.style.setProperty('--k', String(Math.min(k, 10)));
      b.setAttribute('aria-label', `${r.subject || r.id} (${r.id})`);
      b.innerHTML = `
        <span class="gal-img" style="aspect-ratio:${ar.toFixed(3)}">
          <img src="${esc(thumbURL(it))}" alt="" loading="lazy" decoding="async" draggable="false">
        </span>
        <span class="gal-cap">
          <span class="gal-id">SPEC. ${num}</span>
          <span class="gal-sub">${esc(r.subject || r.id)}</span>
        </span>`;
      grid.appendChild(b);
      holo(b.querySelector('img'), b);
      tiles.set(i, b);
    });

    els.sections.appendChild(sec);
    sections.push({ cat, el: sec, count: sec.querySelector('.gal-sec-count'), ids });
  }
}

function build() {
  buildArchetypes();
  buildSections();
}

/* ---------- filtri ---------- */
function specMatches(spec) {
  if (!state.on.has(spec.catKey)) return false;
  const q = state.q;
  if (!q) return true;
  return [spec.name, spec.scientificName, spec.era, spec.locality, spec.summary]
    .join(' ').toLowerCase().includes(q);
}

function applyFilter() {
  let shown = 0;
  for (const [i, el] of tiles) {
    const v = !!state.items[i]?.vis;
    el.hidden = !v;
    if (v) shown++;
  }
  for (const s of sections) {
    const n = s.ids.reduce((a, i) => a + (state.items[i]?.vis ? 1 : 0), 0);
    s.el.hidden = n === 0;
    s.count.textContent = `${n}/${s.ids.length}`;
  }
  let specShown = 0;
  for (const c of specCards) {
    const v = specMatches(c.spec);
    c.el.hidden = !v;
    if (v) specShown++;
  }
  els.arch.hidden = specShown === 0;
  els.empty.hidden = shown > 0 || specShown > 0;
  els.stats.innerHTML =
    `<b>${shown}</b> tavole · <b>${specShown}</b> archetipi · <b>${sections.filter(s => !s.el.hidden).length}</b> categorie`;
}

export function syncGallery() {
  if (!host) return;
  const ready = state.items.filter(i => i.ready).length;
  const sig = `${ready}:${state.items[0]?.r.id || ''}:${Object.keys(state.col).join('|')}`;
  if (!ready) { builtSig = ''; return; }
  if (sig !== builtSig) { builtSig = sig; build(); }
  applyFilter();
}

/** Indici delle tavole visibili nell'ordine in cui compaiono in galleria. */
export function galleryOrder() {
  const out = [];
  for (const s of sections) {
    if (s.el.hidden) continue;
    for (const i of s.ids) if (state.items[i]?.vis) out.push(i);
  }
  return out;
}

/* ---------- selezione corrente ---------- */
let currentEl = null;
function markCurrent(i, scroll) {
  if (currentEl) currentEl.classList.remove('is-current');
  currentEl = i >= 0 ? tiles.get(i) || null : null;
  if (!currentEl) return;
  currentEl.classList.add('is-current');
  if (scroll && state.viewMode === 'list') {
    const rm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    currentEl.scrollIntoView({ block: 'center', behavior: rm ? 'auto' : 'smooth' });
  }
}

/* ---------- avvio ---------- */
export function initGallery(h) {
  host = $('#gallery');
  if (!host) return;
  handlers = { ...handlers, ...h };

  host.innerHTML = `
    <div class="gal-inner">
      <header class="gal-hero">
        <div class="gal-kicker"><span class="kicker-pulse"></span><span>OSSERVATORIO CRONO-OTTICO · ED. XV</span></div>
        <h1>Atlante Evolutivo</h1>
        <p>Archaeopteryx, <i>Erithacus rubecula</i> e <i>Teleogryllus</i></p>
        <div class="gal-stats" id="gal-stats"></div>
      </header>

      <section class="gal-arch" id="gal-arch" aria-label="Archetipi evolutivi">
        <div class="gal-sec-head gal-arch-head">
          <i aria-hidden="true"></i>
          <div class="gal-sec-title">
            <h2>Archetipi evolutivi</h2>
            <span>Tocca per il dossier · «Orbita 3D» per l’anatomia</span>
          </div>
        </div>
        <div class="gal-track" id="gal-track"></div>
      </section>

      <div id="gal-sections"></div>

      <p class="gal-empty" id="gal-empty" hidden>
        <strong>Nessuna tavola corrisponde.</strong>
        Prova con un altro termine o riattiva una categoria.
      </p>

      <footer class="gal-foot">
        Progetto degli studenti dell’Accademia di Belle Arti di Palermo
      </footer>
    </div>`;

  els = {
    track: $('#gal-track'),
    arch: $('#gal-arch'),
    sections: $('#gal-sections'),
    empty: $('#gal-empty'),
    stats: $('#gal-stats')
  };

  host.addEventListener('click', e => {
    const orbit = e.target.closest('[data-orbit]');
    if (orbit) return handlers.openOrbit(+orbit.dataset.orbit);
    const spec = e.target.closest('[data-spec]');
    if (spec) return handlers.openSpecimen(+spec.dataset.spec);
    const tile = e.target.closest('.gal-tile');
    if (tile) handlers.openPlate(+tile.dataset.i);
  });

  // spazio libero sotto il pannello filtri (altezza variabile)
  const filters = $('.filters');
  const syncTop = () => {
    if (!filters) return;
    const r = filters.getBoundingClientRect();
    host.style.setProperty('--gal-top', `${Math.round(r.bottom + 10)}px`);
  };
  if (filters && 'ResizeObserver' in window) new ResizeObserver(syncTop).observe(filters);
  addEventListener('resize', syncTop);
  syncTop();

  // torna su
  const up = $('#gal-up');
  if (up) {
    let ticking = false, lastY = 0;
    host.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = host.scrollTop, dy = y - lastY;
        up.classList.toggle('is-on', y > 700);
        if (matchMedia('(max-width: 760px)').matches && !document.activeElement?.matches?.('#q')) {
          if (dy > 6 && y > 240) document.body.classList.add('filters-hidden');
          else if (dy < -6 || y < 120) document.body.classList.remove('filters-hidden');
        }
        lastY = y;
      });
    }, { passive: true });
    up.onclick = () => host.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  // scrim (mobile) e gesto «trascina giù» sul cassetto
  const scrim = $('#gal-scrim');
  if (scrim) scrim.onclick = () => handlers.close();
  const bar = $('.drawer-topbar');
  if (bar) {
    let y0 = null;
    bar.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      y0 = e.clientY;
    });
    const end = e => {
      if (y0 != null && e.clientY - y0 > 56 && matchMedia('(max-width: 760px)').matches) handlers.close();
      y0 = null;
    };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', () => { y0 = null; });
  }

  addEventListener('atlante:select', e => markCurrent(e.detail?.i ?? -1, true));
  addEventListener('atlante:deselect', () => markCurrent(-1, false));
}
