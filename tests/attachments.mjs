import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const state = await mkdtemp(join(tmpdir(), 'deck-media-test-'))
process.env.OPENCLAW_STATE_DIR = state
await mkdir(join(state, 'media', 'inbound'), { recursive: true })
const { b, sessions } = fixture()
sessions.length = 0
const rpc = b.client.request
const name = '港口观测 截图 (2).png'
const stored = '港口---' + randomUUID() + '.png'
const uri = 'media://inbound/' + stored
const messages = []
let sent
let image
const downloads = []
const reads = []
b.client.request = async (method, p) => {
  if (method === 'chat.send') {
    sent = p
    return { status: 'started', runId: p.idempotencyKey }
  }
  if (method === 'chat.history') return { sessionId: sessions[0].sessionId, messages }
  if (method === 'artifacts.list')
    return {
      artifacts: [
        { id: 'map', fileName: '回传.png', mimeType: 'image/png' },
        { id: 'old-index', title: 'FILES-INDEX.md', messageSeq: 3, download: { mode: 'url' } },
      ],
      attachments: {
        sessionId: sessions[0].sessionId,
        messages: [
          { role: 'user', __openclaw: { seq: 1, media: [{ url: uri, kind: 'image', fileName: name }] } },
        ],
      },
    }
  if (method === 'artifacts.download') {
    if (p.artifactId === 'old-index')
      return { encoding: 'base64', data: Buffer.from('# 随消息保存的原件').toString('base64') }
    downloads.push(p)
    assert.equal(p.artifactId, 'map')
    return { encoding: 'base64', data: image.toString('base64') }
  }
  if (method === 'sessions.files.list')
    return {
      root: '/workspace',
      browser: {
        entries: p.search
          ? ['lab', 'other', 'archive'].map((dir) => ({ path: dir + '/FILES-INDEX.md' }))
          : [],
        hasMore: !!p.search,
      },
    }
  if (method === 'sessions.files.get') {
    reads.push(p)
    if (p.messageEntryId === 'new-index' && p.path === 'lab/FILES-INDEX.md')
      return { file: { name: 'FILES-INDEX.md', content: '# 当前项目的索引' } }
    if (p.messageEntryId === 'history-report' && ['reports/海图.md', '/tmp/星港 记录.md'].includes(p.path))
      return { file: { name: '核对.md', content: '# 来自对应工作区' } }
    throw Error('session file not found')
  }
  return rpc(method, p)
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-webgl'] })
const page = await browser.newPage({ viewport: { width: 1366, height: 830 } })
page.setDefaultTimeout(6000)
const errors = []
const key = (k) => page.keyboard.press(k)
page.on('pageerror', (e) => errors.push(e.message))
const box = page.locator('.chat textarea')
const preview = page.locator('dialog.preview')
const photo = async (selector) =>
  page.waitForFunction((selector) => document.querySelector(selector)?.naturalWidth === 480, selector)
const close = async () => {
  await key('Escape')
  await preview.waitFor({ state: 'detached' })
}
const shot = async (n) => {
  if (process.env.SHOTS) {
    await page.waitForTimeout(240)
    await page.screenshot({ path: process.env.SHOTS + '/' + n + '.png' })
  }
}
try {
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  image = await page.screenshot({ clip: { x: 0, y: 0, width: 480, height: 280 } })
  await writeFile(join(state, 'media', 'inbound', stored), image)
  await key('f')
  await box.waitFor()
  await page.locator('.chat input[type=file]').setInputFiles([{ name, buffer: image, mimeType: 'image/png' }])
  await box.fill('请帮我核对这张观测图')
  await page.locator('.draftOpen').click()
  await photo('.fileview img')
  await close()
  assert.equal(sent, undefined)
  assert.equal(await box.inputValue(), '请帮我核对这张观测图')
  await box.press('Enter')
  await photo('.log .user .assetCard img')
  assert.equal(sent.attachments[0].content, image.toString('base64'))
  await page.locator('.log .user .assetCard').click()
  await photo('.fileview img')
  await close()
  await key('Alt+r')
  await page.waitForTimeout(220)
  await photo('.log .user .assetCard img')
  // Some gateways publish the text before they project attachment metadata.
  messages.push({
    role: 'user',
    timestamp: Date.now(),
    content: sent.message,
    __openclaw: { seq: 1, id: 'original' },
  })
  await key('Alt+r')
  await page.waitForSelector('.log .user[data-mark^="user.1."]')
  await photo('.log .user .assetCard img[src^="blob:"]')
  messages[0].__openclaw.media = [{ url: uri, kind: 'image', contentType: 'image/png', fileName: name }]
  messages.push({
    role: 'assistant',
    timestamp: Date.now() + 1,
    __openclaw: { seq: 2, id: 'history-report' },
    content: [
      {
        type: 'text',
        text: '[原图](' + uri + ') · [海图](reports/海图.md) · [本次导出](/tmp/星港%20记录.md)',
      },
      { type: 'image', artifactId: 'map', mimeType: 'image/png', sizeBytes: 2800000, fileName: '回传.png' },
    ],
  })
  b.handlers.onEvent({
    event: 'chat',
    payload: { sessionKey: sessions[0].key, runId: sent.idempotencyKey, state: 'final' },
  })
  await page.waitForSelector('.log .assistant .assetCard')
  await photo('.log .user .assetCard img[src^="data:"]')
  await photo('.log .assistant .assetCard img')
  assert.equal(await page.locator('.log .user .assetCard').count(), 1)
  await shot('attachments')
  await key('Escape')
  await key('3')
  await page.locator('.optic.sessions .timeRow').first().click()
  await photo('.log .user .assetCard img')
  await page.locator('.log .user .assetCard').click()
  await photo('.fileview img')
  await close()
  await page.locator('.log .assistant .assetCard').click()
  await photo('.fileview img')
  await close()
  assert.ok(downloads.some((p) => p.previewWidth > 0))
  assert.ok(downloads.some((p) => !p.previewWidth))
  await page.getByRole('button', { name: '原图', exact: true }).click()
  await photo('.fileview img')
  await close()
  for (const label of ['海图', '本次导出']) {
    await page.getByRole('button', { name: label, exact: true }).click()
    await preview.getByText('来自对应工作区').first().waitFor()
    await close()
  }
  assert.equal(reads.length, 2)
  assert.ok(reads.every((r) => r.messageEntryId === 'history-report'))
  messages.push(
    {
      role: 'assistant',
      timestamp: Date.now() + 2,
      __openclaw: { seq: 3, id: 'old' },
      content: [
        {
          type: 'attachment',
          attachment: { artifactId: 'old-index', label: 'FILES-INDEX.md', mimeType: 'text/markdown' },
        },
      ],
    },
    {
      role: 'assistant',
      timestamp: Date.now() + 3,
      __openclaw: { seq: 4, id: 'new-index' },
      content: '[图谱](file:///workspace/lab/星图.md)\n\n请看 `FILES-INDEX.md`',
    },
    {
      role: 'assistant',
      timestamp: Date.now() + 4,
      __openclaw: { seq: 5, id: 'unrelated' },
      content: '[另一份](file:///workspace/other/笔记.md)',
    },
  )
  await key('Alt+r')
  const indexLink = page.locator('.log .fileLink').filter({ hasText: 'FILES-INDEX.md' })
  await indexLink.click()
  await preview.getByText('当前项目的索引').first().waitFor()
  await preview.getByText('lab/FILES-INDEX.md', { exact: true }).waitFor()
  await shot('attachments-workspace')
  await close()
  await page.locator('.log .assetCard').filter({ hasText: 'FILES-INDEX.md' }).click()
  await preview.getByText('随消息保存的原件').first().waitFor()
  await preview.getByText('消息附件', { exact: true }).waitFor()
  await close()
  await key('Alt+b')
  await page.locator('.assetShelf input').fill('FILES-INDEX')
  await key('Enter')
  await preview.getByText('当前项目的索引').first().waitFor()
  await close()
  await key('Escape')
  assert.deepEqual(
    reads.slice(2).map((p) => p.path),
    ['lab/FILES-INDEX.md', 'lab/FILES-INDEX.md'],
  )
  await page.setViewportSize({ width: 390, height: 795 })
  await page.locator('.log .user .assetCard').click()
  await photo('.fileview img')
  await shot('attachments-mobile')
  await close()
  assert.deepEqual(errors, [])
  console.log(
    'Draft, immediate send, delayed history, reopen, managed media URL, generated artifact, historical workspace, mobile preview passed.',
  )
} catch (e) {
  console.error(errors)
  await shot('attachments-error')
  throw e
} finally {
  await browser.close()
  app.close()
  await rm(state, { recursive: true, force: true })
}
