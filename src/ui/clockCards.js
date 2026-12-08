/** Clock cards: rendering and active/low-time states. */

import { formatClock } from '../core/clock.js'
import { t } from '../i18n/index.js'

export class ClockCards {
  constructor({ playerCard, computerCard, playerSideEl }) {
    this.playerCard = playerCard
    this.computerCard = computerCard
    this.playerSideEl = playerSideEl
    this.playerTime = playerCard.querySelector('.clock-time')
    this.computerTime = computerCard.querySelector('.clock-time')
    this.playerStatus = playerCard.querySelector('.clock-status')
    this.computerStatus = computerCard.querySelector('.clock-status')
    this.computerSide = computerCard.querySelector('.clock-side')
    this.playerColor = 'w'
    this.untimed = false
    this.active = null
    this.result = null
  }

  setPlayerColor(side) {
    this.playerColor = side
    this.playerSideEl.textContent = side === 'w' ? t('side.white') : t('side.black')
    this.computerSide.textContent = side === 'w' ? t('side.black') : t('side.white')
    if (this.result) {
      this.setResult(this.result.outcome, this.result.detail)
    } else if (this.lastTimes) {
      this.update(this.lastTimes, this.active, this.untimed)
    }
  }

  /**
   * @param {{w:number,b:number}} times
   * @param {'w'|'b'|null} active
   * @param {boolean} untimed
   */
  update(times, active, untimed = false) {
    this.lastTimes = times
    this.active = active
    this.untimed = untimed
    this.result = null

    const playerSide = this.playerColor
    const computerSide = playerSide === 'w' ? 'b' : 'w'
    const playerMs = times[playerSide]
    const computerMs = times[computerSide]

    this.playerTime.textContent = formatClock(playerMs, untimed)
    this.computerTime.textContent = formatClock(computerMs, untimed)

    const playerActive = active === playerSide && !untimed
    const computerActive = active === computerSide && !untimed
    this.playerCard.classList.toggle('is-active', playerActive)
    this.computerCard.classList.toggle('is-active', computerActive)
    this.playerCard.classList.toggle('is-low', !untimed && playerMs <= 20000)
    this.computerCard.classList.toggle('is-low', !untimed && computerMs <= 20000)

    this.playerStatus.textContent = untimed
      ? t('clock.untimed')
      : playerActive
        ? t('clock.yourMove')
        : t('clock.standingBy')
    this.computerStatus.textContent = untimed
      ? t('clock.untimed')
      : computerActive
        ? t('clock.calculating')
        : t('clock.standingBy')
  }

  setResult(playerOutcome, detail) {
    this.result = { outcome: playerOutcome, detail }
    this.playerCard.classList.remove('is-active')
    this.computerCard.classList.remove('is-active')
    this.playerStatus.textContent = playerOutcome
    this.computerStatus.textContent = detail ?? t('clock.gameOver')
  }
}
