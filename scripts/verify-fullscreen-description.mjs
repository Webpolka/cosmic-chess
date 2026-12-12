import { spawn } from 'node:child_process'
import puppeteer from 'puppeteer-core'

const PORT = 4189
const BASE = `http://localhost:${PORT}/`
const SHOTS = '/tmp/cosmic-description-shots'
const { mkdirSync } = await import('node:fs')
mkdirSync(SHOTS, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' })
await sleep(1800)
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const fails = []
function check(name, cond, detail = '') {
  console.log(`${cond ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!cond) fails.push(name)
}
async function probe(url, viewport, shot) {
  const p = await browser.newPage()
  await p.setViewport(viewport)
  const errs = []
  p.on('pageerror', (e) => errs.push(e.message))
  await p.goto(url, { waitUntil: 'networkidle2' })
  await sleep(400)
  // Entry gate: the prompt is the first screen — visible at boot, before the
  // main menu. No navigation is needed to reach it.
  const info = await p.evaluate(() => {
    const m = document.getElementById('modal-fullscreen-prompt')
    const card = m.querySelector('.fullscreen-prompt-card').getBoundingClientRect()
    const d = m.querySelector('.fullscreen-prompt-description')
    const ok = document.getElementById('btn-fullscreen-prompt-ok')
    return {
      visible: !m.classList.contains('is-hidden'),
      menuActive: document.getElementById('screen-menu').classList.contains('is-active'),
      title: document.getElementById('fullscreen-prompt-title').textContent.trim(),
      description: d.textContent.trim().replace(/\s+/g, ' '),
      button: ok.textContent.trim(),
      withinViewport: card.top >= 0 && card.bottom <= innerHeight && card.left >= 0 && card.right <= innerWidth,
      noHOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
      height: Math.round(card.height),
      descLines: Math.round(d.getBoundingClientRect().height / parseFloat(getComputedStyle(d).lineHeight)),
    }
  })
  check(`${shot}: modal visible at boot (first screen)`, info.visible)
  check(`${shot}: main menu hidden behind the prompt`, !info.menuActive)
  check(`${shot}: fits viewport, no h-overflow`, info.withinViewport && info.noHOverflow,
    `${info.height}px tall, ${info.descLines} lines`)
  await p.screenshot({ path: `${SHOTS}/${shot}.png` })
  if (errs.length) check(`${shot}: no page errors`, false, errs.join(' | '))
  await p.close()
  return info
}
let en, ru, mEn, mRu
en = await probe(BASE, { width: 1440, height: 900 }, 'desktop-en')
ru = await probe(`${BASE}?lang=ru`, { width: 1440, height: 900 }, 'desktop-ru')
mEn = await probe(`${BASE}?lang=en`, { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'mobile-en')
mRu = await probe(`${BASE}?lang=ru`, { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'mobile-ru')
check('EN title', en.title === 'FULLSCREEN MODE', en.title)
check('EN description', en.description === 'For the best gaming experience, we recommend playing in fullscreen mode. It helps you focus on the game and enjoy the experience without distractions.', en.description)
check('EN button', en.button === 'Start Fullscreen')
check('RU title', ru.title === 'ПОЛНОЭКРАННЫЙ РЕЖИМ', ru.title)
check('RU description', ru.description === 'Для наилучшего игрового опыта рекомендуем играть в полноэкранном режиме. Так ничто не будет отвлекать от игры, и вы сможете полностью погрузиться в игровой процесс.', ru.description)
check('RU button', ru.button === 'Начать Fullscreen')
check('mobile EN description matches desktop', mEn.description === en.description, JSON.stringify(mEn.description))
check('mobile RU description matches desktop', mRu.description === ru.description)
await browser.close()
server.kill('SIGTERM')
console.log(fails.length ? `\nFAILURES: ${fails.join(', ')}` : `\nALL OK — screenshots in ${SHOTS}`)
process.exit(fails.length ? 1 : 0)
