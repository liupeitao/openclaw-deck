import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

const { b, sessions } = fixture()
let pending = [
  {
    id: 'sample-review',
    request: { command: 'npm run test', cwd: '/sandbox/example', agentId: 'nova' },
    expiresAtMs: Date.now() + 120000,
  },
]
let decisions = 0
b.approval = {
  request: async (method, values) => {
    if (method === 'exec.approval.list') return pending
    assert.deepEqual(values, { id: 'sample-review', decision: 'deny' })
    decisions++
    pending = []
    return { ok: true }
  },
}
const root = sessions[0]
Object.assign(root, { key: 'agent:nova:main', displayName: '工作日志', status: 'done', activeRunIds: [] })
sessions.splice(1)
const messages = [
  { timestamp: 100000, role: 'user', content: '今天的进度' },
  {
    timestamp: 100001,
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: '正在汇总今天的记录。' },
      { type: 'text', text: '检查日志。' },
      { type: 'toolCall', id: 'read', name: 'read' },
      { type: 'thinking', thinking: '记录已就绪。' },
    ],
  },
  { timestamp: 100002, role: 'toolResult', toolCallId: 'read', content: '完成' },
  { timestamp: 100003, role: 'assistant', content: '已完成测试。' },
]
const sends = []
const rpc = b.client.request
const event = (state, content) =>
  b.handlers.onEvent({
    event: 'chat',
    payload: { sessionKey: root.key, runId: root.activeRunIds[0], state, message: { content } },
  })
