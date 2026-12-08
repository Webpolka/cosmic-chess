/**
 * ChessSession — the single source of truth for a game.
 *
 * Rules, legality and SAN come from chess.js; this module adds the move log with
 * FEN snapshots (needed for history browsing), draw/win detection that covers the
 * 75-move and fivefold rules, and undo.
 */
import { Chess } from 'chess.js'

const REPEATABLE_FIELDS = (fen) => fen.split(' ').slice(0, 4).join(' ')

export class ChessSession {
  constructor({ startFen } = {}) {
    this.startFen = startFen || new Chess().fen()
    this.reset()
  }

  reset() {
    this.chess = new Chess(this.startFen)
    /** @type {Array<object>} one entry per half-move */
    this.entries = []
    this.result = null
    this.repetitions = new Map([[REPEATABLE_FIELDS(this.startFen), 1]])
  }

  get turn() {
    return this.chess.turn()
  }

  get ply() {
    return this.entries.length
  }

  get lastEntry() {
    return this.entries[this.entries.length - 1] ?? null
  }

  fenAt(ply) {
    if (ply <= 0) return this.startFen
    const entry = this.entries[ply - 1]
    return entry ? entry.fenAfter : this.startFen
  }

  /** Current position that the board should show when live. */
  liveFen() {
    return this.chess.fen()
  }

  legalMovesFrom(square) {
    return this.chess.moves({ square, verbose: true })
  }

  allLegalMoves() {
    return this.chess.moves({ verbose: true })
  }

  /**
   * Apply a move. Accepts { from, to, promotion } or a SAN string.
   * @returns {{ok: true, entry: object} | {ok: false, error: string}}
   */
  apply(input) {
    if (this.result) return { ok: false, error: 'The game is already over.' }
    let move
    try {
      move = typeof input === 'string' ? this.chess.move(input) : this.chess.move({ ...input, promotion: input.promotion })
    } catch {
      return { ok: false, error: 'Illegal move.' }
    }
    if (!move) return { ok: false, error: 'Illegal move.' }

    const entry = {
      ply: this.entries.length + 1,
      color: move.color,
      san: move.san,
      from: move.from,
      to: move.to,
      promotion: move.promotion ?? null,
      piece: move.piece,
      captured: move.captured ?? null,
      flags: move.flags,
      fenBefore: move.before,
      fenAfter: move.after,
      moveNumber: this.entries.length % 2 === 0 ? Math.floor(this.entries.length / 2) + 1 : Math.floor(this.entries.length / 2) + 1,
    }
    this.entries.push(entry)

    const key = REPEATABLE_FIELDS(move.after)
    this.repetitions.set(key, (this.repetitions.get(key) ?? 0) + 1)

    this.result = this.#detectResult()
    return { ok: true, entry }
  }

  #detectResult() {
    const c = this.chess
    if (c.isCheckmate()) {
      return { winner: c.turn() === 'w' ? 'b' : 'w', reason: 'checkmate', detail: 'Checkmate' }
    }
    if (c.isStalemate()) return { winner: null, reason: 'stalemate', detail: 'Stalemate' }
    if (c.isInsufficientMaterial()) return { winner: null, reason: 'insufficient', detail: 'Insufficient material' }

    const halfmove = Number(this.chess.fen().split(' ')[4] ?? 0)
    if (halfmove >= 150) return { winner: null, reason: 'seventyfive', detail: 'Seventy-five-move rule' }

    const maxReps = Math.max(...this.repetitions.values())
    if (maxReps >= 5) return { winner: null, reason: 'fivefold', detail: 'Fivefold repetition' }

    if (c.isDrawByFiftyMoves()) return { winner: null, reason: 'fifty', detail: 'Fifty-move rule' }
    if (c.isThreefoldRepetition()) return { winner: null, reason: 'threefold', detail: 'Threefold repetition' }
    if (c.isDraw()) return { winner: null, reason: 'draw', detail: 'Draw' }
    return null
  }

  /** External endings: resignation, flag fall, engine failure. */
  finish({ winner, reason, detail }) {
    this.result = { winner, reason, detail }
    return this.result
  }

  canUndo() {
    return this.entries.length > 0
  }

  /** Remove one half-move. */
  undoOnce() {
    if (!this.entries.length) return null
    const entry = this.entries.pop()
    this.chess.undo()
    const key = REPEATABLE_FIELDS(entry.fenAfter)
    const count = (this.repetitions.get(key) ?? 1) - 1
    if (count <= 0) this.repetitions.delete(key)
    else this.repetitions.set(key, count)
    this.result = null
    return entry
  }

  /**
   * Undo one full player cycle: the computer reply plus the player's own move.
   * If the computer has not replied yet, only the player's move is removed.
   */
  undoCycle(playerColor) {
    const removed = []
    if (!this.entries.length) return removed
    if (this.entries[this.entries.length - 1].color !== playerColor) {
      const e = this.undoOnce()
      if (e) removed.push(e)
    }
    if (this.entries.length && this.entries[this.entries.length - 1].color === playerColor) {
      const e = this.undoOnce()
      if (e) removed.push(e)
    }
    return removed.reverse()
  }

  historyRows() {
    const rows = []
    for (const entry of this.entries) {
      const index = entry.ply - 1
      const moveNo = Math.floor(index / 2) + 1
      if (entry.color === 'w') rows.push({ no: moveNo, white: entry, black: null })
      else {
        const last = rows[rows.length - 1]
        if (last && last.no === moveNo) last.black = entry
        else rows.push({ no: moveNo, white: null, black: entry })
      }
    }
    return rows
  }
}

export function otherSide(side) {
  return side === 'w' ? 'b' : 'w'
}

export function sideName(side) {
  return side === 'w' ? 'WHITE' : 'BLACK'
}
