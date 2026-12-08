/** Pure chess helpers shared by the controller and the tests. */
import { Chess } from 'chess.js'

/** First two FEN fields: piece placement + side to move. */
export function placementOf(fen) {
  const parts = String(fen).split(' ')
  return `${parts[0]} ${parts[1]}`
}

/**
 * Betafish answers with a FEN, not a move. Find the chess.js move that produces
 * that position. Matching on placement + side to move is unambiguous (a move is
 * fully determined by which squares changed), with a stricter 4-field check used
 * when it is available.
 *
 * @returns {{from: string, to: string, promotion?: string}|null}
 */
export function findMoveByFen(beforeFen, afterFen) {
  if (!afterFen) return null
  const targetPlacement = placementOf(afterFen)
  const targetFull = String(afterFen).split(' ').slice(0, 4).join(' ')
  const probe = new Chess(beforeFen)
  let best = null
  for (const move of probe.moves({ verbose: true })) {
    const sim = new Chess(beforeFen)
    sim.move({ from: move.from, to: move.to, promotion: move.promotion })
    const fen = sim.fen()
    if (placementOf(fen) !== targetPlacement) continue
    const candidate = { from: move.from, to: move.to, promotion: move.promotion }
    if (fen.split(' ').slice(0, 4).join(' ') === targetFull) return candidate
    best = candidate
  }
  return best
}

/** Does `side` still have enough material to deliver mate? */
export function hasMatingMaterial(board, side) {
  let minors = 0
  let others = 0
  for (const row of board) {
    for (const cell of row) {
      if (!cell || cell.color !== side) continue
      if (cell.type === 'k') continue
      if (cell.type === 'p' || cell.type === 'r' || cell.type === 'q') others += 1
      else minors += 1
    }
  }
  if (others > 0) return true
  return minors >= 2
}

/** Square of the side-to-move king (for the check highlight). */
export function kingSquare(chess) {
  const turn = chess.turn()
  const board = chess.board()
  for (let r = 0; r < 8; r += 1) {
    for (let f = 0; f < 8; f += 1) {
      const cell = board[r][f]
      if (cell && cell.type === 'k' && cell.color === turn) return `${'abcdefgh'[f]}${8 - r}`
    }
  }
  return null
}
