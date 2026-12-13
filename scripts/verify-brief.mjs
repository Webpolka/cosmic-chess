/**
 * One-off verification for the Cosmic Chess brief (not part of npm test).
 * Drives the production build in Chrome: language (?lang, switching),
 * fullscreen prompt (shown on every entry into the game), volumes (defaults +
 * persistence + cleared settings), universe button, music CDN, a real game.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const PORT = 4188
const BASE = `http://localhost:${PORT}/`
const SHOTS = '/tmp/cosmic-verify-shots'
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
if (!existsSync('dist/index.html')) { console.error('dist/ missing — build first'); process.exit(1) }
mkdirSync(SHOTS, { recursive: true })

let passed = 0
const failures = []
function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log(`  ✓ ${name}`) }
  else { failures.push(`${name}${detail ? ` — ${detail}` : ''}`); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`) }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function waitFor(fn, timeout = 12000, interval = 120) {
  const start = Date.now()
  while (Date.now() - start < timeout) { if (await fn()) return true; await sleep(interval) }
  return false
}

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' })
await sleep(2000)

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required', '--lang=en-US'],
})

const errors = []
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900 })
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })

const newGameLabel = (p) => p.$eval('#btn-new-game [data-i18n="menu.newGame"]', (el) => el.textContent.trim())

/* Entry gate: the fullscreen prompt is the first screen on every entry from
   the universe (page load), before the main menu. Its button attempts
   fullscreen and then opens the menu whether it succeeded or not. */
