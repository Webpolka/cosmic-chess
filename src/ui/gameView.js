/**
 * GameView — all DOM for the game screen. It owns no chess logic; it renders
 * what the controller tells it and forwards user intent through callbacks.
 */
import { ClockCards } from './clockCards.js'
import { PIECE_SPRITE, pieceName } from './pieces.js'
import { t } from '../i18n/index.js'

const $ = (id) => document.getElementById(id)

export class GameView {
  constructor(handlers = {}) {
    this.handlers = handlers
    this.boardEl = $('board')
    this.boardWrap = document.querySelector('.board-wrap')
    this.thinkingEl = $('thinking')
    this.toastEl = $('toast')
    this.promotionEl = $('promotion')
    this.historyBody = $('history-body')
    this.historyEmpty = $('history-empty')
    this.historyScroll = $('history-scroll')
    this.returnLiveBtn = $('btn-return-live')
    this.undoBtn = $('btn-undo')
    this.clocks = new ClockCards({
      playerCard: $('clock-player'),
      computerCard: $('clock-computer'),
      playerSideEl: $('clock-player-side'),
    })
    this.gameoverModal = $('modal-gameover')
    this.pgnModal = $('modal-pgn')
    this.confirmModal = $('modal-confirm')
    this.toastTimer = null
    this.#wire()
  }

  #wire() {
    const h = this.handlers
    this.undoBtn.addEventListener('click', () => h.onUndo?.())
    $('btn-resign').addEventListener('click', () => h.onResign?.())
    $('btn-export-pgn').addEventListener('click', () => h.onExportPgn?.())
    $('btn-cancel-think').addEventListener('click', (event) => {
      if (event.currentTarget.dataset.action === 'resume') h.onResumeThink?.()
      else h.onCancelThink?.()
    })
    this.thinkingLabel = $('thinking-label')
    this.thinkingButton = $('btn-cancel-think')
    this.returnLiveBtn.addEventListener('click', () => h.onReturnLive?.())
    $('btn-first').addEventListener('click', () => h.onNav?.('first'))
    $('btn-prev').addEventListener('click', () => h.onNav?.('prev'))
    $('btn-next').addEventListener('click', () => h.onNav?.('next'))
    $('btn-last').addEventListener('click', () => h.onNav?.('last'))

    $('btn-result-new').addEventListener('click', () => h.onResultNew?.())
    $('btn-result-menu').addEventListener('click', () => h.onResultMenu?.())
    $('btn-result-history').addEventListener('click', () => h.onResultReview?.())
    $('btn-result-pgn').addEventListener('click', () => h.onResultPgn?.())

