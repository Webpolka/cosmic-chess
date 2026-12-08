/** Persistence helpers: versioned localStorage records with corruption guards. */

const SETTINGS_KEY = 'cosmic-chess.settings.v1'
const SAVE_KEY = 'cosmic-chess.save.v1'
const SAVE_VERSION = 1

function safeParse(raw) {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function readJSON(key) {
  try {
    return safeParse(localStorage.getItem(key))
  } catch {
    return null
  }
}

export function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function removeKey(key) {
  try {
    localStorage.removeItem(key)
  } catch {
    /* storage may be unavailable (private mode) */
  }
}

export const storageKeys = { SETTINGS_KEY, SAVE_KEY }

export function loadSettings() {
  const raw = readJSON(SETTINGS_KEY)
  if (!raw || typeof raw !== 'object') return null
  return raw
}

export function saveSettings(settings) {
  writeJSON(SETTINGS_KEY, settings)
}

export function loadGameRecord() {
  const raw = readJSON(SAVE_KEY)
  if (!raw || typeof raw !== 'object') return null
  if (raw.v !== SAVE_VERSION) return null
  if (!Array.isArray(raw.moves)) return null
  return raw
}

export function saveGameRecord(record) {
  writeJSON(SAVE_KEY, { ...record, v: SAVE_VERSION })
}

export function clearGameRecord() {
  removeKey(SAVE_KEY)
}
