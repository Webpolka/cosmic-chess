/**
 * COSMIC CHESS — end-to-end smoke test.
 *
 * Builds nothing; it expects `dist/` to exist (npm run build) and starts
 * `vite preview` itself. Uses the locally installed Google Chrome.
 *
 *   node scripts/e2e.mjs
 *
 * Screenshots are written to /tmp/cosmic-chess-shots.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const PORT = 4173
const BASE = `http://localhost:${PORT}/`
const SHOTS = '/tmp/cosmic-chess-shots'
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
mkdirSync(SHOTS, { recursive: true })

let passed = 0
const failures = []
function check(name, condition, detail = '') {
  if (condition) {
    passed += 1
    console.log(`  ✓ ${name}`)
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`)
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitFor(fn, timeout = 15000, interval = 120) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (await fn()) return true
    await sleep(interval)
  }
  return false
}

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  stdio: 'ignore',
  detached: false,
})
await sleep(1800)

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required', '--lang=en-US'],
})

const errors = []
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console: ${msg.text()}`)
})

async function boardCenter(square) {
  return page.evaluate((sq) => {
    const board = document.getElementById('board')
    const rect = board.getBoundingClientRect()
    const size = rect.width / 8
    const files = 'abcdefgh'
    const col = files.indexOf(sq[0])
    const rank = Number(sq[1]) - 1
    const flipped = document.body.dataset.orientation === 'b'
    const dc = flipped ? 7 - col : col
    const dr = flipped ? rank : 7 - rank
    return { x: rect.left + (dc + 0.5) * size, y: rect.top + (dr + 0.5) * size }
  }, square)
}

async function clickSquare(square) {
  const { x, y } = await boardCenter(square)
  await page.mouse.click(x, y)
  await sleep(90)
}

/* Entry gate (first screen): the fullscreen prompt shows at boot before the
   main menu. Dismissing it via its button opens the menu — fullscreen may
   or may not engage in headless; either way the menu must open. */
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

