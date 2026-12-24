import { test } from 'node:test'
import assert from 'node:assert/strict'
import { skyAt, skyLabel, skyMode, skyModes, nextSky } from '../src/skyTime.ts'

test('automatic sky follows wall time, including clock jumps and twilight boundaries', () => {
  const local = (h, m = 0) => skyAt('local', new Date(2026, 11, 24, h, m).getTime())
  assert.equal(skyMode(undefined), 'local')
  assert.equal(skyMode('toString'), 'local')
  assert.equal(local(12).day, 1)
  assert.equal(local(6, 30).twilight, 1)
  assert.equal(local(6, 30).dusk, 0)
  assert.equal(local(18, 30).dusk, 1)
  for (const [h, phase] of [
    [4, 'night'],
    [5, 'dawn'],
    [8, 'day'],
    [17, 'dusk'],
    [20, 'night'],
    [0, 'night'],
  ]) {
    assert.equal(local(h).phase, phase)
  }
  for (let n = 0; n < 1440; n++) {
    const { day, twilight, dusk } = local(0, n)
    assert.ok(day >= 0 && twilight >= 0 && day + twilight <= 1 && dusk <= twilight)
  }
})
test('fixed skies stay fixed and the two-minute preview returns to the same phase', () => {
  for (const m of skyModes) {
    if (m !== 'local' && m !== 'cycle') assert.deepEqual(skyAt(m, 1), skyAt(m, 43200000))
    assert.ok(skyModes.includes(nextSky(m)))
  }
  assert.equal(nextSky('cycle'), 'local')
  assert.equal(skyAt('cycle', 0).phase, 'night')
  assert.equal(skyAt('cycle', 60000).phase, 'day')
  assert.equal(skyLabel('cycle', 60000), skyLabel('cycle', 180000))
})
