import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
const { b, calls } = fixture()
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Shanghai' })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (e) => {
  if (/GL_INVALID|shader error|Maximum update depth/.test(e.text())) errors.push(e.text().slice(0, 200))
})
page.setDefaultTimeout(30000)
const key = (k) => page.keyboard.press(k)
const shot = async (n) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + '/' + n + '.png', animations: 'disabled' })
}
const clock = (hm) => page.clock.setFixedTime(new Date('2026-12-24T' + hm + ':00+08:00'))
const check = (mode, phase) =>
  page.locator('.skyClock[data-mode="' + mode + '"][data-phase="' + phase + '"]').waitFor()
async function skyLevel() {
  // Measure the rendered sky in the clear strip above the deck, independently of the clock label.
  await page.evaluate(async () => {
    for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame)
  })
  const strip = await page.screenshot({ clip: { x: 490, y: 136, width: 130, height: 64 } })
  return page.evaluate(async (image) => {
    const pix = await createImageBitmap(
      new Blob([Uint8Array.from(atob(image), (c) => c.charCodeAt(0))], { type: 'image/png' }),
    )
    const ctx = new OffscreenCanvas(pix.width, pix.height).getContext('2d')
    ctx.drawImage(pix, 0, 0)
    const rgb = ctx.getImageData(0, 0, pix.width, pix.height).data
    return Math.round((rgb.reduce((s, n, i) => s + (i % 4 === 3 ? 0 : n), 0) * 4) / (3 * rgb.length))
  }, strip.toString('base64'))
}
try {
  await page.addInitScript(() => {
    if (!localStorage.getItem('oc.deck:preferences'))
      localStorage.setItem('oc.deck:preferences', JSON.stringify({ quality: 0.75 }))
  })
  await clock('12:00')
  await page.goto(app.url)
  await page.waitForSelector('nav')
  await check('local', 'day')
  await page.waitForTimeout(1400)
  assert.equal(await page.locator('main.flat').count(), 0)
  const day = await skyLevel()
  await shot('noon')
  await clock('23:00')
  await check('local', 'night')
  const night = await skyLevel()
  assert.ok(day > night + 25, 'Rendering did not brighten at noon: ' + day + ' vs ' + night)
  await clock('06:30')
  await check('local', 'dawn')
  await clock('18:30')
  await check('local', 'dusk')
  await shot('evening')
  await page.click('[title="系统设置"]')
  const select = page.locator('select[aria-label="星港天色"]')
  await select.selectOption('cycle')
  await check('cycle', 'night')
  await clock('18:31')
  await check('cycle', 'day')
  await shot('sky-cycle')
  await select.selectOption('night')
  await key('Escape')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await check('night', 'night')
  await clock('12:00')
  await key('Shift+z')
  await check('local', 'day')
  await key('z')
  await check('dawn', 'dawn')
  await page.click('.skyClock')
  await check('day', 'day')
  await page.focus('.command input')
  await page.keyboard.type('ftz')
  assert.equal(await page.inputValue('.command input'), 'ftz')
  assert.equal(await page.locator('dialog').count(), 0)
  await key('Escape')
  await key('Shift+z')
  await check('local', 'day')
  for (const width of [1440, 1366, 1280, 1201, 1152, 1024, 1001, 900, 820, 761, 720, 360, 390]) {
    await page.setViewportSize({ width, height: 760 })
    if (width > 760) assert.equal(await page.locator('header nav kbd:visible').count(), 5)
    const covered = await page.evaluate(() =>
      [...document.querySelectorAll('header button')]
        .filter((el) => {
          const r = el.getBoundingClientRect()
          return (
            r.width &&
            r.height &&
            !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
          )
        })
        .map((el) => el.title || el.textContent),
    )
    assert.deepEqual(covered, [], 'overlap at ' + width + 'px ' + covered.join(','))
  }
  await page.click('[title="系统设置"]')
  await select.waitFor()
  await shot('sky-mobile')
  assert.ok(await page.locator('dialog[open]').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  assert.ok(!calls.some(([m]) => m === 'sessions.create' || m === 'chat.send'))
  assert.deepEqual(errors, [])
  console.log(
    'Auto daylight, wall-clock jumps, preview, fixed preferences, shortcuts and header widths passed',
    { day, night },
  )
} finally {
  await shot('sky-end')
  await browser.close()
  app.close()
}
