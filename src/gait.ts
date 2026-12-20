// The rig faces local +Z. One phase is a complete stride of both feet.
const clamp = (x: number) => Math.min(1, Math.max(0, x))
function smooth(x: number) {
  const n = clamp(x)
  return n * n * (3 - 2 * n)
}
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const TAU = Math.PI * 2
export const thigh = 0.43,
  shin = 0.41,
  sole = 0.128
export function surface(x: number, z: number) {
  if (x >= 53) return -0.31
  if (x > 12.8) return -0.325
  if (x > 10.75 && Math.abs(z) < 4.7) return -0.334
  const d = Math.hypot(x, z) / 0.86
  return 0.202 - 0.114 * smooth((d - 1.82) / 0.88) - 0.458 * smooth((d - 2.7) / 0.88)
}
function leg(side: number) {
  return { side, forward: 0, lift: 0, pitch: 0, upper: 0, lower: 0, ankle: 0, level: 0 }
}
export class GroundPose {
  legs = [leg(-1), leg(1)]
  yaw = 0
  phase = 0
  drive = 0
  run = 0
  air = 0
  body = 0
  twist = 0
  sway = 0
  lift = 0
  landing = 0
  boost = 0
  reset(angle: number) {
    this.yaw = angle
    this.phase = this.drive = this.landing = this.air = this.boost = this.run = 0
  }
  update(x: number, z: number, dx: number, dz: number, dt: number, jump: number, reduced = false) {
    const distance = Math.hypot(dx, dz)
    const speed = dt > 0 ? distance / dt : 0
    const blend = 1 - Math.exp(-dt * 17)
    if (speed > 0.08) {
      const diff = Math.atan2(dx, dz) - this.yaw
      const turn = Math.atan2(Math.sin(diff), Math.cos(diff))
      this.yaw += reduced ? turn : turn * (1 - Math.exp(-dt * 18))
    }
    const lastAir = this.air
    this.air = smooth(jump / 0.55)
    if (this.air < lastAir && jump < 0.24) this.landing = 1
    else this.landing *= Math.exp(-dt * 13)
    this.boost = lerp(this.boost, smooth((speed - 9) / 6), blend)
    this.drive = lerp(this.drive, smooth(speed / 1.6), blend)
    this.run = lerp(this.run, smooth((speed - 3) / 4.5), blend)
    // Keep 90 cm of planted travel. Faster movement shortens the contact
    // fraction instead of dragging the shoe backwards through the ground.
    const contact = lerp(0.54, 0.245, this.run)
    const stride = 0.9 / contact
    if (jump === 0 && speed > 0.025 && speed < 12) this.phase = (this.phase + distance / stride) % 1
    if (this.drive < 0.002) this.phase = 0.02
    const amplitude = this.drive * (1 - this.air) * (1 - this.boost)
    const phase = TAU * (this.phase - contact * 0.5)
    this.twist = Math.sin(phase) * amplitude
    this.sway = Math.cos(phase) * amplitude
    const ground = surface(x, z)
    const landing = reduced ? 0 : this.landing * 0.108
    this.lift = jump + this.boost * 0.53
    const bob = (reduced ? 0 : Math.cos(2 * phase) * (0.054 - 0.117 * this.run)) * amplitude
    const height = 0.863 - 0.067 * amplitude + bob - landing
    let hip = ground + height
    const sin = Math.sin(this.yaw),
      cos = Math.cos(this.yaw)
    for (const f of this.legs) {
      const t = (this.phase + (f.side === 1 ? 0 : 0.5)) % 1
      const swing = clamp((t - contact) / (1 - contact))
      const arc = Math.sin(swing * Math.PI)
      const planted = t < contact
      f.forward =
        (planted ? 0.45 - t * stride : lerp(-0.45, 0.45, smooth(swing))) * amplitude +
        f.side * this.air * 0.22 -
        this.boost * 0.26
      f.lift =
        arc * arc * amplitude * (0.2 + 0.125 * this.run) +
        this.air * (0.24 + f.side * 0.082) +
        this.boost * 0.25
      f.pitch = Math.sin(TAU * swing) * amplitude * 0.29 + this.air * 0.32 + this.boost * 0.55
      // The toe extends farther from its pivot than the heel.
      f.lift = Math.max(f.lift, Math.sin(f.pitch) * (f.pitch > 0 ? 0.44 : -0.22))
      const side = f.side * 0.305
      f.level = surface(x + cos * side + sin * f.forward, z - sin * side + cos * f.forward)
      // Keep the planted ankle reachable when stepping down the central plinth.
      hip = Math.min(hip, f.level + sole + f.lift + Math.sqrt((thigh + shin - 0.003) ** 2 - f.forward ** 2))
    }
    this.body = hip + this.lift
    for (const f of this.legs) {
      const down = Math.max(0.18, hip - f.level - sole - f.lift)
      const reach = Math.min(thigh + shin - 1e-6, Math.hypot(down, f.forward))
      // Analytic two-link IK, positive bend keeps the knee facing forward.
      f.lower = Math.acos((reach * reach - thigh * thigh - shin * shin) / (2 * thigh * shin))
      f.upper =
        -Math.atan2(f.forward, down) - Math.atan2(shin * Math.sin(f.lower), thigh + shin * Math.cos(f.lower))
      f.ankle = f.pitch - f.upper - f.lower
    }
  }
}