function finish(state = 'final') {
  messages.push({ timestamp: Date.now(), role: 'assistant', content: '回合完成' })
  root.status = state === 'final' ? 'done' : 'error'
  event(state, '回合完成')
  root.activeRunIds = []
}
b.client.request = async (m, p) => {
  const row = sessions.find((s) => s.key === p.key)
  if (m === 'sessions.groups.list') return { groups: [{ name: '设计' }] }
  if (m === 'sessions.list') {
    const filtered = sessions.filter(
      (s) => (!p.search || s.displayName.includes(p.search)) && (p.group == null || p.group === s.category),
    )
    const start = p.offset || 0,
      stop = start + p.limit
    return {
      sessions: filtered.slice(start, stop),
      totalCount: filtered.length,
      hasMore: stop < filtered.length,
      nextOffset: stop,
    }
  }
  if (m === 'chat.history') {
    if (p.sessionKey !== root.key) return { messages: [] }
    if (p.cursor === 'before')
      return {
        messages: Array.from({ length: 22 }, (_, i) => ({
          timestamp: i + 10,
          role: 'user',
          content: '过往记录 ' + i,
        })),
        hasMore: false,
      }
    return { messages, olderCursor: 'before', hasMore: true }
  }
  if (m === 'sessions.patch') {
    if ('category' in p) row.category = p.category
    if ('permissionMode' in p) row.permissionMode = p.permissionMode
    return { ok: true, entry: row }
  }
  if (m === 'sessions.create') {
    const result = await rpc(m, p)
    Object.assign(sessions[0], {
      parentSessionKey: p.parentSessionKey,
      category: p.category,
      displayName: '新分支',
    })
    return result
  }
  if (m === 'chat.send') {
    sends.push(p)
    messages.push({ role: 'user', content: p.message, timestamp: Date.now() })
    if (p.queueMode === 'steer') return { status: 'accepted', runId: root.activeRunIds[0] }
    root.status = 'running'
    root.activeRunIds = [p.idempotencyKey]
    event('delta', '正在整理')
    return { status: 'started', runId: p.idempotencyKey }
  }
  return rpc(m, p)
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--disable-webgl'],
})
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } })
page.setDefaultTimeout(5200)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const key = (k) => page.keyboard.press(k)
const shot = (name) => process.env.SHOTS && page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
const box = page.locator('.chat textarea')
const row = page.locator('#vault-results [data-record]')
const confirm = async () => {
  await page.click('.confirm .primary')
  await page.locator('dialog.confirm').waitFor({ state: 'detached' })
}
const submit = async (msg, k = 'Enter') => {
  await box.fill(msg)
  await key(k)
  await page.waitForFunction(() => document.querySelector('.chat textarea')?.value === '')
}
try {
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await key('5')
  await page.getByText('接收审批', { exact: true }).click()
  await page.getByText('npm run test', { exact: true }).waitFor()
  await shot('station')
  await page.getByText('拒绝', { exact: true }).click()
  assert.equal(decisions, 0)
  await confirm()
  assert.equal(decisions, 1)
  await key('Alt+2')
  await page.locator('.station .option').click()
  await key('Escape')
  await key('j')
  await row.first().waitFor()
  const search = page.locator('.vaultSearch input')
  await search.fill('主会话')
  await page.locator('.localMatch').waitFor()
  assert.equal(await row.count(), 1)
  await key('ArrowDown')
  await key('Alt+g')
  await page.fill('.groupForm input', '航线')
  await key('Enter')
  await page.locator('.groupTag').first().waitFor()
  assert.equal(root.category, '航线')
  await search.fill('')
  await row.first().click()
  await page.locator('.workGroup > summary').click()
  await page.waitForSelector('.mindNote')
  assert.equal(await page.locator('.mindNote').count(), 2)
  await page.locator('.mindNote summary').first().click()
  await page.locator('.mindNote[open] p').waitFor()
  // Opening the work details leaves the viewport near (but not at) the
  // end. Preserve this line, even when older history is prepended.
  const noteOffset = () =>
    page
      .locator('.log')
      .evaluate(
        (el) => el.querySelector('.mindNote').getBoundingClientRect().top - el.getBoundingClientRect().top,
      )
  const priorOffset = await noteOffset()
  await key('Control+f')
  await page.locator('.messageIndex input').fill('过往记录 12')
  await page.waitForSelector('.messageIndex [data-result]')
  await key('Escape')
  await page.waitForSelector('.log .mindNote[open]')
  await delay(240)
  assert.ok(Math.abs((await noteOffset()) - priorOffset) < 2)
  const atTail = () => page.locator('.log').evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)
  await page.locator('.log').evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await delay(50)
  await key('Control+f')
  await page.locator('.messageIndex input').fill('过往记录 12')
  await page.waitForSelector('.messageIndex [data-result]')
  await key('Escape')
  await page.waitForSelector('.log')
  assert.ok((await atTail()) <= 2)
  await key('Control+f')
  await page.locator('.messageIndex input').fill('过往记录 12')
  await page.locator('.messageIndex [data-result]').first().waitFor()
  await key('Enter')
  await page.locator('.messageIndex').waitFor({ state: 'detached' })
  const hit = page.locator('.log .msg.user[data-search-hit]')
  await hit.waitFor()
  assert.match(await hit.innerText(), /过往记录 12/)
  await hit.locator('[title="添加书签"]').click()
  await key('Control+f')
  await page.getByText('书签 1', { exact: true }).click()
  await page.locator('.messageIndex [data-result]').filter({ hasText: '过往记录 12' }).waitFor()
  await key('Escape')
  await page.locator('.messageIndex').waitFor({ state: 'detached' })
  await key('Alt+l')
  const log = page.locator('.log')
  await log.evaluate((el) => {
    el.scrollTop = 242
  })
  await delay(140)
  const before = await log.evaluate((el) => el.scrollTop)
  assert.ok(before > 0)
  const findInChat = async () => {
    await key('Control+f')
    await page.locator('.messageIndex input').fill('过往记录')
    await page.locator('.indexResults [data-search-hit]').waitFor()
    assert.equal(await page.locator('dialog.messageIndex').count(), 0)
    assert.equal(await page.evaluate(() => CSS.highlights.get('deck-matches')?.size), 22)
  }
  await findInChat()
  for (let i = 0; i < 17; i++) await key('ArrowDown')
  await key('ArrowUp')
  const match = page.locator('.indexResults [data-search-hit]')
  assert.match(await match.innerText(), /过往记录 16/)
  assert.ok(
    await match.evaluate((el) => {
      const rect = el.getBoundingClientRect(),
        pane = el.parentElement.getBoundingClientRect()
      return rect.top >= pane.top && rect.bottom <= pane.bottom
    }),
  )
  await key('Escape')
  await page.waitForSelector('.log:focus')
  await delay(100)
  assert.ok(Math.abs((await log.evaluate((el) => el.scrollTop)) - before) < 2)
  assert.equal(await page.evaluate(() => CSS.highlights.has('deck-hit')), false)
  await findInChat()
  await key('ArrowDown')
  await key('Enter')
  await page.waitForSelector('.log:focus')
  await delay(180)
  assert.match(await hit.innerText(), /过往记录 1\b/)
  assert.equal(await page.evaluate(() => CSS.highlights.get('deck-hit')?.size), 1)
  await key('j')
  await hit.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => CSS.highlights.has('deck-hit')), false)
  await key('Alt+PageUp')
  await page.getByText('过往记录 0', { exact: true }).waitFor()
  await key('Alt+r')
  await delay(280)
  assert.equal(await page.getByText('过往记录 0', { exact: true }).count(), 1)
  assert.equal(await page.getByText('今天的进度', { exact: true }).count(), 1)
  await key('Alt+p')
  assert.equal(await page.locator('.chooser .row').count(), 5)
  await delay(260)
  await shot('permission')
  await page.getByText('只读', { exact: true }).click()
  assert.equal(root.permissionMode, undefined)
  await confirm()
  assert.equal(root.permissionMode, 'read-only')
  await page.locator('.permBtn.read-only').waitFor()
  await submit('开始')
  await page.locator('.followMode').waitFor()
  await submit('补充约束')
  assert.equal(sends[1].queueMode, 'steer')
  await submit('下个任务', 'Control+Enter')
  await submit('/queue 再下一个')
  assert.equal(sends.length, 2)
  await page.locator('.pendingTurns>div').nth(1).waitFor()
  await page.getByTitle('上移待发消息').last().click()
  assert.match(await page.locator('.pendingTurns>div').first().innerText(), /再下一个/)
  await page.getByTitle('下移待发消息').first().click()
  await page.waitForTimeout(170)
  await shot('busy')
  await key('Escape')
  await page.locator('.chat textarea').waitFor({ state: 'detached' })
  finish()
  await delay(500)
  assert.equal(sends[2]?.message, '下个任务')
  assert.equal(sends.length, 3)
  finish()
  await delay(500)
  assert.equal(sends[3]?.message, '再下一个')
  finish()
  await delay(250)
  if (!(await search.count())) await key('j')
  await row.first().click()
  await submit('再启动一次')
  await page.locator('.followMode').waitFor()
  await submit('/queue 暂停的任务')
  finish('aborted')
  await page.locator('.pendingTurns .coral').waitFor()
  assert.equal(sends.length, 5)
  await page.getByTitle('编辑待发消息').click()
  await page.locator('.stationEdit textarea').fill('刷新后再决定')
  await page.getByText('保存修改').click()
  await page.reload()
  await page.waitForSelector('.port .agent')
  await key('5')
  await page.getByText('刷新后再决定', { exact: true }).waitFor()
  await page.getByText('前往会话').click()
  await page.locator('.pendingTurns .coral').waitFor()
  assert.equal(sends.length, 5)
  await page.click('[title="移出队列"]')
  await page.locator('.pendingTurns').waitFor({ state: 'detached' })
  await page.getByTitle('引用此消息新建子会话').first().click()
  await confirm()
  await page.waitForFunction(() => document.querySelector('.chat textarea')?.value.includes('引用父会话'))
  assert.equal(sends.length, 5)
  assert.equal(sessions[0].parentSessionKey, root.key)
  assert.equal(sessions[0].category, '航线')
  await key('Escape')
  await box.waitFor({ state: 'detached' })
  await page.waitForSelector('dialog.station')
  await key('Escape')
  await page.locator('dialog.station').waitFor({ state: 'detached' })
  if (!(await search.count())) await key('j')
  await page.waitForSelector('.nestedSession')
  await delay(240)
  await shot('tree')
  assert.equal(await row.count(), 2)
  sessions.splice(
    1,
    0,
    ...Array.from({ length: 99 }, (_, i) => ({
      ...root,
      key: 'agent:nova:extra:' + i,
      sessionId: 'extra-' + i,
      displayName: '测试记录 ' + i,
      category: '',
    })),
  )
  await page.reload()
  await page.waitForSelector('.port .agent')
  await key('j')
  await page.getByText('跨页会话树', { exact: true }).click()
  await page.locator('.nestedSession').waitFor()
  assert.equal(await row.count(), 101)
  assert.deepEqual(errors, [])
  console.log(
    'Main alias, native group, history, notes, permission, steer, FIFO after leaving chat and child tree passed',
  )
} catch (error) {
  await shot('failed')
  throw error
} finally {
  await browser.close()
  app.close()
}
