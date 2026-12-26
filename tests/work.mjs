import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'

const { b, sessions } = fixture()
sessions.length = 1
const session = sessions[0]
const start = Date.now() - 73000
const message = (role, content, sec) => ({ role, content, timestamp: start + sec * 1000 })
const user = (text) => message('user', text, 0)
const say = (text, sec) => message('assistant', text, sec)
const call = (id, name, sec, failed = false) => [
  say([{ type: 'toolCall', id, name, arguments: { path: 'report.md' } }], sec),
  {
    ...message('toolResult', failed ? '观测记录暂不可用' : '记录正常', sec + 1),
    toolCallId: id,
    isError: failed,
  },
]
const steps = [
  user('核对今天的潮位记录，整理一份简报。'),
  say('我先比对三个观测站的原始记录。', 1),
  ...call('coast', 'read', 2),
  say('正在复核东港站的时间偏差。', 34),
  ...call('east', 'exec', 36, true),
  ...call('check', 'read', 50),
]
const result = say(
  '**潮位核对完成。** 三站水位均在正常范围。\n\n- 东港站已用备份记录复核。\n- 下一次采样在 16 点。',
  73,
)
let messages = [...steps]
const request = b.client.request
b.client.request = (method, p) =>
  method === 'chat.history' ? Promise.resolve({ messages, sessionId: session.sessionId }) : request(method, p)
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-webgl'] })
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
page.setDefaultTimeout(5800)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const key = (k) => page.keyboard.press(k)
const shot = async (name) => {
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
}
const group = page.locator('.log .workGroup')
const final = page.locator('.log .assistant strong').filter({ hasText: '潮位核对完成' })
async function visit(running) {
  Object.assign(session, {
    status: running ? 'running' : 'done',
    activeRunIds: running ? ['test-run'] : [],
    updatedAt: Date.now(),
  })
  if (page.url() === 'about:blank') await page.goto(app.url)
  else await page.reload()
  await page.waitForSelector('.port .agent')
  await key('3')
  await page.locator('.optic.sessions .timeRow').first().click()
  await page.locator('.chat textarea').waitFor()
  await page.locator('.log .user').first().waitFor()
}
function complete(withText = true) {
  messages.push(result)
  Object.assign(session, { status: 'done', activeRunIds: [], updatedAt: Date.now() })
  b.handlers.onEvent({
    event: 'chat',
    payload: {
      sessionKey: session.key,
      runId: 'test-run',
      state: 'final',
      ...(withText ? { message: { content: result.content } } : {}),
    },
  })
}
try {
  await visit(true)
  await page.locator('.trace').last().waitFor()
  assert.equal(await group.count(), 0)
  complete()
  await group.waitFor()
  await final.waitFor()
  assert.equal(await group.count(), 1)
  assert.match(await group.innerText(), /1 分 13 秒/)
  assert.match(await group.innerText(), /3 次工具调用/)
  assert.match(await group.innerText(), /1 次异常/)
  assert.equal(await page.locator('.trace').count(), 0)
  await page.waitForTimeout(360)
  await page.mouse.move(10, 10)
  await shot('work-closed')
  await key('Alt+l')
  await key('t')
  await group.locator('.trace').last().waitFor()
  assert.equal(await group.locator('.trace').count(), 2)
  await final.waitFor()
  await shot('work-open')
  await key(']')
  await key('t')
  await group.locator('.trace[open] .traceBody').waitFor()
  await key('Shift+t')
  await page.locator('.workGroup:not([open])').waitFor()
  await key('Control+f')
  await page.locator('.messageIndex input').fill('时间偏差')
  await page.locator('.messageIndex [data-result]').filter({ hasText: '时间偏差' }).click()
  await group.getByText('正在复核东港站的时间偏差。').waitFor()
  await group.locator('[data-search-hit]').waitFor()
  assert.equal(await page.evaluate(() => [...CSS.highlights.get('deck-hit')][0].toString()), '时间偏差')
  await group.locator('summary').first().click()
  await page.locator('.workGroup:not([open])').waitFor()
  await final.waitFor()
  // Syntax coloring replaces the original text node. Test both initial
  // preview and a still-collapsed process that mounts only after Enter.
  const source = 'const port = 1;\n'.repeat(32) + 'const coastIndex = 42;'
  messages = [
    user('复查`脚本`'),
    say('\x60\x60\x60js\n' + source + '\n\x60\x60\x60', 1),
    ...call('read', 'read', 2),
    result,
  ]
  await visit(false)
  await group.waitFor()
  await key('Control+f')
  await page.fill('.indexBar input', '复查脚本')
  await page.waitForSelector('.indexResults [data-search-hit]')
  assert.equal(await page.evaluate(() => [...CSS.highlights.get('deck-hit')][0]?.toString()), '复查脚本')
  await page.fill('.indexBar input', 'coastIndex')
  for (const area of ['.indexResults', '.log']) {
    await page.waitForSelector(area + ' pre code.hljs')
    await page.waitForFunction(
      () => [...(CSS.highlights.get('deck-hit') || [])][0]?.toString() === 'coastIndex',
    )
    assert.ok(
      await page.locator(area + ' [data-search-hit] pre').evaluate((pre) => {
        const hit = [...CSS.highlights.get('deck-hit')][0].getBoundingClientRect()
        const box = pre.getBoundingClientRect()
        return hit.top >= box.top && hit.bottom <= box.bottom && pre.scrollTop > 0
      }),
    )
    if (area === '.indexResults') await key('Enter')
  }
  await key('k')
  await page.locator('[data-search-hit]').waitFor({ state: 'detached' })
  // Do not collapse a finished turn underneath someone reading earlier lines.
  messages = [...steps, say('第一个站点的校准记录。\n\n'.repeat(30), 59), ...call('last', 'read', 60)]
  await visit(true)
  await page.waitForFunction(() => document.querySelector('.log')?.scrollTop > 300)
  await key('Alt+l')
  await key('u')
  await page.waitForSelector('.log:focus')
  await page.waitForTimeout(100)
  // Some gateway completions only signal final. The answer comes from history.
  complete(false)
  await page.locator('.workGroup[open]').waitFor()
  await final.waitFor()
  // Plain replies, ambiguous runs, interrupted work and incomplete histories
  // have no safe summary. Do not mix them into the neighboring complete turn.
  messages = [
    user('问候'),
    say('你好', 1),
    ...steps,
    result,
    user('分开的执行'),
    { ...say('不同任务', 4), runId: 'a' },
    ...call('other', 'read', 5),
    { ...say('第二项', 9), runId: 'b' },
    user('取消的执行'),
    ...call('abort', 'read', 11),
    { ...say('已停止', 12), stopReason: 'aborted' },
    user('未完成的执行'),
    ...call('pending', 'read', 14),
  ]
  await visit(false)
  await page.getByText('你好', { exact: true }).waitFor()
  await final.waitFor()
  assert.equal(await group.count(), 1)
  assert.equal(await page.locator('.trace').count(), 3)
  assert.deepEqual(errors, [])
  console.log(
    'Work: active, final, elapsed, errors, nested T, search, reader hold, mixed runs and cancellation passed',
  )
} catch (e) {
  await shot('work-error')
  throw e
} finally {
  await browser.close()
  app.close()
}
