import { generationOf, GEN_THEMES, romanGen } from './generations.js';
import { renderMain } from './views/main.js';
import { renderStats } from './views/stats.js';

const MAX_DEX_ID = 1025;
const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;
const VIEW_INTERVAL_MS_DEFAULT = 8 * 1000;
const SLIDE_MS = 350;
const CROSSFADE_MS = 400;
const RETRY_DELAY_MS = 60 * 1000;
const MAX_RETRIES = 3;
const MAX_ATTEMPTS = MAX_RETRIES + 1;
const PRELOAD_LEAD_MS = 30 * 1000;
const RECENT_HISTORY_SIZE = 20;

const params = new URLSearchParams(window.location.search);
const intervalOverrideSec = params.get('interval');
const viewIntervalOverrideSec = params.get('viewInterval');
const forcedPokemonId = params.get('pokemon');
const forcedView = params.get('view'); // 'main' | 'stats'

const ROTATION_MS = intervalOverrideSec
  ? Math.max(1000, parseInt(intervalOverrideSec, 10) * 1000)
  : DEFAULT_INTERVAL_MS;

const VIEW_INTERVAL_MS = viewIntervalOverrideSec
  ? Math.max(500, parseInt(viewIntervalOverrideSec, 10) * 1000)
  : VIEW_INTERVAL_MS_DEFAULT;

const LS_NEXT_ROTATION = 'pokedex:nextRotationAt';
const LS_LAST_SHOWN = 'pokedex:lastShown:v2';
const LS_POKEMON_PREFIX = 'pokemon:v2:';
const LS_RECENT_IDS = 'recentIds';

const VIEWS = [
  { id: 'main',  render: renderMain  },
  { id: 'stats', render: renderStats, requires: p => p.stats != null },
];

const els = {
  bgA: document.getElementById('bg-a'),
  bgB: document.getElementById('bg-b'),
  content: document.getElementById('content'),
  dexNumber: document.getElementById('dex-number'),
  genLabel: document.getElementById('gen-label'),
  viewA: document.getElementById('view-a'),
  viewB: document.getElementById('view-b'),
  indicator: document.getElementById('indicator'),
  placeholder: document.getElementById('placeholder'),
};

// State
let currentBg = 'a';      // which bg layer is opaque
let currentView = 'a';    // which view container is on-screen
let currentViewIndex = 0;
let availableViews = [];
let viewTimer = null;
let rotationTimer = null;
let preloadTimer = null;
let preloadLink = null;
let preloadedPokemon = null;
let currentPokemon = null;
let rotationInFlight = false;

// ───── ID selection ─────

function randomPokemonId() {
  return 1 + Math.floor(Math.random() * MAX_DEX_ID);
}