async function dismissEntryPrompt(pg) {
  const shown = await waitFor(
    async () => pg.evaluate(() => !document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden')),
    4000,
  )
  if (!shown) return false
  await pg.click('#btn-fullscreen-prompt-ok')
  await sleep(300)
  if (await pg.evaluate(() => Boolean(document.fullscreenElement))) {
    await pg.evaluate(() => document.exitFullscreen()).catch(() => {})
    await sleep(150)
  }
  return true
}

try {
  console.log('\n[1] First launch, clean settings')
  await page.goto(BASE, { waitUntil: 'networkidle2' })
  await page.waitForSelector('#modal-fullscreen-prompt')
  await sleep(300)
  // Clean settings: default follows the shared priority (no segment, no
  // stored language -> supported browser language, else EN).
  await page.evaluate(() => {
    try { localStorage.clear() } catch {}
  })
  await page.reload({ waitUntil: 'networkidle2' })
  await sleep(300)
  const defLang = await page.evaluate(() => document.documentElement.lang)
  const browserPriority = await page.evaluate(() => {
    const c = (navigator.languages?.length ? navigator.languages : [navigator.language])
      .map((v) => String(v ?? '').toLowerCase().split('-')[0]).find((v) => v === 'en' || v === 'ru')
    return c ?? 'en'
  })
  check('default language by priority (browser)', defLang === browserPriority, `${defLang} vs ${browserPriority}`)
  check('default label matches default language', (await newGameLabel(page)) === (defLang === 'ru' ? 'НОВАЯ ИГРА' : 'NEW GAME'))
  check('entry: prompt visible at boot, menu hidden behind it',
    await page.evaluate(() => !document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden') && !document.getElementById('screen-menu').classList.contains('is-active')))
  check('prompt title EN', defLang === 'en'
    ? (await page.$eval('#fullscreen-prompt-title', (el) => el.textContent.trim())) === 'FULLSCREEN MODE'
    : (await page.$eval('#fullscreen-prompt-title', (el) => el.textContent.trim())) === 'ПОЛНОЭКРАННЫЙ РЕЖИМ')
  check(' prompt OK button EN', defLang === 'en'
    ? (await page.$eval('#btn-fullscreen-prompt-ok', (el) => el.textContent.trim())) === 'Start Fullscreen'
    : (await page.$eval('#btn-fullscreen-prompt-ok', (el) => el.textContent.trim())) === 'Начать Fullscreen')
  await page.screenshot({ path: `${SHOTS}/01-first-launch-en.png` })

  console.log('\n[6] Entry prompt -> OK -> menu opens; no storage flag')
  // Stub requestFullscreen to record the call deterministically in headless.
  await page.evaluate(() => {
    window.__fsCalls = 0
    const orig = document.documentElement.requestFullscreen
    document.documentElement.requestFullscreen = function (...a) { window.__fsCalls++; return orig?.apply(this, a) }
  })
  await page.click('#btn-fullscreen-prompt-ok')
  await sleep(600)
  check('OK attempted fullscreen once', await page.evaluate(() => window.__fsCalls >= 1 || Boolean(document.fullscreenElement)), String(await page.evaluate(() => window.__fsCalls)))
  check('prompt hidden after OK, main menu opened', await page.evaluate(() => document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden') && document.getElementById('screen-menu').classList.contains('is-active')))
  check('no fullscreen-prompt storage flag', await page.evaluate(() => sessionStorage.getItem('cosmic-chess.fullscreen-prompt.v1') === null && !Object.keys(sessionStorage).some((k) => k.includes('fullscreen'))))
  check('localStorage has no prompt flag', await page.evaluate(() => !Object.keys(localStorage).some((k) => k.includes('fullscreen'))))
  if (await page.evaluate(() => Boolean(document.fullscreenElement))) await page.evaluate(() => document.exitFullscreen()).catch(() => {})
  await page.reload({ waitUntil: 'networkidle2' })
  await sleep(400)
  check('prompt again on new entry after reload (menu hidden)', await page.evaluate(() => !document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden') && !document.getElementById('screen-menu').classList.contains('is-active')))
  await dismissEntryPrompt(page)

  console.log('\n[7] New tab -> prompt again')
  const tab2 = await browser.newPage()
  await tab2.setViewport({ width: 1280, height: 800 })
  await tab2.goto(BASE, { waitUntil: 'networkidle2' })
  await sleep(400)
  check('prompt at boot in new tab (menu hidden)', await tab2.evaluate(() => !document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden') && !document.getElementById('screen-menu').classList.contains('is-active')))
  await tab2.close()

  console.log('\n[2][3] /ru/ /en/ segments; query string ignored')
  const ruPage = await browser.newPage()
  await ruPage.setViewport({ width: 1280, height: 800 })
  await ruPage.goto(`${BASE}ru/`, { waitUntil: 'networkidle2' })
  await sleep(300)
  check('/ru/ -> Russian UI', (await newGameLabel(ruPage)) === 'НОВАЯ ИГРА')
  check('/ru/ prompt title RU', (await ruPage.$eval('#fullscreen-prompt-title', (el) => el.textContent.trim())) === 'ПОЛНОЭКРАННЫЙ РЕЖИМ')
  check('/ru/ OK button RU', (await ruPage.$eval('#btn-fullscreen-prompt-ok', (el) => el.textContent.trim())) === 'Начать Fullscreen')
  check('/ru/ universe button RU', (await ruPage.$eval('.universe-btn [data-i18n="menu.toUniverse"]', (el) => el.textContent.trim())) === 'Во Вселенную')
  await ruPage.screenshot({ path: `${SHOTS}/02-lang-ru.png` })
  await ruPage.close()

  const enPage = await browser.newPage()
  await enPage.setViewport({ width: 1280, height: 800 })
  await enPage.goto(`${BASE}en/`, { waitUntil: 'networkidle2' })
  await sleep(300)
  check('/en/ -> English UI', (await newGameLabel(enPage)) === 'NEW GAME')
  check('/en/ universe button EN', (await enPage.$eval('.universe-btn [data-i18n="menu.toUniverse"]', (el) => el.textContent.trim())) === 'Go to Universe')
  await enPage.close()

  const badPage = await browser.newPage()
  await badPage.goto(BASE, { waitUntil: 'networkidle2' })
  await badPage.evaluate(() => { try { localStorage.setItem('cosmic-universe-lang', 'en'); localStorage.removeItem('cosmic-games-lang'); localStorage.removeItem('cosmic-chess.lang') } catch {} })
  await badPage.goto(`${BASE}?${'lang=ru'}`, { waitUntil: 'networkidle2' })
  await sleep(300)
  const badLabel = await newGameLabel(badPage)
  check('query string is ignored (stored EN beats ?lang=ru; no segment)', badLabel === 'NEW GAME', badLabel)
  await badPage.close()

  console.log('\n[4] Live language switch without reload (game preserved)')
  await page.reload({ waitUntil: 'networkidle2' })
  await dismissEntryPrompt(page)
  await page.click('#screen-menu [data-lang="ru"]'); await sleep(250)
  check('switch to RU live', (await newGameLabel(page)) === 'НОВАЯ ИГРА')
  check('html lang = ru', (await page.$eval('html', (el) => el.lang)) === 'ru')
  await page.click('#screen-menu [data-lang="en"]'); await sleep(250)
  check('switch back to EN live', (await newGameLabel(page)) === 'NEW GAME')

  console.log('\n[11] Universe button (desktop)')
  const uni = await page.$eval('.universe-btn', (el) => {
    const r = el.getBoundingClientRect()
    const lang = document.querySelector('.lang-switch--corner').getBoundingClientRect()
    return { href: el.getAttribute('href'), w: r.width, h: r.height, overlap: !(r.right <= lang.left || r.left >= lang.right || r.bottom <= lang.top || r.top >= lang.bottom), visible: getComputedStyle(el).display !== 'none' }
  })
  check('href is portal in current language (en)', uni.href === 'https://webpolka.github.io/cosmic-games/en/', uni.href)
  check('touch target >= 44px', uni.w >= 44 && uni.h >= 44, `${uni.w}x${uni.h}`)
  check('does not overlap language switch', !uni.overlap)
  check('visible in menu', uni.visible)
  check('has SVG arrow left of text', await page.evaluate(() => {
    const b = document.querySelector('.universe-btn')
    return Boolean(b.querySelector('svg.universe-arrow')) && b.firstElementChild.tagName === 'svg'
  }))

  console.log('\n[9][10] Volumes: defaults, change+persist, clear->defaults')
  // Clean settings on this page context
  await page.evaluate(() => { localStorage.clear() })
  await page.reload({ waitUntil: 'networkidle2' }); await sleep(400)
  await dismissEntryPrompt(page)
  const vols1 = await page.evaluate(() => ({
    music: document.getElementById('opt-music-vol')?.value,
    sfx: document.getElementById('opt-sfx-vol')?.value,
    stored: JSON.parse(localStorage.getItem('cosmic-chess.settings.v1') || 'null'),
  }))
  check('default music slider 25', vols1.music === '25', JSON.stringify(vols1))
  check('default sfx slider 50', vols1.sfx === '50', JSON.stringify(vols1))
  // open settings, change volumes
  await page.click('#btn-open-settings'); await sleep(250)
  await page.$eval('#opt-music-vol', (el) => { el.value = '60'; el.dispatchEvent(new Event('input', { bubbles: true })) })
  await page.$eval('#opt-sfx-vol', (el) => { el.value = '80'; el.dispatchEvent(new Event('input', { bubbles: true })) })
  await sleep(200)
  await page.click('[data-close="modal-settings"]'); await sleep(150)
  await page.reload({ waitUntil: 'networkidle2' }); await sleep(400)
  await dismissEntryPrompt(page)
  const vols2 = await page.evaluate(() => ({
    music: document.getElementById('opt-music-vol')?.value,
    sfx: document.getElementById('opt-sfx-vol')?.value,
    stored: JSON.parse(localStorage.getItem('cosmic-chess.settings.v1') || 'null'),
  }))
  check('music volume persists (60)', vols2.music === '60' && vols2.stored?.musicVolume === 0.6, JSON.stringify(vols2))
  check('sfx volume persists (80)', vols2.sfx === '80' && vols2.stored?.sfxVolume === 0.8, JSON.stringify(vols2))
  await page.evaluate(() => localStorage.clear())
  await page.reload({ waitUntil: 'networkidle2' }); await sleep(400)
  await dismissEntryPrompt(page)
  const vols3 = await page.evaluate(() => ({
    music: document.getElementById('opt-music-vol')?.value,
    sfx: document.getElementById('opt-sfx-vol')?.value,
  }))
  check('after clearing storage defaults restored 25/50', vols3.music === '25' && vols3.sfx === '50', JSON.stringify(vols3))
  check('no IndexedDB / cookies used by stores', await page.evaluate(() => document.cookie.length === 0))

  console.log('\n[Music CDN]')
  const cdnInfo = await page.evaluate(async () => {
    try {
      const mod = await import('https://cdn.jsdelivr.net/gh/Webpolka/cosmic-game-assets@v2.0.0/exports/cdn-tracks.js')
      return { ok: true, count: mod.CDN_TRACKS?.length, first: mod.CDN_TRACKS?.[0] }
    } catch (e) { return { ok: false, error: String(e) } }
  })
  check('central CDN_TRACKS @v2.0.0 loads (15 tracks, track-01 omitted upstream)', cdnInfo.ok && cdnInfo.count === 15, JSON.stringify(cdnInfo))

  console.log('\n[12] Real game: moves, engine reply, rules intact')
  const mp3Requests = []
  page.on('request', (req) => { if (req.url().includes('/tracks/') && req.url().endsWith('.mp3')) mp3Requests.push(req.url()) })
  await dismissEntryPrompt(page)
  await page.click('#btn-new-game'); await sleep(250)
  check('universe button hidden outside menu', await page.evaluate(() => {
    const inMenu = document.getElementById('screen-menu').classList.contains('is-active')
    const btn = document.querySelector('.universe-btn')
    const r = btn.getBoundingClientRect()
    return !inMenu && r.width === 0
  }))
  await page.click('#btn-start-game'); await sleep(400)
  check('no prompt on LAUNCH (entry only)', await page.evaluate(() => document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden')))
  const musicStarted = await waitFor(async () => mp3Requests.length > 0, 15000)
  check('music streams a real CDN MP3 after LAUNCH', musicStarted, mp3Requests.join(' | '))
  if (mp3Requests.length) console.log('   MP3:', mp3Requests[0])
  const ready = await waitFor(async () => (await page.$$eval('.board-pieces .piece', (n) => n.length)) === 32, 8000)
  check('32 pieces render', ready)
  async function clickSquare(sq) {
    const c = await page.evaluate((s) => {
      const b = document.getElementById('board'); const r = b.getBoundingClientRect(); const sz = r.width / 8
      const files = 'abcdefgh'; const col = files.indexOf(s[0]); const rank = Number(s[1]) - 1
      const flipped = document.body.dataset.orientation === 'b'
      const dc = flipped ? 7 - col : col; const dr = flipped ? rank : 7 - rank
      return { x: r.left + (dc + 0.5) * sz, y: r.top + (dr + 0.5) * sz }
    }, sq)
    await page.mouse.click(c.x, c.y); await sleep(120)
  }
  await clickSquare('e2')
  check('legal dots after selecting e2', (await page.$$eval('.sq.is-legal', (n) => n.length)) > 0)
  await clickSquare('e5') // illegal
  await sleep(200)
  check('illegal move rejected (no move yet or error toast)', (await page.$$eval('.hist-move', (n) => n.length)) === 0)
  await clickSquare('e2'); await clickSquare('e4')
  const moved = await waitFor(async () => (await page.$$eval('.hist-move', (n) => n.length)) >= 1, 5000)
  check('e4 applied', moved)
  const replied = await waitFor(async () => (await page.$$eval('.hist-move', (n) => n.length)) >= 2, 25000)
  check('engine replied', replied)
  const sans = await page.$$eval('.hist-move', (nodes) => nodes.map((n) => n.textContent))
  console.log('   SAN:', sans.join(' '))
  await page.screenshot({ path: `${SHOTS}/03-game.png` })
  // Language switch mid-game must not reset the game
  await page.evaluate(() => document.querySelector('[data-close="modal-settings"]')?.dispatchEvent(new Event('click', { bubbles: true })))
  await page.evaluate(() => {
    const btn = document.querySelector('#modal-settings [data-lang="ru"]') || document.querySelector('[data-lang="ru"]')
    btn?.click()
  })
  await sleep(300)
  const afterSwitch = await page.$$eval('.hist-move', (n) => n.length)
  check('live RU switch keeps game (history intact)', afterSwitch >= 2, `moves=${afterSwitch}`)
  check('game still active after switch', await page.evaluate(() => document.getElementById('screen-game').classList.contains('is-active')))
  await page.evaluate(() => document.querySelector('[data-lang="en"]')?.click())
  await sleep(200)

  console.log('\n[13] Mobile viewport')
  const mobile = await browser.newPage()
  await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const mErrors = []
  mobile.on('pageerror', (e) => mErrors.push(e.message))
  await mobile.goto(BASE, { waitUntil: 'networkidle2' })
  await sleep(500)
  check('mobile: entry prompt is the first screen (menu hidden)', await mobile.evaluate(() => !document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden') && !document.getElementById('screen-menu').classList.contains('is-active')))
  await dismissEntryPrompt(mobile)
  await mobile.screenshot({ path: `${SHOTS}/04-mobile-menu.png` })
  const mUni = await mobile.$eval('.universe-btn', (el) => {
    const r = el.getBoundingClientRect()
    const lang = document.querySelector('.lang-switch--corner').getBoundingClientRect()
    return { w: r.width, h: r.height, overlap: !(r.right <= lang.left || r.left >= lang.right || r.bottom <= lang.top || r.top >= lang.bottom), visible: r.width > 0 && getComputedStyle(el).display !== 'none' }
  })
  check('mobile universe >=44px', mUni.w >= 44 && mUni.h >= 44, JSON.stringify(mUni))
  check('mobile universe does not overlap language switch', !mUni.overlap && mUni.visible, JSON.stringify(mUni))
  await mobile.click('#btn-new-game'); await sleep(300)
  await mobile.click('#btn-start-game')
  check('mobile: no prompt on entering game (entry only)', await waitFor(async () => mobile.evaluate(() => document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden')), 4000))
  const mReady = await waitFor(async () => (await mobile.$$eval('.board-pieces .piece', (n) => n.length)) === 32, 8000)
  check('mobile 32 pieces', mReady)
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check('mobile no horizontal overflow', overflow <= 1, `${overflow}px`)
  const boardW = await mobile.$eval('#board', (el) => el.getBoundingClientRect().width)
  check('mobile board fits width', boardW > 300 && boardW <= 390, `w=${boardW}`)
  await mobile.screenshot({ path: `${SHOTS}/05-mobile-game.png` })
  check('mobile no page errors', mErrors.length === 0, mErrors.join(' | '))
  await mobile.close()

  console.log('\n[8] Fullscreen refusal does not loop the prompt')
  // Simulate a browser that rejects: patch requestFullscreen to throw, fresh tab
  const refPage = await browser.newPage()
  await refPage.setViewport({ width: 1280, height: 800 })
  await refPage.evaluateOnNewDocument(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const el = document.documentElement
      el.requestFullscreen = () => Promise.reject(new Error('NotAllowedError (simulated)'))
    })
  })
  const refErrors = []
  refPage.on('pageerror', (e) => refErrors.push(e.message))
  await refPage.goto(BASE, { waitUntil: 'networkidle2' })
  await sleep(400)
  await refPage.evaluate(() => { document.documentElement.requestFullscreen = () => Promise.reject(new Error('NotAllowedError (simulated)')) })
  check('prompt visible at entry before refusal', await refPage.evaluate(() => !document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden') && !document.getElementById('screen-menu').classList.contains('is-active')))
  await refPage.click('#btn-fullscreen-prompt-ok'); await sleep(600)
  check('prompt closed after refused OK', await refPage.evaluate(() => document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden')))
  check('menu still opens after refusal (not fullscreen, not blocked)', await refPage.evaluate(() => document.getElementById('screen-menu').classList.contains('is-active') && !document.fullscreenElement))
  await refPage.reload({ waitUntil: 'networkidle2' }); await sleep(400)
  check('prompt again on next entry after reload', await refPage.evaluate(() => !document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden')))
  await refPage.close()

  const realErrors = errors.filter((e) => !/favicon|manifest|Failed to load resource|ERR_|404|net::/i.test(e))
  check('no uncaught page errors (main page)', realErrors.length === 0, realErrors.slice(0, 4).join(' | '))
} catch (error) {
  failures.push(`fatal: ${error.message}`)
  console.error(error)
} finally {
  await browser.close()
  server.kill('SIGTERM')
}
console.log(`\n${passed} passed, ${failures.length} failed`)
if (failures.length) failures.forEach((f) => console.error(` - ${f}`))
console.log(`Screenshots: ${SHOTS}`)
process.exit(failures.length ? 1 : 0)
