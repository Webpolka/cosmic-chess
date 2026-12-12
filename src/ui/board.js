/**
 * BoardView — renders the position and owns all pointer interaction.
 *
 * Pieces are absolutely positioned inside a square layer and moved with CSS
 * transforms expressed as fractions of a square, which makes the drag animation
 * and the move animation use the same coordinate space.
 */

import { PIECE_SPRITE } from './pieces.js'

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1']

export function fileOf(square) {
  return FILES.indexOf(square[0])
}

export function rankOf(square) {
  return Number(square[1]) - 1 // 0 = rank 1
}

/** Parse the placement field of a FEN into { square: pieceCode }. */
export function parsePlacement(fen) {
  const map = {}
  const rows = (fen.split(' ')[0] || '').split('/')
  rows.forEach((row, rowIndex) => {
    let file = 0
    for (const char of row) {
      if (/\d/.test(char)) {
        file += Number(char)
      } else {
        const square = `${FILES[file]}${8 - rowIndex}`
        map[square] = (char === char.toUpperCase() ? 'w' : 'b') + char.toUpperCase()
        file += 1
      }
    }
  })
  return map
}

export class BoardView {
  /**
   * @param {HTMLElement} root
   * @param {object} opts
   * @param {(square: string) => Array<object>} opts.getLegalMoves
   * @param {(from: string, to: string) => void} opts.onMove
   * @param {() => boolean} opts.canInteract
   */
  constructor(root, { getLegalMoves, onMove, canInteract, onSelect, onInvalid } = {}) {
    this.root = root
    this.getLegalMoves = getLegalMoves ?? (() => [])
    this.onMove = onMove ?? (() => {})
    this.canInteract = canInteract ?? (() => false)
    this.onSelect = onSelect ?? (() => {})
    this.onInvalid = onInvalid ?? (() => {})

    this.orientation = 'w'
    this.playerColor = 'w'
    this.showCoords = true
    this.highlightLegal = true
    this.fen = null
    this.selected = null
    this.legalTargets = []
    this.drag = null
    this.interactive = false

    this.root.innerHTML = `
      ${PIECE_SPRITE}
      <div class="board-squares" aria-hidden="true"></div>
      <div class="board-pieces"></div>
      <div class="board-coords"></div>
    `
    this.squaresLayer = this.root.querySelector('.board-squares')
    this.piecesLayer = this.root.querySelector('.board-pieces')
    this.coordsLayer = this.root.querySelector('.board-coords')

    this.#buildSquares()
    this.#bindPointer()
  }