function readRecentIds() {
  try {
    const raw = localStorage.getItem(LS_RECENT_IDS);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function writeRecentIds(recent) {
  try { localStorage.setItem(LS_RECENT_IDS, JSON.stringify(recent)); } catch {}
}

function pickNextId(recent) {
  let id;
  do { id = randomPokemonId(); } while (recent.includes(id));
  return id;
}

function recordRecentId(id) {
  const recent = readRecentIds();
  const next = [id, ...recent.filter(x => x !== id)].slice(0, RECENT_HISTORY_SIZE);
  writeRecentIds(next);
}

// ───── Cache ─────

function readCachedPokemon(id) {
  try {
    const raw = localStorage.getItem(LS_POKEMON_PREFIX + id);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function writeCachedPokemon(p) {
  try { localStorage.setItem(LS_POKEMON_PREFIX + p.id, JSON.stringify(p)); } catch {}
}

function readLastShown() {
  try {
    const raw = localStorage.getItem(LS_LAST_SHOWN);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function writeLastShown(p) {
  try { localStorage.setItem(LS_LAST_SHOWN, JSON.stringify(p)); } catch {}
}

function readNextRotationAt() {
  const raw = localStorage.getItem(LS_NEXT_ROTATION);
  const n = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(n) ? n : null;
}

function writeNextRotationAt(ts) {
  localStorage.setItem(LS_NEXT_ROTATION, String(ts));
}

// ───── Fetch ─────

const STAT_KEY_MAP = {
  'hp':              'hp',
  'attack':          'attack',
  'defense':         'defense',
  'special-attack':  'specialAttack',
  'special-defense': 'specialDefense',
  'speed':           'speed',
};

function extractStats(rawStats) {
  if (!Array.isArray(rawStats) || rawStats.length === 0) return null;
  const out = {};
  for (const entry of rawStats) {
    const slug = entry?.stat?.name;
    const key = STAT_KEY_MAP[slug];
    if (key) out[key] = entry.base_stat;
  }
  for (const k of Object.values(STAT_KEY_MAP)) {
    if (typeof out[k] !== 'number') return null;
  }
  return out;
}

async function fetchPokemon(id) {
  const cached = readCachedPokemon(id);
  if (cached) return cached;

  const res = await fetch(`https://pokeapi.co/api/v2/pokemon/${id}/`);
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const artworkUrl =
    data.sprites?.other?.['official-artwork']?.front_default ||
    data.sprites?.front_default ||
    null;

  if (!artworkUrl) {
    const err = new Error('No artwork available');
    err.code = 'NO_ART';
    throw err;
  }

  const slim = {
    id: data.id,
    name: data.name,
    types: (data.types || []).map(t => t.type.name),
    artworkUrl,
    stats: extractStats(data.stats),
    generation: generationOf(data.id),
  };
  writeCachedPokemon(slim);
  return slim;
}

async function fetchPokemonWithFallback(id, attemptsForBadId = 0) {
  try {
    return await fetchPokemon(id);
  } catch (err) {
    if (err.status && err.status >= 400 && err.status < 500 && attemptsForBadId < 1) {
      return fetchPokemonWithFallback(pickNextId(readRecentIds()), attemptsForBadId + 1);
    }
    if (err.code === 'NO_ART' && attemptsForBadId < 1) {
      return fetchPokemonWithFallback(pickNextId(readRecentIds()), attemptsForBadId + 1);
    }
    throw err;
  }
}

// ───── Header / Background ─────

function formatDex(id) {
  return '#' + String(id).padStart(4, '0');
}

function paintHeader(p) {
  els.dexNumber.textContent = formatDex(p.id);
  if (p.generation && GEN_THEMES[p.generation]) {
    const theme = GEN_THEMES[p.generation];
    els.genLabel.textContent = `GEN ${romanGen(p.generation)} · ${theme.label.toUpperCase()}`;
    els.genLabel.classList.remove('hidden');
  } else {
    els.genLabel.classList.add('hidden');
  }
}

function paintBackground(p, { animate = true } = {}) {
  const theme = p.generation ? GEN_THEMES[p.generation] : null;
  const bg = theme ? theme.bg : '#000000';

  const curEl = currentBg === 'a' ? els.bgA : els.bgB;
  const nextEl = currentBg === 'a' ? els.bgB : els.bgA;

  if (!animate || !currentPokemon) {
    curEl.style.background = bg;
    return;
  }
  if (currentPokemon && currentPokemon.generation === p.generation) {
    return;
  }

  nextEl.style.background = bg;
  void nextEl.offsetWidth;
  requestAnimationFrame(() => {
    nextEl.classList.remove('parked');
    nextEl.classList.add('current');
    curEl.classList.remove('current');
    curEl.classList.add('parked');
  });
  currentBg = currentBg === 'a' ? 'b' : 'a';
}

// ───── Indicator ─────

function renderIndicator(activeIndex, total) {
  if (total <= 1) {
    els.indicator.classList.add('hidden');
    return;
  }
  els.indicator.classList.remove('hidden');
  while (els.indicator.children.length < total) {
    const d = document.createElement('div');
    d.className = 'dot';
    els.indicator.appendChild(d);
  }
  while (els.indicator.children.length > total) {
    els.indicator.removeChild(els.indicator.lastChild);
  }
  for (let i = 0; i < total; i++) {
    els.indicator.children[i].classList.toggle('active', i === activeIndex);
  }
}

// ───── View rendering ─────

function getAvailableViews(p) {
  const available = VIEWS.filter(v => !v.requires || v.requires(p));
  if (available.length < VIEWS.length) {
    console.warn(`[carousel] Pokémon #${p.id} (${p.name}) is missing stats; skipping Stats view.`);
  }
  return available;
}

function getViewEl(which) {
  return which === 'a' ? els.viewA : els.viewB;
}

function renderViewInto(view, pokemon, container) {
  container.innerHTML = '';
  container.className = `view ${view.id}`;
  view.render(pokemon, container);
}

function setViewClasses(el, state, viewId) {
  // state: 'current' | 'parked' | 'leaving'
  el.className = `view ${viewId} ${state}`;
}

function withoutTransition(el, fn) {
  const prev = el.style.transition;
  el.style.transition = 'none';
  fn();
  void el.offsetWidth;
  el.style.transition = prev;
}

function showFirstView(p) {
  const cur = getViewEl(currentView);
  const other = getViewEl(currentView === 'a' ? 'b' : 'a');

  let firstIndex = 0;
  if (forcedView) {
    const idx = availableViews.findIndex(v => v.id === forcedView);
    if (idx >= 0) firstIndex = idx;
  }
  currentViewIndex = firstIndex;
  const view = availableViews[firstIndex];

  // Reset both containers without animation.
  withoutTransition(cur, () => {
    cur.innerHTML = '';
    view.render(p, cur);
    setViewClasses(cur, 'current', view.id);
  });
  withoutTransition(other, () => {
    other.innerHTML = '';
    other.className = 'view parked';
  });

  renderIndicator(firstIndex, availableViews.length);

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      cur.classList.add('entered');
    });
  });
}

function advanceView() {
  if (forcedView) return;
  if (availableViews.length <= 1) return;

  const nextIndex = (currentViewIndex + 1) % availableViews.length;
  const curEl = getViewEl(currentView);
  const nextWhich = currentView === 'a' ? 'b' : 'a';
  const nextEl = getViewEl(nextWhich);
  const nextViewDef = availableViews[nextIndex];

  // Render next view into parked container (instantly, off-screen right).
  withoutTransition(nextEl, () => {
    nextEl.innerHTML = '';
    nextViewDef.render(currentPokemon, nextEl);
    setViewClasses(nextEl, 'parked', nextViewDef.id);
  });

  // Trigger slide on next frame.
  requestAnimationFrame(() => {
    // Both transitions fire simultaneously.
    nextEl.classList.remove('parked');
    nextEl.classList.add('current');
    curEl.classList.remove('current');
    curEl.classList.add('leaving');

    setTimeout(() => {
      // Trigger Stats enter animation on incoming view.
      nextEl.classList.add('entered');
      // Reset old container to parked (off-screen right) instantly.
      withoutTransition(curEl, () => {
        curEl.innerHTML = '';
        curEl.className = 'view parked';
      });
    }, SLIDE_MS);
  });

  currentView = nextWhich;
  currentViewIndex = nextIndex;
  renderIndicator(nextIndex, availableViews.length);
  scheduleViewTimer();
}

function scheduleViewTimer() {
  if (viewTimer) { clearTimeout(viewTimer); viewTimer = null; }
  if (forcedView) return;
  if (availableViews.length <= 1) return;
  viewTimer = setTimeout(advanceView, VIEW_INTERVAL_MS);
}

// ───── Apply Pokémon ─────

function applyPokemon(p, { recordRecent = true, animate = true } = {}) {
  availableViews = getAvailableViews(p);
  paintBackground(p, { animate });
  paintHeader(p);
  showFirstView(p);
  els.placeholder.classList.add('hidden');
  els.content.classList.remove('hidden');
  currentPokemon = p;
  writeLastShown(p);
  if (recordRecent && !forcedPokemonId) recordRecentId(p.id);
  scheduleViewTimer();
}

function renderWithCrossfade(p) {
  if (!currentPokemon) {
    applyPokemon(p, { animate: false });
    return;
  }
  if (viewTimer) { clearTimeout(viewTimer); viewTimer = null; }
  // Background crossfades in lockstep with the content opacity fade — PRD-Carousel §9.4.
  paintBackground(p, { animate: true });
  els.content.classList.add('fading');
  setTimeout(() => {
    applyPokemon(p, { animate: false });
    requestAnimationFrame(() => {
      els.content.classList.remove('fading');
    });
  }, CROSSFADE_MS);
}

// ───── Preload ─────

function clearPreload() {
  if (preloadTimer) { clearTimeout(preloadTimer); preloadTimer = null; }
  if (preloadLink && preloadLink.parentNode) {
    preloadLink.parentNode.removeChild(preloadLink);
  }
  preloadLink = null;
  preloadedPokemon = null;
}

function schedulePreload(msUntilRotation) {
  clearPreload();
  if (forcedPokemonId) return;
  const lead = Math.min(PRELOAD_LEAD_MS, Math.max(0, msUntilRotation - 1000));
  const delay = Math.max(0, msUntilRotation - lead);
  if (delay <= 0) return;
  preloadTimer = setTimeout(async () => {
    try {
      const id = pickNextId(readRecentIds());
      const p = await fetchPokemonWithFallback(id);
      preloadedPokemon = p;
      preloadLink = document.createElement('link');
      preloadLink.rel = 'preload';
      preloadLink.as = 'image';
      preloadLink.href = p.artworkUrl;
      document.head.appendChild(preloadLink);
    } catch {}
  }, delay);
}

// ───── Pick + render ─────

async function pickAndRender({ crossfade, prefetched }) {
  if (prefetched) {
    if (crossfade) renderWithCrossfade(prefetched);
    else applyPokemon(prefetched, { animate: false });
    return true;
  }
  let attempts = 0;
  while (true) {
    try {
      const id = forcedPokemonId
        ? Math.max(1, Math.min(MAX_DEX_ID, parseInt(forcedPokemonId, 10) || 1))
        : pickNextId(readRecentIds());
      const p = await fetchPokemonWithFallback(id);
      if (crossfade) renderWithCrossfade(p);
      else applyPokemon(p, { animate: false });
      return true;
    } catch {
      attempts += 1;
      if (attempts >= MAX_ATTEMPTS) return false;
      await new Promise(r => setTimeout(r, RETRY_DELAY_MS));
    }
  }
}

// ───── Outer rotation ─────

function scheduleNextRotation() {
  if (rotationTimer) { clearTimeout(rotationTimer); rotationTimer = null; }
  let nextAt = readNextRotationAt();
  const now = Date.now();
  if (nextAt == null || nextAt <= now) {
    nextAt = now + ROTATION_MS;
    writeNextRotationAt(nextAt);
  }
  const delay = Math.max(0, nextAt - now);
  schedulePreload(delay);
  rotationTimer = setTimeout(onRotationTick, delay);
}

async function onRotationTick() {
  if (rotationInFlight) return;
  rotationInFlight = true;
  try {
    const prefetched = forcedPokemonId ? null : preloadedPokemon;
    clearPreload();
    await pickAndRender({ crossfade: true, prefetched });
    writeNextRotationAt(Date.now() + ROTATION_MS);
    scheduleNextRotation();
  } finally {
    rotationInFlight = false;
  }
}

// ───── Boot ─────

async function boot() {
  const last = readLastShown();
  if (last && last.stats) {
    // Migrate older v2 entries that may lack a generation field.
    if (!last.generation) last.generation = generationOf(last.id);
    applyPokemon(last, { recordRecent: false, animate: false });
  }

  const nextAt = readNextRotationAt();
  const now = Date.now();
  const needsImmediateRotation =
    !last || !last.stats || nextAt == null || nextAt <= now || forcedPokemonId;

  if (needsImmediateRotation) {
    const ok = await pickAndRender({ crossfade: !!(last && last.stats), prefetched: null });
    if (ok && !forcedPokemonId) {
      writeNextRotationAt(Date.now() + ROTATION_MS);
    }
  }

  if (!forcedPokemonId) scheduleNextRotation();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (forcedPokemonId) return;
    const next = readNextRotationAt();
    if (next != null && Date.now() >= next) onRotationTick();
  });
}

boot();
