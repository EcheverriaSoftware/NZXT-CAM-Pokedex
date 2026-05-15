import { TYPE_COLORS, FALLBACK_TYPE_COLOR } from '../types.js';

export function renderMain(pokemon, container) {
  const badges = (pokemon.types || []).map(t => {
    const c = TYPE_COLORS[t] || FALLBACK_TYPE_COLOR;
    return `<div class="badge" style="background:${c.bg};color:${c.fg}">${t}</div>`;
  }).join('');

  container.innerHTML = `
    <div class="main-artwork-wrap">
      <img class="main-artwork" src="${pokemon.artworkUrl}" alt="${pokemon.name}">
    </div>
    <div class="main-name">${pokemon.name}</div>
    <div class="main-badges">${badges}</div>
  `;
}
