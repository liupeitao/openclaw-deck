import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
// Time from selecting a row to the last reply in the scroll viewport. No real sessions or WebGL.
const { b, sessions } = fixture()
const request = b.client.request
const run = Date.now()
sessions[0].status = 'done'
sessions[0].activeRunIds = []
let requests = 0
const delay = Number(process.env.DECK_DELAY_MS || 25)
const messages = Array.from({ length: 100 }, (_, i) => ({
  role: i % 2 ? 'assistant' : 'user',
  timestamp: run - (100 - i) * 1000,
  content:
    i % 2
      ? '### 结果 ' +
        i +
        '\n\n' +
        '完成 **分析任务**，详细信息见 [工作记录](report.md) 和 `src/fixture.ts`。\n\n- 第一步\n- 第二步\n\n'.repeat(
          12,
        ) +
        '本轮结束 ' +
        i
      : '查询数据 ' + i,
}))
b.client.request = async (m, p) => {
  if (m !== 'chat.history') return request(m, p)
  requests++
  await new Promise((r) => setTimeout(r, delay))
  return { messages }
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME })
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (t, ...a) {
      return t.startsWith('webgl') ? null : orig.call(this, t, ...a)
    }
  })
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('j')
    await page.waitForSelector('[data-record]')
    const ms = await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const start = performance.now()
          const frame = () => {
            const log = document.querySelector('dialog.chat .log')
            const tail = log?.querySelector('.msg.assistant:last-of-type')
            const bounds = log?.getBoundingClientRect()
            const bottom = tail?.getBoundingClientRect().bottom
            if (
              tail?.textContent.includes('本轮结束 99') &&
              bottom > bounds.top &&
              bottom <= bounds.bottom + 1
            )
              resolve(Math.round(performance.now() - start))
            else if (performance.now() - start > 6000) reject(Error('message not visible'))
            else requestAnimationFrame(frame)
          }
          document.querySelector('[data-record]').click()
          requestAnimationFrame(frame)
        }),
    )
    console.log({ open: i + 1, delay, ms, requests })
    await page.waitForTimeout(300)
    await page.keyboard.press('Escape')
    await page.waitForSelector('dialog.vault[open]')
    await page.keyboard.press('Escape')
    await page.waitForSelector('dialog.vault', { state: 'detached' })
  }
} finally {
  await browser.close()
  app.close()
}
