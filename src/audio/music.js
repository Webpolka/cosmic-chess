/**
 * MusicManager — background music streamed from the COSMIC CHESS asset CDN.
 *
 * Rules baked in here:
 * - Tracks come from the shared cosmic-game-assets CDN export and are
 *   streamed on demand; nothing is bundled into this project.
 * - Only ONE <audio> element ever exists, so two tracks can never overlap.
 * - Only the chosen track is requested (`preload = "none"`), never all sixteen.
 * - Tracks are shuffled and played through without repeating until every track
 *   in the list has been played; then a new random order is created.
 * - A broken/unreachable file is skipped; after a full round of failures the
 *   manager gives up instead of looping forever.
 * - All listeners are attached once, and removed by `dispose()`.
 * - Nothing starts by itself: `start()` must be called from a user gesture.
 */

const CDN_TRACKS_URL =
  'https://cdn.jsdelivr.net/gh/Webpolka/cosmic-game-assets@v2.0.0/exports/cdn-tracks.js'

/**
 * Load the shared CDN_TRACKS list at runtime from the cosmic-game-assets
 * repository. There is intentionally no local copy of the track list and no
 * hardcoded fallback URLs: if the export cannot be loaded, music simply
 * stays silent (the manager treats an empty list as “nothing to play”).
 * @returns {Promise<string[]>}
 */
export async function loadCdnTracks(url = CDN_TRACKS_URL) {
  const mod = await import(/* @vite-ignore */ url)
  const tracks = mod?.CDN_TRACKS
  if (!Array.isArray(tracks)) return []
  // Keep only usable entries; a broken upstream entry is skipped at play
  // time by the existing failure handling, so nothing is silently replaced.
  return tracks.filter((track) => typeof track === 'string' && track.length > 0)
}

const clamp01 = (value) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0.25
  return Math.min(1, Math.max(0, n))
}

