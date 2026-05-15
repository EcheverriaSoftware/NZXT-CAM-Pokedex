const TIERS = [
  { min: 680, label: 'LEGENDARY'     },
  { min: 600, label: 'PSEUDO-LEGEND' },
  { min: 550, label: 'POWERHOUSE'    },
  { min: 500, label: 'STRONG'        },
  { min: 400, label: 'AVERAGE'       },
  { min: 300, label: 'DEVELOPING'    },
  { min:   0, label: 'FRAIL'         },
];

export function tierOf(bst) {
  for (const t of TIERS) if (bst >= t.min) return t;
  return TIERS[TIERS.length - 1];
}