    $('btn-copy-pgn').addEventListener('click', () => h.onCopyPgn?.())
    $('btn-download-pgn').addEventListener('click', () => h.onDownloadPgn?.())
  }

  setThinking(visible) {
    this.thinkingEl.classList.toggle('is-hidden', !visible)
    this.thinkingEl.classList.remove('is-paused')
    this.thinkingLabel.textContent = t('game.thinking')
    this.thinkingButton.textContent = t('game.cancel')
    this.thinkingButton.dataset.action = 'cancel'
    this.boardEl?.classList.toggle('is-thinking', Boolean(visible))
  }

  /** Engine stopped by the user: offer a way back into the game. */
  setEnginePaused(paused) {
    this.thinkingEl.classList.toggle('is-hidden', !paused)
    this.thinkingEl.classList.toggle('is-paused', Boolean(paused))
    if (paused) {
      this.thinkingLabel.textContent = t('game.enginePaused')
      this.thinkingButton.textContent = t('game.resume')
      this.thinkingButton.dataset.action = 'resume'
    }
  }

  /** Re-apply language-dependent strings that JavaScript owns. */
  relocalize() {
    if (!this.thinkingEl.classList.contains('is-hidden')) {
      if (this.thinkingEl.classList.contains('is-paused')) this.setEnginePaused(true)
      else this.setThinking(true)
    }
  }

  toast(message, kind = 'info') {
    clearTimeout(this.toastTimer)
    this.toastEl.textContent = message
    this.toastEl.dataset.kind = kind
    this.toastEl.classList.remove('is-hidden')
    this.toastTimer = setTimeout(() => this.toastEl.classList.add('is-hidden'), 3200)
  }

  hideToast() {
    this.toastEl.classList.add('is-hidden')
  }

  updateClocks(times, activeSide, untimed) {
    this.clocks.update(times, activeSide, untimed)
  }

  setPlayerColor(side) {
    this.clocks.setPlayerColor(side)
  }

  setUndoEnabled(enabled) {
    this.undoBtn.disabled = !enabled
  }

  renderHistory(session, { viewPly }) {
    const rows = session.historyRows()
    this.historyBody.innerHTML = ''
    this.historyEmpty.classList.toggle('is-hidden', rows.length > 0)

    const livePly = session.ply
    for (const row of rows) {
      const tr = document.createElement('tr')
      const no = document.createElement('td')
      no.className = 'hist-no'
      no.textContent = String(row.no)
      tr.appendChild(no)
      for (const entry of [row.white, row.black]) {
        const td = document.createElement('td')
        if (entry) {
          const btn = document.createElement('button')
          btn.type = 'button'
          btn.className = 'hist-move'
          btn.dataset.ply = String(entry.ply)
          btn.textContent = entry.san
          if (entry.ply === livePly) btn.classList.add('is-live')
          if (entry.ply === viewPly) btn.classList.add('is-viewing')
          btn.addEventListener('click', () => this.handlers.onSelectPly?.(entry.ply))
          td.appendChild(btn)
        }
        tr.appendChild(td)
      }
      this.historyBody.appendChild(tr)
    }

    const target = this.historyBody.querySelector('.hist-move.is-viewing, .hist-move.is-live')
    if (target) {
      const container = this.historyScroll
      const offset = target.offsetTop - container.offsetTop
      if (offset < container.scrollTop || offset > container.scrollTop + container.clientHeight - 40) {
        container.scrollTop = Math.max(0, offset - container.clientHeight / 2)
      }
    }
  }

  setHistoryState({ isLive, canBack, canForward }) {
    this.returnLiveBtn.classList.toggle('is-hidden', isLive)
    $('btn-first').disabled = !canBack
    $('btn-prev').disabled = !canBack
    $('btn-next').disabled = !canForward
    $('btn-last').disabled = !canForward
    this.boardWrap.classList.toggle('is-reviewing', !isLive)
  }

  /** @returns {Promise<'q'|'r'|'b'|'n'>} */
  showPromotion(color) {
    return new Promise((resolve) => {
      const options = ['q', 'r', 'b', 'n']
      this.promotionEl.innerHTML = `
        <div class="promotion-inner">
          <p class="promotion-title">${t('game.promotionTitle')}</p>
          <div class="promotion-options">
            ${options
              .map(
                (p) => `<button type="button" class="promotion-option" data-piece="${p}" aria-label="${t('game.promoteTo', { piece: pieceName(`w${p}`) })}">
                  <svg viewBox="0 0 64 64"><use href="#pc-${color}${p.toUpperCase()}"></use></svg>
                </button>`,
              )
              .join('')}
          </div>
        </div>`
      this.promotionEl.classList.remove('is-hidden')
      const finish = (piece) => {
        this.promotionEl.classList.add('is-hidden')
        this.promotionEl.innerHTML = ''
        resolve(piece)
      }
      this.promotionEl.querySelectorAll('.promotion-option').forEach((btn) => {
        btn.addEventListener('click', () => finish(btn.dataset.piece))
      })
    })
  }

  showGameOver({ kicker, title, reason, moves, time, outcome }) {
    $('gameover-kicker').textContent = kicker
    $('gameover-title').textContent = title
    $('gameover-title').dataset.outcome = outcome
    $('gameover-reason').textContent = reason
    $('gameover-moves').textContent = String(moves)
    $('gameover-time').textContent = time
    this.gameoverModal.classList.remove('is-hidden')
    this.clocks.setResult(
      outcome === 'win' ? t('clock.victory') : outcome === 'loss' ? t('clock.defeat') : t('clock.draw'),
      reason,
    )
  }

  hideGameOver() {
    this.gameoverModal.classList.add('is-hidden')
  }

  showPgn(text) {
    $('pgn-text').value = text
    this.pgnModal.classList.remove('is-hidden')
  }

  closePgn() {
    this.pgnModal.classList.add('is-hidden')
  }

  /**
   * @returns {Promise<boolean>}
   */
  confirm(text, title = t('confirm.title')) {
    $('confirm-title').textContent = title
    $('confirm-text').textContent = text
    this.confirmModal.classList.remove('is-hidden')
    return new Promise((resolve) => {
      const yes = $('btn-confirm-yes')
      const onClick = (value) => {
        this.confirmModal.classList.add('is-hidden')
        yes.removeEventListener('click', onYes)
        resolve(value)
      }
      const onYes = () => onClick(true)
      yes.addEventListener('click', onYes, { once: true })
      // Cancel / close buttons.
      this.confirmModal.querySelectorAll('[data-close]').forEach((btn) => {
        btn.addEventListener(
          'click',
          () => {
            yes.removeEventListener('click', onYes)
            resolve(false)
          },
          { once: true },
        )
      })
    })
  }

  injectSpriteOnce() {
    if (document.getElementById('piece-sprite')) return
    document.body.insertAdjacentHTML('afterbegin', PIECE_SPRITE)
  }
}
