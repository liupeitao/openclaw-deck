// UI and frame stability in an isolated board. No user media or live sessions.
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
const dir = await mkdtemp(join(tmpdir(), 'deck-composer-'))
process.env.OPENCLAW_STATE_DIR = dir
const video = execFileSync(process.env.FFMPEG || 'ffmpeg', [
  '-loglevel',
  'error',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=480x270:rate=10',
  '-t',
  '2',
  '-pix_fmt',
  'yuv420p',
  '-vcodec',
  'libx264',
  '-movflags',
  'frag_keyframe+empty_moov',
  '-f',
  'mp4',
  '-',
])
const { b, sessions, calls } = fixture()
const root = sessions[0]
sessions.splice(
  0,
  sessions.length,
  ...Array.from({ length: 137 }, (_, i) => ({
    ...root,
    updatedAt: root.updatedAt - i * 15000,
    key: 'agent:nova:deck:' + i,
    sessionId: 'test-' + i,
    displayName: i ? '海岸观测 · ' + i : '预览海岸观测视频',
    status: 'done',
    activeRunIds: [],
    category: '海岸观测',
  })),
)
const source = sessions[0]
const fileName = '海岸预览-001.mp4'
const path = join(dir, 'media', 'outbound', fileName)
const history = [
  { role: 'user', content: '帮我生成一段预览视频。' },
  {
    role: 'assistant',
    content: [
      { type: 'text', text: '我先检查观测数据。' },
      { type: 'toolCall', id: 'read', name: 'read', arguments: { path: 'skills/sea-chart/SKILL.md' } },
      { type: 'toolCall', id: 'mcp', name: 'tides_daily', arguments: {} },
    ],
    usage: { input: 120, cacheRead: 800, cacheWrite: 80, output: 50 },
  },
  { role: 'toolResult', toolCallId: 'read', content: 'ok' },
  { role: 'toolResult', toolCallId: 'mcp', content: 'ok' },
  {
    role: 'assistant',
    content: '视频已生成，可以直接播放。\nMEDIA:' + path,
    __openclaw: { id: 'video-entry', seq: 5 },
    usage: { input: 180, cacheRead: 400, cacheWrite: 20, output: 110 },
  },
]
let pending = [],
  response,
  commands = 0,
  downloads = 0
