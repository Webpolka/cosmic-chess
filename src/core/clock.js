/**
 * Chess clock driven by timestamps, never by counting intervals.
 *
 * Remaining time is always derived from the wall-clock delta since the last
 * sample, so throttled/suspended tabs cannot drift or hand out free time.
 */
export class ChessClock {
  constructor({ whiteMs = 0, blackMs = 0, incrementMs = 0, untimed = false, now = () => performance.now() } = {}) {
    this.now = now
    this.untimed = Boolean(untimed)
    this.incrementMs = Math.max(0, incrementMs || 0)
    this._w = Math.max(0, whiteMs || 0)
    this._b = Math.max(0, blackMs || 0)
    this.active = null
    this.lastSample = this.now()
  }

  /** Commit elapsed time of the running side into its balance. */
  sync() {
    if (!this.active || this.untimed) {
      this.lastSample = this.now()
      return
    }
    const t = this.now()
    const delta = t - this.lastSample
    if (delta > 0) {
      if (this.active === 'w') this._w = Math.max(0, this._w - delta)
      else this._b = Math.max(0, this._b - delta)
      this.lastSample = t
    }
  }

  remaining(side) {
    this.sync()
    return Math.max(0, side === 'w' ? this._w : this._b)
  }

  both() {
    this.sync()
    return { w: this._w, b: this._b }
  }

  setActive(side) {
    this.sync()
    this.active = this.untimed ? null : side
    this.lastSample = this.now()
  }

  /** Fischer increment is credited to the side that just completed a move. */
  addIncrement(side) {
    if (this.untimed || !this.incrementMs) return
    this.sync()
    if (side === 'w') this._w += this.incrementMs
    else this._b += this.incrementMs
  }

  stop() {
    this.sync()
    this.active = null
    this.lastSample = this.now()
  }

  /** Re-anchor after a visibility change without losing elapsed time. */
  resync() {
    this.sync()
    this.lastSample = this.now()
  }

  snapshot() {
    this.sync()
    return { w: Math.round(this._w), b: Math.round(this._b) }
  }

  restore({ w, b }, active = null) {
    this._w = Math.max(0, Number(w) || 0)
    this._b = Math.max(0, Number(b) || 0)
    this.active = this.untimed ? null : active
    this.lastSample = this.now()
  }

  flaggedSide() {
    if (this.untimed) return null
    if (this.remaining('w') <= 0) return 'w'
    if (this.remaining('b') <= 0) return 'b'
    return null
  }
}

/** Format milliseconds as m:ss (h:mm:ss above an hour). */
export function formatTime(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

/** Precise display for the final seconds (0.1 s resolution). */
export function formatClock(ms, untimed = false) {
  if (untimed) return '∞'
  if (ms < 20000) {
    const tenths = Math.max(0, Math.floor(ms / 100))
    return `${Math.floor(tenths / 10)}.${tenths % 10}`
  }
  return formatTime(ms)
}