  #buildSquares() {
    const frag = document.createDocumentFragment()
    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        const sq = document.createElement('div')
        sq.className = `sq ${(row + col) % 2 === 0 ? 'sq--light' : 'sq--dark'}`
        sq.dataset.row = String(row)
        sq.dataset.col = String(col)
        frag.appendChild(sq)
      }
    }
    this.squaresLayer.appendChild(frag)
    this.squareEls = [...this.squaresLayer.children]
  }

  /** Convert board orientation into display coordinates. */
  #displayCoords(square) {
    const file = fileOf(square)
    const rank = rankOf(square)
    if (this.orientation === 'w') return { col: file, row: 7 - rank }
    return { col: 7 - file, row: rank }
  }

  #squareFromDisplay(col, row) {
    if (col < 0 || col > 7 || row < 0 || row > 7) return null
    if (this.orientation === 'w') return `${FILES[col]}${8 - row}`
    return `${FILES[7 - col]}${row + 1}`
  }

  #squareEl(square) {
    const { col, row } = this.#displayCoords(square)
    return this.squareEls[row * 8 + col] ?? null
  }

  setOrientation(side) {
    const next = side === 'b' ? 'b' : 'w'
    if (next === this.orientation) {
      this.playerColor = next
      return
    }
    this.orientation = next
    this.playerColor = next
    this.#applySquareColors()
    this.#renderCoords()
    if (this.fen) this.render(this.fen, { keepSelection: true })
  }

  setShowCoords(value) {
    this.showCoords = Boolean(value)
    this.root.classList.toggle('no-coords', !this.showCoords)
    this.#renderCoords()
  }

  setHighlightLegal(value) {
    this.highlightLegal = Boolean(value)
  }

  #applySquareColors() {
    for (const sq of this.squareEls) {
      const col = Number(sq.dataset.col)
      const row = Number(sq.dataset.row)
      sq.classList.toggle('sq--light', (row + col) % 2 === 0)
      sq.classList.toggle('sq--dark', (row + col) % 2 !== 0)
    }
  }

  #renderCoords() {
    if (!this.coordsLayer) return
    if (!this.showCoords) {
      this.coordsLayer.innerHTML = ''
      return
    }
    const files = this.orientation === 'w' ? FILES : [...FILES].reverse()
    const ranks = this.orientation === 'w' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8]
    this.coordsLayer.innerHTML = files
      .map((f, i) => `<span class="coord coord--file" style="--i:${i}">${f}</span>`)
      .join('')
    for (let i = 0; i < 8; i += 1) {
      const span = document.createElement('span')
      span.className = 'coord coord--rank'
      span.style.setProperty('--i', String(i))
      span.textContent = String(ranks[i])
      this.coordsLayer.appendChild(span)
    }
  }

  /** Public render. */
  render(fen, opts = {}) {
    const { animate = null, lastMove = null, checkSquare = null, keepSelection = false } = opts
    this.fen = fen
    const previousPieces = this.pieceEls
    this.pieceEls = new Map()
    if (!keepSelection) this.#clearSelection(false)

    const placement = parsePlacement(fen)
    const animatedMoves = new Map()
    if (animate?.moves) {
      for (const move of animate.moves) animatedMoves.set(move.to, move)
    }

    // Reuse the existing DOM nodes for pieces that stay identifiable across
    // this position. The old renderer destroyed and rebuilt all 32 SVG
    // subtrees on every move; reusing them keeps the per-move cost small
    // and lets the browser run the motion on the compositor alone.
    const reused = new Set()
    const sourceFor = (square, piece, move) => {
      if (move) {
        const el = previousPieces?.get(move.from)
        // The moving piece keeps its node even on promotion (piece code
        // changes); its artwork is refreshed below.
        if (el && !reused.has(el)) {
          reused.add(el)
          return el
        }
      }
      const el = previousPieces?.get(square)
      if (el && el.dataset.piece === piece && !reused.has(el)) {
        reused.add(el)
        return el
      }
      return null
    }

    // Captured piece ghost. It reuses the removed node's visual instead of
    // creating a new subtree; the node is the captured piece's own element
    // only when it is not reused as the capturing piece (it never is: the
    // capturing piece has a different code).
    if (animate?.captureSquare && animate.capturedPiece) {
      const ghost = this.#createPiece(animate.capturedPiece)
      this.#setCoords(ghost, animate.captureSquare)
      ghost.classList.add('piece--ghost')
      ghost.setAttribute('aria-hidden', 'true')
      this.piecesLayer.appendChild(ghost)
      setTimeout(() => ghost.remove(), 320)
    }

    // Drop DOM nodes that no longer have a piece (captures, promotions).
    // They are removed AFTER reuse is decided, so a captured piece never
    // doubles as the mover.
    if (previousPieces) {
      for (const el of previousPieces.values()) {
        if (!reused.has(el) && el.parentNode === this.piecesLayer) el.remove()
      }
    }

    for (const [square, piece] of Object.entries(placement)) {
      const move = animatedMoves.get(square)
      let el = sourceFor(square, piece, move)
      const isNew = !el
      if (isNew) el = this.#createPiece(piece, square)
      this.pieceEls.set(square, el)
      if (el.dataset.piece !== piece) {
        // Promotion reuses the pawn node: swap the artwork to the new piece.
        el.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true"><use href="#pc-${piece}"></use></svg>`
      }
      el.dataset.square = square
      el.dataset.piece = piece
      el.classList.toggle('piece--light', piece[0] === 'w')
      el.classList.toggle('piece--dark', piece[0] === 'b')
      if (move && previousPieces?.has(move.from)) {
        // Existing node: start at the origin, flip compositing on, then
        // move to the destination in the next frame. No layout read.
        this.#setCoords(el, move.from)
        el.classList.add('is-moving')
        this.piecesLayer.appendChild(el)
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (el.parentNode === this.piecesLayer) this.#setCoords(el, square)
          })
        })
        setTimeout(() => el.classList.remove('is-moving'), 300)
        continue
      }
      if (move) {
        // First render of this position (no previous node): show the piece
        // at its destination without a fake flight from nowhere.
        this.#setCoords(el, square)
        this.piecesLayer.appendChild(el)
        continue
      }
      this.#setCoords(el, square)
      this.piecesLayer.appendChild(el)
    }

    // Re-appending reused nodes above already moved them to the end of the
    // layer; that only changes stacking order. Movers get the top layer via
    // .is-moving. Static pieces therefore keep DOM order = FEN order.

    this.#applyHighlights(lastMove, checkSquare)
    this.#renderSelection()
  }

  #createPiece(piece, square) {
    const el = document.createElement('div')
    el.className = `piece piece--${piece[0] === 'w' ? 'light' : 'dark'}`
    el.dataset.piece = piece
    if (square) el.dataset.square = square
    el.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true"><use href="#pc-${piece}"></use></svg>`
    return el
  }

  #setCoords(el, square) {
    const { col, row } = this.#displayCoords(square)
    el.style.setProperty('--c', String(col))
    el.style.setProperty('--r', String(row))
  }

  #setFractionalCoords(el, c, r) {
    el.style.setProperty('--c', String(c))
    el.style.setProperty('--r', String(r))
  }

  #applyHighlights(lastMove, checkSquare) {
    for (const sq of this.squareEls) sq.classList.remove('is-last', 'is-check')
    if (lastMove) {
      this.#squareEl(lastMove.from)?.classList.add('is-last')
      this.#squareEl(lastMove.to)?.classList.add('is-last')
    }
    if (checkSquare) this.#squareEl(checkSquare)?.classList.add('is-check')
  }

  #clearSelection(notify = true) {
    this.selected = null
    this.legalTargets = []
    for (const sq of this.squareEls) sq.classList.remove('is-selected', 'is-legal', 'is-capture', 'is-hover')
    if (notify) this.onSelect(null)
  }

  #renderSelection() {
    for (const sq of this.squareEls) sq.classList.remove('is-selected', 'is-legal', 'is-capture')
    if (!this.selected) return
    this.#squareEl(this.selected)?.classList.add('is-selected')
    if (!this.highlightLegal) return
    for (const move of this.legalTargets) {
      const el = this.#squareEl(move.to)
      if (!el) continue
      el.classList.add(move.captured || move.flags?.includes('e') ? 'is-capture' : 'is-legal')
    }
  }

  select(square) {
    this.selected = square
    this.legalTargets = this.getLegalMoves(square) || []
    this.#renderSelection()
    this.onSelect(square)
  }

  clearSelection() {
    this.#clearSelection()
  }

  #bindPointer() {
    this.root.addEventListener('pointerdown', (event) => {
      if (event.button !== undefined && event.button !== 0) return
      const square = this.#pointToSquare(event.clientX, event.clientY)
      if (!square) return
      event.preventDefault()

      const placement = this.fen ? parsePlacement(this.fen) : {}
      const ownPiece = placement[square]
      const isPlayerPiece = ownPiece && this.interactive && ownPiece[0] === this.playerColor

      if (this.selected) {
        const target = this.legalTargets.find((m) => m.to === square)
        if (target) {
          const from = this.selected
          if (isPlayerPiece && square !== this.selected) {
            // Re-select a different piece instead of moving.
            this.select(square)
            return
          }
          this.#clearSelection(false)
          this.onMove(from, square, target)
          return
        }
        if (square === this.selected) {
          this.#clearSelection()
          return
        }
      }

      if (!isPlayerPiece) {
        this.#clearSelection()
        return
      }

      this.select(square)
      this.#startDrag(event, square)
    })

    this.root.addEventListener('pointermove', (event) => {
      if (!this.drag) return
      const rect = this.root.getBoundingClientRect()
      const size = rect.width / 8
      const col = (event.clientX - rect.left - this.drag.grabX) / size
      const row = (event.clientY - rect.top - this.drag.grabY) / size
      if (Math.abs(event.clientX - this.drag.startX) > 4 || Math.abs(event.clientY - this.drag.startY) > 4) {
        if (!this.drag.moved) {
          this.drag.moved = true
          this.drag.el.classList.add('is-dragging')
        }
      }
      if (this.drag.moved) {
        this.#setFractionalCoords(this.drag.el, col, row)
        const hovered = this.#pointToSquare(event.clientX, event.clientY)
        for (const sq of this.squareEls) sq.classList.remove('is-hover')
        if (hovered) this.#squareEl(hovered)?.classList.add('is-hover')
      }
    })

    const finish = (event, cancelled) => {
      if (!this.drag) return
      const drag = this.drag
      this.drag = null
      drag.el.classList.remove('is-dragging')
      for (const sq of this.squareEls) sq.classList.remove('is-hover')

      if (!drag.moved) return // click-to-select mode, waiting for the second tap

      if (cancelled) {
        this.#setCoords(drag.el, drag.square)
        this.#clearSelection()
        return
      }
      const target = this.#pointToSquare(event.clientX, event.clientY)
      if (!target) {
        this.#setCoords(drag.el, drag.square)
        this.#clearSelection()
        this.onInvalid()
        return
      }
      const legal = this.legalTargets.find((m) => m.to === target)
      if (!legal) {
        this.#setCoords(drag.el, drag.square)
        if (target !== drag.square) {
          this.#clearSelection()
          this.onInvalid()
        }
        return
      }
      this.#clearSelection(false)
      this.onMove(drag.square, target, legal)
    }

    this.root.addEventListener('pointerup', (event) => finish(event, false))
    this.root.addEventListener('pointercancel', (event) => finish(event, true))
    window.addEventListener('blur', () => {
      if (this.drag) {
        const drag = this.drag
        this.drag = null
        drag.el.classList.remove('is-dragging')
        this.#setCoords(drag.el, drag.square)
        this.#clearSelection()
      }
    })
  }

  #startDrag(event, square) {
    const pieceEl = this.pieceEls?.get(square)
    if (!pieceEl) return
    const rect = this.root.getBoundingClientRect()
    const size = rect.width / 8
    const { col, row } = this.#displayCoords(square)
    this.drag = {
      el: pieceEl,
      square,
      startX: event.clientX,
      startY: event.clientY,
      grabX: event.clientX - rect.left - col * size,
      grabY: event.clientY - rect.top - row * size,
      moved: false,
    }
    try {
      this.root.setPointerCapture(event.pointerId)
    } catch {
      /* pointer capture is best-effort */
    }
  }

  #pointToSquare(clientX, clientY) {
    const rect = this.root.getBoundingClientRect()
    if (!rect.width) return null
    const size = rect.width / 8
    const col = Math.floor((clientX - rect.left) / size)
    const row = Math.floor((clientY - rect.top) / size)
    return this.#squareFromDisplay(col, row)
  }

  /** Called by the controller before interaction is allowed. */
  setInteractive(value, playerColor = null) {
    this.interactive = Boolean(value)
    if (playerColor) this.playerColor = playerColor
    this.root.classList.toggle('is-locked', !this.interactive)
    if (!this.interactive) this.#clearSelection()
  }
}
