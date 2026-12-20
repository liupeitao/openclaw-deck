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
const page = await browser.newPage({ viewport: { width: 720, height: 540 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(28000)
try {
  await page.addInitScript(() =>
    localStorage.setItem('oc.deck:preferences', JSON.stringify({ quality: 0.75 })),
  )
  await page.goto(app.url)
  await page.waitForSelector('nav')
  await page.waitForTimeout(1700)
  await page.keyboard.press('m')
  await page.waitForSelector('.atlas input:focus')
  await page.keyboard.type('Orbit')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.near')
  await page.waitForFunction(() => document.querySelector('.telemetry')?.textContent.includes('Shift'))
  assert.match(await page.textContent('.near'), /orbit/i)
  await page.keyboard.press('f')
  await page.waitForSelector('.chat textarea:focus')
  assert.equal(await page.inputValue('.chat textarea'), '')
  assert.match(await page.textContent('.chat h2'), /Orbit/)
  await page.keyboard.press('Escape')
  await page.waitForSelector('.chat', { state: 'detached' })
  assert.ok(!calls.some(([m]) => m === 'chat.send' || m === 'sessions.create'))
  await page.keyboard.press('r')
  await page.waitForSelector('.telemetry', { state: 'detached' })
  await page.keyboard.press('v')
  await page.waitForSelector('.race')
  await page.keyboard.down('q')
  await page.waitForFunction(() => {
    const label = document.querySelector('.telemetry')?.textContent || ''
    return Number(label.match(/ALT (\d+)/)?.[1]) <= 31
  })
  await page.keyboard.up('q')
  await page.keyboard.down('w')
  await page.waitForFunction(() => document.querySelector('.race b')?.textContent.startsWith('1 /'))
  await page.keyboard.up('w')
  await page.keyboard.press('v')
  await page.waitForFunction(() => document.querySelector('.race b')?.textContent.includes('0.00 s'))
  assert.deepEqual(errors, [])
  console.log('Agent arrival, F interaction, no auto-send and race gate crossing passed')
} finally {
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/flight-test.png' })
  await browser.close()
  app.close()
}
