/**
 * COSMIC CHESS — logic tests (run with: npm test).
 * These exercise the rule layer, the clock, PGN export and the engine FEN matcher
 * without a browser.
 */
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { ChessSession } from '../src/core/session.js'
import { ChessClock, formatClock, formatTime } from '../src/core/clock.js'
import { buildPgn } from '../src/core/pgn.js'
import { findMoveByFen, hasMatingMaterial, placementOf } from '../src/core/rules.js'

let passed = 0
const failures = []

function test(name, fn) {
  try {
    fn()
    passed += 1
    console.log(`  ✓ ${name}`)
  } catch (error) {
    failures.push({ name, error })
    console.log(`  ✗ ${name}\n    ${error.message}`)
  }
}

function section(title) {
  console.log(`\n${title}`)
}

/* ------------------------------------------------------------------ rules */

section('chess.js rule integration')

test('records SAN, ply and FEN snapshots', () => {
  const s = new ChessSession()
  assert.equal(s.apply('e4').ok, true)
  assert.equal(s.apply('e5').ok, true)
  assert.equal(s.apply('Nf3').ok, true)
  assert.equal(s.ply, 3)
  assert.deepEqual(s.entries.map((e) => e.san), ['e4', 'e5', 'Nf3'])
  assert.equal(s.fenAt(0), s.startFen)
  assert.equal(s.fenAt(1).split(' ')[0], 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR')
})

test('rejects illegal moves without touching state', () => {
  const s = new ChessSession()
  const res = s.apply({ from: 'e2', to: 'e5' })
  assert.equal(res.ok, false)
  assert.equal(s.ply, 0)
})

test('castling is recorded and legal', () => {
  const s = new ChessSession()
  for (const m of ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']) assert.equal(s.apply(m).ok, true)
  const res = s.apply('O-O')
  assert.equal(res.ok, true)
  assert.equal(res.entry.san, 'O-O')
  assert.ok(res.entry.flags.includes('k'))
})

test('en passant removes the passed pawn', () => {
  const s = new ChessSession()
  for (const m of ['e4', 'a6', 'e5', 'd5']) assert.equal(s.apply(m).ok, true)
  const res = s.apply({ from: 'e5', to: 'd6' })
  assert.equal(res.ok, true)
  assert.ok(res.entry.flags.includes('e'))
  assert.ok(!s.liveFen().includes('3p4'))
})

test('promotion creates the chosen piece', () => {
  const s = new ChessSession({ startFen: '8/P7/8/8/8/8/8/K6k w - - 0 1' })
  const res = s.apply({ from: 'a7', to: 'a8', promotion: 'q' })
  assert.equal(res.ok, true)
  assert.equal(res.entry.san, 'a8=Q+')
})

test('checkmate ends the game with the right winner', () => {
  const s = new ChessSession()
  for (const m of ['f3', 'e5', 'g4']) assert.equal(s.apply(m).ok, true)
  const res = s.apply('Qh4#')
  assert.equal(res.ok, true)
  assert.equal(s.result?.reason, 'checkmate')
  assert.equal(s.result?.winner, 'b')
})

test('stalemate is a draw', () => {
  const s = new ChessSession({ startFen: '7k/8/6Q1/8/8/8/8/K7 w - - 0 1' })
  const res = s.apply('Qg7#')
  // Sanity: this is mate, not stalemate; use a real stalemate instead.
  assert.equal(res.ok, true)
  const s2 = new ChessSession({ startFen: '7k/5Q2/8/8/8/8/8/K7 w - - 0 1' })
  const r2 = s2.apply('Qg6')
  assert.equal(r2.ok, true)
  assert.equal(s2.result?.reason, 'stalemate')
  assert.equal(s2.result?.winner, null)
})

test('seventy-five move rule ends the game', () => {
  const s = new ChessSession({ startFen: '8/8/8/4k3/8/4K3/8/7R w - - 149 100' })
  const res = s.apply({ from: 'h1', to: 'h2' })
  assert.equal(res.ok, true)
  assert.equal(s.result?.reason, 'seventyfive')
})

test('threefold repetition is detected', () => {
  const s = new ChessSession()
  const cycle = ['Nf3', 'Nf6', 'Ng1', 'Ng8']
  for (const m of cycle) assert.equal(s.apply(m).ok, true)
  // Starting position has now occurred twice (ply 0 and ply 4).
  assert.equal(s.result, null)
  for (const m of ['Nf3', 'Nf6', 'Ng1', 'Ng8']) assert.equal(s.apply(m).ok, true)
  assert.equal(s.result?.reason, 'threefold')
})

test('insufficient material is a draw', () => {
  const s = new ChessSession({ startFen: '8/8/8/4k3/8/4K3/8/6B1 w - - 0 1' })
  s.apply({ from: 'g1', to: 'h2' })
  assert.equal(s.result?.reason, 'insufficient')
})

test('undo removes half-moves and restores the position', () => {
  const s = new ChessSession()
  for (const m of ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']) s.apply(m)
  s.undoOnce()
  assert.equal(s.ply, 4)
  assert.equal(s.turn, 'w')
  // A player cycle removes the computer reply and the player move together.
  const s2 = new ChessSession()
  for (const m of ['e4', 'e5', 'Nf3', 'Nc6']) s2.apply(m)
  const removed = s2.undoCycle('w')
  assert.equal(removed.length, 2)
  assert.equal(s2.ply, 2)
  assert.equal(s2.turn, 'w')
  assert.equal(s2.entries[0].san, 'e4')
})

test('history rows pair white and black moves', () => {
  const s = new ChessSession()
  for (const m of ['e4', 'e5', 'Nf3']) s.apply(m)
  const rows = s.historyRows()
  assert.equal(rows.length, 2)
  assert.equal(rows[0].white.san, 'e4')
  assert.equal(rows[0].black.san, 'e5')
  assert.equal(rows[1].white.san, 'Nf3')
  assert.equal(rows[1].black, null)
})

/* ------------------------------------------------------------------- pgn */

section('PGN export')

test('produces headers, move numbering and result', () => {
  const s = new ChessSession()
  for (const m of ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']) s.apply(m)
  const pgn = buildPgn(s, { white: 'Player', black: 'Betafish' })
  assert.match(pgn, /\[Event "COSMIC CHESS"\]/)
  assert.match(pgn, /\[White "Player"\]/)
  assert.match(pgn, /\[Black "Betafish"\]/)
  assert.match(pgn, /1\. e4 e5 2\. Nf3 Nc6 3\. Bc4 \*/)
})

test('checkmate result is written as 1-0', () => {
  const s = new ChessSession()
  for (const m of ['f3', 'e5', 'g4', 'Qh4#']) s.apply(m)
  const pgn = buildPgn(s)
  assert.match(pgn, /\[Result "0-1"\]/)
  assert.match(pgn, /Qh4# 0-1/)
})

/* ----------------------------------------------------------------- clock */

section('clock')

test('derives remaining time from timestamps, not intervals', () => {
  let now = 1000
  const clock = new ChessClock({ whiteMs: 60000, blackMs: 60000, now: () => now })
  clock.setActive('w')
  now += 5000
  assert.equal(clock.remaining('w'), 55000)
  now += 1250
  assert.equal(clock.remaining('w'), 53750)
  assert.equal(clock.remaining('b'), 60000)
})

test('increment is credited to the side that moved', () => {
  let now = 0
  const clock = new ChessClock({ whiteMs: 180000, blackMs: 180000, incrementMs: 2000, now: () => now })
  clock.setActive('w')
  now += 10000
  clock.addIncrement('w')
  clock.setActive('b')
  assert.equal(clock.remaining('w'), 172000)
})

test('flags a side at zero and never goes negative', () => {
  let now = 0
  const clock = new ChessClock({ whiteMs: 3000, blackMs: 3000, now: () => now })
  clock.setActive('w')
  now += 4000
  assert.equal(clock.remaining('w'), 0)
  assert.equal(clock.flaggedSide(), 'w')
})

test('untimed mode never counts down', () => {
  let now = 0
  const clock = new ChessClock({ whiteMs: 0, blackMs: 0, untimed: true, now: () => now })
  clock.setActive('w')
  now += 999999
  assert.equal(clock.remaining('w'), 0)
  assert.equal(clock.flaggedSide(), null)
})

test('formats times for display', () => {
  assert.equal(formatTime(65000), '1:05')
  assert.equal(formatTime(3725000), '1:02:05')
  assert.equal(formatClock(9999), '9.9')
  assert.equal(formatClock(65000), '1:05')
  assert.equal(formatClock(0, true), '∞')
})

/* ------------------------------------------------------- engine matching */

section('engine FEN → chess.js move')

test('matches a normal move', () => {
  const before = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  const after = new Chess(before).move('e4').after
  const move = findMoveByFen(before, after)
  assert.equal(move.from, 'e2')
  assert.equal(move.to, 'e4')
})

test('matches Betafish-style FEN with zeroed move counters', () => {
  const before = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  const chess = new Chess(before)
  chess.move('Nf3')
  const parts = chess.fen().split(' ')
  const betafishStyle = `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]} 1 0`
  const move = findMoveByFen(before, betafishStyle)
  assert.equal(move.from, 'g1')
  assert.equal(move.to, 'f3')
})

test('matches a promotion move', () => {
  const before = '8/P7/8/8/8/8/8/K6k w - - 0 1'
  const after = new Chess(before).move({ from: 'a7', to: 'a8', promotion: 'n' }).after
  const move = findMoveByFen(before, after)
  assert.equal(move.promotion, 'n')
})

test('returns null for a position that cannot be reached in one move', () => {
  const before = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  const after = '8/8/8/8/8/8/8/8 w - - 0 1'
  assert.equal(findMoveByFen(before, after), null)
})

test('placement comparison ignores move counters', () => {
  assert.equal(
    placementOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 4'),
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w',
  )
})

test('material check understands bare king and lone minor', () => {
  const bare = new Chess('8/8/8/4k3/8/4K3/8/8 w - - 0 1').board()
  assert.equal(hasMatingMaterial(bare, 'w'), false)
  const minor = new Chess('8/8/8/4k3/8/4K3/8/6B1 w - - 0 1').board()
  assert.equal(hasMatingMaterial(minor, 'w'), false)
  const rook = new Chess('8/8/8/4k3/8/4K3/8/7R w - - 0 1').board()
  assert.equal(hasMatingMaterial(rook, 'w'), true)
})

/* ---------------------------------------------------------------- summary */

console.log(`\n${passed} passed, ${failures.length} failed`)
if (failures.length) {
  for (const failure of failures) console.error(failure.error)
  process.exit(1)
}
