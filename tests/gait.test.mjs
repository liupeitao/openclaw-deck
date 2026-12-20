import test from 'node:test'
import assert from 'node:assert/strict'
import { GroundPose, thigh, shin, sole, surface } from '../src/gait.ts'

function close(a, b, tol = 1e-6) {
  assert.ok(Math.abs(a - b) < tol, 'expected ' + a + ' to be close to ' + b)
}
for (const speed of [2.85, 8.4]) {
  test('stance feet stay planted on the bridge at ' + speed + ' m/s', () => {
    for (const hz of [24, 60, 120]) {
      const pose = new GroundPose()
      const dt = 1 / hz
      let x = 15
      let same = 0,
        left = 0,
        right = 0
      let last = [null, null]
      for (let i = 0; i < 2 * hz; i++) {
        x += speed * dt
        pose.update(x, 0, speed * dt, 0, dt, 0)
        if (i < hz) continue
        close(pose.yaw, Math.PI / 2)
        for (const [j, l] of pose.legs.entries()) {
          const y = pose.body - thigh * Math.cos(l.upper) - shin * Math.cos(l.upper + l.lower)
          const z = x - thigh * Math.sin(l.upper) - shin * Math.sin(l.upper + l.lower)
          close(y, surface(x, 0) + sole + l.lift)
          if (l.lift === 0) {
            close(l.upper + l.lower + l.ankle, 0)
            if (last[j] != null) {
              close(z, last[j], 0.00001)
              same++
            }
            last[j] = z
            if (j === 0) left++
            else right++
          } else last[j] = null
        }
      }
      assert.ok(same > 3 && left && right)
    }
  })
}
test('facing follows displacement, braking is stationary and a jump tucks both feet', () => {
  const pose = new GroundPose()
  for (const [x, z] of [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
    [1, 1],
  ]) {
    for (let i = 0; i < 80; i++) pose.update(18, 0, x / 30, z / 30, 1 / 60, 0)
    close(Math.sin(pose.yaw), x / Math.hypot(x, z))
    close(Math.cos(pose.yaw), z / Math.hypot(x, z))
  }
  for (let i = 0; i < 80; i++) pose.update(18, 0, 0, 0, 1 / 60, 0)
  const angle = pose.yaw
  for (const leg of pose.legs) {
    close(leg.lift, 0)
    close(leg.forward, 0)
  }
  const stand = pose.body
  pose.update(18, 0, 0, 0, 1 / 60, 1.1)
  assert.ok(pose.legs.every((l) => l.lift > 0.1))
  assert.ok(pose.body > stand + 1)
  pose.update(18, 0, 0, 0, 1 / 60, 0)
  assert.ok(pose.body < stand)
  close(pose.yaw, angle)
})
