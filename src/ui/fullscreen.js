/**
 * FullscreenController — a thin, honest wrapper over the Fullscreen API.
 *
 * - Toggles between `requestFullscreen()` and `exitFullscreen()`.
 * - Keeps the button icon/labels in sync with `document.fullscreenElement`, so
 *   leaving with Escape (or a system gesture) updates the UI too.
 * - Coalesces rapid clicks into one request at a time.
 * - Reports unsupported browsers instead of faking fullscreen.
 * - `enter()` only ever requests fullscreen; the caller decides when (it
 *   must be inside a user-gesture handler, e.g. the start-modal OK button).
 */
import { t } from '../i18n/index.js'

export class FullscreenController {
  /**
   * @param {object} opts
   * @param {HTMLElement} opts.button  the toggle button
   * @param {HTMLElement} [opts.target] element to make fullscreen
   * @param {(error: Error) => void} [opts.onError]
   */
  constructor({ button, target = document.documentElement, onError } = {}) {
    this.button = button
    this.target = target
    this.onError = onError ?? (() => {})
    this.pending = false
    this.supported = this.#detectSupport()

    this.handleFullscreenChange = () => {
      // Undo the browser's own orientation handling. Android Chrome puts
      // a landscape orientation lock on the tab itself when a page enters
      // fullscreen; the page never locks anything (no screen.orientation
      // .lock() call exists here). Without this unlock, the phone stays
      // forced into landscape and the user cannot return to portrait.
      // Explicit unlock on BOTH edges: after entering (drop the browser's
      // lock, keep the physical position free) and after exiting (leave
      // nothing stuck). unlock() is a no-op without a lock and safe in
      // browsers without the Orientation API.
      try {
        screen.orientation?.unlock?.()
      } catch {
        /* orientation API unavailable or not allowed: nothing to undo */
      }
      this.sync()
    }
    document.addEventListener('fullscreenchange', this.handleFullscreenChange)
    document.addEventListener('webkitfullscreenchange', this.handleFullscreenChange)

    if (this.button) {
      this.button.addEventListener('click', this.handleClick)
    }
    this.sync()
  }

  #detectSupport() {
    if (typeof document === 'undefined') return false
    const enabled = document.fullscreenEnabled ?? document.webkitFullscreenEnabled
    const request = this.target?.requestFullscreen ?? this.target?.webkitRequestFullscreen
    const exit = document.exitFullscreen ?? document.webkitExitFullscreen
    return Boolean(enabled !== false && request && exit)
  }

  isFullscreen() {
    return Boolean(document.fullscreenElement ?? document.webkitFullscreenElement)
  }

  handleClick = () => {
    this.toggle()
  }

  /**
   * Request fullscreen. Failures go to `onError` instead of rejecting, so
   * callers can fire-and-forget from a click handler.
   */
  async enter() {
    if (this.pending || this.isFullscreen()) return
    if (!this.supported) {
      this.onError(new Error(t('fullscreen.unsupported')))
      return
    }
    this.pending = true
    try {
      const request = this.target.requestFullscreen ?? this.target.webkitRequestFullscreen
      await request.call(this.target)
    } catch (error) {
      this.onError(error instanceof Error ? error : new Error(String(error)))
    } finally {
      this.pending = false
      this.sync()
    }
  }

  async toggle() {
    if (this.pending) return
    if (this.isFullscreen()) {
      await this.exit()
      return
    }
    await this.enter()
  }

  /** Exit fullscreen if active. Failures go to `onError`, like `enter()`. */
  async exit() {
    if (this.pending || !this.isFullscreen()) return
    this.pending = true
    try {
      await (document.exitFullscreen?.() ?? document.webkitExitFullscreen?.())
    } catch (error) {
      this.onError(error instanceof Error ? error : new Error(String(error)))
    } finally {
      this.pending = false
      this.sync()
    }
  }

  /** Mirror the real browser state into the button. */
  sync() {
    const button = this.button
    if (!button) return
    const active = this.isFullscreen()
    button.classList.toggle('is-fullscreen', active)
    button.setAttribute('aria-pressed', String(active))

    if (!this.supported) {
      button.classList.add('is-unsupported')
      button.setAttribute('aria-disabled', 'true')
      button.setAttribute('aria-label', t('fullscreen.unsupported'))
      button.title = t('fullscreen.unsupported')
      return
    }
    button.classList.remove('is-unsupported')
    button.removeAttribute('aria-disabled')
    const label = active ? t('fullscreen.exit') : t('fullscreen.enter')
    button.setAttribute('aria-label', label)
    button.title = label
  }

  dispose() {
    document.removeEventListener('fullscreenchange', this.handleFullscreenChange)
    document.removeEventListener('webkitfullscreenchange', this.handleFullscreenChange)
    this.button?.removeEventListener('click', this.handleClick)
  }
}
