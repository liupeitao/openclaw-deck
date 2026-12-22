export const realms = [
  {
    id: 'academy',
    name: '问津书院',
    code: 'ACADEMY',
    x: -258,
    z: -329,
    y: 48,
    color: '#ffe0a2',
    info: '学院 · 拆读 Git 仓库，循迹读源码',
    radius: 90,
  },
  {
    id: 'bounties',
    name: '云阙关',
    code: 'BOUNTY',
    x: 269,
    z: -319,
    y: 21,
    color: '#ff9676',
    info: '悬赏令 · 小西 / GitLab / Gitee · Issue PR 工作',
    radius: 75,
  },
  {
    id: 'range',
    name: '鸣镝泽',
    code: 'RANGE',
    x: 38,
    z: 354,
    y: 13,
    color: '#75f1db',
    info: '游艺场 · 飞靶射击，挑战连击纪录',
    radius: 66,
  },
] as const
export type Realm = (typeof realms)[number]['id']
export const gateZ = 32
export function nearGate(x: number, y: number, z: number) {
  return realms.find((d) => Math.hypot(x - d.x, z - d.z - gateZ, y - d.y - 4) < 19)?.id
}
