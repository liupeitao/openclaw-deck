import { test } from 'node:test'
import assert from 'node:assert/strict'
import { round, step, shoot, duration } from '../src/rangePhysics.ts'
test('ballistic arcs, keyboard-perfect hits, gold bonus and time boundary', () => {
  const r = round()
  let hits = 0,
    gold = 0
  for (let f = 0; f < duration * 60; f++) {
    step(r, 1 / 60, 1200, 820, () => 0.5)
    for (const d of [...r.discs]) {
      if (d.vy < 0) continue
      assert.ok(d.y > 0.22 && d.y < 0.53)
      const score = shoot(r, d.x, d.y, 1200, 820)
      assert.equal(score.points, (d.gold ? 300 : 150) + Math.min(hits, 10) * 15)
      if (d.gold) gold++
      hits++
    }
  }
  step(r, 1, 1200, 820)
  assert.ok(hits > 28 && gold > 4)
  assert.equal(r.time, duration)
  assert.equal(r.streak, hits)
  assert.equal(r.perfect, hits)
  assert.equal(shoot(r, 0, 0, 1200, 820), null)
  assert.equal(r.shots, hits)
})
test('misses reset streak and the same disc cannot be hit twice', () => {
  const r = round()
  step(r, 0, 380, 790)
  const d = r.discs[0]
  assert.ok(shoot(r, d.x, d.y, 380, 790))
  assert.equal(shoot(r, d.x, d.y, 380, 790), null)
  assert.equal(r.streak, 0)
  assert.equal(r.score, 150)
})
