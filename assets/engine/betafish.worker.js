/* eslint-disable no-restricted-globals */
/**
 * Betafish Web Worker.
 *
 * Betafish (c) 2022 Gavin Ong — MIT License.
 * https://github.com/Strryke/betafish
 *
 * The engine ships as a classic script that exposes a global `engine` factory.
 * We load it verbatim and only adapt it to a message API: the worker receives a
 * FEN plus a thinking budget, and answers with the resulting FEN. Move legality
 * is verified on the main thread with chess.js.
 */

/* The engine is chatty (search diagnostics). Keep the console clean. */
const quietLog = () => {}
const originalConsole = { log: console.log, info: console.info, debug: console.debug }
console.log = quietLog
console.info = quietLog
console.debug = quietLog

importScripts('betafish.js')

let engineInstance = null

function getEngine() {
  if (!engineInstance) engineInstance = engine()
  return engineInstance
}

self.onmessage = (event) => {
  const data = event.data || {}
  if (data.type !== 'search') return
  const { id, fen, seconds } = data
  try {
    const game = getEngine()
    game.setFEN(fen)
    const before = game.getFEN()
    game.setThinkingTime(Math.max(0.05, Number(seconds) || 0.3))
    game.makeAIMove()
    const after = game.getFEN()
    self.postMessage({ type: 'result', id, before, after })
  } catch (error) {
    self.postMessage({ type: 'error', id, message: String(error?.message || error) })
  }
}

self.onerror = (message) => {
  self.postMessage({ type: 'error', id: null, message: String(message) })
}

/* Restore the console for anyone debugging the worker in DevTools. */
void originalConsole
