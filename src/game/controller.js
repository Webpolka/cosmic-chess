/**
 * GameController — orchestrates a single game: rules, clocks, engine turns,
 * history browsing, undo, persistence and end-of-game presentation.
 */
import { Chess } from 'chess.js'
import { BoardView } from '../ui/board.js'
import { ChessSession, otherSide, sideName } from '../core/session.js'
import { ChessClock } from '../core/clock.js'
import { EngineClient } from '../core/engine/client.js'
import { buildPgn } from '../core/pgn.js'
import { findMoveByFen, hasMatingMaterial, kingSquare } from '../core/rules.js'
import { clearGameRecord, loadGameRecord, saveGameRecord } from '../core/storage.js'
import { thinkingSecondsFor, timeControlById } from '../core/options.js'
import { hasTranslation, t } from '../i18n/index.js'

const STANDARD_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export class GameController {
  constructor({ store, audio, view, onLeaveGame, onNewGameRequested }) {
    this.store = store
    this.audio = audio
    this.view = view
    this.onLeaveGame = onLeaveGame ?? (() => {})
    this.onNewGameRequested = onNewGameRequested ?? (() => {})

    this.session = null
    this.playerColor = 'w'
    this.difficulty = 3
    this.clock = null
    this.viewPly = 0
    this.thinking = false
    this.token = 0
    this.clockAfter = []
    this.startedAt = 0
    this.finishedAt = 0
    this.tickTimer = null
    this.engine = null
    this.pendingResume = false

    this.board = new BoardView(document.getElementById('board'), {
      getLegalMoves: (square) => this.legalMovesFor(square),
      onMove: (from, to, move) => this.handleBoardMove(from, to, move),
      canInteract: () => this.canPlayerMove(),
      onInvalid: () => {
        this.audio.play('error', { kind: 'ui' })
        this.view.toast(t('toast.invalidMove'), 'warn')
      },
    })
    this.board.setShowCoords(this.store.get().showCoords)
    this.board.setHighlightLegal(this.store.get().highlightLegal)

    document.addEventListener('visibilitychange', () => {
      if (!this.session) return
      if (document.hidden) this.saveNow()
      else {
        this.clock?.resync()
        this.syncClockDisplay()
      }
    })
    window.addEventListener('beforeunload', () => this.saveNow())

    this.#wireView()
  }

  #wireView() {
    this.view.handlers.onUndo = () => this.handleUndo()
    this.view.handlers.onResign = () => this.handleResign()
    this.view.handlers.onExportPgn = () => this.openPgn()
    this.view.handlers.onCopyPgn = () => this.copyPgn()
    this.view.handlers.onDownloadPgn = () => this.downloadPgn()
    this.view.handlers.onCancelThink = () => this.cancelThinking(true)
    this.view.handlers.onResumeThink = () => this.startEngineTurn()
    this.view.handlers.onReturnLive = () => this.goToPly(this.session?.ply ?? 0)
    this.view.handlers.onNav = (where) => this.navigate(where)
    this.view.handlers.onSelectPly = (ply) => this.goToPly(ply)
    this.view.handlers.onResultNew = () => this.onNewGameRequested()
    this.view.handlers.onResultMenu = () => this.onLeaveGame()
    this.view.handlers.onResultReview = () => {
      this.view.hideGameOver()
      this.goToPly(0)
    }
    this.view.handlers.onResultPgn = () => this.openPgn()
  }

  // ---------------------------------------------------------------- lifecycle

  hasSavedGame() {
    return Boolean(loadGameRecord())
  }

  async newGame({ playerSide, timeId, customBase, customInc, difficulty }) {
    this.destroyEngine()
    clearGameRecord()
    this.view.hideGameOver()
    this.view.hideToast()

    this.playerColor = playerSide === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : playerSide
    this.difficulty = Number(difficulty) || 3

    const control = timeControlById(timeId)
    const base = control.id === 'custom' ? Number(customBase) * 60 : control.base
    const inc = control.id === 'custom' ? Number(customInc) : control.inc
    const untimed = control.id === 'none' || base <= 0

    this.session = new ChessSession({ startFen: STANDARD_FEN })
    this.clock = new ChessClock({
      whiteMs: base * 1000,
      blackMs: base * 1000,
      incrementMs: inc * 1000,
      untimed,
    })
    this.clockAfter = [this.clock.snapshot()]
    this.viewPly = 0
    this.thinking = false
    this.startedAt = Date.now()
    this.finishedAt = 0
    this.engine = new EngineClient({ onError: (err) => this.handleEngineError(err) })

    this.board.setOrientation(this.playerColor)
    this.view.setPlayerColor(this.playerColor)
    this.board.setShowCoords(this.store.get().showCoords)
    this.board.setHighlightLegal(this.store.get().highlightLegal)
    this.clock.setActive(this.session.turn)
    this.beginTicking()
    this.render()
    this.saveNow()

    if (this.session.turn !== this.playerColor) this.startEngineTurn()
  }

  /** @returns {boolean} whether a saved game was restored */
  resumeSaved() {
    const record = loadGameRecord()
    if (!record) return false
    try {
      const session = new ChessSession({ startFen: record.startFen || STANDARD_FEN })
      for (const move of record.moves ?? []) {
        const res = session.apply({ from: move.from, to: move.to, promotion: move.promotion ?? undefined })
        if (!res.ok) throw new Error('Corrupted move list')
      }
      this.destroyEngine()
      this.session = session
      this.playerColor = record.playerColor === 'b' ? 'b' : 'w'
      this.difficulty = Number(record.difficulty) || 3
      const clocks = record.clock ?? { w: 0, b: 0 }
      this.clock = new ChessClock({
        whiteMs: clocks.w,
        blackMs: clocks.b,
        incrementMs: record.incrementMs ?? 0,
        untimed: Boolean(record.untimed),
      })
      this.clockAfter = Array.isArray(record.clockAfter) && record.clockAfter.length
        ? record.clockAfter
        : [this.clock.snapshot()]
      this.startedAt = record.startedAt || Date.now()
      this.viewPly = session.ply
      this.thinking = false
      this.engine = new EngineClient({ onError: (err) => this.handleEngineError(err) })
      this.board.setOrientation(this.playerColor)
      this.view.setPlayerColor(this.playerColor)

      if (record.result && !session.result) session.finish(record.result)
      if (session.result) {
        this.clock.stop()
        this.showResult()
      } else {
        this.clock.setActive(session.turn)
        this.beginTicking()
        this.render()
        if (session.turn !== this.playerColor) this.startEngineTurn()
      }
      this.render()
      return true
    } catch {
      clearGameRecord()
      return false
    }
  }

  /** Called when leaving the game screen. */
  destroy() {
    this.view.hideGameOver()
    this.saveNow()
    this.cancelThinking(false)
    this.stopTicking()
    this.destroyEngine()
    this.clock?.stop()
    this.session = null
  }

  destroyEngine() {
    this.token += 1
    if (this.engine) {
      this.engine.dispose()
      this.engine = null
    }
  }

  // ------------------------------------------------------------------- board

  canPlayerMove() {
    return Boolean(
      this.session &&
        !this.session.result &&
        !this.thinking &&
        this.viewPly === this.session.ply &&
        this.session.turn === this.playerColor &&
        !document.body.classList.contains('is-modal-open'),
    )
  }

  legalMovesFor(square) {
    if (!this.canPlayerMove()) return []
    return this.session.legalMovesFrom(square)
  }

  async handleBoardMove(from, to, legalMove) {
    if (!this.canPlayerMove()) return
    const candidates = this.session.legalMovesFrom(from).filter((m) => m.to === to)
    if (!candidates.length) {
      this.audio.play('error', { kind: 'ui' })
      return
    }
    let promotion = legalMove?.promotion ?? null
    if (candidates.some((m) => m.promotion)) {
      promotion = await this.view.showPromotion(this.playerColor)
      const chosen = candidates.find((m) => m.promotion === promotion) ?? candidates[0]
      promotion = chosen.promotion
    }
    this.applyMove({ from, to, promotion: promotion ?? undefined })
  }

  applyMove(input) {
    if (!this.session || this.session.result) return false
    const res = this.session.apply(input)
    if (!res.ok) {
      this.view.toast(t('toast.invalidMove'), 'warn')
      return false
    }
    this.afterMove(res.entry)
    return true
  }

  afterMove(entry) {
    this.clock.addIncrement(entry.color)
    const result = this.session.result
    if (!result) {
      this.clock.setActive(otherSide(entry.color))
      this.viewPly = this.session.ply
    }
    this.clockAfter[this.session.ply] = this.clock.snapshot()

    if (this.viewPly === this.session.ply) {
      this.playMoveSound(entry)
      this.render({ animate: this.animationFor(entry) })
    } else {
      this.render()
    }
    this.saveNow()

    if (result) {
      this.finishGame(result)
      return
    }
    if (this.session.turn !== this.playerColor) this.startEngineTurn()
  }

  animationFor(entry) {
    const moves = [{ from: entry.from, to: entry.to }]
    const flags = entry.flags || ''
    const enemy = entry.color === 'w' ? 'b' : 'w'
    let captureSquare = null
    let capturedPiece = null
    if (flags.includes('e')) {
      captureSquare = `${entry.to[0]}${entry.from[1]}`
      capturedPiece = `${enemy}P`
    } else if (entry.captured) {
      captureSquare = entry.to
      capturedPiece = `${enemy}${entry.captured.toUpperCase()}`
    }
    if (flags.includes('k')) moves.push({ from: `h${entry.from[1]}`, to: `f${entry.from[1]}` })
    if (flags.includes('q')) moves.push({ from: `a${entry.from[1]}`, to: `d${entry.from[1]}` })
    return { moves, captureSquare, capturedPiece }
  }

  playMoveSound(entry) {
    const flags = entry.flags || ''
    if (this.session?.chess.isCheck()) this.audio.play('check')
    else if (flags.includes('k') || flags.includes('q')) this.audio.play('castle')
    else if (flags.includes('c') || flags.includes('e')) this.audio.play('capture')
    else if (entry.promotion) this.audio.play('promote')
    else this.audio.play('move')
  }

  // ------------------------------------------------------------------ engine

  startEngineTurn() {
    if (!this.session || this.session.result || this.thinking) return
    if (this.viewPly !== this.session.ply) return
    if (!this.engine) this.engine = new EngineClient({ onError: (err) => this.handleEngineError(err) })
    if (!this.engine.supported) {
      this.view.toast(t('toast.noWorker'), 'error')
      return
    }

    const side = this.session.turn
    const seconds = thinkingSecondsFor(this.difficulty, this.clock.remaining(side))
    const token = ++this.token
    this.thinking = true
    this.retriedForPly = null
    this.clock.setActive(side)
    this.board.setInteractive(false)
    this.view.setThinking(true)
    this.view.setUndoEnabled(false)
    this.syncClockDisplay()

    this.engine
      .search({ fen: this.session.liveFen(), seconds })
      .then(({ after }) => {
        if (token !== this.token || !this.session) return
        this.thinking = false
        this.view.setThinking(false)
        this.applyEngineResult(after)
      })
      .catch((error) => {
        if (token !== this.token || !this.session) return
        this.thinking = false
        this.view.setThinking(false)
        if (error?.message === 'Search cancelled.' || error?.message === 'Superseded by a newer request.') return
        this.retryEngineOnce(error)
      })
  }

  retryEngineOnce(error) {
    if (!this.session || this.session.result) return
    if (this.retriedForPly === this.session.ply) {
      this.view.toast(
        t('toast.engineErrorPaused', { message: error?.message || t('toast.unknownError') }),
        'error',
      )
      this.clock.stop()
      this.syncClockDisplay()
      this.view.setEnginePaused(true)
      this.view.setUndoEnabled(true)
      return
    }
    this.retriedForPly = this.session.ply
    this.view.toast(t('toast.engineRetry'), 'warn')
    setTimeout(() => {
      if (this.session && this.session.turn !== this.playerColor && !this.session.result) this.startEngineTurn()
    }, 350)
  }

  handleEngineError(error) {
    this.view.toast(t('toast.engineError', { message: error?.message || t('toast.unknownError') }), 'error')
  }

  cancelThinking(notifyUser) {
    if (!this.thinking) return
    this.token += 1
    this.thinking = false
    this.engine?.cancel()
    this.view.setThinking(false)
    this.board.setInteractive(this.canPlayerMove(), this.playerColor)
    this.syncClockDisplay()
    if (notifyUser) {
      // The computer still owes a move: pause its clock and offer a way back.
      this.clock.stop()
      this.syncClockDisplay()
      this.view.setEnginePaused(true)
      this.view.setUndoEnabled(this.session?.ply > 0)
      this.view.toast(t('toast.enginePaused'), 'info')
    }
  }

  applyEngineResult(afterFen) {
    const before = this.session.liveFen()
    const move = this.findMove(before, afterFen)
    if (!move) {
      this.view.toast(t('toast.invalidEngineMove'), 'error')
      return
    }
    const res = this.session.apply(move)
    if (!res.ok) {
      this.view.toast(t('toast.illegalEngineMove'), 'error')
      return
    }
    this.afterMove(res.entry)
  }

  /** Match Betafish's resulting FEN against a legal chess.js move. */
  findMove(beforeFen, afterFen) {
    return findMoveByFen(beforeFen, afterFen)
  }

  // ------------------------------------------------------------------- clock

  beginTicking() {
    this.stopTicking()
    this.tickTimer = setInterval(() => this.tick(), 150)
    this.syncClockDisplay()
  }

  stopTicking() {
    if (this.tickTimer) clearInterval(this.tickTimer)
    this.tickTimer = null
  }

  tick() {
    if (!this.session || this.session.result) return
    const flagged = this.clock?.flaggedSide()
    if (flagged) {
      this.handleFlag(flagged)
      return
    }
    this.syncClockDisplay()
  }

  syncClockDisplay() {
    if (!this.clock) return
    this.view.updateClocks(this.clock.both(), this.clock.active, this.clock.untimed)
  }

  handleFlag(side) {
    if (!this.session || this.session.result) return
    this.clock.stop()
    const winner = otherSide(side)
    const canMate = hasMatingMaterial(this.session.chess.board(), winner)
    const result = canMate
      ? { winner, reason: 'timeout', detail: `${sideName(side)} ran out of time` }
      : { winner: null, reason: 'timeout', detail: 'Time expired with insufficient material' }
    this.session.finish(result)
    this.finishGame(result)
  }

  // ------------------------------------------------------------------ result

  finishGame(result) {
    this.clock?.stop()
    this.thinking = false
    this.token += 1
    this.view.setThinking(false)
    this.board.setInteractive(false)
    this.finishedAt = Date.now()
    this.retriedForPly = null
    if (this.viewPly === this.session.ply) this.render()
    this.showResult(result)
    this.saveNow()

    if (result.reason === 'checkmate') this.audio.play('mate')
    else if (result.winner === this.playerColor) this.audio.play('win')
    else if (result.winner === null) this.audio.play('draw')
    else this.audio.play('lose')
  }

  showResult(result = this.session?.result) {
    if (!result) return
    const outcome = result.winner === null ? 'draw' : result.winner === this.playerColor ? 'win' : 'loss'
    const elapsed = Math.max(0, (this.finishedAt || Date.now()) - this.startedAt)
    const h = Math.floor(elapsed / 3600000)
    const m = Math.floor((elapsed % 3600000) / 60000)
    const s = Math.floor((elapsed % 60000) / 1000)
    this.view.showGameOver({
      kicker:
        outcome === 'win'
          ? t('result.kickerWin')
          : outcome === 'loss'
            ? t('result.kickerLoss')
            : t('result.kickerDraw'),
      title: outcome === 'win' ? t('result.win') : outcome === 'loss' ? t('result.lose') : t('result.draw'),
      outcome,
      reason: this.describeResult(result),
      moves: Math.ceil(this.session.ply / 2),
      time: h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`,
    })
  }

  /** Localized sentence explaining why the game ended. */
  describeResult(result) {
    const key = `reason.${result.reason}`
    const base = hasTranslation(key) ? t(key) : result.detail
    if (result.reason !== 'checkmate') return base
    const tail = result.winner === this.playerColor ? t('reason.matedByYou') : t('reason.kingFallen')
    return `${base} — ${tail}`
  }

  /** Re-render language-dependent state after a live language switch. */
  relocalize() {
    if (!this.session) return
    this.view.setPlayerColor(this.playerColor)
    this.syncClockDisplay()
    this.view.renderHistory(this.session, { viewPly: this.isLive() ? this.session.ply : this.viewPly })
    if (this.session.result && !this.view.gameoverModal.classList.contains('is-hidden')) {
      this.showResult()
    }
  }

  // ------------------------------------------------------------------ history

  isLive() {
    return !this.session || this.viewPly === this.session.ply
  }

  goToPly(ply) {
    if (!this.session) return
    const target = Math.max(0, Math.min(this.session.ply, ply))
    const wasLive = this.isLive()
    this.viewPly = target
    this.render()
    if (!wasLive && this.isLive() && !this.session.result && this.session.turn !== this.playerColor) {
      this.startEngineTurn()
    }
  }

  navigate(where) {
    if (!this.session) return
    const live = this.session.ply
    const current = this.viewPly
    if (where === 'first') this.goToPly(0)
    else if (where === 'last') this.goToPly(live)
    else if (where === 'prev') this.goToPly(current - 1)
    else if (where === 'next') this.goToPly(current + 1)
  }

  async handleUndo() {
    if (!this.session || !this.session.ply) return
    if (!this.isLive()) this.viewPly = this.session.ply
    if (this.thinking) this.cancelThinking(false)
    this.token += 1
    this.session.undoCycle(this.playerColor)
    this.view.hideGameOver()
    this.view.setEnginePaused(false)
    this.view.setThinking(false)
    this.finishedAt = 0
    const restore = this.clockAfter[this.session.ply] ?? { w: 0, b: 0 }
    this.clock.restore(restore, this.session.turn)
    this.viewPly = this.session.ply
    this.render()
    this.saveNow()
    if (this.session.turn !== this.playerColor) this.startEngineTurn()
  }

  async handleResign() {
    if (!this.session || this.session.result) return
    const ok = await this.view.confirm(t('confirm.resignText'), t('confirm.resignTitle'))
    if (!ok) return
    const result = { winner: otherSide(this.playerColor), reason: 'resign', detail: 'You resigned' }
    this.session.finish(result)
    this.cancelThinking(false)
    this.finishGame(result)
  }

  // --------------------------------------------------------------------- view

  render({ animate = null } = {}) {
    if (!this.session) return
    const livePly = this.session.ply
    const isLive = this.viewPly === livePly
    const fen = isLive ? this.session.liveFen() : this.session.fenAt(this.viewPly)
    const shownEntry = this.viewPly > 0 ? this.session.entries[this.viewPly - 1] : null
    const checkSquare = isLive && this.session.chess.isCheck() ? kingSquare(this.session.chess) : null

    this.board.render(fen, {
      animate: isLive ? animate : null,
      lastMove: shownEntry ? { from: shownEntry.from, to: shownEntry.to } : null,
      checkSquare,
    })
    this.board.setInteractive(this.canPlayerMove(), this.playerColor)
    this.syncClockDisplay()
    this.view.renderHistory(this.session, { viewPly: isLive ? livePly : this.viewPly })
    this.view.setHistoryState({
      isLive,
      canBack: this.viewPly > 0,
      canForward: this.viewPly < livePly,
    })
    this.view.setUndoEnabled(isLive && livePly > 0 && !this.thinking && !this.session.result)
  }

  // -------------------------------------------------------------------- PGN

  pgnText() {
    if (!this.session) return ''
    const control = this.store.get()
    const tc = timeControlById(control.timeId)
    const untimed = this.clock?.untimed
    return buildPgn(this.session, {
      white: this.playerColor === 'w' ? 'Player' : 'Betafish',
      black: this.playerColor === 'b' ? 'Player' : 'Betafish',
      timeControl: untimed ? '-' : tc.id === 'custom' ? `${control.customBase}+${control.customInc}` : tc.id,
      termination: this.session.result?.detail ?? 'Unfinished',
      date: undefined,
    })
  }

  openPgn() {
    this.view.showPgn(this.pgnText())
  }

  async copyPgn() {
    const text = this.pgnText()
    try {
      await navigator.clipboard.writeText(text)
      this.view.toast(t('toast.pgnCopied'), 'ok')
    } catch {
      const area = document.getElementById('pgn-text')
      area.select()
      this.view.toast(t('toast.pgnCopyManual'), 'warn')
    }
  }

  downloadPgn() {
    const text = this.pgnText()
    const blob = new Blob([text], { type: 'application/x-chess-pgn' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `cosmic-chess-${new Date().toISOString().slice(0, 10)}.pgn`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    this.view.toast(t('toast.pgnDownloaded'), 'ok')
  }

  // ------------------------------------------------------------- persistence

  saveNow() {
    if (!this.session || !this.clock) return
    const control = this.store.get()
    saveGameRecord({
      savedAt: Date.now(),
      startFen: this.session.startFen,
      moves: this.session.entries.map((e) => ({ from: e.from, to: e.to, promotion: e.promotion ?? null })),
      playerColor: this.playerColor,
      difficulty: this.difficulty,
      timeId: control.timeId,
      incrementMs: this.clock.incrementMs,
      untimed: this.clock.untimed,
      clock: this.clock.both(),
      active: this.clock.active,
      clockAfter: this.clockAfter,
      result: this.session.result,
      startedAt: this.startedAt,
    })
  }
}
