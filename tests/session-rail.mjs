import { chromium } from 'playwright'
import { serve } from '../server/http.mjs'
import { fixture } from './fixture.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const { b, sessions, calls } = fixture()
sessions.splice(8)
const titles = [
  '海岸观测站 · 日报',
  '核对潮汐曲线',
  '生成港口地图',
  '气象站数据清单',
  '每周采样计划',
  '校对观测记录',
  '海岛路线设计',
  '传感器自检',
]
for (const [i, r] of sessions.entries())
  Object.assign(r, {
    agentId: 'nova',
    displayName: titles[i],
    key: 'agent:nova:deck:' + i,
    runtimeMs: i === 1 ? 145000 : i === 2 ? 48000 : undefined,
    startedAt: i === 5 ? Date.now() - 248000 : undefined,
    status: i === 5 ? 'running' : 'done',
    activeRunIds: i === 5 ? ['run-five'] : [],
    category: i < 4 ? '海岸观测' : i < 6 ? 'aigc' : '',
    ...([1, 2].includes(i)
      ? { parentSessionKey: sessions[0].key, parentSessionId: sessions[0].sessionId }
      : {}),
  })
sessions.push({
  ...sessions[7],
  key: 'agent:orbit:deck:1',
  sessionId: 'other-session',
  agentId: 'orbit',
  category: '轨道计划',
  displayName: '检查轨道参数',
})
const root = sessions[0],
  target = sessions[3]
