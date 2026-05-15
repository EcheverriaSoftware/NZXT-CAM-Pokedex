export const GEN_RANGES = [
  { gen: 1, min:   1, max:  151 },
  { gen: 2, min: 152, max:  251 },
  { gen: 3, min: 252, max:  386 },
  { gen: 4, min: 387, max:  493 },
  { gen: 5, min: 494, max:  649 },
  { gen: 6, min: 650, max:  721 },
  { gen: 7, min: 722, max:  809 },
  { gen: 8, min: 810, max:  905 },
  { gen: 9, min: 906, max: 1025 },
];

export function generationOf(dexId) {
  for (const r of GEN_RANGES) if (dexId >= r.min && dexId <= r.max) return r.gen;
  return null;
}

export const GEN_LABELS = {
  1: 'Kanto',
  2: 'Johto',
  3: 'Hoenn',
  4: 'Sinnoh',
  5: 'Unova',
  6: 'Kalos',
  7: 'Alola',
  8: 'Galar',
  9: 'Paldea',
};

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export function romanGen(n) {
  return ROMAN[n] ?? String(n);
}
