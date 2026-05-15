import { TYPE_COLORS, FALLBACK_TYPE_COLOR } from '../types.js';
import { tierOf } from '../stats-tiers.js';

const STAT_ROWS = [
  { key: 'hp',             label: 'HP'     },
  { key: 'attack',         label: 'ATK'    },
  { key: 'defense',        label: 'DEF'    },
  { key: 'specialAttack',  label: 'SP.ATK' },
  { key: 'specialDefense', label: 'SP.DEF' },
  { key: 'speed',          label: 'SPE'    },
];

export function renderStats(pokemon, container) {
  const s = pokemon.stats;
  const bst = s.hp + s.attack + s.defense + s.specialAttack + s.specialDefense + s.speed;
  const tier = tierOf(bst);
  const primaryType = pokemon.types?.[0];
  const typeColor = (TYPE_COLORS[primaryType] || FALLBACK_TYPE_COLOR).bg;

  let maxKey = STAT_ROWS[0].key;
  let maxVal = s[maxKey];
  for (const row of STAT_ROWS) {
    if (s[row.key] > maxVal) {
      maxVal = s[row.key];
      maxKey = row.key;
    }
  }

  const rowsHtml = STAT_ROWS.map(row => {
    const v = s[row.key];
    const fillPct = Math.min(v, 255) / 255 * 100;
    const isMax = row.key === maxKey;
    return `
      <div class="stat-row${isMax ? ' max' : ''}">
        <div class="stat-label">${row.label}</div>
        <div class="bar-track">
          <div class="bar-fill" style="--fill:${fillPct.toFixed(2)}%;background:${typeColor}">
            ${isMax ? '<div class="bar-pip"></div>' : ''}
          </div>
        </div>
        <div class="stat-value">${v}</div>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="stats-name">${pokemon.name}</div>
    <div class="stats-rows">${rowsHtml}</div>
    <div class="stats-divider"></div>
    <div class="bst-number">${bst}</div>
    <div class="bst-tier">${tier.label}</div>
  `;
}
