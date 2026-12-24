import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { dayLabel, latest, planLabel, relative, runTime, schedule } from '../src/timeline.ts'

test('jobs carry active start separately from the previous result', async () => {
  const { b, jobs } = fixture()
  jobs[0].state.runningAtMs = Date.now() - 1500
  const { jobs: rows } = await b.overview()
  const job = rows.find((j) => j.id === jobs[0].id)
  assert.equal(job.status, 'running')
  assert.equal(runTime(job), jobs[0].state.runningAtMs)
  assert.equal(job.last, jobs[0].state.lastRunAtMs)
  assert.equal(runTime({ ...job, running: undefined }), 0)
})
test('newest runs first, nearest plans first, paired by job with distinct keys', () => {
  const data = [
    { id: 'a', enabled: true, last: 50, status: 'ok', next: 130 },
    { id: 'b', enabled: true, last: 45, status: 'error', next: 110 },
    { id: 'c', enabled: true, last: 1, status: 'running', running: 90, next: 95 },
    { id: 'd', enabled: false, last: 38, status: 'ok', next: 105 },
    { id: 'e', enabled: true, next: 90 },
    { id: 'f', enabled: true, next: 120 },
  ]
  const rows = schedule(data, 100)
  assert.deepEqual(
    rows.map((r) => r.id),
    ['j:c', 'j:a', 'j:b', 'j:d', 'next:b', 'next:f', 'next:a', 'next:e'],
  )
  assert.deepEqual(
    rows.map((r) => r.state),
    ['running', 'ok', 'error', 'ok', 'planned', 'planned', 'planned', 'stale'],
  )
  assert.equal(rows[1].job, rows[6].job)
  assert.equal(schedule(data, 115).find((r) => r.id === 'next:b').state, 'stale')
  assert.equal(data[0].id, 'a')
})
test('display common schedules without guessing custom expressions or dropping time zones', () => {
  assert.equal(planLabel('每 60.0 分钟'), '每小时')
  assert.equal(planLabel('每 90.0 分钟'), '每 90 分钟')
  assert.equal(planLabel('0 8 * * 5 · Asia/Shanghai'), '每周五 08:00 · Asia/Shanghai')
  assert.equal(planLabel('15 9 * * 1-5'), '周一至周五 09:15')
  assert.equal(planLabel('*/5 0 * * *'), '*/5 0 * * *')
  assert.equal(relative(91000, 0), '2 分钟后')
})
test('undated or disabled jobs remain reachable without inventing timestamps', () => {
  const rows = schedule(
    [
      { id: 'a', enabled: false, next: 101 },
      { id: 'b', enabled: true, next: Infinity, last: -1 },
    ],
    100,
  )
  assert.deepEqual(
    rows.map((r) => [r.state, r.at, r.plan]),
    [
      ['paused', 0, false],
      ['unscheduled', 0, false],
    ],
  )
})
test('ignore late events from a previous run and invalid times', () => {
  const session = { updated: 10, started: 30 }
  assert.equal(latest(session, { received: 40 }), 40)
  assert.equal(latest(session, { received: 29 }), 10)
  assert.equal(latest(session, { received: Infinity }), 10)
})
test('labels use local calendar days over the year boundary and handle imminent runs', () => {
  const now = new Date(2026, 0, 1, 0, 0, 30).getTime()
  assert.match(dayLabel(now - 60000, now), /^昨天 +2025\/12\/31$/)
  assert.match(dayLabel(now + 86400000, now), /^明天 +01\/02$/)
  assert.equal(dayLabel(0, now), '时间未提供')
  assert.equal(relative(now + 25000, now), '即将开始')
  assert.equal(relative(now - 3 * 60000, now), '3 分钟前')
  assert.equal(relative(now + 86400000, now), '1 天后')
})
