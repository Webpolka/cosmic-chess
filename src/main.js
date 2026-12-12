import './styles/main.css'
import { Starfield } from './ui/starfield.js'
import { GameView } from './ui/gameView.js'
import { GameController } from './game/controller.js'
import { createSettingsStore } from './core/settings.js'
import { loadGameRecord, clearGameRecord } from './core/storage.js'
import { AudioSystem } from './audio/audio.js'
import { MusicManager } from './audio/music.js'
import { FullscreenController } from './ui/fullscreen.js'
import { DIFFICULTIES, TIME_CONTROLS, difficultyById, timeControlById } from './core/options.js'
import { registerServiceWorker } from './pwa/register.js'
import { bindInstallPrompt, isStandalone, onInstallAvailability, requestInstall } from './pwa/install.js'
import { applyTranslations, onLocaleChange, setLocale, t } from './i18n/index.js'

const $ = (id) => document.getElementById(id)

const store = createSettingsStore()
const audio = new AudioSystem({ getSettings: () => store.get() })
const view = new GameView()
const music = new MusicManager({
  getEnabled: () => store.get().music,
  getVolume: () => store.get().musicVolume,
})

view.injectSpriteOnce()
const starfield = new Starfield($('starfield'))

let currentScreen = 'menu'

/* ------------------------------------------------------------------ screens */

function showScreen(name) {
  currentScreen = name
  for (const screen of document.querySelectorAll('.screen')) {
    screen.classList.toggle('is-active', screen.id === `screen-${name}`)
  }
  document.body.classList.toggle('is-overlay-open', name === 'setup')
  if (name !== 'game') {
    document.body.dataset.tab = 'board'
    setTab('board')
  }
  // The starfield canvas repaints every frame over the whole viewport.
  // During a game it only competes with the moving piece for the phone's
  // compositor, so pause it on the game screen and draw one static frame.
  // Menu/setup keep the animation.
  if (name === 'game') {
    starfield.stop()
    starfield.drawStatic()
  } else {
    starfield.start()
  }
}

function setTab(tab) {
  document.body.dataset.tab = tab
  document.querySelectorAll('.mobile-tabs-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === tab)
  })
}

/* ------------------------------------------------------------- PWA install */

function syncInstallButtons(visible) {
  for (const id of ['btn-install', 'btn-install-settings']) {
    const btn = $(id)
    if (btn) btn.classList.toggle('is-hidden', !visible)
  }
}

function showInstallHelp(kind) {
  openModal(kind === 'browser' ? 'modal-install-help-browser' : 'modal-install-help')
}

async function handleInstallClick() {
  const result = await requestInstall({ showHelp: showInstallHelp })
  if (result === 'accepted') view.toast(t('install.opened'), 'ok')
  else if (result === 'dismissed') view.toast(t('install.dismissed'), 'info')
}

/* ----------------------------------------------------------- universe link */

// The catalog lives outside this app. In a normal browser tab the button
// is a plain link: the catalog opens in the same tab. Inside the
// installed PWA (isStandalone() from pwa/install.js — never User-Agent)
// the same-tab navigation would replace the running app, so the click
// opens the catalog in a separate browser context instead and the game
// page (and its saved state) stays alive underneath. window.open runs
// synchronously in this click handler, so popup blockers allow it.
const UNIVERSE_URL = 'https://webpolka.github.io/cosmic-games/'

function bindUniverseButton() {
  const btn = document.querySelector('.universe-btn')
  if (!btn) return
  btn.addEventListener('click', (event) => {
    // Modified clicks (new tab/window) and non-primary buttons keep the
    // browser's own handling in every mode.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (!isStandalone()) return
    event.preventDefault()
    const url = btn.getAttribute('href') || UNIVERSE_URL
    const opened = window.open(url, '_blank')
    if (opened) {
      // No 'noopener' feature above: it would make window.open return
      // null even on success and break the blocked-popup fallback below.
      try { opened.opener = null } catch { /* severed already or read-only */ }
    } else {
      // The browser blocked the new context. Fall back to a same-tab
      // navigation so the user still reaches the catalog; the saved game
      // record survives and can be continued on return.
      window.location.href = url
    }
  })
}

