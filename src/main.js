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
new Starfield($('starfield'))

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
}

function setTab(tab) {
  document.body.dataset.tab = tab
  document.querySelectorAll('.mobile-tabs-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === tab)
  })
}

/** Music is a game-session thing: only runs while a live game screen is open. */
function gameIsActive() {
  return currentScreen === 'game' && Boolean(controller.session)
}

/* ----------------------------------------------------------------- controller */

const controller = new GameController({
  store,
  audio,
  view,
  onLeaveGame: () => {
    const finished = Boolean(controller.session?.result)
    controller.destroy()
    if (finished) clearGameRecord()
    music.stop()
    refreshMenu()
    showScreen('menu')
  },
  onNewGameRequested: () => {
    const finished = Boolean(controller.session?.result)
    controller.destroy()
    if (finished) clearGameRecord()
    music.stop()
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
    if (!fullscreen.supported) {
      view.toast(t('fullscreen.unsupported'), 'warn')
      return
    }
    view.toast(t('fullscreen.error', { message: error?.message || t('toast.unknownError') }), 'warn')
  },
})

/* ------------------------------------------------- start fullscreen prompt */

const FULLSCREEN_PROMPT_KEY = 'cosmic-chess.fullscreen-prompt.v1'

function fullscreenPromptSeen() {
  try {
    return sessionStorage.getItem(FULLSCREEN_PROMPT_KEY) === '1'
  } catch {
    return false
  }
}

function markFullscreenPromptSeen() {
  try {
    sessionStorage.setItem(FULLSCREEN_PROMPT_KEY, '1')
  } catch {
    /* storage unavailable: the prompt simply shows again next visit */
  }
}

function showFullscreenPromptOnce() {
  if (fullscreenPromptSeen()) return
  const modal = $('modal-fullscreen-prompt')
  if (!modal) return
  modal.classList.remove('is-hidden')
  document.body.classList.add('is-modal-open')
}

function bindFullscreenPrompt() {
  const modal = $('modal-fullscreen-prompt')
  const ok = $('btn-fullscreen-prompt-ok')
  if (!modal || !ok) return
  ok.addEventListener('click', () => {
    markFullscreenPromptSeen()
    modal.classList.add('is-hidden')
    document.body.classList.remove('is-modal-open')
    // Inside the click handler: browsers require a user gesture here.
    void fullscreen.enter()
  })
}

let warnedFullscreen = false
function warnUnsupportedFullscreen() {
  if (fullscreen.supported || warnedFullscreen) return
  warnedFullscreen = true
  view.toast(t('fullscreen.unsupported'), 'warn')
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

// Escape / backdrop clicks must not dismiss this prompt: it is a one-time
// offer per tab session and only the OK button closes it (which also
// records the acknowledgement, so a browser refusal never loops it).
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
}

/**
 * Music switch. Turning it off stops immediately; turning it on starts right
 * away only when a game is already running (never before LAUNCH GAME).
 */
function setMusicPreference(enabled) {
  store.update({ music: enabled })
  syncSettingsInputs()
  if (!enabled) {
    music.stop()
    return
  }
  if (gameIsActive()) music.start()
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
  warnUnsupportedFullscreen()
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
    warnUnsupportedFullscreen()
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
    music.stop()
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
      if (gameIsActive()) music.start()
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
renderSetup()
refreshMenu()
showScreen('menu')
// Offer fullscreen right away over the main menu (once per tab session).
showFullscreenPromptOnce()
setupPwa()

const s = store.get()
music.setVolume(s.musicVolume)
$('btn-sound').setAttribute('aria-pressed', String(s.sounds))
$('btn-sound').classList.toggle('is-off', !s.sounds)
