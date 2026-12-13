# COSMIC CHESS

A complete, fully client-side space-themed chess game. You play full chess
against the **Betafish** engine running in a Web Worker, with real clocks, a full
move history, PGN export, save/resume and offline PWA support.

**No backend, no remote APIs, no CDN.** Everything runs in the browser and the
site works from GitHub Pages.

## Stack

| Layer | Choice |
|---|---|
| Build | Vite 7 |
| Rules / SAN / PGN | chess.js 1.4.0 (BSD-2-Clause) |
| Engine | Betafish (MIT), loaded verbatim in a classic Web Worker |
| Offline | vite-plugin-pwa + Workbox generated service worker |
| UI | Vanilla JS modules, CSS custom properties, Canvas starfield |

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build into dist/
npm run preview    # serve dist/ on http://localhost:4173
npm test           # rules, clock, PGN and engine-matcher tests
node scripts/e2e.mjs   # browser smoke test (needs Chrome; runs `dist/`)
```

Regenerate the original sound effects (optional):

```bash
python3 scripts/generate-sfx.py
```

## Project structure

```
index.html                  app shell (menu, setup, game, dialogs)
vite.config.js              base path, publicDir=assets, PWA/workbox config
assets/                     served as site root (fonts-free, local only)
  engine/betafish.js        Betafish engine, unmodified + its MIT licence
  engine/betafish.worker.js worker adapter (original)
  sfx/*.wav                 original synthesised effects
  icons/, images/           PWA icons and logo (owner-supplied)
src/
  main.js                   boot, screens, settings UI, PWA registration
  game/controller.js        game orchestration: turns, clock, undo, save
  core/session.js           chess.js wrapper, move log, result detection
  core/clock.js             timestamp-based clock (no interval drift)
  core/rules.js             FEN matching, material, king square
  core/pgn.js               PGN generation
  core/storage.js           versioned localStorage records
  core/settings.js          preferences store + normalisation
  core/options.js           time controls, difficulty levels
  core/engine/client.js     worker client (cancel, stale-guard, timeout)
  i18n/                     localization runtime + en/ru dictionaries
  audio/music.js            MusicManager (external CDN tracks, random rotation)
  ui/fullscreen.js          Fullscreen API toggle + state sync
  ui/board.js               board rendering, drag/tap input, animation
  ui/gameView.js            clock cards, history, dialogs, promotion picker
  ui/pieces.js              original inline SVG piece set
  ui/starfield.js           animated starfield (reduced-motion aware)
  ui/clockCards.js          clock card presentation
  styles/                   theme, board, screens
scripts/
  run-tests.mjs             logic tests      (npm test)
  e2e.mjs                   browser smoke test
  generate-sfx.py           sound-effect synthesis
licenses/                   third-party notices + full licence texts
.github/workflows/deploy.yml  build + GitHub Pages deploy
```

## How the engine is integrated

1. The main thread sends `{ type: 'search', id, fen, seconds }` to
   `engine/betafish.worker.js`.
2. The worker calls Betafish's public API: `setFEN(fen)`, `setThinkingTime(sec)`,
   `makeAIMove()`, `getFEN()` and returns the resulting FEN.
3. The main thread converts that FEN into a legal chess.js move
   (`src/core/rules.js: findMoveByFen`) and applies it. An invalid or illegal
   answer is **discarded**, never applied.
4. Cancellation terminates the worker (the engine search is synchronous), and a
   monotonically increasing token drops any stale response — so a new game, an
   undo, or a resign can never receive a move from an old search.

Betafish's own FEN writer emits `0 0` for the move counters, so moves are matched
on piece placement + side to move, which is unambiguous.

## Difficulty

Difficulty is a thinking-time budget, which genuinely changes search depth
(Betafish searches 4–8 plies in these ranges). No Elo is promised:

| Level | Thinking time |
|---|---|
| CADET | 0.3 s |
| PILOT | 0.7 s |
| OFFICER | 1.5 s |
| COMMANDER | 3 s |
| ADMIRAL | 6 s |

The budget is additionally capped by the remaining clock time so the engine does
not flag itself.

## Implemented chess rules

All rules come from chess.js: legal moves, captures, check, mate, stalemate,
castling, en passant, promotion, insufficient material, threefold repetition,
fifty-move rule. On top of that the session detects the **seventy-five-move rule**
and **fivefold repetition** (a game already ends at threefold, which is the
earlier, standard claim).

Time-outs are resolved with material: if the side with time left cannot possibly
mate (bare king or a single minor piece), the game is a draw instead of a win.

## Save / resume

The game is stored in `localStorage` under `cosmic-chess.save.v1` after every
move, on tab hide and before unload: start position, move list, both clock
balances, per-move clock snapshots (for undo), difficulty, side, result.
Restoring replays the move list through chess.js and rejects corrupted records.

Clocks are timestamp-based, so they keep running while the tab is hidden — no
free time is granted. On reload the saved remaining times are restored and the
clock continues from the moment the page becomes active again.

## Publishing to GitHub Pages

1. Create a repository and push this project (branch `main`).
2. In **Settings → Pages**, set **Source: GitHub Actions**.
3. The included workflow runs `npm ci`, `npm test`, `npm run build` and deploys
   `dist/`.

The Vite base path is derived automatically from `GITHUB_REPOSITORY`
(`/repo-name/`). To build for a user/organisation site or a custom path, set
`BASE_PATH`:

```bash
BASE_PATH=/ npm run build
```

A site hosted in a sub-folder (for example `https://alyona.github.io/cosmic-chess/`)
works without extra configuration.

## Known limitations

- The service worker is generated only for production builds; offline mode is not
  testable with `npm run dev` (use `npm run build && npm run preview`).
- Music tracks are cached on first play (the first visit stays light); the app
  shell, engine, sounds and icons are precached at install.
- Betafish is a JavaScript engine: strength is roughly club level, not
  Stockfish-level. This is a deliberate licence choice (MIT instead of GPL).
- The music files supplied with the project need a documented licence before a
  public release — see `licenses/THIRD-PARTY.md`.

## Licences

Betafish is MIT, chess.js is BSD-2-Clause, the build tooling is MIT. Full texts
and obligations are in `licenses/`.


##  Удаление страого приложения
Шаг 2. Удалим старую регистрацию Chrome
1. Открой chrome://apps.
2. Удали COSMIC CHESS.
3. Открой chrome://settings/content/all.
4. Найди webpolka.github.io.
5. Удали данные сайта.
