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
const page = await browser.newPage({ viewport: { width: 1270, height: 756 } })
page.setDefaultTimeout(12500)
const key = (k) => page.keyboard.press(k)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const shot = async (n) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + '/' + n + '.png', animations: 'disabled' })
}
try {
  await page.goto(app.url)
  await page.waitForSelector('nav')
  await key('m')
  await page.waitForSelector('.atlas input:focus')
  await page.keyboard.type('range')
  await key('Enter')
  await page.waitForSelector('.archery canvas')
  await page.waitForTimeout(500)
  await shot('range')
  await key('Space')
  await page.waitForSelector('.archery[data-phase=live]')
  await page.waitForTimeout(700)
  await key('Tab')
  await key('Space')
  await page.waitForFunction(() => parseInt(document.querySelector('.rangeHud b').textContent) > 0)
  await page.waitForTimeout(2350)
  await shot('target')
  await key('Escape')
  await page.waitForSelector('.archery[data-phase=pause]')
  const time = await page.textContent('.rangeHud strong')
  await page.waitForTimeout(330)
  assert.equal(await page.textContent('.rangeHud strong'), time)
  await key('p')
  await page.waitForSelector('.archery[data-phase=live]')
  await key('Tab')
  await key('Space')
  await page.waitForSelector('.archery[data-phase=end]', { timeout: 80000 })
  assert.ok(Number(await page.evaluate(() => localStorage.getItem('oc.deck:mingdi:v1'))) >= 150)
  await page.click('.startRange')
  await page.waitForSelector('.archery[data-phase=live]')
  assert.equal(parseInt(await page.textContent('.rangeHud b')), 0)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForSelector('.archery[data-phase=pause]')
  await key('Escape')
  await page.waitForSelector('.atlas input:focus')
  assert.deepEqual(errors, [])
  assert.equal(calls.filter(([m]) => m === 'chat.send').length, 0)
  console.log('Full round, aimed hit, pause, record, replay, blur and return passed')
} finally {
  await browser.close()
  app.close()
}
