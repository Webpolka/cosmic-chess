/**
 * Tiny localization runtime.
 *
 * - English is the default; a Russian browser locale switches to Russian.
 * - A manual choice is stored in localStorage and always wins over the browser.
 * - Dictionaries are plain flat key/value maps (en.js, ru.js); adding a language
 *   means adding a dictionary here and one entry to LANGUAGES.
 * - The UI is translated declaratively through `data-i18n*` attributes, so no
 *   screen has to duplicate its rendering logic for another language.
 */
import en from './en.js'
import ru from './ru.js'

export const TRANSLATIONS = { en, ru }

export const LANGUAGES = [
  { id: 'en', label: 'English', htmlLang: 'en' },
  { id: 'ru', label: 'Русский', htmlLang: 'ru' },
]

const FALLBACK = 'en'
const STORAGE_KEY = 'cosmic-chess.lang'

const listeners = new Set()

function readStoredLocale() {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

function writeStoredLocale(id) {
  try {
    localStorage.setItem(STORAGE_KEY, id)
  } catch {
    /* storage may be unavailable (private mode) */
  }
}

export function isSupported(id) {
  return Object.prototype.hasOwnProperty.call(TRANSLATIONS, id)
}

/** Manual choice > browser preference > English. */
export function detectLocale() {
  const stored = readStoredLocale()
  if (stored && isSupported(stored)) return stored

  const candidates = []
  if (typeof navigator !== 'undefined') {
    if (Array.isArray(navigator.languages)) candidates.push(...navigator.languages)
    if (typeof navigator.language === 'string') candidates.push(navigator.language)
  }
  for (const tag of candidates) {
    if (typeof tag !== 'string') continue
    const lower = tag.toLowerCase()
    if (lower.startsWith('ru')) return 'ru'
  }
  return FALLBACK
}

let currentLocale = detectLocale()

export function getLocale() {
  return currentLocale
}

export function hasTranslation(key) {
  return Boolean(
    Object.prototype.hasOwnProperty.call(TRANSLATIONS[currentLocale] ?? {}, key) ||
      Object.prototype.hasOwnProperty.call(TRANSLATIONS[FALLBACK], key),
  )
}

/** Translate `key`, interpolating `{placeholders}` from `vars`. */
export function t(key, vars) {
  const dict = TRANSLATIONS[currentLocale] ?? TRANSLATIONS[FALLBACK]
  let value = dict[key]
  if (value === undefined) value = TRANSLATIONS[FALLBACK][key]
  if (value === undefined) return key
  if (!vars) return value
  return value.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  )
}

function syncSwitches() {
  for (const btn of document.querySelectorAll('[data-lang]')) {
    const active = btn.dataset.lang === currentLocale
    btn.classList.toggle('is-selected', active)
    btn.setAttribute('aria-pressed', String(active))
  }
}

/**
 * Fill every declaratively translated node in `root`.
 * Supported attributes: data-i18n (text), data-i18n-aria-label, data-i18n-title,
 * data-i18n-placeholder.
 */
export function applyTranslations(root = document) {
  if (!root) return
  document.documentElement.lang = TRANSLATIONS[currentLocale]?.htmlLang ?? currentLocale

  for (const el of root.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n)
  }
  for (const el of root.querySelectorAll('[data-i18n-aria-label]')) {
    el.setAttribute('aria-label', t(el.dataset.i18nAriaLabel))
  }
  for (const el of root.querySelectorAll('[data-i18n-title]')) {
    el.setAttribute('title', t(el.dataset.i18nTitle))
  }
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) {
    el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder))
  }
  syncSwitches()
}

/**
 * Switch language instantly (no reload). Persists the choice by default.
 * @param {string} id
 * @param {{persist?: boolean}} [opts]
 */
export function setLocale(id, { persist = true } = {}) {
  const next = typeof id === 'string' && isSupported(id) ? id : FALLBACK
  if (persist) writeStoredLocale(next)
  const changed = next !== currentLocale
  currentLocale = next
  applyTranslations(document)
  for (const fn of listeners) {
    try {
      fn(currentLocale)
    } catch {
      /* a broken listener must not break the switch */
    }
  }
  return changed
}

/** Subscribe to language changes. Returns an unsubscribe function. */
export function onLocaleChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
