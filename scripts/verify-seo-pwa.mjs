/**
 * COSMIC CHESS — SEO / PWA verification (not part of npm test).
 *
 * Expects a production `dist/` (npm run build). Serves `dist/` itself with a
 * tiny static file server on port 4199 (not `vite preview`: preview returns
 * the SPA shell for every path, which would hide missing-file bugs). With a
 * CI-style build (base /cosmic-chess/) the files are served under that prefix,
 * which matches how GitHub Pages serves the site.
 * It checks, over HTTP and in a real headless Chrome:
 * - /, /en/, /ru/: 200, lang, title, description, one H1, canonical,
 *   reciprocal hreflang (+x-default), OG/Twitter tags, valid JSON-LD
 *   (WebSite + WebApplication, no invented rating/review/price data),
 *   visible localized body text, exactly one manifest link, no "./" asset
 *   hrefs left in the locale copies.
 * - robots.txt / sitemap.xml: reachable, production URLs, sitemap link.
 * - manifest.webmanifest: fields, icons (any 192/512, separate maskable,
 *   apple 180), every icon reachable as PNG.
 * - OG images: reachable, real PNG dimensions 1200x630.
 * - sw.js: precaches index.html, en/index.html, ru/index.html and the
 *   manifest; no stale site.webmanifest entry.
 * - Installer (emulated): the menu button stays visible without a prompt
 *   event; a click without the event opens browser-menu instructions; a
 *   synthetic beforeinstallprompt makes the click call prompt(); iPhone
 *   Safari UA shows the buttons and opens the Add to Home Screen steps;
 *   display-mode: standalone keeps the buttons hidden.
 *   Mobile taps: at a phone viewport the menu Install button must start
 *   the same flow in one tap (prompt() when the event exists, the help
 *   modal when it does not) and must never open Settings. The Settings
 *   button does the same from inside the settings modal.
 * - Fullscreen entry gate: a normal browser tab shows the prompt before
 *   the menu; emulated standalone launches (display-mode: standalone -
 *   Chromium, navigator.standalone - iOS) skip it and open the menu
 *   directly, including after menu/settings navigation.
 * - Universe button: normal desktop and mobile browser tabs show it as a
 *   plain same-tab link to the catalog; emulated standalone launches
 *   (Chromium display-mode and iOS navigator.standalone) hide it fully
 *   with display: none, so no empty space remains where it was.
 *   No click interception exists any more. The link carries the game's
 *   current language (/cosmic-games/<lang>/ segment and the shared
 *   cosmic-universe-lang key
 *   storage key), rebuilt at bind, on switch, and on click.
 * - RU UI switch updates document.title and meta description.
 *
 * Emulation is not a physical-device install test: no real Android/iOS
 * installation is performed or claimed by this script.
 *
 *   node scripts/verify-seo-pwa.mjs
 */
import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import puppeteer from 'puppeteer-core'
import enDict from '../src/i18n/en.js'
import ruDict from '../src/i18n/ru.js'

const PORT = 4199
const BASE = `http://localhost:${PORT}/cosmic-chess` // CI-style production base in the URL
const PROD_ROOT = 'https://webpolka.github.io/cosmic-chess/'
const CHROME =
  process.env.CHROME_PATH ||
  ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'].find((p) => existsSync(p))
if (!CHROME) {
  console.error('Chrome not found; set CHROME_PATH.')
  process.exit(1)
}
if (!existsSync('dist/index.html')) {
  console.error('dist/ is missing — run `npm run build` first.')
  process.exit(1)
}

let passed = 0
const failures = []
function check(name, cond, detail = '') {
  if (cond) {
    passed += 1
    console.log(`  ✓ ${name}`)
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`)
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`)
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function waitFor(fn, timeout = 12000, interval = 120) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (await fn()) return true
    await sleep(interval)
  }
  return false
}

const attr = (html, re) => html.match(re)?.[1] ?? null
async function fetchText(path) {
  const res = await fetch(`${BASE}${path}`)
  return { status: res.status, type: res.headers.get('content-type') || '', text: await res.text() }
}
async function fetchHead(path) {
  const res = await fetch(`${BASE}${path}`, { method: 'GET' })
  const buf = new Uint8Array(await res.arrayBuffer())
  return { status: res.status, type: res.headers.get('content-type') || '', buf }
}
const pngSize = (buf) => {
  if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50) return null
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  return { w: view.getUint32(16), h: view.getUint32(20) }
}
const prodToLocal = (url) => {
  if (!url.startsWith(PROD_ROOT)) return null
  return `/${url.slice(PROD_ROOT.length)}`
}

