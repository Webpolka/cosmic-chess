/**
 * COSMIC CHESS sound effects.
 *
 * - One AudioContext for effects (created lazily on the first user gesture).
 * - Independent switches: music / move sounds / interface sounds.
 * Background music lives in ./music.js (external CDN, one stream at a time).
 */

const SFX_FILES = {
  move: 'sfx/move.wav',
  capture: 'sfx/capture.wav',
  castle: 'sfx/castle.wav',
  promote: 'sfx/promote.wav',
  check: 'sfx/check.wav',
  mate: 'sfx/mate.wav',
  win: 'sfx/win.wav',
  lose: 'sfx/lose.wav',
  draw: 'sfx/draw.wav',
  error: 'sfx/error.wav',
  click: 'sfx/click.wav',
}

const assetUrl = (path) => `${import.meta.env.BASE_URL}${path}`

export class AudioSystem {
  /**
   * @param {object} opts
   * @param {() => object} opts.getSettings
   */
  constructor({ getSettings }) {
    this.getSettings = getSettings
    this.ctx = null
    this.buffers = new Map()
    this.activeSources = new Set()
    this.unlocked = false
  }

  /** Must be called from a user gesture (click/tap/keydown). */
  unlock() {
    if (this.unlocked) return
    this.unlocked = true
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (Ctx) this.ctx = new Ctx()
    } catch {
      this.ctx = null
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {})
    // Warm the most frequent effects so the first move is not late.
    for (const name of ['move', 'capture', 'castle', 'check', 'click']) this.#load(name)
  }

  async #load(name) {
    if (this.buffers.has(name)) return this.buffers.get(name)
    if (!this.ctx) return null
    const file = SFX_FILES[name]
    if (!file) return null
    try {
      const res = await fetch(assetUrl(file))
      const data = await res.arrayBuffer()
      const buffer = await this.ctx.decodeAudioData(data)
      this.buffers.set(name, buffer)
      return buffer
    } catch {
      return null
    }
  }

  /** Play a sound effect. `kind` is 'move' or 'ui'. */
  async play(name, { kind = 'move', volume = 1 } = {}) {
    const s = this.getSettings()
    if (kind === 'ui' ? !s.uiSounds : !s.sounds) return
    if (!this.ctx) return
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {})
    const buffer = await this.#load(name)
    if (!buffer) return

    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    const gain = this.ctx.createGain()
    const level = (s.sfxVolume ?? 0.8) * volume
    gain.gain.value = level
    source.connect(gain).connect(this.ctx.destination)
    source.onended = () => {
      this.activeSources.delete(source)
      try {
        source.disconnect()
        gain.disconnect()
      } catch {
        /* already disconnected */
      }
    }
    this.activeSources.add(source)
    source.start()
  }

  /** Play an interface click, tolerating a locked audio context. */
  click() {
    this.play('click', { kind: 'ui', volume: 0.55 })
  }

  /** Immediately silence all short effects. */
  stopEffects() {
    for (const source of this.activeSources) {
      try {
        source.stop()
      } catch {
        /* already stopped */
      }
    }
    this.activeSources.clear()
  }
}
