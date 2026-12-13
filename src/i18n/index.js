/**
 * Tiny localization runtime.
 *
 * - Shared Cosmic routing (same in Cosmic Games): the /en/ or /ru/ path
 *   segment wins first, then the stored choice (common key
 *   `cosmic-universe-lang`, migrated from the legacy `cosmic-games-lang`
 *   and `cosmic-chess.lang` keys), then the supported browser language,
 *   else English. The query string never selects a language (no `?lang=`).
 * - A manual choice is stored in localStorage and wins over the default.
 * - Switching language updates the URL segment (/en/ or /ru/) through the
 *   History API without a reload; Back/Forward (popstate) re-applies the
 *   language of the history entry.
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
// One storage key shared by Cosmic Games and Cosmic Chess on the common
// webpolka.github.io origin, so a choice made in either project is seen
// by the other. The two legacy keys are read once (migration) and then
// removed, so user settings survive the move to the shared key.
const STORAGE_KEY = 'cosmic-universe-lang'
const LEGACY_STORAGE_KEYS = ['cosmic-games-lang', 'cosmic-chess.lang']
const UNIVERSE_BASE = 'https://webpolka.github.io/cosmic-games/'

const listeners = new Set()

function readStoredLocale() {
  try {
    const shared = localStorage.getItem(STORAGE_KEY)
    if (shared === 'en' || shared === 'ru') return shared
    for (const key of LEGACY_STORAGE_KEYS) {
      const legacy = localStorage.getItem(key)
      if (legacy === 'en' || legacy === 'ru') return legacy
    }
    return null
  } catch {
    return null
  }
}

function writeStoredLocale(id) {
  try {
    localStorage.setItem(STORAGE_KEY, id)
    // Migration complete: drop the legacy keys so only the shared one
    // remains as the single stored-language source.
    for (const key of LEGACY_STORAGE_KEYS) localStorage.removeItem(key)
  } catch {
    /* storage may be unavailable (private mode) */
  }
}

/** Supported browser language (`ru`/`en` prefix), or null. */
function readBrowserLocale() {
  try {
    const list = navigator.languages?.length ? navigator.languages : [navigator.language]
    for (const value of list) {
      const prefix = String(value ?? '').toLowerCase().split('-')[0]
      if (prefix === 'en' || prefix === 'ru') return prefix
    }
  } catch {
    /* navigator may be unavailable */
  }
  return null
}

/**
 * Cosmic Games URL for the language active at the moment of the call,
 * as a path segment (`/cosmic-games/ru/` or `/cosmic-games/en/`) — the
 * same scheme Cosmic Games itself uses. One builder for every
 * exit-to-universe link, so views cannot drift. Any `lang` query
 * parameter from an old template is dropped, never generated.
 * `base` defaults to the production landing; a link may pass its own
 * markup href as the base template.
 */
export function buildUniverseUrl(base = UNIVERSE_BASE) {
  const lang = isSupported(currentLocale) ? currentLocale : FALLBACK
  try {
    const url = new URL(base, window.location.href)
    url.searchParams.delete('lang')
    url.hash = ''
    const segments = url.pathname.split('/').filter(Boolean)
    const last = segments[segments.length - 1]
    if (last === 'en' || last === 'ru') segments.pop()
    segments.push(lang)
    url.pathname = `/${segments.join('/')}/`
    return url.href
  } catch {
    return `${String(base).replace(/\?.*$/, '')}${lang}/`
  }
}

/**
 * Bind a "back to Cosmic Games" link: keep its href rebuilt from the
 * current language at bind time, on every language change, and again in
 * the click handler (the language at the moment of the click wins). The
 * click also writes the shared storage key. Navigation stays the
 * link's plain default — no preventDefault, no window.open.
 */
export function bindUniverseLink(el) {
  if (!el || el.dataset.universeBound) return
  el.dataset.universeBound = 'true'
  const base = el.getAttribute('href') || UNIVERSE_BASE
  const refresh = () => {
    writeStoredLocale(isSupported(currentLocale) ? currentLocale : FALLBACK)
    el.setAttribute('href', buildUniverseUrl(base))
  }
  refresh()
  onLocaleChange(refresh)
  el.addEventListener('click', refresh)
}

export function isSupported(id) {
  return Object.prototype.hasOwnProperty.call(TRANSLATIONS, id)
}

function readPathLocale() {
  try {
    const segments = window.location.pathname.split('/').filter(Boolean)
    const last = segments[segments.length - 1]
    return last === 'en' || last === 'ru' ? last : null
  } catch {
    return null
  }
}

/** Path for `id`: current app prefix with the locale segment set to id. */
function pathForLocale(id, pathname = window.location.pathname) {
  const segments = pathname.split('/').filter(Boolean)
  const last = segments[segments.length - 1]
  if (last === 'en' || last === 'ru') segments.pop()
  segments.push(id)
  return `/${segments.join('/')}/`
}

/**
 * Absolute URL of the `id` locale page, derived from the static canonical
 * (production origin on the deployed site) so canonical/og:url keep their
 * production form after an in-place switch.
 */
function absoluteLocaleUrl(id) {
  try {
    const link = document.querySelector('link[rel="canonical"]')
    if (link?.href) {
      const url = new URL(link.href)
      const segments = url.pathname.split('/').filter(Boolean)
      const last = segments[segments.length - 1]
      if (last === 'en' || last === 'ru') segments.pop()
      segments.push(id)
      url.pathname = `/${segments.join('/')}/`
      url.search = ''
      url.hash = ''
      return url.href
    }
  } catch {
    /* fall through to the current origin */
  }
  return new URL(pathForLocale(id), window.location.href).href
}