/* Music is an app-level background stream: the single MusicManager lives
   at boot, above every screen, and stops only when the preferences say
   music is off. Screen changes (menu/settings/setup/game result) never
   stop it, so one track keeps playing across every transition. */

/* ----------------------------------------------------------------- controller */

const controller = new GameController({
  store,
  audio,
  view,
  onLeaveGame: () => {
    const finished = Boolean(controller.session?.result)
    controller.destroy()
    if (finished) clearGameRecord()
    refreshMenu()
    showScreen('menu')
  },
  onNewGameRequested: () => {
    const finished = Boolean(controller.session?.result)
    controller.destroy()
    if (finished) clearGameRecord()
    renderSetup()
    showScreen('setup')
  },
})

/* --------------------------------------------------------------------- audio */

function applyAudioSettings() {
  // Move/interface effects read their switches and volume from the store live;
  // only the music player needs the value pushed (instant volume change).
  music.setVolume(store.get().musicVolume)
}

let audioUnlocked = false
function unlockAudioOnce() {
  if (audioUnlocked) return
  audioUnlocked = true
  audio.unlock()
  applyAudioSettings()
  window.removeEventListener('pointerdown', unlockAudioOnce)
  window.removeEventListener('keydown', unlockAudioOnce)
}
window.addEventListener('pointerdown', unlockAudioOnce, { passive: true })
window.addEventListener('keydown', unlockAudioOnce)

// A single click sound for every button in the app.
document.addEventListener(
  'click',
  (event) => {
    const btn = event.target.closest('button, .chip, .seg-btn, .hist-move')
    if (!btn || btn.disabled) return
    audio.click()
  },
  { capture: true },
)

/* -------------------------------------------------------------- fullscreen */

const fullscreen = new FullscreenController({
  button: $('btn-fullscreen'),
  target: document.documentElement,
  onError: (error) => {
    // During the entry prompt the menu still needs to open silently: entry
    // failure never blocks or warns there (the toggle button on the game
    // screen still reports errors normally).
    if (entryFullscreen) return
    if (!fullscreen.supported) {
      view.toast(t('fullscreen.unsupported'), 'warn')
      return
    }
    view.toast(t('fullscreen.error', { message: error?.message || t('toast.unknownError') }), 'warn')
  },
})

/* Fullscreen entry gate. The prompt is the first chess screen: it appears
   on every new entry from the universe (button, Continue, or a direct page
   load), before the main menu. It closes only from its button, which calls
   requestFullscreen() inside the click handler; the menu then opens in that
   same handler whether the request succeeded, was rejected, or is not
   supported. No storage remembers the choice, and leaving fullscreen later
   (Esc) never re-opens it while the user stays in chess. */
const START_MENU = 'menu'
let entryFullscreen = false

// Keep the Settings switch in step with the real browser state too: an
// Esc exit while Settings is open must flip it back off. sync() mirrors
// the top-bar button; this mirrors the switch. openSettings() and the
// switch's own handler re-sync it as well.
document.addEventListener('fullscreenchange', () => syncSettingsInputs())
document.addEventListener('webkitfullscreenchange', () => syncSettingsInputs())

function showFullscreenPrompt() {
  const modal = $('modal-fullscreen-prompt')
  if (!modal) return
  modal.classList.remove('is-hidden')
  document.body.classList.add('is-modal-open')
}

function openMainMenu() {
  refreshMenu()
  showScreen(START_MENU)
}

function bindFullscreenPrompt() {
  const modal = $('modal-fullscreen-prompt')
  const ok = $('btn-fullscreen-prompt-ok')
  if (!modal || !ok) return
  ok.addEventListener('click', async () => {
    modal.classList.add('is-hidden')
    document.body.classList.remove('is-modal-open')
    // Request fullscreen now, inside the click handler. enter() reports any
    // failure through onError (silenced for entry via entryFullscreen). The
    // menu opens afterwards in every case: success, rejection, unsupported.
    entryFullscreen = true
    try {
      await fullscreen.enter()
    } finally {
      entryFullscreen = false
    }
    openMainMenu()
  })
}

