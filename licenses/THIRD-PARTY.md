# Third-party notices — COSMIC CHESS

This file records every third-party component, its licence and how the licence
obligations are met in the published build.

## Runtime components (shipped to users)

| Component | Version | Licence | Obligation | Where the notice lives |
|---|---|---|---|---|
| **Betafish** — chess engine by Gavin Ong | upstream `main` (fetched 2026-12-07) | **MIT** | Keep copyright + permission text | `licenses/BETAFISH-LICENSE`, and `engine/BETAFISH-LICENSE` inside the published site |
| **chess.js** — chess rules by Jeff Hlywa | 1.4.0 | **BSD-2-Clause** | Keep copyright + conditions | `licenses/CHESS.JS-LICENSE` |
| **Workbox** (via vite-plugin-pwa, service worker runtime) | 7.x | **MIT** | Keep copyright + permission text | Bundled by the build; see `node_modules/workbox-*/LICENSE` |
| **vite-plugin-pwa** | 1.3.0 | **MIT** | Build-time only | `node_modules/vite-plugin-pwa/LICENSE` |

Betafish is loaded verbatim from `assets/engine/betafish.js`; the worker adapter
(`assets/engine/betafish.worker.js`) is original code written for this project.
The engine file was not modified.

### Betafish provenance / third-party borrowing

The Betafish repository contains a single MIT licence (Copyright (c) 2022 Gavin
Ong) and its README credits:

- WukongJS by Maksim Korzh — credited as tutoring/guidance, not as a code base;
- Bluefever Software's chess-programming video series — the tutorial lineage the
  engine follows;
- PeSTO piece-square tables (public domain evaluation tables, widely reused);
- The Chess Programming Wiki (reference material).

No GPL/AGPL code is included. WukongJS itself has no licence file, but Betafish is
a standalone implementation published under MIT by its author; we ship it as
provided by that repository. If the project owner wants zero ambiguity about the
tutorial lineage, replacing the engine is a self-contained change
(`src/core/engine/client.js` + `assets/engine/`).

## Development-only components (not shipped)

| Component | Version | Licence |
|---|---|---|
| Vite | 7.3.8 | MIT |
| puppeteer-core (E2E tests) | 26.0.0 | Apache-2.0 |
| esbuild (Vite dependency) | 0.28.x | MIT |

## Assets supplied by the project owner — **provenance to confirm**

These files were present in the project before development started and were used
as-is:

- `assets/images/alyona-logo.png` (Alyona Games logo)
- `assets/icons/*` (favicon set and manifest icons)

Background music is **not** bundled with this project. It is streamed from the
separate public asset repository
`https://github.com/Webpolka/cosmic-game-assets` (tag `v2.0.0`) through jsDelivr;
the shared `CDN_TRACKS` export (`exports/cdn-tracks.js`) is loaded at runtime
by `src/audio/music.js` — there is no local copy of the track list.
Known upstream issue: that export points track-08 at a `v2.0.3` URL that does
not exist (404); the player simply skips the broken track.

## Original assets created for this project

- `assets/sfx/*.wav` — 11 sound effects, synthesised from scratch by
  `scripts/generate-sfx.py`. No third-party samples, dedicated to the project.
- All SVG piece artwork (`src/ui/pieces.js`), the starfield, UI, CSS and code.