/**
 * Push `next` onto history when the address does not already carry its
 * segment. The entry being left is tagged (replaceState, no new entry)
 * with the previous locale, so Back to a segment-less root entry still
 * restores the language that was showing there.
 */
function syncLocaleUrl(next, previous) {
  try {
    const desired = pathForLocale(next)
    if (window.location.pathname === desired) {
      if (window.history.state?.locale !== next) {
        window.history.replaceState({ locale: next }, '', window.location.href)
      }
      return
    }
    if (window.history.state?.locale !== previous) {
      window.history.replaceState({ locale: previous }, '', window.location.href)
    }
    window.history.pushState({ locale: next }, '', desired)
  } catch {
    /* history may be unavailable; the in-place switch still applies */
  }
}

/**
 * Shared priority with Cosmic Games: path segment (/en/ or /ru/) >
 * stored choice (shared `cosmic-universe-lang`, migrated from the two
 * legacy keys) > supported browser language > English. A detected
 * segment or migrated value is persisted to the shared key, so later
 * segment-less visits (the root URL, a PWA launch) keep that choice.
 * There is deliberately no query-parameter handling.
 */
export function detectLocale() {
  const fromPath = readPathLocale()
  if (fromPath) {
    writeStoredLocale(fromPath)
    return fromPath
  }
  const stored = readStoredLocale()
  if (stored && isSupported(stored)) {
    // Rewrites a migrated legacy value under the shared key (and drops
    // the legacy keys); a no-op value-wise when already shared.
    writeStoredLocale(stored)
    return stored
  }
  return readBrowserLocale() ?? FALLBACK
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

function setMeta(selector, attr, value) {
  const el = document.querySelector(selector)
  if (el && value) el.setAttribute(attr, value)
}

// Static root canonical/og:url captured once, before any in-place switch
// rewrites them. Back to the segment-less root restores these (x-default).
let rootCanonical = null
let rootOgUrl = null
try {
  rootCanonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || null
  rootOgUrl = document.querySelector('meta[property="og:url"]')?.getAttribute('content') || null
} catch {}

/**
 * Keep title/description/social tags in sync with the active language.
 * The static build already ships correct per-locale tags; this only matters
 * after an in-place language switch, so crawlers still see the prerender.
 */
function syncDocumentMeta() {
  document.title = t('seo.title')
  const description = t('seo.description')
  setMeta('meta[name="description"]', 'content', description)
  setMeta('meta[property="og:title"]', 'content', t('seo.title'))
  setMeta('meta[property="og:description"]', 'content', description)
  setMeta('meta[property="og:locale"]', 'content', currentLocale === 'ru' ? 'ru_RU' : 'en_US')
  setMeta('meta[name="twitter:title"]', 'content', t('seo.title'))
  setMeta('meta[name="twitter:description"]', 'content', description)
  // Canonical and og:url must name the active language page after an
  // in-place switch (the static copies already ship their own). On the
  // segment-less root they keep the static x-default values, restored
  // here when Back returns from a /ru/ or /en/ entry.
  if (readPathLocale()) {
    const localeUrl = absoluteLocaleUrl(currentLocale)
    setMeta('link[rel="canonical"]', 'href', localeUrl)
    setMeta('meta[property="og:url"]', 'content', localeUrl)
  } else {
    if (rootCanonical) setMeta('link[rel="canonical"]', 'href', rootCanonical)
    if (rootOgUrl) setMeta('meta[property="og:url"]', 'content', rootOgUrl)
  }
  const ogImage = document.querySelector('meta[property="og:image"]')
  if (ogImage?.getAttribute('content')) {
    ogImage.setAttribute(
      'content',
      ogImage.getAttribute('content').replace(/og-image(?:-ru)?\.png/, currentLocale === 'ru' ? 'og-image-ru.png' : 'og-image.png'),
    )
  }
  const twitterImage = document.querySelector('meta[name="twitter:image"]')
  if (twitterImage?.getAttribute('content')) {
    twitterImage.setAttribute(
      'content',
      twitterImage.getAttribute('content').replace(/og-image(?:-ru)?\.png/, currentLocale === 'ru' ? 'og-image-ru.png' : 'og-image.png'),
    )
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
  syncDocumentMeta()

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
 * Switch language instantly (no reload). Persists the choice by default
 * and, unless `push: false`, moves the address to /<id>/ via History API
 * so URL and UI always agree. `push: false` is for popstate handling,
 * where the address already names the target language.
 * @param {string} id
 * @param {{persist?: boolean, push?: boolean}} [opts]
 */
export function setLocale(id, { persist = true, push = true } = {}) {
  const next = typeof id === 'string' && isSupported(id) ? id : FALLBACK
  const previous = currentLocale
  if (persist) writeStoredLocale(next)
  const changed = next !== currentLocale
  currentLocale = next
  if (push) syncLocaleUrl(next, previous)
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

// Back/Forward: the address (or the locale tag stored on the entry when
// the entry is the segment-less root) names the language to show. No new
// history entry is created here.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('popstate', (event) => {
    const fromState = event.state?.locale
    const target =
      typeof fromState === 'string' && isSupported(fromState) ? fromState : detectLocale()
    if (target !== currentLocale) setLocale(target, { persist: true, push: false })
    else writeStoredLocale(target)
  })
}

/** Subscribe to language changes. Returns an unsubscribe function. */
export function onLocaleChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