function requestChessEntry() {
  // An installed PWA (standalone launch) already owns the screen; skip
  // the browser fullscreen offer entirely and open the menu directly.
  // Nothing is remembered: this follows the launch mode each time, so
  // the same device in a browser tab still gets the prompt.
  if (isStandalone()) {
    openMainMenu()
    return
  }
  showFullscreenPrompt()
}

/* In an installed PWA the top-bar Fullscreen button is hidden completely:
   the app already owns the screen, so a browser-fullscreen toggle is
   noise there. Reuses the single isStandalone() definition from
   pwa/install.js (display-mode standalone/minimal-ui, iOS
   navigator.standalone; never User-Agent). A normal tab keeps the button
   and the entry prompt unchanged. Listening to the display-mode queries
   also catches a late flip into standalone on the same page. */
function syncFullscreenButtonVisibility() {
  const btn = $('btn-fullscreen')
  if (!btn) return
  btn.classList.toggle('is-hidden', isStandalone())
}

function bindStandaloneFullscreenVisibility() {
  syncFullscreenButtonVisibility()
  for (const query of ['(display-mode: standalone)', '(display-mode: minimal-ui)']) {
    const mq = window.matchMedia(query)
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', syncFullscreenButtonVisibility)
    else if (typeof mq.addListener === 'function') mq.addListener(syncFullscreenButtonVisibility)
  }
}

/* ------------------------------------------------ mobile landscape gate */

const landscapeQuery = window.matchMedia('(orientation: landscape)')
const coarsePointerQuery = window.matchMedia('(pointer: coarse)')
const compactWidthQuery = window.matchMedia('(max-width: 1024px)')
const finePointerQuery = window.matchMedia('(pointer: fine)')

function syncOrientationGate() {
  // Mobile = a coarse primary pointer and no fine pointer (mouse), in a
  // compact viewport. Either signal alone would misclassify narrow desktop
  // windows, so both must hold with landscape before the stub can appear.
  const isMobileLandscape =
    landscapeQuery.matches &&
    coarsePointerQuery.matches &&
    !finePointerQuery.matches &&
    compactWidthQuery.matches
  document.body.classList.toggle('is-mobile-landscape', isMobileLandscape)
}

function bindOrientationGate() {
  syncOrientationGate()
  for (const query of [landscapeQuery, coarsePointerQuery, finePointerQuery, compactWidthQuery]) {
    if (typeof query.addEventListener === 'function') query.addEventListener('change', syncOrientationGate)
    else if (typeof query.addListener === 'function') query.addListener(syncOrientationGate)
  }
  window.addEventListener('resize', syncOrientationGate, { passive: true })
  window.addEventListener('orientationchange', syncOrientationGate, { passive: true })
}

/* ----------------------------------------------------------- settings modal */

function syncSettingsInputs() {
  const s = store.get()
  $('opt-music').checked = s.music
  $('opt-music-vol').value = String(Math.round(s.musicVolume * 100))
  $('set-music-vol').value = String(Math.round(s.musicVolume * 100))
  $('opt-sfx').checked = s.sounds
  $('opt-ui-sfx').checked = s.uiSounds
  $('opt-sfx-vol').value = String(Math.round(s.sfxVolume * 100))
  $('opt-coords').checked = s.showCoords
  $('opt-legal').checked = s.highlightLegal
  const fsToggle = $('opt-fullscreen')
  if (fsToggle) {
    fsToggle.checked = fullscreen.isFullscreen()
    fsToggle.disabled = !fullscreen.supported || isStandalone()
  }
  $('set-music').checked = s.music
  $('set-sfx').checked = s.sounds
  $('set-ui-sfx').checked = s.uiSounds
}

function openModal(id) {
  $(id).classList.remove('is-hidden')
}

function closeModal(id) {
  $(id).classList.add('is-hidden')
}

function openSettings() {
  syncSettingsInputs()
  openModal('modal-settings')
}

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn.dataset.close))
})

for (const modal of document.querySelectorAll('.modal')) {
  modal.addEventListener('click', (event) => {
    if (event.target !== modal) return
    // The fullscreen prompt closes only via its OK button (see above).
    if (modal.id === 'modal-fullscreen-prompt') return
    closeModal(modal.id)
  })
}

