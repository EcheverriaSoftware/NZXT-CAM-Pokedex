# NZXT CAM Pokédex

A static 640×640 web widget that displays a random Pokémon (artwork, National Dex number, typing) and rotates every 25 minutes. Designed for NZXT CAM's circular AIO LCD displays (e.g. Kraken Elite), but runs in any modern Chromium browser.

## Run locally

From this directory, serve the files over any static HTTP server:

```bash
npx serve .
```

or:

```bash
python3 -m http.server 8000
```

Then open the served URL in Chrome.

## Preview at the target size

1. Open Chrome DevTools (F12).
2. Toggle the device toolbar (Ctrl/Cmd + Shift + M).
3. Set Responsive size to **640 × 640** and DPR to **1.0**.

You should see a Pokémon centered in the viewport with no scrollbars.

## Query parameters (for testing)

| Param | Effect |
|---|---|
| `?interval=5` | Override rotation interval (seconds). e.g. `?interval=5` rotates every 5 s. |
| `?pokemon=25` | Force a specific National Dex ID (1–1025). e.g. Pikachu. |

Example: `http://localhost:3000/?interval=10&pokemon=6` — force Charizard, rotate every 10 s.

## Files

```
index.html   markup + placeholder
app.js       fetch, rotation, render
types.js     TYPE_COLORS lookup
styles.css   layout + typography
```

No build step. No backend. No API key. Zero runtime dependencies.

## Data source

[PokeAPI v2](https://pokeapi.co/) — public, no auth, fair-use caching policy. Per-Pokémon payloads and last-shown state are cached in `localStorage`; artwork is cached via standard HTTP caching.