/** Fisher-Yates shuffle of a copy of the given array. */
const shuffle = (items) => {
  const out = items.slice()
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export class MusicManager {
  /**
   * @param {object} opts
   * @param {() => boolean} opts.getEnabled  read the current "music" preference
   * @param {() => number} opts.getVolume    read the current volume (0..1)
   */
  constructor({ getEnabled = () => false, getVolume = () => 0.25, tracks = null } = {}) {
    this.getEnabled = getEnabled
    this.volume = clamp01(getVolume())
    // Shared CDN list is loaded lazily; `tracks` may be injected (tests).
    this.tracksPromise = tracks ? Promise.resolve(tracks.slice()) : null
    this.tracks = Array.isArray(tracks) ? tracks.slice() : []
    this.el = null
    this.active = false
    this.currentIndex = -1
    this.lastIndex = -1
    this.queue = []
    this.failed = new Set()
    this.consecutiveFailures = 0
    this.givenUp = false
    this.starting = false
    this.disposed = false
    this.retryCleanup = null
  }

  get isPlaying() {
    return Boolean(this.el && !this.el.paused && this.active)
  }

  #ensureElement() {
    if (this.el) return this.el
    const el = new Audio()
    el.preload = 'none'
    el.crossOrigin = 'anonymous'
    el.loop = false
    el.volume = this.volume
    el.addEventListener('ended', this.#onEnded)
    el.addEventListener('error', this.#onMediaError)
    el.addEventListener('playing', this.#onPlaying)
    el.addEventListener('pause', this.#onPause)
    this.el = el
    return el
  }

  #onEnded = () => {
    if (!this.#shouldPlay()) return
    this.starting = false
    this.#playNext()
  }

  #onPlaying = () => {
    this.starting = false
    this.consecutiveFailures = 0
    if (this.currentIndex >= 0) this.failed.delete(this.currentIndex)
  }

  #onPause = () => {
    this.starting = false
  }

  #onMediaError = () => {
    // A network/decode failure. Skip this track and move on, but never loop.
    const marked = this.#markFailure()
    if (!this.#shouldPlay()) return
    if (marked) this.#scheduleNext(300)
  }

  #shouldPlay() {
    return Boolean(!this.disposed && this.active && this.getEnabled())
  }

  #scheduleNext(delay) {
    setTimeout(() => {
      if (this.#shouldPlay()) this.#playNext()
    }, delay)
  }

  #markFailure() {
    if (this.currentIndex < 0) {
      this.starting = false
      return false
    }
    // Guard against double-handling the same broken track (e.g. both the
    // `error` event and the rejected `play()` promise firing for one file).
    if (this.failed.has(this.currentIndex)) {
      this.starting = false
      return false
    }
    this.failed.add(this.currentIndex)
    this.consecutiveFailures += 1
    this.starting = false
    if (this.tracks.length && this.consecutiveFailures >= this.tracks.length) {
      // Every track failed in a row: stop trying until the user acts again.
      this.givenUp = true
      this.#stopElement()
    }
    return true
  }

  /** Refill the play queue with a fresh random order. */
  #refillQueue() {
    let pool = []
    for (let i = 0; i < this.tracks.length; i += 1) {
      if (!this.failed.has(i)) pool.push(i)
    }
    if (!pool.length && this.tracks.length) {
      // All tracks failed at some point: allow a fresh attempt next round.
      this.failed.clear()
      for (let i = 0; i < this.tracks.length; i += 1) pool.push(i)
    }
    pool = shuffle(pool)
    // Avoid repeating the last track of the previous round as the first of
    // the new one, whenever more than one track is available.
    if (pool.length > 1 && this.lastIndex >= 0 && pool[0] === this.lastIndex) {
      pool.push(pool.shift())
    }
    if (!pool.length && this.tracks.length) {
      pool.push(this.lastIndex >= 0 ? this.lastIndex : 0)
    }
    this.queue = pool
  }

  /** Pick the next track index from the shuffled queue. */
  #pickIndex() {
    if (!this.queue.length) this.#refillQueue()
    if (!this.queue.length) return this.lastIndex >= 0 ? this.lastIndex : 0
    return this.queue.shift()
  }

  #playNext() {
    if (!this.#shouldPlay()) return
    if (this.starting) return
    const el = this.#ensureElement()
    if (!el.paused) return // never start a second stream over a playing one

    const index = this.#pickIndex()
    this.currentIndex = index
    this.lastIndex = index
    this.starting = true
    el.volume = this.volume

    try {
      el.src = this.tracks[index]
      const attempt = el.play()
      if (attempt && typeof attempt.then === 'function') {
        attempt
          .then(() => {
            this.starting = false
            this.givenUp = false
          })
          .catch((error) => {
            this.starting = false
            this.#handlePlayRejection(error)
          })
      } else {
        this.starting = false
      }
    } catch (error) {
      this.starting = false
      this.#handlePlayRejection(error)
    }
  }

  #handlePlayRejection(error) {
    if (!this.#shouldPlay()) return
    if (error?.name === 'NotAllowedError') {
      // Autoplay policy: wait for the next real user gesture, then retry once.
      this.#armGestureRetry()
      return
    }
    const marked = this.#markFailure()
    if (marked && this.#shouldPlay()) this.#scheduleNext(250)
  }

  #armGestureRetry() {
    if (this.retryCleanup) return
    const events = ['pointerdown', 'keydown', 'touchstart']
    const retry = () => {
      this.retryCleanup?.()
      if (this.#shouldPlay()) {
        this.givenUp = false
        this.#playNext()
      }
    }
    for (const name of events) window.addEventListener(name, retry, { passive: true })
    this.retryCleanup = () => {
      for (const name of events) window.removeEventListener(name, retry)
      this.retryCleanup = null
    }
  }

  /** Lazily fetch the shared CDN_TRACKS export (once, cached). */
  #loadTracks() {
    if (!this.tracksPromise) {
      this.tracksPromise = loadCdnTracks()
        .then((tracks) => {
          this.tracks = tracks
          return tracks
        })
        .catch(() => {
          this.tracks = []
          return []
        })
    }
    return this.tracksPromise
  }

  /**
   * Begin playback (or resume after a stop). Must be called inside a user
   * gesture handler the first time so browsers allow audio. The CDN list is
   * fetched lazily here; if it is unavailable, music stays silent.
   */
  start() {
    if (this.disposed) return
    if (!this.getEnabled()) return
    this.active = true
    this.givenUp = false
    this.failed.clear()
    this.queue = []
    const el = this.#ensureElement()
    if (!el.paused) return
    if (this.tracks.length) {
      this.#playNext()
      return
    }
    void this.#loadTracks().then(() => {
      if (this.#shouldPlay() && this.el?.paused) this.#playNext()
    })
  }

  /** Immediately silence music and release the network stream. */
  stop() {
    this.active = false
    this.starting = false
    this.retryCleanup?.()
    this.#stopElement()
    this.currentIndex = -1
    this.queue = []
  }

  #stopElement() {
    const el = this.el
    if (!el) return
    try {
      el.pause()
    } catch {
      /* ignore */
    }
    try {
      el.removeAttribute('src')
      el.load()
    } catch {
      /* ignore */
    }
  }

  /** Preference toggle. Turning music off stops at once; it never auto-starts. */
  setEnabled(enabled) {
    if (!enabled) {
      this.stop()
      return
    }
    // Nothing is started here on purpose: the caller starts playback from a
    // user gesture when the preference is turned on. Screen transitions do
    // not call this, so the stream survives menu/settings/game changes.
  }

  /** Instant volume change; never starts playback. */
  setVolume(value) {
    this.volume = clamp01(value)
    if (this.el) this.el.volume = this.volume
  }

  dispose() {
    this.stop()
    this.disposed = true
    const el = this.el
    if (!el) return
    el.removeEventListener('ended', this.#onEnded)
    el.removeEventListener('error', this.#onMediaError)
    el.removeEventListener('playing', this.#onPlaying)
    el.removeEventListener('pause', this.#onPause)
    this.el = null
  }
}