// Block board interaction while any dialog is open.
const modalObserver = new MutationObserver(() => {
  const anyOpen = [...document.querySelectorAll('.modal')].some((m) => !m.classList.contains('is-hidden'))
  document.body.classList.toggle('is-modal-open', anyOpen)
})
document.querySelectorAll('.modal').forEach((m) => modalObserver.observe(m, { attributes: true, attributeFilter: ['class'] }))

// Escape / backdrop clicks must not dismiss this prompt: it closes only via
// its button. The prompt shows on every new entry from the universe — it does
// not remember earlier visits.
const fullscreenPromptModal = $('modal-fullscreen-prompt')

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  if (fullscreenPromptModal && !fullscreenPromptModal.classList.contains('is-hidden')) return
  const open = [...document.querySelectorAll('.modal')].find((m) => !m.classList.contains('is-hidden'))
  if (open) closeModal(open.id)
})

/* --------------------------------------------------------------- settings UI */

function bindSettings() {
  const bindToggle = (id, key) =>
    $(id).addEventListener('change', (event) => {
      if (key === 'music') {
        setMusicPreference(event.target.checked)
        return
      }
      store.update({ [key]: event.target.checked })
      syncSettingsInputs()
      applyAudioSettings()
    })

  bindToggle('opt-music', 'music')
  bindToggle('set-music', 'music')
  bindToggle('opt-sfx', 'sounds')
  bindToggle('opt-ui-sfx', 'uiSounds')
  bindToggle('set-sfx', 'sounds')
  bindToggle('set-ui-sfx', 'uiSounds')

  const bindMusicVolume = (id) =>
    $(id).addEventListener('input', (event) => {
      const value = Number(event.target.value) / 100
      store.update({ musicVolume: value })
      $('opt-music-vol').value = event.target.value
      $('set-music-vol').value = event.target.value
      // Volume alone never starts playback.
      music.setVolume(value)
    })
  bindMusicVolume('opt-music-vol')
  bindMusicVolume('set-music-vol')

  $('opt-sfx-vol').addEventListener('input', (event) => {
    store.update({ sfxVolume: Number(event.target.value) / 100 })
    audio.play('move', { volume: 0.7 })
  })
  $('opt-coords').addEventListener('change', (event) => {
    store.update({ showCoords: event.target.checked })
    controller.board.setShowCoords(event.target.checked)
  })
  $('opt-legal').addEventListener('change', (event) => {
    store.update({ highlightLegal: event.target.checked })
    controller.board.setHighlightLegal(event.target.checked)
  })
  // App Fullscreen switch in Settings. Drives the same FullscreenController
  // as the top-bar button: on, the controller asks the browser; off, it
  // exits. The switch is re-synced from the real state afterwards (and on
  // every fullscreenchange via syncSettingsInputs callers), so a refused
  // request never shows as on. Unsupported browsers and an installed PWA
  // (which already owns the screen) disable the switch instead of faking it.
  const fsToggle = $('opt-fullscreen')
  if (fsToggle) {
    fsToggle.addEventListener('change', async (event) => {
      const want = event.target.checked
      if (want) await fullscreen.enter()
      else await fullscreen.exit()
      syncSettingsInputs()
    })
  }
}

/**
 * Music switch. Turning it off stops immediately; turning it on starts
 * right away from this user gesture, on any screen (the stream keeps
 * playing across menu/settings/game transitions and never self-starts
 * while the preference is off).
 */
function setMusicPreference(enabled) {
  store.update({ music: enabled })
  syncSettingsInputs()
  if (!enabled) {
    music.stop()
    return
  }
  music.start()
}

/* ---------------------------------------------------------- language switch */

function bindLanguage() {
  for (const btn of document.querySelectorAll('[data-lang]')) {
    btn.addEventListener('click', () => setLocale(btn.dataset.lang))
  }
  onLocaleChange(() => relocalize())
}

/** Re-render every JS-owned string after a language switch. */
function relocalize() {
  refreshMenu()
  renderSetup()
  view.relocalize()
  fullscreen.sync()
  // Install buttons keep their visibility; only their labels retranslate
  // (handled declaratively by applyTranslations).
  if (controller.session) controller.relocalize()
}

/* -------------------------------------------------------------------- setup */

