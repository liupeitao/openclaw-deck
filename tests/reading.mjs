import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import { samples } from './samples.mjs'
import assert from 'node:assert/strict'
const { b, sessions } = fixture()
sessions[0].status = 'done'
sessions[0].activeRunIds = []
const files = await samples()
const clock = Date.now()
const messages = [
  { role: 'user', timestamp: clock - 10000, content: '帮我整理海洋观测站日报，附上数据和脚本。' },
  {
    role: 'assistant',
    timestamp: clock - 9000,
    content: [{ type: 'toolCall', id: 'obs', name: 'read', arguments: { path: 'report.md' } }],
  },
  {
    role: 'toolResult',
    toolCallId: 'obs',
    timestamp: clock - 8500,
    __openclaw: { seq: 3 },
    content: [
      { type: 'text', text: '{"station": "东港","records":48}' },
      {
        type: 'image',
        fileName: '小图.png',
        mimeType: 'image/png',
        data: files['地图.png'].toString('base64'),
      },
    ],
  },
  {
    role: 'assistant',
    timestamp: clock - 8000,
    content: [
      '## 今日观测 · 东港站',
      '已整理 **48 组** 数据。查看 [日报](report.md) 和 [附件](chart.png)。',
      '| 指标 | 峰值 | 同比 |',
      '| --- | ---: | ---: |',
      '| 浪高 | 1.28 m | +2.1% |',
      '| 风速 | 5.2 m/s | −0.5% |',
      '',
      '```python',
      'def highest(rows):',
      '    return max(rows, key=lambda row: row["level"])',
      '```',
      ...Object.keys(files).map((name) => '[' + name + '](' + name + ')'),
    ].join('\n'),
  },
]
const request = b.client.request
const sent = []
b.client.request = async (method, p) => {
  if (method === 'chat.history') return { messages }
  if (method === 'sessions.files.get') {
    if (p.path === 'reports/report.md')
      return {
        file: {
          name: 'report.md',
          content: [
            '# 观测数据',
            ...Array.from({ length: 80 }, (_, i) => '## 记录 ' + i + '\n\n' + '风力平稳。'.repeat(14)),
          ].join('\n\n'),
        },
      }
    if (!files[p.path]) throw Error('session file not found')
    return { file: { name: p.path, contentEncoding: 'base64', content: files[p.path].toString('base64') } }
  }
  if (method === 'sessions.files.list')
    return { browser: { entries: [{ path: 'reports/report.md', kind: 'file' }] } }
  if (method === 'artifacts.list')
    return { artifacts: [{ id: 'bound-file', title: 'chart.png', mimeType: 'image/png' }] }
  if (method === 'artifacts.download') {
    assert.equal(p.artifactId, 'bound-file')
    return { data: files['地图.png'].toString('base64'), encoding: 'base64' }
  }
  if (method === 'chat.send') {
    sent.push(p)
    return { runId: p.idempotencyKey }
  }
  return request(method, p)
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage({ viewport: { width: 1440, height: 940 } })
page.setDefaultTimeout(5400)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') console.log(m.text().slice(0, 200))
})
const key = (k) => page.keyboard.press(k)
const shot = async (n) => {
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + '/' + n + '.png', animations: 'disabled' })
}
const wait = (sel) => page.waitForSelector(sel)
const esc = async () => {
  await key('Escape')
  await page.locator('.preview').waitFor({ state: 'detached' })
}
const click = (label) => page.getByText(label, { exact: true }).first().click()
try {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (t, ...a) {
      return t.startsWith('webgl') ? null : orig.call(this, t, ...a)
    }
  })
  await page.goto(app.url)
  await wait('.port .agent')
  await key('?')
  await wait('.keyQuery input:focus')
  await key('Alt+8')
  await page.locator('.keyPage').filter({ hasText: '全舆图与游艺' }).waitFor()
  await key('Alt+1')
  await page.locator('.keyPage').filter({ hasText: '恢复跟随本机时间' }).waitFor()
  await page.keyboard.type('Alt+8')
  await page.locator('.keyPage').filter({ hasText: '全舆图与游艺' }).waitFor()
  await key('Escape')
  await page.keyboard.type('Shift+Z')
  await page.locator('.keyPage').filter({ hasText: '恢复跟随本机时间' }).waitFor()
  await key('Escape')
  await page.keyboard.type('ftz')
  assert.equal(await page.inputValue('.keyQuery input'), 'ftz')
  await key('Alt+3')
  await wait('.keyGuide .keyPage h3')
  assert.ok((await page.locator('.keyPage').boundingBox()).width > 600)
  await shot('help')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok((await page.locator('.keyPage').boundingBox()).width > 250)
  await key('Alt+2')
  await shot('helpmobile')
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.keyboard.type('Alt U')
  await wait('.keyPage kbd')
  assert.equal(await page.locator('.keyPage kbd').count(), 1)
  await key('Escape')
  assert.equal(await page.inputValue('.keyQuery input'), '')
  await key('Escape')
  await key('j')
  await page.locator('[data-record]').first().click()
  await wait('.chat textarea:focus')
  await wait('.msg .hljs-keyword')
  await page.keyboard.type('jk')
  assert.equal(await page.inputValue('.chat textarea'), 'jk')
  await page.fill('.chat textarea', '')
  await shot('chat')
  await page.locator('.trace>summary').click()
  await wait('.traceBody > .syntax .hljs-attr')
  await shot('tools')
  await page.locator('.trace .assetCard').click()
  await page.waitForFunction(() => document.querySelector('.fileview img')?.naturalWidth === 1)
  await esc()
  await page.locator('.trace>summary').click()
  await click('日报')
  await wait('.fileview h1')
  const top = () => page.locator('.fileview').evaluate((el) => el.scrollTop)
  await key('j')
  assert.ok((await top()) > 0)
  await key('k')
  assert.equal(await top(), 0)
  const half = await page.locator('.fileview').evaluate((el) => Math.round(el.clientHeight / 2))
  const behind = await page.locator('.chat .log').evaluate((el) => el.scrollTop)
  await key('d')
  assert.equal(await top(), half)
  await key('u')
  assert.equal(await top(), 0)
  assert.equal(await page.locator('.chat .log').evaluate((el) => el.scrollTop), behind)
  await key('PageDown')
  assert.ok((await top()) > 150)
  await key('Home')
  assert.equal(await top(), 0)
  await key(']')
  assert.ok((await top()) > 0)
  await key('End')
  assert.ok((await top()) > 1000)
  await esc()
  await click('附件')
  await page.waitForFunction(() => document.querySelector('.fileview img')?.naturalWidth === 1)
  await esc()
  await click('说明.docx')
  await wait('.officeRead td')
  assert.match(await page.innerText('.officeRead'), /星港观测报告/)
  await esc()
  await click('数据.xlsx')
  await wait('.officeRead td')
  assert.match(await page.innerText('.officeRead'), /海拔高度/)
  await page.selectOption('.officeRead select', '1')
  assert.match(await page.innerText('.officeRead'), /北风/)
  await page.locator('.officeRead select').focus()
  assert.equal(
    await page
      .locator('.officeRead select')
      .evaluate((el) =>
        el.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'd', code: 'KeyD', cancelable: true, bubbles: true }),
        ),
      ),
    true,
  )
  await esc()
  await click('月报.pdf')
  await page.waitForFunction(() => document.querySelector('canvas.pdf')?.width === 440)
  await key('ArrowRight')
  await page.waitForFunction(() => document.querySelector('canvas.pdf')?.width === 340)
  await esc()
  if (files['片段.mp4']) {
    await click('片段.mp4')
    await page.waitForFunction(() => document.querySelector('.fileview video')?.videoWidth === 160)
    await esc()
  }
  await key('Alt+b')
  await wait('.assetShelf input:focus')
  await page.keyboard.type('chart')
  await key('Enter')
  await wait('.fileview img')
  await esc()
  await key('Escape')
  await wait('.chat textarea')
  console.log(
    'Help, keyboard reading, syntax, tools, missing link recovery, media and document readers passed',
  )
  const chooser = page.waitForEvent('filechooser')
  await key('Alt+u')
  await (
    await chooser
  ).setFiles(
    Object.entries(files).map(([name, buffer]) => ({ name, buffer, mimeType: 'application/octet-stream' })),
  )
  await wait('.draftFiles')
  assert.equal(await page.locator('.draftFiles>div').count(), Object.keys(files).length)
  await page.getByLabel('移除 地图.png').click()
  await page.locator('.chat textarea').evaluate((el) => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(180000)], 'large.txt', { type: 'text/plain' }))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await wait('button[aria-label="移除 large.txt"]')
  await page.locator('.speechZone').evaluate((el) => {
    const data = new DataTransfer()
    data.items.add(new File(['hello'], 'draft.md', { type: 'text/markdown' }))
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
  })
  await wait('button[aria-label="移除 draft.md"]')
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('mobile')
  assert.equal(await page.evaluate(() => document.querySelector('.chat').scrollWidth <= innerWidth), true)
  await page.locator('.chat button[title="发送"]').click()
  await page.waitForSelector('.draftFiles', { state: 'detached' })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].attachments.length, Object.keys(files).length + 1)
  assert.ok(
    sent[0].attachments.some(
      (f) => f.fileName === '数据.xlsx' && Buffer.from(f.content, 'base64').equals(files['数据.xlsx']),
    ),
  )
  assert.equal(sent[0].deliver, false)
  assert.deepEqual(errors, [])
  console.log('Picker, remove, paste, drop, >150KB request, attachment-only send and mobile passed')
} finally {
  await shot('last')
  await browser.close()
  app.close()
}
