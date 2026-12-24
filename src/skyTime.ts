// The fast cycle is a visual preview. All deadlines and task times still use real time.
export const skies = {
  local: '跟随本机时间',
  dawn: '金色晨曦',
  day: '晴空白昼',
  dusk: '暮色晚霞',
  night: '霓虹夜景',
  cycle: '昼夜演示 · 2 分钟',
}
export type SkyMode = keyof typeof skies
export const skyModes = Object.keys(skies) as SkyMode[]
export const skyMode = (mode: unknown): SkyMode =>
  typeof mode === 'string' && Object.hasOwn(skies, mode) ? (mode as SkyMode) : 'local'
export function nextSky(mode: SkyMode): SkyMode {
  return skyModes[(skyModes.indexOf(mode) + 1) % skyModes.length]
}
function fade(value: number) {
  const n = Math.min(1, Math.max(0, value))
  return n * n * (3 - 2 * n)
}
export function skyAt(mode: SkyMode, timestamp: number) {
  const time = new Date(timestamp)
  const hour =
    mode === 'local'
      ? time.getHours() + time.getMinutes() / 60
      : mode === 'cycle'
        ? (timestamp % 120000) / 5000
        : { night: 0, dawn: 6.5, day: 12, dusk: 18.5 }[mode]
  const phase = hour < 5 || hour >= 20 ? 'night' : hour < 8 ? 'dawn' : hour < 17 ? 'day' : 'dusk'
  // Weights sum to one throughout the two twilight transitions.
  const altitude = Math.min(hour - 5, 20 - hour) / 1.5
  const sun = fade(altitude)
  const day = fade(altitude - 1)
  const twilight = sun - day
  const dusk = hour > 12 ? twilight : 0
  const azimuth = Math.max(-1, Math.min(1, (hour - 12.5) / 6))
  return { phase, day, twilight, dusk, azimuth, hour } as const
}
export function skyLabel(mode: SkyMode, now: number) {
  const phase = skies[skyAt(mode, now).phase]
  return mode === 'local' ? '自动 · ' + phase : mode === 'cycle' ? '演示 · ' + phase : '固定 · ' + phase
}