const DIST_DIR = resolve('dist')
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain',
  '.xml': 'application/xml', '.json': 'application/json', '.mp3': 'audio/mpeg',
}
const server = createServer((req, res) => {
  try {
    let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    if (pathname.startsWith('/cosmic-chess')) pathname = pathname.slice('/cosmic-chess'.length) || '/'
    let filePath = join(DIST_DIR, normalize(pathname).replace(/^\.\.[/\\]+/, ''))
    if (statSync(filePath, { throwIfNoEntry: false })?.isDirectory()) filePath = join(filePath, 'index.html')
    const body = readFileSync(filePath)
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('not found')
  }
})
await new Promise((r) => server.listen(PORT, r))

try {
  console.log('\n[HTTP] Localized pages')
  const pages = {
    root: { path: '/', locale: 'en', url: PROD_ROOT, dict: enDict, og: 'images/og-image.png', ogLocale: 'en_US', bodyWord: 'NEW GAME' },
    en: { path: '/en/', locale: 'en', url: `${PROD_ROOT}en/`, dict: enDict, og: 'images/og-image.png', ogLocale: 'en_US', bodyWord: 'NEW GAME' },
    ru: { path: '/ru/', locale: 'ru', url: `${PROD_ROOT}ru/`, dict: ruDict, og: 'images/og-image-ru.png', ogLocale: 'ru_RU', bodyWord: 'НОВАЯ ИГРА' },
  }
  for (const [name, cfg] of Object.entries(pages)) {
    const { status, type, text: html } = await fetchText(cfg.path)
    check(`${name}: 200 text/html`, status === 200 && type.includes('text/html'), `${status} ${type}`)
    check(`${name}: html lang=${cfg.locale}`, attr(html, /<html lang="([^"]+)">/) === cfg.locale)
    check(`${name}: title`, attr(html, /<title>([^<]*)<\/title>/) === cfg.dict['seo.title'])
    check(`${name}: meta description`, attr(html, /<meta name="description" content="([^"]*)"/) === cfg.dict['seo.description'])
    check(`${name}: exactly one H1`, (html.match(/<h1\b/g) || []).length === 1)
    check(`${name}: canonical is itself`, attr(html, /<link rel="canonical" href="([^"]+)"/) === cfg.url)
    check(
      `${name}: hreflang en/ru/x-default reciprocal`,
      attr(html, /hreflang="en" href="([^"]+)"/) === `${PROD_ROOT}en/` &&
        attr(html, /hreflang="ru" href="([^"]+)"/) === `${PROD_ROOT}ru/` &&
        attr(html, /hreflang="x-default" href="([^"]+)"/) === PROD_ROOT,
    )
    check(`${name}: og:title/description/url/locale`, attr(html, /property="og:title" content="([^"]+)"/) === cfg.dict['seo.title'] && attr(html, /property="og:description" content="([^"]+)"/) === cfg.dict['seo.description'] && attr(html, /property="og:url" content="([^"]+)"/) === cfg.url && attr(html, /property="og:locale" content="([^"]+)"/) === cfg.ogLocale)
    check(`${name}: twitter summary_large_image`, attr(html, /name="twitter:card" content="([^"]+)"/) === 'summary_large_image')
    check(`${name}: og:image absolute production URL`, attr(html, /property="og:image" content="([^"]+)"/) === `${PROD_ROOT}${cfg.og}`)
    check(`${name}: visible localized text without JS`, html.includes(cfg.bodyWord), cfg.bodyWord)
    check(`${name}: exactly one manifest link`, (html.match(/rel="manifest"/g) || []).length === 1)
    if (name !== 'root') {
      check(`${name}: no broken "./" asset hrefs`, !html.includes('="./'))
      check(`${name}: localized orientation text`, cfg.locale !== 'ru' || html.includes('Поверните телефон'))
    }
    const ldRaw = attr(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/)
    let ld = null
    try { ld = ldRaw ? JSON.parse(ldRaw) : null } catch { ld = null }
    const types = ld?.['@graph']?.map((n) => n['@type']) || []
    check(`${name}: JSON-LD parses (WebSite + WebApplication)`, types.includes('WebSite') && types.includes('WebApplication'), ldRaw?.slice(0, 80) || 'missing')
    check(`${name}: JSON-LD has no invented rating/review/price`, !/aggregateRating|"review"|"offers"|"price"/.test(ldRaw || ''))
    const ogLocal = prodToLocal(attr(html, /property="og:image" content="([^"]+)"/) || '')
    if (ogLocal) {
      const og = await fetchHead(ogLocal)
      const size = pngSize(og.buf)
      check(`${name}: og image reachable 1200x630 PNG`, og.status === 200 && size?.w === 1200 && size?.h === 630, `${og.status} ${JSON.stringify(size)}`)
    }
  }

  console.log('\n[HTTP] robots.txt / sitemap.xml')
  const robots = await fetchText('/robots.txt')
  check('robots.txt 200 + sitemap pointer', robots.status === 200 && robots.text.includes(`Sitemap: ${PROD_ROOT}sitemap.xml`))
  const sitemap = await fetchText('/sitemap.xml')
  check(
    'sitemap.xml lists root + en + ru only',
    sitemap.status === 200 &&
      sitemap.text.includes(`<loc>${PROD_ROOT}</loc>`) &&
      sitemap.text.includes(`<loc>${PROD_ROOT}en/</loc>`) &&
      sitemap.text.includes(`<loc>${PROD_ROOT}ru/</loc>`) &&
      (sitemap.text.match(/<loc>/g) || []).length === 3,
  )
  check('sitemap carries hreflang alternates', (sitemap.text.match(/hreflang="(?:en|ru|x-default)"/g) || []).length === 9)

  console.log('\n[HTTP] Manifest + icons + SW')
  const mf = await fetchText('/manifest.webmanifest')
  let manifest = null
  try { manifest = JSON.parse(mf.text) } catch { manifest = null }
  check('manifest 200 + parses', mf.status === 200 && Boolean(manifest), `${mf.status}`)
  check('manifest identity/display/scope', manifest?.name === 'Chess — Cosmic' && manifest?.short_name === 'Chess' && manifest?.id === '/' && manifest?.display === 'standalone' && manifest?.scope === '.' && manifest?.start_url === '.')
  const iconBy = (sizes, purpose) => manifest?.icons?.find((i) => i.sizes === sizes && (purpose ? i.purpose === purpose : !i.purpose || i.purpose === 'any'))
  check('manifest icons: any 192 + any 512', Boolean(iconBy('192x192')) && Boolean(iconBy('512x512', 'any')))
  check('manifest icons: separate maskable 512', manifest?.icons?.some((i) => i.sizes === '512x512' && i.purpose === 'maskable' && i.src.includes('maskable')))
  for (const icon of manifest?.icons || []) {
    const got = await fetchHead(`/${icon.src}`)
    const size = pngSize(got.buf)
    const [w] = icon.sizes.split('x').map(Number)
    check(`icon ${icon.src} (${icon.sizes} ${icon.purpose || 'any'}) reachable PNG of declared width`, got.status === 200 && size?.w === w, `${got.status} ${JSON.stringify(size)}`)
  }
  for (const p of ['/icons/favicon.ico', '/icons/favicon-32x32.png', '/icons/apple-touch-icon.png']) {
    const got = await fetchHead(p)
    check(`${p} reachable`, got.status === 200, `${got.status}`)
  }
  const sw = await fetchText('/sw.js')
  check('sw.js 200', sw.status === 200)
  check('sw precaches root/en/ru HTML + manifest', sw.text.includes('url:"index.html"') && sw.text.includes('url:"en/index.html"') && sw.text.includes('url:"ru/index.html"') && sw.text.includes('url:"manifest.webmanifest"'))
  check('sw has no stale site.webmanifest', !sw.text.includes('site.webmanifest'))

  console.log('\n[Browser] Install flow + meta sync (emulated, not a device install)')
  if (!CHROME) throw new Error('no chrome')
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required', '--lang=en-US'],
  })
  const dismissEntry = async (pg) => {
    const shown = await waitFor(() => pg.evaluate(() => !document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden')), 6000)
    if (!shown) return false
    await pg.click('#btn-fullscreen-prompt-ok')
    await sleep(350)
    if (await pg.evaluate(() => Boolean(document.fullscreenElement))) await pg.evaluate(() => document.exitFullscreen()).catch(() => {})
    await waitFor(() => pg.evaluate(() => document.getElementById('screen-menu').classList.contains('is-active')), 6000)
    return true
  }
  const buttonsHidden = (pg) => pg.evaluate(() => document.getElementById('btn-install').classList.contains('is-hidden') && document.getElementById('btn-install-settings').classList.contains('is-hidden'))
  // A real headless Chrome may fire its own beforeinstallprompt during load;
  // block unmarked (real) events so the hidden-by-default state is testable.
  // Synthetic events dispatched by this script are marked and pass through.
  const blockRealPrompt = (pg) => pg.evaluateOnNewDocument(() => {
    // Block real prompt events from headless Chrome; synthetic test events
    // are marked __testSynthetic. The visible button must not depend on one.
    window.addEventListener('beforeinstallprompt', (event) => {
      if (!event.__testSynthetic) { event.preventDefault(); event.stopImmediatePropagation() }
    })
  })
  const dispatchPrompt = (pg, outcome) => pg.evaluate((oc) => {
    window.__promptCalls = window.__promptCalls || 0
    const ev = new Event('beforeinstallprompt', { cancelable: true })
    ev.__testSynthetic = true
    ev.prompt = async () => { window.__promptCalls += 1 }
    ev.userChoice = Promise.resolve({ outcome: oc })
    window.dispatchEvent(ev)
  }, outcome)

  try {
    // Desktop Chrome (emulated): visible without any event; click without
    // the event opens browser instructions; synthetic event -> prompt().
    const page = await browser.newPage()
    await blockRealPrompt(page)
    await page.setViewport({ width: 1280, height: 800 })
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' })
    check('desktop-tab: fullscreen prompt is first screen, menu hidden', await page.evaluate(() => !document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden') && !document.getElementById('screen-menu').classList.contains('is-active')))
    await dismissEntry(page)
    check('desktop: install buttons visible before synthetic beforeinstallprompt', !(await buttonsHidden(page)))
    await page.click('#btn-install')
    await sleep(300)
    check('desktop: click without prompt event opens browser install instructions', await page.evaluate(() => {
      const m = document.getElementById('modal-install-help-browser')
      return !m.classList.contains('is-hidden') && ((m.textContent || '').includes('Install app') || (m.textContent || '').includes('УСТАНОВКА ПРИЛОЖЕНИЯ'))
    }))
    await page.evaluate(() => document.querySelector('#modal-install-help-browser [data-close]')?.click())
    await sleep(200)
    await dispatchPrompt(page, 'dismissed')
    await sleep(200)
    check('desktop: buttons stay visible after synthetic beforeinstallprompt', !(await buttonsHidden(page)))
    await page.click('#btn-install')
    await sleep(300)
    check('desktop: menu button called prompt()', await page.evaluate(() => window.__promptCalls === 1))
    check('desktop: buttons stay visible after dismissed choice', !(await buttonsHidden(page)))
    await dispatchPrompt(page, 'accepted')
    await sleep(200)
    await page.click('#btn-open-settings')
    await sleep(250)
    await page.click('#btn-install-settings')
    await sleep(300)
    check('desktop: settings button called prompt() via same module', await page.evaluate(() => window.__promptCalls === 2))
    check('desktop: buttons hidden after accepted choice', await buttonsHidden(page))
    await page.close()

    // Mobile taps (touch viewport): one tap on the menu Install button must
    // start the install flow directly. It must never open Settings — that
    // was the reported phone-only bug (the finger lands near the Settings
    // button above; the 12px gap is smaller than a fingertip).
    const mob = await browser.newPage()
    await blockRealPrompt(mob)
    await mob.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await mob.goto(`${BASE}/`, { waitUntil: 'networkidle2' })
    await dismissEntry(mob)
    await dispatchPrompt(mob, 'dismissed')
    await sleep(200)
    const mobGeo = await mob.evaluate(() => {
      const b = document.getElementById('btn-install').getBoundingClientRect()
      const s = document.getElementById('btn-open-settings').getBoundingClientRect()
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
      return { hitId: hit?.id, gap: Math.round(b.top - s.bottom) }
    })
    check('mobile: tap target in Install button centre is the Install button, not Settings', mobGeo.hitId === 'btn-install', JSON.stringify(mobGeo))
    await mob.tap('#btn-install')
    await sleep(400)
    check('mobile: one tap on menu Install calls prompt()', await mob.evaluate(() => window.__promptCalls === 1))
    check('mobile: menu Install tap did not open Settings', await mob.evaluate(() => document.getElementById('modal-settings').classList.contains('is-hidden') && document.getElementById('screen-menu').classList.contains('is-active')))
    // Settings button: same flow from inside the modal, still one tap.
    await dispatchPrompt(mob, 'dismissed')
    await sleep(200)
    await mob.tap('#btn-open-settings')
    await sleep(300)
    await mob.tap('#btn-install-settings')
    await sleep(400)
    check('mobile: one tap on Settings Install calls prompt() too', await mob.evaluate(() => window.__promptCalls === 2))
    await mob.close()

    // Mobile without an install event: the tap opens the instructions
    // directly, again with no trip through Settings.
    const mobNoPrompt = await browser.newPage()
    await blockRealPrompt(mobNoPrompt)
    await mobNoPrompt.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await mobNoPrompt.goto(`${BASE}/`, { waitUntil: 'networkidle2' })
    await dismissEntry(mobNoPrompt)
    await mobNoPrompt.tap('#btn-install')
    await sleep(400)
    check('mobile (no prompt event): tap opens install instructions directly', await mobNoPrompt.evaluate(() => !document.getElementById('modal-install-help-browser').classList.contains('is-hidden')))
    check('mobile (no prompt event): tap did not open Settings', await mobNoPrompt.evaluate(() => document.getElementById('modal-settings').classList.contains('is-hidden') && document.getElementById('screen-menu').classList.contains('is-active')))
    await mobNoPrompt.close()

    // Isolated fresh-context check: visible before any event, visible after.
    const iso = await browser.newPage()
    await blockRealPrompt(iso)
    await iso.setViewport({ width: 1280, height: 800 })
    await iso.goto(`${BASE}/`, { waitUntil: 'networkidle2' })
    await dismissEntry(iso)
    check('desktop-isolated: buttons visible before synthetic event (fresh page)', !(await buttonsHidden(iso)))
    await dispatchPrompt(iso, 'dismissed')
    await sleep(200)
    check('desktop-isolated: buttons visible after synthetic beforeinstallprompt', !(await buttonsHidden(iso)))
    await iso.close()

    // iOS Safari (UA emulation): buttons visible, click opens instructions.
    const ios = await browser.newPage()
    // Emulated Chrome would fire a real beforeinstallprompt; real iOS Safari
    // never does. Block it so the iOS instruction path is exercised.
    await blockRealPrompt(ios)
    await ios.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')
    await ios.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
    await ios.goto(`${BASE}/`, { waitUntil: 'networkidle2' })
    await dismissEntry(ios)
    check('ios-ua: install buttons visible (no beforeinstallprompt needed)', !(await buttonsHidden(ios)))
    await ios.click('#btn-install')
    await sleep(300)
    check('ios-ua: click opens Add to Home Screen instructions', await ios.evaluate(() => {
      const m = document.getElementById('modal-install-help')
      const txt = m.textContent || ''
      return !m.classList.contains('is-hidden') && (txt.includes('Home Screen') || txt.includes('На экран Домой')) && txt.includes('Safari')
    }))
    await ios.close()

    // Early prompt capture: Chrome can fire beforeinstallprompt before the
    // app module loads. Simulate by holding the JS bundle back, dispatching
    // the event (the inline head listener must stash it), then releasing
    // the bundle. The module must adopt the stash, so the click calls
    // prompt() instead of showing manual browser instructions.
    const early = await browser.newPage()
    await blockRealPrompt(early)
    await early.setViewport({ width: 1280, height: 800 })
    await early.setRequestInterception(true)
    let releaseBundle = null
    const bundleGate = new Promise((r) => { releaseBundle = r })
    early.on('request', (req) => {
      ;(async () => {
        try {
          if (req.url().includes('/assets/index-') && req.resourceType() === 'script') {
            await bundleGate
          }
          await req.continue()
        } catch { /* request already handled */ }
      })()
    })
    const earlyReady = early.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => null)
    const earlyStashed = await waitFor(async () => early.evaluate(() => {
      if (!('__cosmicInstallPrompt' in window)) return false
      if (window.__earlyDispatched) return true
      const ev = new Event('beforeinstallprompt', { cancelable: true })
      ev.__testSynthetic = true
      ev.prompt = async () => { window.__promptCalls = (window.__promptCalls || 0) + 1 }
      ev.userChoice = Promise.resolve({ outcome: 'dismissed' })
      window.__earlyDispatched = true
      window.dispatchEvent(ev)
      return window.__cosmicInstallPrompt === ev
    }).catch(() => false), 8000)
    check('early-capture: inline head listener stashes prompt before module load', Boolean(earlyStashed))
    releaseBundle()
    await earlyReady
    await dismissEntry(early)
    await early.click('#btn-install')
    await sleep(300)
    check('early-capture: module adopted stashed prompt, click called prompt()', await early.evaluate(() => window.__promptCalls === 1))
    check('early-capture: no manual-instructions modal after adopted prompt', await early.evaluate(() => document.getElementById('modal-install-help-browser').classList.contains('is-hidden')))
    await early.setRequestInterception(false).catch(() => {})
    await early.close()

    // Orientation unlock: on fullscreenchange the controller must call
    // screen.orientation.unlock() (undoes Android Chrome's browser-side
    // landscape lock on fullscreen entry/exit; the app itself never locks).
    const fsPage = await browser.newPage()
    await fsPage.goto(`${BASE}/`, { waitUntil: 'networkidle2' })
    const unlockCalls = await fsPage.evaluate(() => {
      let calls = 0
      try {
        Object.defineProperty(window.screen, 'orientation', {
          configurable: true,
          value: { type: 'portrait-primary', unlock() { calls += 1 } },
        })
      } catch {
        return -1
      }
      document.dispatchEvent(new Event('fullscreenchange'))
      return calls
    })
    check('fullscreenchange calls screen.orientation.unlock()', unlockCalls >= 1, `calls=${unlockCalls}`)
    await fsPage.close()

    // Standalone (matchMedia emulation): buttons stay hidden even with prompt.
    const sa = await browser.newPage()
    await sa.evaluateOnNewDocument(() => {
      const orig = window.matchMedia.bind(window)
      window.matchMedia = (q) => (q.includes('display-mode: standalone') || q.includes('display-mode: minimal-ui')
        ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
        : orig(q))
    })
    await sa.goto(`${BASE}/`, { waitUntil: 'networkidle2' })
    const saMenu = await waitFor(() => sa.evaluate(() => document.getElementById('screen-menu').classList.contains('is-active')), 6000)
    check('standalone-emu: no fullscreen prompt, menu opens directly', saMenu && await sa.evaluate(() => document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden')))
    await dispatchPrompt(sa, 'accepted')
    await sleep(200)
    check('standalone-emu: install buttons stay hidden', await buttonsHidden(sa))
    await sa.click('#btn-open-settings')
    await sleep(250)
    await sa.evaluate(() => document.querySelector('#modal-settings [data-close]')?.click())
    await sleep(250)
    check('standalone-emu: no fullscreen prompt after menu/settings navigation', await sa.evaluate(() => document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden') && document.getElementById('screen-menu').classList.contains('is-active')))
    await sa.close()

    // iOS standalone (navigator.standalone emulation): home-screen launch
    // skips the fullscreen prompt and opens the menu directly.
    const iosSa = await browser.newPage()
    await iosSa.evaluateOnNewDocument(() => {
      try { Object.defineProperty(window.navigator, 'standalone', { value: true, configurable: true }) } catch { /* navigator not extensible here */ }
    })
    await iosSa.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
    await iosSa.goto(`${BASE}/`, { waitUntil: 'networkidle2' })
    const iosSaMenu = await waitFor(() => iosSa.evaluate(() => document.getElementById('screen-menu').classList.contains('is-active')), 6000)
    check('ios-standalone-emu: no fullscreen prompt, menu opens directly', iosSaMenu && await iosSa.evaluate(() => document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden')))
    check('ios-standalone-emu: install buttons stay hidden', await buttonsHidden(iosSa))
    await iosSa.close()

    // Universe button in a normal tab: visible, plain same-tab link with
    // its default navigation (no window.open, no preventDefault).
    const uniTab = await browser.newPage()
    await blockRealPrompt(uniTab)
    await uniTab.setViewport({ width: 1280, height: 800 })
    await uniTab.goto(`${BASE}/`, { waitUntil: 'networkidle2' })
    await dismissEntry(uniTab)
    const uniTabState = await uniTab.evaluate(() => {
      window.__openCalls = []
      const origOpen = window.open.bind(window)
      window.open = (...a) => { window.__openCalls.push(a); return origOpen(...a) }
      const btn = document.querySelector('.universe-btn')
      const b = btn.getBoundingClientRect()
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
      btn.dispatchEvent(ev)
      // Expected language follows the shared priority on this segment-less
      // root: stored choice, else supported browser language, else 'en'.
      const stored = localStorage.getItem('cosmic-universe-lang')
      const browserLang = (navigator.languages?.length ? navigator.languages : [navigator.language])
        .map((v) => String(v ?? '').toLowerCase().split('-')[0])
        .find((v) => v === 'en' || v === 'ru')
      const expected = stored === 'en' || stored === 'ru' ? stored : (browserLang ?? 'en')
      return {
        href: btn.getAttribute('href'),
        landingLang: localStorage.getItem('cosmic-universe-lang'),
        expected,
        htmlLang: document.documentElement.lang,
        visible: !btn.classList.contains('is-hidden') && getComputedStyle(btn).display !== 'none' && b.width > 0 && b.height > 0,
        defaultPrevented: ev.defaultPrevented,
        openCalls: window.__openCalls.length,
      }
    })
    check('universe-desktop-tab: button visible with catalog href in current language', uniTabState.href === `https://webpolka.github.io/cosmic-games/${uniTabState.expected}/` && uniTabState.visible === true && uniTabState.landingLang === uniTabState.expected && uniTabState.htmlLang === uniTabState.expected, JSON.stringify(uniTabState))
    check('universe-desktop-tab: plain same-tab default (no preventDefault, no window.open)', uniTabState.defaultPrevented === false && uniTabState.openCalls === 0, JSON.stringify(uniTabState))
    await uniTab.close()

    // Universe button in a normal mobile tab: same plain link, visible.
    const uniTabMob = await browser.newPage()
    await blockRealPrompt(uniTabMob)
    await uniTabMob.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
    await uniTabMob.goto(`${BASE}/`, { waitUntil: 'networkidle2' })
    await dismissEntry(uniTabMob)
    const uniMobState = await uniTabMob.evaluate(() => {
      const btn = document.querySelector('.universe-btn')
      const b = btn.getBoundingClientRect()
      const stored = localStorage.getItem('cosmic-universe-lang')
      const browserLang = (navigator.languages?.length ? navigator.languages : [navigator.language])
        .map((v) => String(v ?? '').toLowerCase().split('-')[0])
        .find((v) => v === 'en' || v === 'ru')
      const expected = stored === 'en' || stored === 'ru' ? stored : (browserLang ?? 'en')
      return {
        href: btn.getAttribute('href'),
        landingLang: localStorage.getItem('cosmic-universe-lang'),
        expected,
        htmlLang: document.documentElement.lang,
        visible: !btn.classList.contains('is-hidden') && getComputedStyle(btn).display !== 'none' && b.width > 0 && b.height > 0,
      }
    })
    check('universe-mobile-tab: button visible with catalog href in current language', uniMobState.href === `https://webpolka.github.io/cosmic-games/${uniMobState.expected}/` && uniMobState.visible === true && uniMobState.landingLang === uniMobState.expected && uniMobState.htmlLang === uniMobState.expected, JSON.stringify(uniMobState))
    await uniTabMob.close()

    // Universe button in emulated standalone (Chromium display-mode):
    // the button is hidden completely - display: none, no box, so no
    // empty space is reserved where it was.
    const uniSa = await browser.newPage()
    await uniSa.evaluateOnNewDocument(() => {
      const orig = window.matchMedia.bind(window)
      window.matchMedia = (q) => (q.includes('display-mode: standalone') || q.includes('display-mode: minimal-ui')
        ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
        : orig(q))
    })
    await uniSa.goto(`${BASE}/`, { waitUntil: 'networkidle2' })
    const uniSaMenu = await waitFor(() => uniSa.evaluate(() => document.getElementById('screen-menu').classList.contains('is-active')), 6000)
    const uniSaState = await uniSa.evaluate(() => {
      const btn = document.querySelector('.universe-btn')
      const b = btn.getBoundingClientRect()
      return {
        hiddenClass: btn.classList.contains('is-hidden'),
        display: getComputedStyle(btn).display,
        boxWidth: Math.round(b.width),
        boxHeight: Math.round(b.height),
      }
    })
    check('universe-standalone-emu: button fully hidden (display none, no box, no empty space)', uniSaMenu && uniSaState.hiddenClass === true && uniSaState.display === 'none' && uniSaState.boxWidth === 0 && uniSaState.boxHeight === 0, JSON.stringify(uniSaState))
    await uniSa.close()

    // Universe button in emulated iOS standalone (navigator.standalone):
    // hidden the same way, without the display-mode media queries.
    const uniIosSa = await browser.newPage()
    await uniIosSa.evaluateOnNewDocument(() => {
      try { Object.defineProperty(window.navigator, 'standalone', { value: true, configurable: true }) } catch { /* navigator not extensible here */ }
    })
    await uniIosSa.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
    await uniIosSa.goto(`${BASE}/`, { waitUntil: 'networkidle2' })
    const uniIosSaMenu = await waitFor(() => uniIosSa.evaluate(() => document.getElementById('screen-menu').classList.contains('is-active')), 6000)
    const uniIosState = await uniIosSa.evaluate(() => {
      const btn = document.querySelector('.universe-btn')
      const b = btn.getBoundingClientRect()
      return {
        hiddenClass: btn.classList.contains('is-hidden'),
        display: getComputedStyle(btn).display,
        boxWidth: Math.round(b.width),
        boxHeight: Math.round(b.height),
      }
    })
    check('universe-ios-standalone-emu: button fully hidden (display none, no box, no empty space)', uniIosSaMenu && uniIosState.hiddenClass === true && uniIosState.display === 'none' && uniIosState.boxWidth === 0 && uniIosState.boxHeight === 0, JSON.stringify(uniIosState))
    await uniIosSa.close()

    // UI RU switch syncs title + meta description.
    const meta = await browser.newPage()
    await meta.goto(`${BASE}/en/`, { waitUntil: 'networkidle2' })
    await meta.evaluate(() => { try { localStorage.clear() } catch {} })
    await meta.reload({ waitUntil: 'networkidle2' })
    await dismissEntry(meta)
    await meta.click('#screen-menu [data-lang="ru"]')
    await sleep(250)
    check('RU switch updates document.title', (await meta.title()) === ruDict['seo.title'], await meta.title())
    check('RU switch updates meta description', (await meta.$eval('meta[name="description"]', (el) => el.getAttribute('content'))) === ruDict['seo.description'])
    check('RU switch updates html lang', (await meta.$eval('html', (el) => el.lang)) === 'ru')
    const afterRuSwitch = await meta.evaluate(() => ({
      href: document.querySelector('.universe-btn')?.getAttribute('href'),
      landingLang: localStorage.getItem('cosmic-universe-lang'),
    }))
    check('RU switch rebuilds universe href with /ru/ segment + shared key ru', afterRuSwitch.href === 'https://webpolka.github.io/cosmic-games/ru/' && afterRuSwitch.landingLang === 'ru', JSON.stringify(afterRuSwitch))
    check('RU switch URL ends /ru/', (await meta.evaluate(() => location.pathname)).endsWith('/ru/'), await meta.evaluate(() => location.pathname))
    check('RU switch updates canonical to /ru/', (await meta.$eval('link[rel="canonical"]', (el) => el.getAttribute('href') || '')).endsWith('/ru/'), await meta.$eval('link[rel="canonical"]', (el) => el.getAttribute('href')))
    check('RU switch updates og:url to /ru/', (await meta.$eval('meta[property="og:url"]', (el) => el.getAttribute('content') || '')).endsWith('/ru/'), await meta.$eval('meta[property="og:url"]', (el) => el.getAttribute('content')))
    await meta.evaluate(() => window.history.back())
    check('Back restores English html lang', await waitFor(async () => (await meta.$eval('html', (el) => el.lang)) === 'en', 4000))
    check('Back updates canonical to /', !(await meta.$eval('link[rel="canonical"]', (el) => el.getAttribute('href') || '')).endsWith('/ru/'))
    check('Back rebuilds universe href with /en/ segment + shared key en', await waitFor(async () => {
      const s = await meta.evaluate(() => ({ href: document.querySelector('.universe-btn')?.getAttribute('href'), landingLang: localStorage.getItem('cosmic-universe-lang') }))
      return s.href === 'https://webpolka.github.io/cosmic-games/en/' && s.landingLang === 'en'
    }, 4000))
    await meta.evaluate(() => window.history.forward())
    check('Forward restores Russian html lang', await waitFor(async () => (await meta.$eval('html', (el) => el.lang)) === 'ru', 4000))
    check('Forward URL ends /ru/', (await meta.evaluate(() => location.pathname)).endsWith('/ru/'), await meta.evaluate(() => location.pathname))
    await meta.close()

    // Offline locale shells: /ru/ stays Russian, /en/ stays English.
    const offP = await browser.newPage()
    await offP.goto(`${BASE}/ru/`, { waitUntil: 'networkidle2' })
    await offP.evaluate(async () => { await navigator.serviceWorker.ready })
    await offP.setOfflineMode(true)
    await offP.reload({ waitUntil: 'domcontentloaded' }).catch(() => {})
    await sleep(800)
    check('offline /ru/ stays Russian', (await offP.$eval('html', (el) => el.lang)) === 'ru' && (await offP.$eval('#btn-new-game [data-i18n="menu.newGame"]', (el) => el.textContent.trim())) === 'НОВАЯ ИГРА')
    await offP.goto(`${BASE}/en/`, { waitUntil: 'domcontentloaded' }).catch(() => {})
    await sleep(800)
    check('offline /en/ stays English', (await offP.$eval('html', (el) => el.lang)) === 'en' && (await offP.$eval('#btn-new-game [data-i18n="menu.newGame"]', (el) => el.textContent.trim())) === 'NEW GAME')
    await offP.setOfflineMode(false)
    await offP.close()
  } finally {
    await browser.close()
  }
} catch (error) {
  failures.push(`fatal: ${error.message}`)
  console.error(error)
} finally {
  server.close()
}

console.log(`\n${passed} passed, ${failures.length} failed`)
if (failures.length) failures.forEach((f) => console.error(` - ${f}`))
process.exit(failures.length ? 1 : 0)
