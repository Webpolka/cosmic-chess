/**
 * Single source of truth for PWA installation.
 *
 * - The buttons stay visible until the app is installed (or already runs
 *   standalone), even when no prompt event has arrived yet.
 * - Chromium browsers (Android Chrome, Desktop Chrome, Edge): when the
 *   browser fires `beforeinstallprompt`, a click runs the real system
 *   install dialog; without the event, a click shows browser-menu
 *   instructions instead.
 * - iOS / iPadOS Safari has no such event: there a click shows a short
 *   "Add to Home Screen" instruction instead (no fake system dialog).
 * - A standalone launch (display-mode: standalone, or iOS navigator.standalone)
 *   or a completed `appinstalled` hides the buttons for good.
 *
 * The install state never touches the Fullscreen API prompt logic.
 */
let deferredPrompt = null
let installed = false
const listeners = new Set()

/**
 * True when the app was launched as an installed PWA (home-screen icon),
 * not as a normal browser tab. Single source of truth for the install
 * buttons, and reused by the fullscreen entry gate in main.js: an
 * installed app already owns the screen, so offering the browser
 * fullscreen prompt at chess entry is noise. Display-mode only — never
 * the user agent, which cannot distinguish a tab from an install. The
 * `fullscreen` display-mode is deliberately not checked: it would
 * confuse an installed app with a browser fullscreen window. */
export function isStandalone() {
  if (typeof window === 'undefined') return false
  if (window.matchMedia?.('(display-mode: standalone)').matches) return true
  if (window.matchMedia?.('(display-mode: minimal-ui)').matches) return true
  // iOS Safari exposes navigator.standalone for home-screen launches.
  // Deliberately no display-mode: fullscreen check: that would confuse an
  // installed app with a browser fullscreen window / the Fullscreen API.
  return Boolean(window.navigator.standalone)
}

function isIosSafari() {
  const ua = window.navigator.userAgent || ''
  const iOsDevice = /iPad|iPhone|iPod/.test(ua)
  const iPadOs = ua.includes('Macintosh') && 'ontouchend' in document
  const crios = /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)
  return (iOsDevice || iPadOs) && !crios
}

function canShow() {
  // Always visible until installed/standalone: a missing beforeinstallprompt
  // event must not hide the button.
  return !installed && !isStandalone()
}

function emit() {
  for (const fn of listeners) {
    try {
      fn(canShow())
    } catch {
      /* a broken listener must not break install handling */
    }
  }
}

export function bindInstallPrompt({ onAvailable } = {}) {
  const notify = (visible) => {
    onAvailable?.(visible)
    emit()
  }
  // Adopt an event captured before this module loaded (inline script in
  // index.html). Chrome fires the event once per page load; without this,
  // an early event was lost forever and the button fell back to manual
  // browser-menu instructions even though the browser offered a prompt.
  if (window.__cosmicInstallPrompt && !deferredPrompt) {
    deferredPrompt = window.__cosmicInstallPrompt
    window.__cosmicInstallPrompt = null
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferredPrompt = event
    notify(canShow())
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    deferredPrompt = null
    notify(false)
  })
  // Reflect the initial state (e.g. opened already-installed, or iOS Safari).
  notify(canShow())
}

export function onInstallAvailability(fn) {
  listeners.add(fn)
  fn(canShow())
  return () => listeners.delete(fn)
}

/**
 * Run the install action from a user click.
 * Returns 'accepted' | 'dismissed' | 'help' | 'unavailable'.
 * `showHelp(kind)` opens the instruction dialog chosen by platform:
 * kind is 'ios' (Safari Share steps) or 'browser' (browser-menu steps).
 */
export async function requestInstall({ showHelp } = {}) {
  if (installed || isStandalone()) return 'unavailable'
  if (deferredPrompt) {
    const promptEvent = deferredPrompt
    deferredPrompt = null
    try {
      await promptEvent.prompt()
      const choice = await promptEvent.userChoice
      if (choice?.outcome === 'accepted') {
        installed = true
        emit()
        return 'accepted'
      }
      emit()
      return 'dismissed'
    } catch {
      emit()
      return 'unavailable'
    }
  }
  if (isIosSafari()) {
    showHelp?.('ios')
    return 'help'
  }
  showHelp?.('browser')
  return 'help'
}

export function installStatus() {
  return {
    available: canShow(),
    promptAvailable: Boolean(deferredPrompt),
    ios: isIosSafari(),
    standalone: isStandalone(),
    installed,
  }
}
