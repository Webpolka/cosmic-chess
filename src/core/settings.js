/** Player preferences (persisted separately from the saved game). */

import { loadSettings, saveSettings } from './storage.js'
import { TIME_CONTROLS } from './options.js'

export const DEFAULT_SETTINGS = {
  side: 'w',
  timeId: '5+0',
  customBase: 10,
  customInc: 0,
  difficulty: 3,
  sounds: true,
  uiSounds: true,
  music: true,
  sfxVolume: 0.5,
  musicVolume: 0.25,
  showCoords: true,
  highlightLegal: true,
}

const clamp = (n, min, max, fallback) =>
  Number.isFinite(Number(n)) ? Math.min(max, Math.max(min, Number(n))) : fallback

export function normalizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) }
  const out = {
    side: ['w', 'b', 'random'].includes(s.side) ? s.side : DEFAULT_SETTINGS.side,
    timeId: TIME_CONTROLS.some((t) => t.id === s.timeId) ? s.timeId : DEFAULT_SETTINGS.timeId,
    customBase: clamp(s.customBase, 1, 180, DEFAULT_SETTINGS.customBase),
    customInc: clamp(s.customInc, 0, 60, DEFAULT_SETTINGS.customInc),
    difficulty: clamp(s.difficulty, 1, 5, DEFAULT_SETTINGS.difficulty),
    sounds: Boolean(s.sounds),
    uiSounds: Boolean(s.uiSounds),
    music: Boolean(s.music),
    sfxVolume: clamp(s.sfxVolume, 0, 1, DEFAULT_SETTINGS.sfxVolume),
    musicVolume: clamp(s.musicVolume, 0, 1, DEFAULT_SETTINGS.musicVolume),
    showCoords: s.showCoords !== false,
    highlightLegal: s.highlightLegal !== false,
  }
  return out
}

export function createSettingsStore() {
  let settings = normalizeSettings(loadSettings())
  const listeners = new Set()

  return {
    get() {
      return settings
    },
    update(patch) {
      settings = normalizeSettings({ ...settings, ...patch })
      saveSettings(settings)
      listeners.forEach((fn) => fn(settings))
      return settings
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}