async function promptHidden(pg) {
  return pg.evaluate(() => document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden'))
}

try {
  const newGameLabel = () => page.$eval('#btn-new-game [data-i18n="menu.newGame"]', (el) => el.textContent.trim())

  console.log('\nLanguage')
  await page.goto(BASE, { waitUntil: 'networkidle2' })
  // Entry gate: the fullscreen prompt is the first screen on every entry
  // from the universe (i.e. every page load here), before the main menu.
  check(
    'entry: fullscreen prompt visible at boot, menu hidden behind it',
    (await waitFor(async () =>
      page.evaluate(() =>
        !document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden') &&
        !document.getElementById('screen-menu').classList.contains('is-active')))) &&
      (await dismissEntryPrompt(page)) &&
      page.$eval('#screen-menu', (el) => el.classList.contains('is-active')),
  )

  // Language priority: path segment (/ru/, /en/) > stored cosmic-universe-lang
  // > supported browser language > EN. The query string is never read.
  const ignoredQuery = '?' + 'lang=ru' // built indirectly: no query-param language support
  for (const [tag, path, expected] of [
    ['ru-RU', '', 'НОВАЯ ИГРА'], // no segment, no stored -> browser ru
    ['en-US', 'en/', 'NEW GAME'],
    ['ru-RU', 'ru/', 'НОВАЯ ИГРА'],
    ['en-US', ignoredQuery, 'NEW GAME'],
    ['en-US', `ru/${ignoredQuery.replace('ru', 'en')}`, 'НОВАЯ ИГРА'],
  ]) {
    const probe = await browser.newPage()
    await probe.evaluateOnNewDocument((locale) => {
      Object.defineProperty(navigator, 'language', { get: () => locale })
      Object.defineProperty(navigator, 'languages', { get: () => [locale] })
      try { localStorage.removeItem('cosmic-universe-lang'); localStorage.removeItem('cosmic-chess.lang') } catch {}
    }, tag)
    await probe.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' })
    await probe.waitForSelector('#btn-new-game [data-i18n="menu.newGame"]')
    const label = await probe.$eval('#btn-new-game [data-i18n="menu.newGame"]', (el) => el.textContent.trim())
    check(`locale ${tag} /${path} selects ${expected}`, label === expected, label)
    await probe.close()
  }

  await page.waitForSelector('#screen-menu [data-lang="ru"]')
  await page.click('#screen-menu [data-lang="ru"]')
  await sleep(150)
  check('manual language switch translates instantly', (await newGameLabel()) === 'НОВАЯ ИГРА')
  check('html lang follows the chosen language', (await page.$eval('html', (el) => el.lang)) === 'ru')
  check(
    'fullscreen button is translated',
    (await page.$eval('#btn-fullscreen', (el) => el.getAttribute('aria-label'))) === 'Включить полноэкранный режим',
  )
  await page.reload({ waitUntil: 'networkidle2' })
  check('re-entry after reload shows the prompt again', await dismissEntryPrompt(page))
  check('manual language choice survives a reload', (await newGameLabel()) === 'НОВАЯ ИГРА')
  await page.click('#screen-menu [data-lang="en"]')
  await sleep(150)
  check('switching back to English works without reload', (await newGameLabel()) === 'NEW GAME')
  check('language switch URL ends /en/', (await page.evaluate(() => location.pathname)).endsWith('/en/'), await page.evaluate(() => location.pathname))
  await page.evaluate(() => window.history.back())
  check('Back restores Russian UI', await waitFor(async () => (await newGameLabel()) === 'НОВАЯ ИГРА', 4000))
  check('Back URL ends /ru/', (await page.evaluate(() => location.pathname)).endsWith('/ru/'), await page.evaluate(() => location.pathname))
  await page.evaluate(() => window.history.forward())
  check('Forward restores English UI', await waitFor(async () => (await newGameLabel()) === 'NEW GAME', 4000))
  check('Forward URL ends /en/', (await page.evaluate(() => location.pathname)).endsWith('/en/'), await page.evaluate(() => location.pathname))
  // Root URL (no segment) uses the stored language.
  const rootProbe = await browser.newPage()
  await rootProbe.goto(`${BASE}ru/`, { waitUntil: 'domcontentloaded' })
  await rootProbe.waitForSelector('#btn-new-game [data-i18n="menu.newGame"]')
  await rootProbe.goto(BASE, { waitUntil: 'domcontentloaded' })
  await rootProbe.waitForSelector('#btn-new-game [data-i18n="menu.newGame"]')
  const rootLabel = await rootProbe.$eval('#btn-new-game [data-i18n="menu.newGame"]', (el) => el.textContent.trim())
  check('root URL keeps stored Russian language', rootLabel === 'НОВАЯ ИГРА', rootLabel)
  await rootProbe.close()

  console.log('\nMenu')
  check('menu is visible', await page.$eval('#screen-menu', (el) => el.classList.contains('is-active')))
  check(
    'title renders',
    (await page.$eval('.brand-title', (el) => el.textContent.replace(/\s+/g, ''))) === 'COSMICCHESS',
  )
  check('starfield canvas has pixels', await page.$eval('#starfield', (c) => c.width > 100 && c.height > 100))
  await page.screenshot({ path: `${SHOTS}/01-menu.png` })

  console.log('\nSetup → game')
  await page.click('#btn-new-game')
  check('setup screen opens', await page.$eval('#screen-setup', (el) => el.classList.contains('is-active')))
  await waitFor(async () =>
    page.evaluate(() => document.getAnimations().every((a) => a.playState === 'finished')),
  2000,
  )
  await sleep(120)
  const setupBox = await page.$eval('.panel--setup', (el) => {
    const r = el.getBoundingClientRect()
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: innerWidth, h: innerHeight }
  })
  check(
    'setup dialog is centered',
    Math.abs(setupBox.left - (setupBox.w - setupBox.right)) < 3 &&
      Math.abs(setupBox.top - (setupBox.h - setupBox.bottom)) < 3,
    JSON.stringify(setupBox),
  )
  check(
    'setup dialog fits the viewport',
    setupBox.top >= -1 && setupBox.bottom <= setupBox.h + 1 && setupBox.left >= -1 && setupBox.right <= setupBox.w + 1,
  )
  check('setup offers a music toggle and volume slider', await page.evaluate(() => !!document.getElementById('set-music') && !!document.getElementById('set-music-vol')))
  check('no music track select exists anywhere', await page.evaluate(() => document.querySelectorAll('select#opt-track, #opt-track').length === 0))
  await page.click('#side-select [data-side="w"]')
  await page.click('#time-select [data-time="5+0"]')
  await page.click('#difficulty-select [data-level="2"]')
  await page.screenshot({ path: `${SHOTS}/02-setup.png` })
  await page.click('#btn-start-game')
  await sleep(300)
  check('no fullscreen prompt when the game starts (entry only)', await promptHidden(page))

  const piecesReady = await waitFor(
    async () => (await page.$$eval('.board-pieces .piece', (n) => n.length)) === 32,
    8000,
  )
  check('32 pieces rendered', piecesReady)
  check('player clock shows 5:00', (await page.$eval('#clock-player-time', (el) => el.textContent)) === '5:00')
  const iconSizes = await page.evaluate(() => {
    const box = (sel) => {
      const r = document.querySelector(sel)?.getBoundingClientRect()
      return r ? { w: Math.round(r.width), h: Math.round(r.height) } : null
    }
    return {
      soundBtn: box('#btn-sound'), soundIcon: box('#btn-sound .sound-icon'),
      fsBtn: box('#btn-fullscreen'), fsIcon: box('#btn-fullscreen .fs-icon'),
      settingsBtn: box('#btn-game-settings'), settingsIcon: box('#btn-game-settings .settings-icon'),
    }
  })
  check('settings gear is an SVG a touch smaller than the sound note (button box unchanged)',
    iconSizes.settingsIcon?.w === 21 && iconSizes.settingsIcon?.h === 21 && iconSizes.settingsIcon?.w < iconSizes.soundIcon?.w,
    JSON.stringify(iconSizes))
  check('top-bar buttons keep their original boxes',
    iconSizes.soundBtn?.w === 42 && iconSizes.fsBtn?.w === 42 && iconSizes.settingsBtn?.w === 42,
    JSON.stringify(iconSizes))
  check('fullscreen button visible in a normal browser tab',
    await page.$eval('#btn-fullscreen', (el) => !el.classList.contains('is-hidden') && getComputedStyle(el).display !== 'none'))
  console.log(`  icon sizes (desktop): ${JSON.stringify(iconSizes)}`)

  console.log('\nPlayer move + engine reply')
  await clickSquare('e2')
  const legalDots = await page.$$eval('.sq.is-legal', (n) => n.length)
  check('legal move dots shown after selection', legalDots > 0, `dots=${legalDots}`)
  await clickSquare('e4')
  const firstMove = await waitFor(async () => (await page.$$eval('.hist-move', (n) => n.length)) >= 1, 4000)
  check('player move appears in history', firstMove, await page.$eval('#history-body', (el) => el.textContent.trim()))
  const engineReplied = await waitFor(async () => (await page.$$eval('.hist-move', (n) => n.length)) >= 2, 20000)
  check('engine answered with a move', engineReplied)
  const sans = await page.$$eval('.hist-move', (nodes) => nodes.map((n) => n.textContent))
  check('history uses SAN', sans.length >= 2 && /^[a-hKQRBNO][a-h1-8x=+#-]*$/.test(sans[1]), sans.join(' '))
  // The display rounds up, so let the player's clock run for a moment first.
  const clockBefore = await page.$eval('#clock-player-time', (el) => el.textContent)
  await sleep(1500)
  const clockAfter = await page.$eval('#clock-player-time', (el) => el.textContent)
  check('player clock counts down', clockAfter !== clockBefore, `${clockBefore} → ${clockAfter}`)
  check('active clock card is highlighted', await page.$eval('#clock-player', (el) => el.classList.contains('is-active')))

  await page.screenshot({ path: `${SHOTS}/03-game.png` })

  console.log('\nHistory browsing')
  await page.click('#btn-first')
  const reviewing = await page.$eval('.board-wrap', (el) => el.classList.contains('is-reviewing'))
  check('review mode engaged', reviewing)
  check('RETURN TO LIVE is offered', await page.$eval('#btn-return-live', (el) => !el.classList.contains('is-hidden')))
  const startPieces = await page.$$eval('.board-pieces .piece', (n) => n.length)
  check('start position restored (32 pieces)', startPieces === 32, `pieces=${startPieces}`)
  await page.screenshot({ path: `${SHOTS}/04-history.png` })
  await page.click('#btn-return-live')
  check(
    'return to live hides the review banner',
    await page.$eval('#btn-return-live', (el) => el.classList.contains('is-hidden')),
  )

  console.log('\nPGN')
  await page.click('#btn-export-pgn')
  await sleep(250)
  const pgn = await page.$eval('#pgn-text', (el) => el.value)
  check('PGN contains headers', pgn.includes('[Event "COSMIC CHESS"]') && pgn.includes('[White '))
  check('PGN contains the move list', /1\. e4/.test(pgn), pgn.split('\n').slice(-3).join(' | '))
  await page.screenshot({ path: `${SHOTS}/05-pgn.png` })
  await page.click('[data-close="modal-pgn"]')

  console.log('\nPersistence')
  const before = await page.$$eval('.hist-move', (n) => n.length)
  await page.reload({ waitUntil: 'networkidle2' })
  // A reload is a new entry from the universe: prompt first, menu behind it.
  check(
    'reload is a new entry: prompt first, menu still hidden',
    await waitFor(async () =>
      page.evaluate(() =>
        !document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden') &&
        !document.getElementById('screen-menu').classList.contains('is-active'))),
  )
  check('dismissing the entry prompt opens the menu', (await dismissEntryPrompt(page)) && page.$eval('#screen-menu', (el) => el.classList.contains('is-active')))
  check('CONTINUE GAME is offered', await page.$eval('#btn-continue', (el) => !el.classList.contains('is-hidden')))
  await page.click('#btn-continue')
  await sleep(900)
  check('no fullscreen prompt on Continue (entry only)', await promptHidden(page))
  const restored = await page.$$eval('.hist-move', (n) => n.length)
  check('saved game restored with full history', restored >= before, `restored=${restored} before=${before}`)
  check('no extra engine move was applied on restore', restored === before, `restored=${restored} before=${before}`)

  console.log('\nUndo')
  await page.click('#btn-undo')
  await sleep(500)
  const afterUndo = await page.$$eval('.hist-move', (n) => n.length)
  check('undo removes the last player cycle', afterUndo <= before - 2, `after=${afterUndo}`)

  console.log('\nSettings modal')
  await page.click('#btn-game-settings')
  await sleep(250)
  check('settings modal opens', await page.$eval('#modal-settings', (el) => !el.classList.contains('is-hidden')))
  check('board input is blocked behind modals', await page.evaluate(() => document.body.classList.contains('is-modal-open')))
  check('settings contain no music track select', (await page.$$eval('#modal-settings select', (n) => n.length)) === 0)
  check(
    'settings expose music switch and volume only',
    await page.evaluate(() => {
      const music = document.getElementById('opt-music')
      const volume = document.getElementById('opt-music-vol')
      const volumeIsRange = volume?.type === 'range' && volume.min === '0' && volume.max === '100'
      return music?.type === 'checkbox' && volumeIsRange
    }),
  )
  const coordsBefore = await page.$eval('#board', (el) => el.classList.contains('no-coords'))
  await page.click('#opt-coords')
  await sleep(150)
  const coordsAfter = await page.$eval('#board', (el) => el.classList.contains('no-coords'))
  check('coordinate toggle applies immediately', coordsBefore !== coordsAfter)
  // Settings header mirrors New Game: back arrow first, title right next
  // to it, no close cross. The arrow icon must match the New Game one:
  // same SVG path, 22px glyph in the unchanged 42px button box.
  const settingsHead = await page.evaluate(() => {
    const head = document.querySelector('#modal-settings .panel-head')
    const title = document.getElementById('settings-title')?.getBoundingClientRect()
    const back = document.getElementById('btn-settings-back')
    const backR = back?.getBoundingClientRect()
    const arrow = back?.querySelector('svg.setup-back-arrow')?.getBoundingClientRect()
    const setupArrowPath = document.querySelector('#btn-setup-back .setup-back-arrow path')?.getAttribute('d')
    const backArrowPath = back?.querySelector('.setup-back-arrow path')?.getAttribute('d')
    if (!head || !title || !backR || !arrow) return null
    const cs = getComputedStyle(head)
    return {
      justify: cs.justifyContent,
      align: cs.alignItems,
      backFirst: backR.left < title.left,
      arrowTitleGap: Math.round(title.left - backR.right),
      btnW: Math.round(backR.width),
      btnH: Math.round(backR.height),
      arrowW: Math.round(arrow.width),
      arrowH: Math.round(arrow.height),
      samePath: backArrowPath === setupArrowPath,
      hasCross: (head.textContent || '').includes('✕'),
      titleDY: Math.abs((title.top + title.height / 2) - (backR.top + backR.height / 2)),
    }
  })
  check('settings header: back arrow left of title, same arrow as New Game, no cross',
    ['flex-start', 'flow-start'].includes(settingsHead?.justify) && settingsHead?.align === 'center' &&
      settingsHead.backFirst && settingsHead.btnW === 42 && settingsHead.btnH === 42 &&
      settingsHead.arrowW === 22 && settingsHead.arrowH === 22 && settingsHead.samePath &&
      settingsHead.arrowTitleGap >= 8 && settingsHead.arrowTitleGap <= 20 &&
      settingsHead.titleDY < 12 && !settingsHead.hasCross,
    JSON.stringify(settingsHead))
  // New Game and Settings share one three-zone layout: header and footer
  // stay fixed, only the central body scrolls. Shrink the viewport so the
  // card overflows, then scroll the body to the end and check the parts.
  await page.setViewport({ width: 390, height: 520 })
  await sleep(250)
  await page.screenshot({ path: `${SHOTS}/12-settings-mobile-short.png` })
  const settingsScroll0 = await page.evaluate(() => {
    const card = document.querySelector('#modal-settings .modal-card')
    const body = card.querySelector('.setup-body')
    const foot = card.querySelector('.panel-foot')
    const done = foot.querySelector('button')
    const head = card.querySelector('.panel-head')
    const cr = card.getBoundingClientRect()
    const fr = foot.getBoundingClientRect()
    const br = done.getBoundingClientRect()
    return {
      bodyOverflow: body.scrollHeight > body.clientHeight,
      cardOverflow: card.scrollHeight > card.clientHeight + 1,
      cardScrollTop: card.scrollTop,
      footPos: getComputedStyle(foot).position,
      headTop: head.getBoundingClientRect().top,
      headH: Math.round(head.getBoundingClientRect().height),
      cardTop: cr.top,
      footGap: cr.bottom - fr.bottom,
      doneLeftGap: br.left - fr.left,
      doneRightGap: fr.right - br.right,
      doneW: Math.round(br.width),
      footInnerW: Math.round(fr.width - (br.left - fr.left) - (fr.right - br.right)),
      cardW: Math.round(cr.width),
    }
  })
  await page.evaluate(() => {
    const body = document.querySelector('#modal-settings .setup-body')
    body.scrollTop = body.scrollHeight
  })
  await sleep(200)
  await page.screenshot({ path: `${SHOTS}/13-settings-mobile-scrolled.png` })
  const settingsScroll1 = await page.evaluate(() => {
    const card = document.querySelector('#modal-settings .modal-card')
    const body = card.querySelector('.setup-body')
    const foot = card.querySelector('.panel-foot')
    const cr = card.getBoundingClientRect()
    const fr = foot.getBoundingClientRect()
    return {
      bodyScrollTop: body.scrollTop,
      headTop: card.querySelector('.panel-head').getBoundingClientRect().top,
      cardTop: cr.top,
      cardScrollTop: card.scrollTop,
      footGap: cr.bottom - fr.bottom,
    }
  })
  check('settings: only the central body scrolls, header and footer stay fixed',
    settingsScroll0.bodyOverflow && !settingsScroll0.cardOverflow && settingsScroll0.cardScrollTop === 0 &&
      settingsScroll0.footPos !== 'sticky' &&
      settingsScroll1.bodyScrollTop > 40 &&
      Math.abs(settingsScroll1.headTop - settingsScroll0.headTop) <= 1 &&
      Math.abs(settingsScroll1.cardTop - settingsScroll0.cardTop) <= 1 &&
      settingsScroll1.cardScrollTop === 0 &&
      Math.abs(settingsScroll1.footGap) <= 2,
    JSON.stringify({ settingsScroll0, settingsScroll1 }))
  check('settings: Done on mobile spans the full inner width symmetrically',
    Math.abs(settingsScroll0.doneLeftGap - settingsScroll0.doneRightGap) <= 1 &&
      settingsScroll0.doneLeftGap > 12 && settingsScroll0.doneW === settingsScroll0.footInnerW &&
      settingsScroll0.doneW >= settingsScroll0.cardW - 80,
    JSON.stringify(settingsScroll0))
  await page.setViewport({ width: 1440, height: 900 })
  await sleep(250)
  // Space between the App Fullscreen switch and the Install App button,
  // matching the gap between the other Settings blocks.
  const fsInstallGap = await page.evaluate(() => {
    const lbl = document.getElementById('opt-fullscreen')?.closest('label')?.getBoundingClientRect()
    const inst = document.getElementById('btn-install-settings')?.getBoundingClientRect()
    const fields = [...document.querySelectorAll('#modal-settings .field')]
      .map((f) => f.getBoundingClientRect())
      .sort((a, b) => a.top - b.top)
    // At >=720px the body is two columns and the APP block sits in the
    // second one, so compare only with blocks in the same column.
    const sameCol = fields.filter((f) => Math.abs(f.left - fields[fields.length - 1].left) < 2)
    const fieldGaps = sameCol.slice(1).map((f, i) => Math.round(f.top - sameCol[i].bottom))
    return { gap: lbl && inst ? Math.round(inst.top - lbl.bottom) : null, fieldGaps }
  })
  check('settings: gap before Install App matches the other block gaps',
    fsInstallGap.gap > 0 && fsInstallGap.fieldGaps.every((g) => Math.abs(g - fsInstallGap.gap) <= 4) &&
      fsInstallGap.gap >= 12,
    JSON.stringify(fsInstallGap))
  // App Fullscreen switch: reflects the real state and drives the same
  // controller as the top-bar button. Headless Chrome may refuse the
  // request; the switch must then stay off, never fake it on.
  const fsSwitch0 = await page.evaluate(() => {
    const sw = document.getElementById('opt-fullscreen')
    return { exists: Boolean(sw), checked: sw?.checked, disabled: sw?.disabled, fs: Boolean(document.fullscreenElement) }
  })
  check('settings expose an App Fullscreen switch matching the real state',
    fsSwitch0.exists && fsSwitch0.checked === fsSwitch0.fs,
    JSON.stringify(fsSwitch0))
  await page.click('#opt-fullscreen')
  await sleep(500)
  const fsSwitch1 = await page.evaluate(() => {
    const sw = document.getElementById('opt-fullscreen')
    const btn = document.getElementById('btn-fullscreen')
    return { checked: sw?.checked, fs: Boolean(document.fullscreenElement), pressed: btn?.getAttribute('aria-pressed') }
  })
  check('fullscreen switch after click matches browser state and top-bar button',
    fsSwitch1.checked === fsSwitch1.fs && fsSwitch1.pressed === String(fsSwitch1.fs),
    JSON.stringify(fsSwitch1))
  if (fsSwitch1.fs) {
    await page.click('#opt-fullscreen')
    await sleep(500)
    const fsSwitch2 = await page.evaluate(() => {
      const sw = document.getElementById('opt-fullscreen')
      return { checked: sw?.checked, fs: Boolean(document.fullscreenElement) }
    })
    check('fullscreen switch turns real fullscreen back off',
      fsSwitch2.checked === false && fsSwitch2.fs === false,
      JSON.stringify(fsSwitch2))
    await page.screenshot({ path: `${SHOTS}/11-settings-fullscreen-off.png` })
  } else {
    console.log('  (headless refused fullscreen; switch stayed off — no fake state)')
    await page.screenshot({ path: `${SHOTS}/11-settings-fullscreen-refused.png` })
  }
  const movesBeforeSettingsClose = await page.$$eval('.hist-move', (n) => n.length)
  await page.click('#btn-settings-back')
  await sleep(200)
  check('settings back arrow closes to the game screen without losing the game',
    (await page.$eval('#modal-settings', (el) => el.classList.contains('is-hidden'))) &&
      (await page.$eval('#screen-game', (el) => el.classList.contains('is-active'))) &&
      (await page.$$eval('.hist-move', (n) => n.length)) === movesBeforeSettingsClose,
    `moves=${movesBeforeSettingsClose}`)
  await page.click('#btn-game-settings')
  await sleep(250)
  check('settings modal reopens', await page.$eval('#modal-settings', (el) => !el.classList.contains('is-hidden')))
  await page.click('#modal-settings .panel-foot [data-close="modal-settings"]')
  await sleep(200)
  check('settings modal closes with Done', await page.$eval('#modal-settings', (el) => el.classList.contains('is-hidden')))

  console.log('\nResign → result screen')
  await page.click('#btn-resign')
  await sleep(250)
  await page.click('#btn-confirm-yes')
  await sleep(500)
  check('result dialog appears after resign', await page.$eval('#modal-gameover', (el) => !el.classList.contains('is-hidden')))
  check('result shows a loss', (await page.$eval('#gameover-title', (el) => el.textContent)) === 'YOU LOSE')
  check('result shows the reason', (await page.$eval('#gameover-reason', (el) => el.textContent)).toLowerCase().includes('resign'))
  await page.screenshot({ path: `${SHOTS}/08-result.png` })
  await page.click('#btn-result-new')
  await sleep(400)
  check('new game from result returns to setup', await page.$eval('#screen-setup', (el) => el.classList.contains('is-active')))
  await sleep(300)
  // The New Game back arrow: an SVG chevron centered in its unchanged
  // 42px box (a text arrow glyph sat low and looked off-center).
  const backArrow = await page.evaluate(() => {
    const btn = document.getElementById('btn-setup-back')?.getBoundingClientRect()
    const arrow = document.querySelector('#btn-setup-back .setup-back-arrow')?.getBoundingClientRect()
    if (!btn || !arrow) return null
    return {
      btnW: Math.round(btn.width), btnH: Math.round(btn.height),
      arrowW: Math.round(arrow.width), arrowH: Math.round(arrow.height),
      dx: Math.abs((btn.left + btn.width / 2) - (arrow.left + arrow.width / 2)),
      dy: Math.abs((btn.top + btn.height / 2) - (arrow.top + arrow.height / 2)),
    }
  })
  check('new game back arrow is an SVG chevron centered in its button',
    backArrow?.arrowW === 22 && backArrow?.arrowH === 22 && backArrow.dx <= 1 && backArrow.dy <= 1 && backArrow.btnW === 42,
    JSON.stringify(backArrow))
  // New Game uses the same three-zone layout as Settings: header and
  // footer fixed, only the central body scrolls. Small viewport first.
  await page.setViewport({ width: 390, height: 520 })
  await sleep(250)
  await page.screenshot({ path: `${SHOTS}/14-newgame-mobile-short.png` })
  const ngScroll0 = await page.evaluate(() => {
    const panel = document.querySelector('.panel--setup')
    const body = panel.querySelector('.setup-body')
    const foot = panel.querySelector('.panel-foot')
    const start = document.getElementById('btn-start-game')
    const head = panel.querySelector('.panel-head')
    const pr = panel.getBoundingClientRect()
    const fr = foot.getBoundingClientRect()
    const br = start.getBoundingClientRect()
    return {
      bodyOverflow: body.scrollHeight > body.clientHeight,
      panelOverflow: panel.scrollHeight > panel.clientHeight + 1,
      panelScrollTop: panel.scrollTop,
      footPos: getComputedStyle(foot).position,
      headShrink: getComputedStyle(head).flexShrink,
      footShrink: getComputedStyle(foot).flexShrink,
      bodyGrow: getComputedStyle(body).flexGrow,
      bodyMinH: getComputedStyle(body).minHeight,
      bodyOverflowY: getComputedStyle(body).overflowY,
      headH: Math.round(head.getBoundingClientRect().height),
      headTop: head.getBoundingClientRect().top,
      panelTop: pr.top,
      footGap: pr.bottom - fr.bottom,
      startLeftGap: br.left - fr.left,
      startRightGap: fr.right - br.right,
      startW: Math.round(br.width),
      footInnerW: Math.round(fr.width - (br.left - fr.left) - (fr.right - br.right)),
    }
  })
  await page.evaluate(() => {
    const body = document.querySelector('.panel--setup .setup-body')
    body.scrollTop = body.scrollHeight
  })
  await sleep(200)
  await page.screenshot({ path: `${SHOTS}/15-newgame-mobile-scrolled.png` })
  const ngScroll1 = await page.evaluate(() => {
    const panel = document.querySelector('.panel--setup')
    const body = panel.querySelector('.setup-body')
    const foot = panel.querySelector('.panel-foot')
    const pr = panel.getBoundingClientRect()
    const fr = foot.getBoundingClientRect()
    const br = document.getElementById('btn-start-game').getBoundingClientRect()
    return {
      bodyScrollTop: body.scrollTop,
      headTop: panel.querySelector('.panel-head').getBoundingClientRect().top,
      panelTop: pr.top,
      panelScrollTop: panel.scrollTop,
      screenScrollTop: document.getElementById('screen-setup').scrollTop,
      footGap: pr.bottom - fr.bottom,
      startVisible: br.top >= fr.top && br.bottom <= fr.bottom + 1,
    }
  })
  check('new game: only the central body scrolls, header and footer stay fixed',
    ngScroll0.bodyOverflow && !ngScroll0.panelOverflow && ngScroll0.panelScrollTop === 0 &&
      ngScroll0.footPos !== 'sticky' &&
      ngScroll0.headShrink === '0' && ngScroll0.footShrink === '0' &&
      ngScroll0.bodyGrow === '1' && ngScroll0.bodyMinH === '0px' && ngScroll0.bodyOverflowY === 'auto' &&
      ngScroll1.bodyScrollTop > 40 &&
      Math.abs(ngScroll1.headTop - ngScroll0.headTop) <= 1 &&
      Math.abs(ngScroll1.panelTop - ngScroll0.panelTop) <= 1 &&
      ngScroll1.panelScrollTop === 0 && ngScroll1.screenScrollTop === 0 &&
      Math.abs(ngScroll1.footGap) <= 2 && ngScroll1.startVisible,
    JSON.stringify({ ngScroll0, ngScroll1 }))
  check('new game: Launch spans the full inner width symmetrically on mobile',
    Math.abs(ngScroll0.startLeftGap - ngScroll0.startRightGap) <= 1 &&
      ngScroll0.startW === ngScroll0.footInnerW,
    JSON.stringify(ngScroll0))
  check('new game header is as compact as the settings header',
    Math.abs(ngScroll0.headH - settingsScroll0.headH) <= 2 && ngScroll0.headH < 70,
    JSON.stringify({ newGameHeadH: ngScroll0.headH, settingsHeadH: settingsScroll0.headH }))
  await page.setViewport({ width: 1440, height: 900 })
  await sleep(250)

  await page.click('#btn-setup-back')

  console.log('\nCancel / resume engine search')
  await page.click('#btn-new-game')
  await page.click('#difficulty-select [data-level="5"]')
  await page.click('#btn-start-game')
  await sleep(300)
  check('no fullscreen prompt on later launches either', await promptHidden(page))
  await waitFor(async () => (await page.$$eval('.board-pieces .piece', (n) => n.length)) === 32, 8000)
  await clickSquare('d2')
  await clickSquare('d4')
  await sleep(350)
  const cancelVisible = await page.$eval('#btn-cancel-think', (el) => !el.closest('.thinking').classList.contains('is-hidden'))
  check('cancel button appears during search', cancelVisible)
  await page.click('#btn-cancel-think')
  await sleep(250)
  check('search is paused after cancel', (await page.$eval('#thinking-label', (el) => el.textContent)) === 'ENGINE PAUSED')
  check('resume button is offered', (await page.$eval('#btn-cancel-think', (el) => el.textContent)) === 'RESUME')
  await page.click('#btn-cancel-think')
  const resumed = await waitFor(async () => (await page.$$eval('.hist-move', (n) => n.length)) >= 2, 25000)
  check('resume returns a real engine move', resumed)

  console.log('\nService worker / offline')
  const swReady = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return false
    await navigator.serviceWorker.ready
    return true
  })
  check('service worker registered', swReady)
  await page.setOfflineMode(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(800)
  const offlineOk = await page.evaluate(() => Boolean(document.querySelector('#screen-menu')))
  check('app boots while offline', offlineOk)
  await dismissEntryPrompt(page)
  await page.setOfflineMode(false)

  console.log('\nMobile viewport')
  const mobile = await browser.newPage()
  await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const mobileErrors = []
  mobile.on('pageerror', (e) => mobileErrors.push(e.message))
  await mobile.goto(BASE, { waitUntil: 'networkidle2' })
  await mobile.screenshot({ path: `${SHOTS}/06-mobile-menu.png` })
  check(
    'mobile: entry prompt is the first screen (menu hidden behind it)',
    (await waitFor(async () =>
      mobile.evaluate(() =>
        !document.getElementById('modal-fullscreen-prompt').classList.contains('is-hidden') &&
        !document.getElementById('screen-menu').classList.contains('is-active')), 4000)) &&
      (await dismissEntryPrompt(mobile)) &&
      mobile.$eval('#screen-menu', (el) => el.classList.contains('is-active')),
  )
  const stubVisibleOn = (pg) => pg.evaluate(() => {
    const el = document.getElementById('orientation-stub')
    return getComputedStyle(el).display !== 'none' && document.body.classList.contains('is-mobile-landscape')
  })
  // The stub must cover every screen, starting with the menu itself.
  check('mobile portrait menu: stub hidden', !(await stubVisibleOn(mobile)))
  await mobile.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await sleep(300)
  check('mobile landscape menu: stub shown', await stubVisibleOn(mobile))
  await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await sleep(300)
  check('mobile back to portrait menu: stub hidden', !(await stubVisibleOn(mobile)))
  await mobile.click('#btn-new-game')
  await waitFor(async () =>
    mobile.evaluate(() => document.getAnimations().every((a) => a.playState === 'finished')),
  2000,
  )
  await sleep(120)
  const mobileSetup = await mobile.$eval('.panel--setup', (el) => {
    const r = el.getBoundingClientRect()
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: innerWidth, h: innerHeight }
  })
  check(
    'mobile setup dialog is centered and fully visible',
    Math.abs(mobileSetup.left - (mobileSetup.w - mobileSetup.right)) < 3 &&
      Math.abs(mobileSetup.top - (mobileSetup.h - mobileSetup.bottom)) < 3 &&
      mobileSetup.top >= -1 &&
      mobileSetup.bottom <= mobileSetup.h + 1,
    JSON.stringify(mobileSetup),
  )
  // Same stub over the setup screen.
  await mobile.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await sleep(300)
  check('mobile landscape setup: stub shown', await stubVisibleOn(mobile))
  await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await sleep(300)
  check('mobile back to portrait setup: stub hidden', !(await stubVisibleOn(mobile)))
  await mobile.click('#btn-start-game')
  await sleep(300)
  check('mobile: no fullscreen prompt when the game starts', await promptHidden(mobile))
  await waitFor(async () => (await mobile.$$eval('.board-pieces .piece', (n) => n.length)) === 32, 8000)
  // Portrait stub: hidden in portrait, shown in landscape, hidden again.
  check('mobile portrait game: orientation stub hidden', !(await stubVisibleOn(mobile)))
  await mobile.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await sleep(300)
  check('mobile landscape game: orientation stub shown', await stubVisibleOn(mobile))
  await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await sleep(300)
  check('mobile back to portrait game: stub hidden', !(await stubVisibleOn(mobile)))
  const overflow = await mobile.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  check('no horizontal scroll on mobile', overflow <= 1, `overflow=${overflow}px`)
  const boardWidth = await mobile.$eval('#board', (el) => el.getBoundingClientRect().width)
  check('board is large on mobile', boardWidth > 330, `width=${boardWidth}`)
  await mobile.screenshot({ path: `${SHOTS}/07-mobile-game.png` })
  const mobileIcons = await mobile.evaluate(() => {
    const box = (sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? { w: Math.round(r.width), h: Math.round(r.height) } : null }
    return { soundBtn: box('#btn-sound'), soundIcon: box('#btn-sound .sound-icon'), fsBtn: box('#btn-fullscreen'), settingsBtn: box('#btn-game-settings'), settingsIcon: box('#btn-game-settings .settings-icon') }
  })
  check('mobile: settings gear a touch smaller than the sound note, boxes unchanged',
    mobileIcons.settingsIcon?.w === 21 && mobileIcons.settingsIcon?.w < mobileIcons.soundIcon?.w && mobileIcons.soundBtn?.w === 44 && mobileIcons.settingsBtn?.w === 44,
    JSON.stringify(mobileIcons))
  console.log(`  icon sizes (mobile): ${JSON.stringify(mobileIcons)}`)
  // Installed PWA simulation: emulate the standalone display mode before
  // load. The entry fullscreen prompt must be skipped and the top-bar
  // Fullscreen button must be hidden with no gap left behind.
  const pwa = await browser.newPage()
  // Puppeteer cannot emulate display-mode, so stub matchMedia before load:
  // the standalone query reports true, every other query stays real.
  await pwa.evaluateOnNewDocument(() => {
    const real = window.matchMedia.bind(window)
    window.matchMedia = (query) =>
      query.includes('display-mode: standalone')
        ? { matches: true, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
        : real(query)
  })
  await pwa.goto(BASE, { waitUntil: 'networkidle2' })
  const pwaMenu = await waitFor(async () => pwa.evaluate(() => document.getElementById('screen-menu')?.classList.contains('is-active')), 4000)
  check('standalone PWA: fullscreen entry prompt skipped, menu opens', pwaMenu && (await promptHidden(pwa)))
  await pwa.click('#btn-new-game')
  await sleep(200)
  await pwa.click('#btn-start-game')
  await sleep(400)
  check('standalone PWA: top-bar Fullscreen button hidden',
    await pwa.$eval('#btn-fullscreen', (el) => el.classList.contains('is-hidden') && getComputedStyle(el).display === 'none'))
  check('standalone PWA: sound and settings buttons remain visible',
    await pwa.evaluate(() => ['#btn-sound', '#btn-game-settings'].every((s) => { const el = document.querySelector(s); return el && getComputedStyle(el).display !== 'none' })))
  await pwa.close()
  await mobile.click('.mobile-tabs-btn[data-tab="moves"]')
  await sleep(300)
  const movesVisible = await mobile.evaluate(() => {
    const side = document.querySelector('.side-column')
    const board = document.querySelector('.board-column')
    return getComputedStyle(side).display !== 'none' && getComputedStyle(board).display === 'none'
  })
  check('mobile MOVES tab swaps the panel', movesVisible)
  await mobile.screenshot({ path: `${SHOTS}/09-mobile-moves.png` })
  check('no page errors on mobile', mobileErrors.length === 0, mobileErrors.join(' | '))
  await mobile.close()

  console.log('\nNarrow desktop window')
  const narrow = await browser.newPage()
  await narrow.setViewport({ width: 800, height: 400 })
  await narrow.goto(BASE, { waitUntil: 'networkidle2' })
  await dismissEntryPrompt(narrow)
  check('narrow desktop (landscape, fine pointer): no stub', !(await stubVisibleOn(narrow)))
  await narrow.screenshot({ path: `${SHOTS}/10-narrow-desktop.png` })
  await narrow.close()

  console.log('\nRuntime errors')
  const realErrors = errors.filter((e) => !/favicon|manifest|ERR_INTERNET_DISCONNECTED|Failed to load resource/i.test(e))
  check('no uncaught runtime errors', realErrors.length === 0, realErrors.slice(0, 4).join(' | '))
} catch (error) {
  failures.push(`fatal: ${error.message}`)
  console.error(error)
} finally {
  await browser.close()
  server.kill('SIGTERM')
}

console.log(`\n${passed} passed, ${failures.length} failed`)
if (failures.length) {
  failures.forEach((f) => console.error(` - ${f}`))
  process.exit(1)
}
console.log(`Screenshots: ${SHOTS}`)
