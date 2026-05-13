import { TYPE_COLORS, FALLBACK_TYPE_COLOR } from './types.js';

const MAX_DEX_ID = 1025;
const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;
const RETRY_DELAY_MS = 60 * 1000;
const MAX_RETRIES = 3;
const MAX_ATTEMPTS = MAX_RETRIES + 1;
const CROSSFADE_MS = 400;
const PRELOAD_LEAD_MS = 30 * 1000;
const RECENT_HISTORY_SIZE = 20;

const params = new URLSearchParams(window.location.search);
const intervalOverrideSec = params.get('interval');
const forcedPokemonId = params.get('pokemon');
const ROTATION_MS = intervalOverrideSec
  ? Math.max(1000, parseInt(intervalOverrideSec, 10) * 1000)
  : DEFAULT_INTERVAL_MS;

const LS_NEXT_ROTATION = 'pokedex:nextRotationAt';
const LS_LAST_SHOWN = 'pokedex:lastShown';
const LS_POKEMON_PREFIX = 'pokemon:';
const LS_RECENT_IDS = 'recentIds';

const els = {
  placeholder: document.getElementById('placeholder'),
  content: document.getElementById('content'),
  dexNumber: document.getElementById('dex-number'),
  artwork: document.getElementById('artwork'),
  name: document.getElementById('name'),
  badges: document.getElementById('badges'),
};

let rotationTimer = null;
let preloadTimer = null;
let preloadLink = null;
let preloadedPokemon = null;
let currentPokemon = null;
let rotationInFlight = false;

function randomPokemonId() {
  return 1 + Math.floor(Math.random() * MAX_DEX_ID);
}

function readRecentIds() {
  try {
    const raw = localStorage.getItem(LS_RECENT_IDS);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeRecentIds(recent) {
  try {
    localStorage.setItem(LS_RECENT_IDS, JSON.stringify(recent));
  } catch {}
}

function pickNextId(recent) {
  let id;
  do {
    id = randomPokemonId();
  } while (recent.includes(id));
  return id;
}

function recordRecentId(id) {
  const recent = readRecentIds();
  const next = [id, ...recent.filter(x => x !== id)].slice(0, RECENT_HISTORY_SIZE);
  writeRecentIds(next);
}

function readCachedPokemon(id) {
  try {
    const raw = localStorage.getItem(LS_POKEMON_PREFIX + id);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedPokemon(p) {
  try {
    localStorage.setItem(LS_POKEMON_PREFIX + p.id, JSON.stringify(p));
  } catch {}
}

function readLastShown() {
  try {
    const raw = localStorage.getItem(LS_LAST_SHOWN);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLastShown(p) {
  try {
    localStorage.setItem(LS_LAST_SHOWN, JSON.stringify(p));
  } catch {}
}

function readNextRotationAt() {
  const raw = localStorage.getItem(LS_NEXT_ROTATION);
  const n = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(n) ? n : null;
}

function writeNextRotationAt(ts) {
  localStorage.setItem(LS_NEXT_ROTATION, String(ts));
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

function formatDex(id) {
  return '#' + String(id).padStart(4, '0');
}

function renderBadges(types) {
  els.badges.innerHTML = '';
  for (const t of types) {
    const colors = TYPE_COLORS[t] || FALLBACK_TYPE_COLOR;
    const el = document.createElement('div');
    el.className = 'badge';
    el.style.backgroundColor = colors.bg;
    el.style.color = colors.fg;
    el.textContent = t;
    els.badges.appendChild(el);
  }
}

function applyPokemon(p, { recordRecent = true } = {}) {
  els.dexNumber.textContent = formatDex(p.id);
  els.name.textContent = p.name;
  els.artwork.src = p.artworkUrl;
  els.artwork.alt = p.name;
  renderBadges(p.types);
  els.placeholder.classList.add('hidden');
  els.content.style.display = 'grid';
  currentPokemon = p;
  writeLastShown(p);
  if (recordRecent && !forcedPokemonId) {
    recordRecentId(p.id);
  }
}

function renderWithCrossfade(p) {
  if (!currentPokemon) {
    applyPokemon(p);
    return;
  }
  els.content.classList.add('fading');
  setTimeout(() => {
    applyPokemon(p);
    requestAnimationFrame(() => {
      els.content.classList.remove('fading');
    });
  }, CROSSFADE_MS);
}

function clearPreload() {
  if (preloadTimer) {
    clearTimeout(preloadTimer);
    preloadTimer = null;
  }
  if (preloadLink && preloadLink.parentNode) {
    preloadLink.parentNode.removeChild(preloadLink);
  }
  preloadLink = null;
  preloadedPokemon = null;
}

function schedulePreload(msUntilRotation) {
  clearPreload();
  const lead = Math.min(PRELOAD_LEAD_MS, Math.max(0, msUntilRotation - 1000));
  const delay = Math.max(0, msUntilRotation - lead);
  if (delay <= 0 || forcedPokemonId) return;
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

async function pickAndRender({ crossfade, prefetched }) {
  if (prefetched) {
    if (crossfade) renderWithCrossfade(prefetched);
    else applyPokemon(prefetched);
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
      else applyPokemon(p);
      return true;
    } catch {
      attempts += 1;
      if (attempts >= MAX_ATTEMPTS) return false;
      await new Promise(r => setTimeout(r, RETRY_DELAY_MS));
    }
  }
}

function scheduleNextRotation() {
  if (rotationTimer) {
    clearTimeout(rotationTimer);
    rotationTimer = null;
  }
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

async function boot() {
  const last = readLastShown();
  if (last) {
    applyPokemon(last, { recordRecent: false });
  }

  const nextAt = readNextRotationAt();
  const now = Date.now();
  const needsImmediateRotation =
    !last || nextAt == null || nextAt <= now || forcedPokemonId;

  if (needsImmediateRotation) {
    const ok = await pickAndRender({ crossfade: !!last, prefetched: null });
    if (ok) {
      writeNextRotationAt(Date.now() + ROTATION_MS);
    }
  }

  scheduleNextRotation();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const next = readNextRotationAt();
    if (next != null && Date.now() >= next) {
      onRotationTick();
    }
  });
}

boot();