function renderSetupChips() {
  const s = store.get()

  for (const btn of document.querySelectorAll('#side-select .seg-btn')) {
    const selected = btn.dataset.side === s.side
    btn.classList.toggle('is-selected', selected)
    btn.setAttribute('aria-checked', String(selected))
  }

  const timeWrap = $('time-select')
  timeWrap.innerHTML = ''
  for (const control of TIME_CONTROLS) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = `chip${control.id === s.timeId ? ' is-selected' : ''}`
    btn.dataset.time = control.id
    btn.textContent = control.labelKey ? t(control.labelKey) : control.label
    btn.title =
      control.id === 'custom'
        ? t('time.customHint')
        : `${t(control.noteKey)} · ${control.base / 60}+${control.inc}`
    btn.addEventListener('click', () => {
      store.update({ timeId: control.id })
      renderSetupChips()
    })
    timeWrap.appendChild(btn)
  }

  const diffWrap = $('difficulty-select')
  diffWrap.innerHTML = ''
  for (const level of DIFFICULTIES) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = `chip${level.id === s.difficulty ? ' is-selected' : ''}`
    btn.dataset.level = String(level.id)
    btn.textContent = level.labelKey ? t(level.labelKey) : level.label
    btn.addEventListener('click', () => {
      store.update({ difficulty: level.id })
      renderSetupChips()
    })
    diffWrap.appendChild(btn)
  }
  const difficulty = difficultyById(s.difficulty)
  $('difficulty-hint').textContent = difficulty.hintKey ? t(difficulty.hintKey) : difficulty.hint

  $('custom-time').classList.toggle('is-hidden', s.timeId !== 'custom')
  $('custom-min').value = String(s.customBase)
  $('custom-inc').value = String(s.customInc)
}

function renderSetup() {
  syncSettingsInputs()
  renderSetupChips()
}

function startGame() {
  const s = store.get()
  const customBase = Number($('custom-min').value) || s.customBase
  const customInc = Number($('custom-inc').value) || 0
  store.update({ customBase, customInc })
  applyAudioSettings()
  showScreen('game')
  setTab('board')
  controller.newGame({
    playerSide: s.side,
    timeId: s.timeId,
    customBase,
    customInc,
    difficulty: s.difficulty,
  })
  // Start music from inside the click handler so browser autoplay rules allow it.
  music.start()
}

/* --------------------------------------------------------------------- menu */

function refreshMenu() {
  const record = loadGameRecord()
  const canContinue = Boolean(record && !record.result && (record.moves?.length ?? 0) >= 0)
  $('btn-continue').classList.toggle('is-hidden', !canContinue)

  const s = store.get()
  const side = s.side === 'random' ? t('side.random') : s.side === 'w' ? t('side.white') : t('side.black')
  const tc = timeControlById(s.timeId)
  const timeLabel =
    tc.id === 'none' ? t('time.untimed') : tc.id === 'custom' ? `${s.customBase}+${s.customInc}` : tc.label
  const difficulty = difficultyById(s.difficulty)
  $('menu-summary').innerHTML = `
    <span class="summary-chip">${t('summary.side')} <strong>${side}</strong></span>
    <span class="summary-chip">${t('summary.time')} <strong>${timeLabel}</strong></span>
    <span class="summary-chip">${t('summary.engine')} <strong>${difficulty.labelKey ? t(difficulty.labelKey) : difficulty.label}</strong></span>
    <span class="summary-chip">${t('summary.sound')} <strong>${s.sounds ? t('common.on') : t('common.off')}</strong></span>
  `
}

/* ------------------------------------------------------------------ wiring */