const rpc = b.client.request
b.client.request = async (method, p) => {
  if (method === 'commands.list') {
    commands++
    await new Promise((resolve) => setTimeout(resolve, 120))
    assert.equal(p.scope, 'text')
    assert.equal(p.agentId, 'nova')
    return {
      commands: [
        { name: 'status', textAliases: ['/status'] },
        ...Array.from({ length: 460 }, (_, i) => ({
          source: 'skill',
          name: 'sea_chart_' + i,
          description: '生成潮汐曲线与站点分布图',
          skillDisplayName: 'sea-chart-' + i,
        })),
        { name: 'chart', source: 'plugin', textAliases: ['/chart', '/map-site'] },
      ],
    }
  }
  if (method === 'question.list') return { questions: pending }
  if (method === 'question.resolve') {
    response = structuredClone(p)
    pending = []
    return { status: 'answered' }
  }
  if (method === 'tools.effective')
    return {
      agentId: 'nova',
      groups: [
        {
          source: 'mcp',
          tools: [
            { id: 'tides_daily', mcpServer: 'coast' },
            { id: 'forecast_unused', mcpServer: 'weather' },
          ],
        },
      ],
    }
  if (method === 'chat.history' && p.sessionKey === source.key) {
    if (p.cursor)
      return {
        messages: [
          {
            role: 'assistant',
            usage: { input: 150, output: 10, cacheRead: 1400, cacheWrite: 50 },
            content: '早期汇总',
            __openclaw: { seq: 1 },
          },
        ],
      }
    return { sessionId: source.sessionId, messages: history, olderCursor: 'old' }
  }
  if (method === 'artifacts.list')
    return {
      artifacts: [{ id: 'video', fileName, messageSeq: 5, mimeType: 'video/mp4', sizeBytes: video.length }],
    }
  if (method === 'artifacts.download') {
    downloads++
    assert.equal(p.artifactId, 'video')
    return { encoding: 'base64', filename: fileName, mimeType: 'video/mp4', data: video.toString('base64') }
  }
  return rpc(method, p)
}
const app = await serve({
  board: b,
  port: 0,
  root: process.env.BENCH_OLD || import.meta.dirname + '/../dist',
})
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-webgl'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 940 } })
page.setDefaultTimeout(5200)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const key = (k) => page.keyboard.press(k)
const shot = async (n) => {
  if (process.env.SHOTS) {
    await page.waitForTimeout(260)
    await page.screenshot({ path: process.env.SHOTS + '/' + n + '.png' })
  }
}
try {
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await key(process.env.BENCH_OLD ? '3' : '2')
  await page.locator('.optic.sessions .timeRow').first().click()
  await page.waitForFunction(() => document.querySelectorAll('.railItem').length === 137)
  const box = page.locator('.writeBox textarea')
  if (!process.env.BENCH_OLD) {
    assert.equal(commands, 0)
    const videoEl = page.locator('.videoCard video')
    await page.waitForFunction(() => document.querySelector('.videoCard video')?.readyState >= 1)
    await videoEl.evaluate(async (v) => {
      await v.play()
      v.currentTime = 1
      v.pause()
    })
    await page.waitForFunction(() => document.querySelector('.videoCard video').currentTime >= 1)
    assert.equal(downloads, 1)
    assert.equal(await page.locator('.log .fileLink').count(), 0)
    await shot('video')
    await box.fill('/sea-chart-429')
    await key('Tab')
    await page.waitForFunction(() => document.querySelector('.writeBox textarea').value === '/sea_chart_429 ')
    await box.fill('/sta')
    await key('Tab')
    assert.equal(await box.inputValue(), '/status ')
    await box.fill('/sea-cha')
    await page.waitForSelector('.slashList .chosen')
    assert.ok((await page.locator('.slashList button').count()) <= 24)
    await key('ArrowUp')
    await page.locator('.slashList .chosen').getByText('/sea_chart_459').waitFor()
    assert.ok((await page.locator('.slashList button').count()) <= 24)
    await key('ArrowDown')
    await key('ArrowDown')
    await shot('slash')
    await key('Tab')
    assert.equal(await box.inputValue(), '/sea_chart_1 ')
    await box.fill('/sea-chart-459')
    await box.dispatchEvent('keydown', { key: 'Tab', isComposing: true })
    assert.equal(await box.inputValue(), '/sea-chart-459')
    await key('Tab')
    assert.equal(await box.inputValue(), '/sea_chart_459 ')
    await box.fill('/map-si')
    await key('Tab')
    assert.equal(await box.inputValue(), '/map-site ')
    await box.fill('/new')
    await key('Tab')
    assert.equal(await box.inputValue(), '/new ')
    assert.equal(commands, 1)
    assert.equal(calls.filter(([m]) => ['sessions.create', 'chat.send'].includes(m)).length, 0)
    await box.fill('待发送的补充说明')
    await key('Alt+y')
    const info = page.locator('dialog.sessionInfo')
    await info.getByText('coast / tides_daily').waitFor()
    assert.match(await info.textContent(), /75\.0%/)
    assert.match(await info.textContent(), /1,760/)
    assert.match(await info.textContent(), /sea-chart/)
    assert.doesNotMatch(await info.textContent(), /forecast_unused/)
    await shot('info')
    await info.locator('footer button').click()
    await info.getByText('3,370').waitFor()
    await key('Alt+y')
    await info.waitFor({ state: 'detached' })
    assert.equal(await box.inputValue(), '待发送的补充说明')
    pending = [
      {
        id: 'ask_1',
        agentId: 'nova',
        status: 'pending',
        sessionKey: source.key,
        expiresAtMs: Date.now() + 60000,
        questions: [
          {
            questionId: 'format',
            header: '导出格式',
            question: '需要哪种格式？',
            options: [{ label: '高清 MP4', value: 'hd' }, { label: 'GIF' }],
          },
          {
            questionId: 'parts',
            header: '内容',
            question: '需要补充哪些信息？',
            options: [{ label: '潮汐曲线' }, { label: '日落时间' }],
            multiSelect: true,
            isOther: true,
          },
        ],
      },
    ]
    b.handlers.onEvent({ event: 'question.requested', payload: pending[0] })
    await page.getByText('高清 MP4').click()
    await page.getByText('潮汐曲线', { exact: true }).click()
    await page.locator('.pendingQuestion textarea').fill('海平面')
    await shot('question')
    await page.locator('.pendingQuestion .primary').click()
    await page.waitForSelector('.pendingQuestion', { state: 'detached' })
    assert.deepEqual(response, {
      id: 'ask_1',
      answers: { answers: { format: ['hd'], parts: ['潮汐曲线', '海平面'] } },
    })
    assert.equal(await box.inputValue(), '待发送的补充说明')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('.usageKey').click()
    await info.waitFor()
    assert.ok(await info.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await key('Escape')
    await page.setViewportSize({ width: 1600, height: 940 })
  }
  // Compare a series of adjacent switches inside an already scrolled 137-item tree.
  const result = await page.evaluate(async () => {
    const initial = document.querySelector('.railTree'),
      dialog = document.querySelector('dialog.chat')
    const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    initial.querySelectorAll('.railItem')[55].scrollIntoView({ block: 'center' })
    await settle()
    const y = initial.scrollTop
    const samples = []
    let swaps = 0,
      drift = 0,
      dialogSwaps = 0
    for (let i = 0; i < 10; i++) {
      const tree = document.querySelector('.railTree')
      const row = tree.querySelectorAll('.railItem')[55 + (i % 2)]
      const start = performance.now()
      row.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
      samples.push(performance.now() - start)
      await settle()
      if (document.querySelector('dialog.chat') !== dialog) dialogSwaps++
      if (document.querySelector('.railTree') !== tree) swaps++
      drift = Math.max(drift, Math.abs(document.querySelector('.railTree').scrollTop - y))
    }
    return { swaps, dialogSwaps, drift, medianMs: samples.sort((a, b) => a - b)[5] }
  })
  console.log('137 sessions / 10 switches', result)
  if (!process.env.BENCH_OLD) {
    assert.equal(result.swaps, 0)
    assert.equal(result.dialogSwaps, 0)
    assert.ok(result.drift < 2)
    assert.equal(await page.locator('.railItem[aria-current=true]').count(), 1)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await app.close()
  await rm(dir, { recursive: true, force: true })
}
