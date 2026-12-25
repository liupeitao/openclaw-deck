import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

const { b, sessions } = fixture()
const root = sessions[0]
sessions.length = 1
const messages = [{ role: 'user', timestamp: Date.now(), content: '检查星港的观测记录' }]
const rpc = b.client.request
b.client.request = async (m, p) =>
  m === 'chat.history' ? { messages, sessionId: root.sessionId } : rpc(m, p)
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const world = process.env.DECK_TEST_WEBGL === '1'
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: world ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : ['--disable-webgl'],
})
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
page.setDefaultTimeout(world ? 15000 : 5000)
if (world) {
  await page.addInitScript(() => {
    window.glDraws = 0
    const proto = WebGL2RenderingContext.prototype
    const draw = proto.drawElements
    proto.drawElements = function (...args) {
      window.glDraws++
      return draw.apply(this, args)
    }
  })
}
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const box = page.locator('.chat textarea')
const typing = page.locator('.log .typing')
const first = '我'
let runId = 'test-run',
  seq = 0
const emit = (payload) =>
  b.handlers.onEvent({
    event: 'chat',
    payload: { sessionKey: root.key, runId, seq: ++seq, state: 'delta', ...payload },
  })
const show = async (text) =>
  page.waitForFunction((t) => document.querySelector('.log .typing')?.textContent === t, text)
try {
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  if (world) {
    await page.waitForSelector('canvas')
    await page.waitForTimeout(1000)
    assert.equal(await page.locator('.flat').count(), 0)
    await page.waitForFunction(() => window.glDraws > 0)
  }
  await page.keyboard.press('3')
  await page.locator('.optic.sessions .timeRow').first().click()
  await box.waitFor()
  await page.locator('.log .user').first().waitFor()
  await box.fill('保留输入焦点')
  await page.evaluate(() => {
    window.paints = []
    const tick = () => {
      const v = document.querySelector('.log .typing')?.textContent
      if (v && v !== window.paints.at(-1)?.[1]) window.paints.push([performance.now(), v, window.glDraws])
      requestAnimationFrame(tick)
    }
    tick()
  })
  emit({ message: { content: first }, deltaText: first })
  await show(first)
  let text = first
  for (const part of ['正在', '核对', '星港', '的记录', '。']) {
    await delay(76)
    emit({ deltaText: part })
    text += part
  }
  await show(text)
  const burst = '这里是分批到达的中文观测数据，每个区域都有对应的项目记录。'.repeat(6)
  const from = text.length
  emit({ deltaText: burst })
  text += burst
  await show(text)
  const frames = await page.evaluate(() => window.paints)
  const steps = frames.filter(([, v]) => v.length > from && v.length < text.length)
  if (steps.length < 3 || process.env.DECK_TRACE_PAINT)
    console.error(
      'paint times and lengths',
      frames.map(([t, v, draws]) => [Math.round(t), v.length, draws]),
    )
  assert.ok(steps.length >= 3, 'burst jumped directly to the end: ' + steps.length)
  assert.ok(frames.every(([, v], i) => text.startsWith(v) && (!i || v.length > frames[i - 1][1].length)))
  // Faster than one paint. The display must keep advancing before the last packet.
  const previous = text.length
  for (let i = 0; i < 32; i++) {
    await delay(9)
    emit({ deltaText: '已核对' })
    text += '已核对'
  }
  assert.ok((await typing.textContent()).length > previous, 'new packets repeatedly postponed the next frame')
  await show(text)
  assert.equal(await box.inputValue(), '保留输入焦点')
  assert.ok(await box.evaluate((e) => document.activeElement === e))
  emit({ replace: true, deltaText: '核对 **完成**，请看 [记录](report.md)。' })
  await typing.locator('strong').waitFor()
  await typing.locator('button.fileLink').waitFor()
  const tail = '最终记录：' + '星港数据已确认。'.repeat(22)
  const reply = '核对 **完成**，请看 [记录](report.md)。' + tail
  messages.push({ role: 'assistant', content: reply, timestamp: Date.now() })
  Object.assign(root, { status: 'done', activeRunIds: [], updatedAt: Date.now() })
  emit({ deltaText: tail })
  emit({ replace: true, deltaText: '', message: { content: '' } })
  emit({ state: 'final', message: { content: reply } })
  await typing.waitFor({ state: 'detached' })
  await page.locator('.log .assistant').filter({ hasText: tail }).waitFor()
  await delay(180)
  const finalFrames = await page.evaluate(() =>
    window.paints.map(([, v]) => v).filter((v) => v.includes('最终记录')),
  )
  assert.ok(
    finalFrames.some((v) => !v.endsWith(tail)),
    'terminal reply jumped past its pending tail',
  )
  assert.equal(await page.locator('.log .assistant').filter({ hasText: tail }).count(), 1)
  assert.equal(await page.locator('.log button.fileLink').count(), 1)
  emit({ deltaText: '过期帧' })
  await delay(100)
  assert.equal(await typing.count(), 0)
  if (world) {
    // When the text has settled, the open portrait should animate again.
    const draws = await page.evaluate(() => window.glDraws)
    await page.waitForFunction((n) => window.glDraws > n, draws)
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  runId = 'next-run'
  emit({ deltaText: burst })
  await show(burst)
  emit({ state: 'aborted' })
  await typing.waitFor({ state: 'detached' })
  assert.ok(
    !(await page
      .locator('.log')
      .innerText()
      .then((s) => s.includes('过期帧'))),
  )
  assert.deepEqual(errors, [])
  console.log(
    'Stream: snapshots, compact deltas, burst, Markdown, final/history handover, late packets, reduced motion and abort passed',
    { intermediateFrames: steps.length, burstChars: burst.length, finalFrames: finalFrames.length },
  )
} catch (e) {
  console.error(errors)
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/stream-error.png' })
  throw e
} finally {
  await browser.close()
  app.close()
}