function bindUi() {
  $('btn-new-game').addEventListener('click', () => {
    renderSetup()
    showScreen('setup')
  })
  $('btn-open-settings').addEventListener('click', openSettings)
  $('btn-game-settings').addEventListener('click', openSettings)
  $('btn-install')?.addEventListener('click', handleInstallClick)
  $('btn-install-settings')?.addEventListener('click', handleInstallClick)
  bindUniverseButton()

  $('btn-continue').addEventListener('click', () => {
    if (!controller.resumeSaved()) {
      view.toast(t('toast.noSavedGame'), 'warn')
      refreshMenu()
      return
    }
    applyAudioSettings()
    showScreen('game')
    setTab('board')
    view.toast(t('toast.gameRestored'), 'ok')
    music.start()
  })

  $('btn-setup-back').addEventListener('click', () => {
    showScreen('menu')
    refreshMenu()
  })
  $('btn-start-game').addEventListener('click', startGame)

  $('btn-game-menu').addEventListener('click', async () => {
    const s = controller.session
    if (s && !s.result && s.ply > 0) {
      const ok = await view.confirm(t('confirm.leaveText'), t('confirm.leaveTitle'))
      if (!ok) return
    }
    const finished = Boolean(controller.session?.result)
    controller.destroy()
    if (finished) clearGameRecord()
    refreshMenu()
    showScreen('menu')
  })

  $('btn-sound').addEventListener('click', () => {
    const next = !store.get().sounds
    store.update({ sounds: next, music: next })
    applyAudioSettings()
    syncSettingsInputs()
    $('btn-sound').setAttribute('aria-pressed', String(next))
    $('btn-sound').classList.toggle('is-off', !next)
    if (next) {
      music.start()
    } else {
      music.stop()
    }
    view.toast(next ? t('toast.soundOn') : t('toast.soundOff'), 'info')
  })

  for (const btn of document.querySelectorAll('#side-select .seg-btn')) {
    btn.addEventListener('click', () => {
      store.update({ side: btn.dataset.side })
      renderSetupChips()
    })
  }

  for (const btn of document.querySelectorAll('.mobile-tabs-btn')) {
    btn.addEventListener('click', () => setTab(btn.dataset.tab))
  }
  $('btn-history-toggle').addEventListener('click', () => setTab('moves'))

  $('custom-min').addEventListener('change', (event) => {
    const value = Math.min(180, Math.max(1, Number(event.target.value) || 1))
    event.target.value = String(value)
    store.update({ customBase: value })
  })
  $('custom-inc').addEventListener('change', (event) => {
    const value = Math.min(60, Math.max(0, Number(event.target.value) || 0))
    event.target.value = String(value)
    store.update({ customInc: value })
  })

  // Keyboard shortcuts for history navigation (desktop convenience).
  document.addEventListener('keydown', (event) => {
    if (currentScreen !== 'game' || document.body.classList.contains('is-modal-open')) return
    if (event.target.matches('input, textarea, select')) return
    if (event.key === 'ArrowLeft') controller.navigate('prev')
    if (event.key === 'ArrowRight') controller.navigate('next')
    if (event.key === 'Home') controller.navigate('first')
    if (event.key === 'End') controller.navigate('last')
  })
}

/* ---------------------------------------------------------------------- PWA */

function setupPwa() {
  bindInstallPrompt({ onAvailable: syncInstallButtons })
  onInstallAvailability(syncInstallButtons)
  registerServiceWorker({
    onNeedRefresh(update) {
      const banner = document.createElement('div')
      banner.className = 'toast'
      banner.style.bottom = 'auto'
      banner.style.top = '1rem'
      banner.innerHTML = `${t('pwa.update')} <button class="btn btn--tiny" type="button">${t('pwa.reload')}</button>`
      banner.querySelector('button').addEventListener('click', () => update(true))
      document.body.appendChild(banner)
    },
    onOfflineReady() {
      view.toast(t('pwa.offlineReady'), 'ok')
    },
  })
}

/* --------------------------------------------------------------------- boot */

// Apply the detected/stored language before first paint of the UI strings.
applyTranslations(document)
bindLanguage()
bindSettings()
bindUi()
bindFullscreenPrompt()
bindStandaloneFullscreenVisibility()
renderSetup()
refreshMenu()
bindOrientationGate()
// The menu starts hidden (index.html): the fullscreen prompt is the first
// screen of every new entry. After the button click, openMainMenu() opens it.
// A standalone PWA launch skips the prompt (see requestChessEntry).
requestChessEntry()
setupPwa()

const s = store.get()
music.setVolume(s.musicVolume)
$('btn-sound').setAttribute('aria-pressed', String(s.sounds))
$('btn-sound').classList.toggle('is-off', !s.sounds)