let reads = 0
const request = b.client.request
b.client.request = async (method, p) => {
  const row = sessions.find((r) => r.key === p.key)
  if (method === 'progressCard.get') {
    reads++
    if (p.sessionKey !== root.key) return { card: null }
    return {
      card: {
        sessionKey: root.key,
        revision: 1,
        updatedAt: Date.now(),
        markdown: '三站水温及潮位已完成复核，日报与港口地图已归档。',
        steps: ['汇总三个站点的采样记录', '核对潮汐曲线与温度', '生成港口地图与观测日报'].map((step) => ({
          step,
          status: 'completed',
        })),
      },
    }
  }
  if (method === 'sessions.diff') {
    assert.equal(p.summaryOnly, true)
    return {
      sessionKey: p.sessionKey,
      additions: 84,
      deletions: 12,
      files:
        p.sessionKey === root.key
          ? [
              { path: 'reports/coast.md', additions: 56, deletions: 8 },
              { path: 'assets/harbor.svg', additions: 28, deletions: 4 },
            ]
          : [],
    }
  }
  if (method === 'artifacts.list') {
    return {
      artifacts:
        p.sessionKey === root.key
          ? [
              { id: 'digest', fileName: '海岸观测日报.md', mimeType: 'text/markdown' },
              { id: 'table', fileName: '三站潮位记录.csv', mimeType: 'text/csv' },
            ]
          : [],
    }
  }
  if (method === 'artifacts.download') {
    assert.equal(p.artifactId, 'digest')
    return { encoding: 'base64', data: Buffer.from('## 模拟日报预览成功').toString('base64') }
  }
  if (method === 'sessions.list') {
    const filtered = sessions.filter(
      (r) =>
        (!p.agentId || r.agentId === p.agentId) &&
        (!p.spawnedBy || p.spawnedBy === r.parentSessionKey) &&
        !!r.archived === !!p.archived &&
        (!p.search || r.displayName.includes(p.search)) &&
        (p.group == null || p.group === r.category),
    )
    return {
      sessions: filtered.slice(p.offset, p.offset + p.limit),
      totalCount: filtered.length,
      hasMore: false,
    }
  }
  if (method === 'sessions.groups.list')
    return { groups: ['海岸观测', 'aigc', '采样计划'].map((name) => ({ name })) }
  if (method === 'sessions.patch') {
    assert.equal(p.expectedSessionId, row.sessionId)
    for (const k of ['category', 'archived', 'label']) if (k in p) row[k] = p[k]
    return { ok: true, entry: row }
  }
  if (method === 'sessions.delete') {
    assert.ok(p.archivedOnly && row.archived && p.expectedSessionId === row.sessionId)
    sessions.splice(sessions.indexOf(row), 1)
    return { deleted: true }
  }
  if (method === 'sessions.create') {
    const result = await request(method, p)
    Object.assign(sessions[0], {
      parentSessionKey: p.parentSessionKey,
      category: p.category,
      displayName: p.parentSessionKey ? '新建分支' : '同组讨论',
      status: 'idle',
    })
    return result
  }
  if (method === 'chat.history') {
    const here = sessions.find((r) => r.key === p.sessionKey)
    if (p.cursor === 'older')
      return { messages: [{ role: 'user', timestamp: Date.now() - 40000, content: '前一页观测记录' }] }
    return {
      sessionId: here.sessionId,
      olderCursor: 'older',
      messages: [
        {
          role: 'user',
          timestamp: Date.now() - 15000,
          content: '请整理 ' + here.displayName + ' 的观测数据。',
        },
        {
          role: 'assistant',
          timestamp: Date.now() - 10000,
          content:
            '### 本次观测结果\n\n已完成三个站点的核对，所有传感器均处于正常范围。\n\n|站点|水温|潮位|\n|---|---|---|\n|东港|18.6 °C|1.42 m|\n|远礁|19.2 °C|1.68 m|\n|灯塔|18.9 °C|1.53 m|\n\n下次采样安排在 **16:00**，建议继续关注远礁的潮位变化。',
        },
      ],
    }
  }
  return request(method, p)
}
const app = await serve({ board: b, port: 0, root: import.meta.dirname + '/../dist' })
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-webgl'] })
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  permissions: ['clipboard-read', 'clipboard-write'],
})
page.setDefaultTimeout(4500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const key = (k) => page.keyboard.press(k)
const shot = (name) =>
  process.env.SHOTS &&
  page.screenshot({ path: process.env.SHOTS + '/rail-' + name + '.png', animations: 'disabled' })
const find = (name) => page.locator('.railItem').filter({ hasText: name }).first()
const act = async (name, action) => {
  await find(name).click({ button: 'right' })
  await page.click('[data-action=' + action + ']')
}
const submit = async () => {
  await page.click('.groupForm button[type=submit]')
  await page.locator('.groupForm').waitFor({ state: 'detached' })
}
try {
  await page.goto(app.url)
  await page.waitForSelector('.port .agent')
  await key('2')
  const timeline = page.locator('.optic.sessions .timeRow').filter({ hasText: titles[0] }).first()
  await timeline.click({ button: 'right' })
  await page.waitForSelector('.sessionMenu')
  await key('Escape')
  await timeline.click()
  await page.waitForSelector('.assistant .who')
  assert.ok(
    await page
      .locator('.assistant .who')
      .first()
      .evaluate((n) => n.previousElementSibling && n === n.parentNode.lastElementChild),
  )
  assert.equal(await page.locator('.railItem[aria-level="2"]').count(), 2)
  await page.waitForSelector('.railTracking .missionRow')
  await page.waitForSelector('.contextPlan li.completed')
  const box = (sel) => page.locator(sel).first().boundingBox()
  const checkLayout = async () => {
    const [left, center, chat, input, right] = await Promise.all(
      ['.sessionStage', '.speechZone', '.speech', '.writeBox', '.taskDock'].map(box),
    )
    assert.ok(left.x + left.width < center.x && center.x + center.width < right.x)
    assert.ok(Math.abs(left.y - chat.y) < 2 && Math.abs(left.y - right.y) < 2)
    assert.ok(Math.abs(left.y + left.height - input.y - input.height) < 2)
  }
  await checkLayout()
  await page.setViewportSize({ width: 1280, height: 768 })
  await checkLayout()
  await page.setViewportSize({ width: 1720, height: 990 })
  await page.waitForTimeout(360)
  await checkLayout()
  await shot('context')
  await key('Control+f')
  const searchChat = page.locator('.indexBar input')
  await searchChat.fill('潮位')
  await page.waitForSelector('.indexResults [data-search-hit]')
  const selectedPosition = () =>
    page.evaluate(() => {
      const range = [...CSS.highlights.get('deck-hit')][0]
      return [range.toString(), range.startContainer.parentElement.closest('table') !== null]
    })
  assert.deepEqual(await selectedPosition(), ['潮位', true])
  await key('ArrowDown')
  assert.deepEqual(await selectedPosition(), ['潮位', false])
  await shot('search')
  await key('Enter')
  await page.waitForSelector('.log:focus')
  assert.deepEqual(await selectedPosition(), ['潮位', false])
  await key('Control+f')
  await page.waitForSelector('.indexBar input:focus')
  assert.equal(await page.evaluate(() => CSS.highlights.has('deck-hit')), false)
  await searchChat.fill('采样安排在 16:00')
  await page.waitForSelector('.indexResults [data-search-hit]')
  assert.deepEqual(await selectedPosition(), ['采样安排在 16:00', false])
  await searchChat.fill('潮位')
  await key('Enter')
  await page.waitForSelector('.log:focus')
  assert.deepEqual(await selectedPosition(), ['潮位', true])
  await page.fill('.composer textarea', '测试')
  await page.locator('.log [data-search-hit]').waitFor({ state: 'detached' })
  await page.fill('.composer textarea', '')
  await key('Control+f')
  await page.waitForSelector('.indexBar input:focus')
  await key('Control+f')
  await page.waitForSelector('.composer textarea:focus')
  assert.equal(await page.locator('.contextChild').count(), 2)
  await page.click('.contextChanges summary')
  await page.getByText('reports/coast.md').waitFor()
  await page.click('.contextChanges summary')
  await page.click('.contextOutputs summary')
  await page.locator('.contextOutputs button').first().waitFor({ state: 'hidden' })
  await page.click('.contextOutputs summary')
  await page.locator('.contextOutputs button').first().click()
  await page.getByRole('heading', { name: '模拟日报预览成功' }).waitFor()
  await key('Escape')
  const count = reads
  const refreshed = page.waitForResponse((r) => r.url().endsWith('/api/sessioncontext'))
  await page.click('.contextHeader button')
  await refreshed
  await page.locator('.contextHeader button:enabled').waitFor()
  assert.ok(reads > count)
  const updated = page.waitForResponse((r) => r.url().endsWith('/api/sessioncontext'))
  b.handlers.onEvent({ event: 'progressCard.changed', payload: { sessionKey: root.key, revision: 2 } })
  await updated
  await page.locator('.contextChild').first().click()
  await page
    .locator('.speechTitle')
    .getByText(/核对潮汐/)
    .waitFor()
  assert.equal(await page.locator('.contextPlan').count(), 0)
  await find(titles[0]).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.click('.openDetails')
  await page.waitForSelector('.taskSheet .contextChild')
  await shot('details-mobile')
  await key('Escape')
  await page.locator('.taskSheet').waitFor({ state: 'detached' })
  await page.click('.indexKey')
  await searchChat.fill('潮位')
  await page.waitForSelector('.indexResults [data-search-hit]')
  await searchChat.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await searchChat.waitFor()
  await key('ArrowDown')
  assert.deepEqual(await selectedPosition(), ['潮位', false])
  assert.ok(await page.locator('.indexBar').evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.ok(await page.locator('.speechTitle').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await shot('search-mobile')
  await key('Escape')
  await page.waitForSelector('.log')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForSelector('.contextPlan')
  const draft = page.locator('.chat textarea')
  await draft.fill('保留输入')
  await page
    .locator('.chat input[type=file]')
    .first()
    .setInputFiles({ name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from('test') })
  await key('Alt+s')
  await page.fill('.railSearch input', '港口')
  await page.waitForFunction(() => document.querySelectorAll('.railItem').length === 1)
  await page.waitForSelector('.railSearch input:focus')
  assert.match(await page.locator('.railItem[aria-selected="true"]').textContent(), /港口/)
  await key('Enter')
  await page
    .locator('.speechTitle')
    .getByText(/生成港口/)
    .waitFor()
  assert.equal(await draft.inputValue(), '')
  await key('Alt+s')
  await key('ArrowUp')
  await key('Enter')
  await page
    .locator('.speechTitle')
    .getByText(/核对潮汐/)
    .waitFor()
  await find(titles[0]).click()
  await page.waitForFunction(() => document.querySelector('.chat textarea')?.value === '保留输入')
  await page
    .locator('.writeBox')
    .getByText(/notes.md/)
    .waitFor()
  await key('Alt+q')
  await page.waitForSelector('dialog.missions')
  await key('Escape')
  await key('Alt+i')
  await page.waitForSelector('.chat textarea:focus')
  await page.waitForSelector('.contextPlan')
  await shot('chat')
  await find(titles[3]).click({ button: 'right' })
  await page.waitForSelector('.sessionMenu')
  await shot('menu')
  await key('g')
  const name = page.locator('.groupForm input')
  await name.fill('aig')
  assert.equal(await page.locator('.groupTags button').count(), 1)
  await page.waitForTimeout(200)
  await shot('complete')
  await key('Tab')
  assert.equal(await name.inputValue(), 'aigc')
  await key('Enter')
  await page.locator('.groupForm').waitFor({ state: 'detached' })
  assert.equal(target.category, 'aigc')
  await act(titles[3], 'group')
  await name.fill('aig')
  await name.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  assert.equal(target.category, 'aigc')
  await key('Enter')
  await page.locator('.groupForm').waitFor({ state: 'detached' })
  assert.equal(target.category, 'aig')
  await key('Alt+s')
  await page.fill('.railSearch input', '气象')
  await key('F2')
  await name.fill('气象资料')
  await key('Enter')
  await page.locator('.groupForm').waitFor({ state: 'detached' })
  await page.fill('.railSearch input', '')
  await find('气象资料').waitFor()
  await act('气象资料', 'copy')
  await page.waitForFunction(async (id) => (await navigator.clipboard.readText()) === id, target.sessionId)
  const download = page.waitForEvent('download')
  await act('气象资料', 'export')
  const file = await download
  assert.match(file.suggestedFilename(), /\.md$/)
  const doc = await readFile(await file.path(), 'utf8')
  assert.ok(doc.indexOf('前一页观测记录') >= 0 && doc.indexOf('前一页观测记录') < doc.indexOf('本次观测结果'))
  await act('气象资料', 'archive')
  await submit()
  await find('气象资料').waitFor({ state: 'detached' })
  await page.click('.railHeading [title="已归档"]')
  await act('气象资料', 'archive')
  await submit()
  await page.click('.railHeading [title="返回会话树"]')
  await act('气象资料', 'delete')
  await key('Escape')
  assert.ok(sessions.includes(target))
  await act('气象资料', 'delete')
  await submit()
  assert.ok(!sessions.includes(target))
  await act(titles[0], 'sibling')
  await submit()
  assert.equal(sessions[0].category, root.category)
  assert.ok(!sessions[0].parentSessionKey)
  await act(titles[0], 'child')
  await submit()
  assert.equal(sessions[0].parentSessionKey, root.key)
  await key('Alt+n')
  await page
    .locator('.speechTitle')
    .getByText(/新建会话/)
    .waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.click('.openRail')
  await find(titles[0]).waitFor()
  await shot('mobile')
  await key('Escape')
  await page.locator('.railTree').waitFor({ state: 'hidden' })
  await key('Escape')
  await page.waitForSelector('.optic.sessions')
  await key('Escape')
  await key('j')
  await page.waitForSelector('#vault-results [data-record]')
  await key('ArrowDown')
  await key('Shift+F10')
  await page.waitForSelector('dialog.sessionMenu')
  await key('Escape')
  await page.waitForSelector('dialog.vault[open]')
  await page.locator('.vault .toast').waitFor({ state: 'hidden' })
  await shot('list-mobile')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.click('.rosterTrigger')
  await page.waitForSelector('.agentPicker input:focus')
  assert.ok((await page.locator('.agentPicker .opticPortrait').count()) >= 5)
  await key('ArrowDown')
  await shot('picker')
  await key('Escape')
  await key('Alt+a')
  await page.fill('.agentPicker input', 'orb')
  await key('Enter')
  await page
    .locator('.vaultTitle')
    .getByText(/Orbit 的会话/)
    .waitFor()
  await page.locator('.deskGroups').getByText('轨道计划').waitFor()
  assert.doesNotMatch(await page.locator('.deskGroups').innerText(), /海岸观测|aigc/)
  await page.locator('#vault-results [data-record]').first().click({ button: 'right' })
  await page.click('[data-action=group]')
  await page.fill('.groupForm input', '')
  await page.locator('.groupTags button').filter({ hasText: '轨道计划' }).waitFor()
  assert.doesNotMatch(await page.locator('.groupTags').innerText(), /海岸观测|aigc/)
  await key('Escape')
  await key('Alt+[')
  await page.locator('.deskGroups button').filter({ hasText: '海岸观测' }).click()
  await page.waitForSelector('.deskGroups [aria-pressed=true]')
  await page.waitForSelector('#vault-results [data-record]')
  await page.locator('.vault .toast').waitFor({ state: 'hidden' })
  await shot('list')
  await key('Alt+q')
  await page.waitForSelector('dialog.missions')
  await key('Escape')
  await key('Alt+n')
  await page.waitForSelector('.chat textarea')
  await key('Escape')
  await key('Escape')
  await page.setViewportSize({ width: 1720, height: 990 })
  await key('f')
  await page.waitForSelector('.launchSpeech')
  await page.waitForTimeout(380)
  await checkLayout()
  await shot('fresh')
  await page.fill('.chat textarea', '临时草稿')
  await key('Alt+a')
  await page.waitForSelector('.agentPicker input:focus')
  await page.fill('.agentPicker input', 'orb')
  await key('Enter')
  await page.locator('.speechTitle').getByText(/Orbit/).waitFor()
  await key('Alt+a')
  await page.fill('.agentPicker input', 'nova')
  await key('Enter')
  await page.waitForFunction(() => document.querySelector('.chat textarea')?.value === '临时草稿')
  assert.ok(!calls.some(([m]) => m === 'chat.send'))
  assert.deepEqual(errors, [])
  console.log(
    'Session tree, toolbar, draft + upload, task tracking, keyboard, groups, management, full export and mobile passed',
  )
} catch (error) {
  console.log(errors)
  await shot('error')
  throw error
} finally {
  await browser.close()
  app.close()
}
