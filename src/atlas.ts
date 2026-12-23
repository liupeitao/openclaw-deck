import { realms, gateZ } from './realms'
import { isEngineer } from '../server/codex.mjs'
export const dockNames = {
  station: '星港驿站',
  chain: '开发接力',
  vault: '角色档案',
  missions: '任务追踪',
  orders: '已发指令',
}
export type Dock = keyof typeof dockNames
export const berthZ = 28
export const districts = [
  {
    name: '天穹港',
    code: 'ORBIT',
    dock: 'station' as const,
    x: 0,
    z: -256,
    y: -8,
    color: '#37e1ff',
    info: '穿过五重光环，抵达空港',
  },
  {
    name: '星火工坊',
    code: 'FORGE',
    dock: 'chain' as const,
    x: 274,
    z: -125,
    y: 26,
    color: '#ff7640',
    info: '赤焰熔炉与环形反应堆',
  },
  {
    name: '浮光庭院',
    code: 'GROVE',
    dock: 'vault' as const,
    x: 212,
    z: 225,
    y: 36,
    color: '#f083ff',
    info: '悬浮花园与发光树冠',
  },
  {
    name: '潮汐中枢',
    code: 'TIDAL',
    dock: 'missions' as const,
    x: -205,
    z: 229,
    y: 8,
    color: '#2df8bb',
    info: '量子穹顶与水上高架',
  },
  {
    name: '星轨塔',
    code: 'SPIRE',
    dock: 'orders' as const,
    x: -285,
    z: -121,
    y: 50,
    color: '#9486ff',
    info: '旋转星盘与高空观测塔',
  },
]
export function dockAt(x: number, y: number, z: number) {
  return districts.find((d) => Math.hypot(x - d.x, y - d.y - 4, z - d.z - berthZ) < 12)?.dock
}
export function locationOf(n: number, id?: string) {
  if (id === 'yanzhou') {
    const site = realms[0]
    return { x: site.x - 3.5, z: site.z + gateZ - 4.2, y: site.y + 4, station: site.name }
  }
  const post = id === 'ken' ? 1 : id === 'kitty' ? 4 : id === 'bench' ? 3 : undefined
  const station = post ?? n % districts.length,
    d = districts[station]
  const angle = post == null ? Math.floor(n / districts.length) * 2.399 : -1.22
  const r = post == null ? 17 + 4 * (Math.floor(n / districts.length) % 5) : 22
  return {
    x: d.x + r * Math.sin(angle),
    y: d.y + 2 + Math.floor(n / 25) * 4,
    z: d.z + r * Math.cos(angle),
    station: d.name,
  }
}
export const skins = [
  '#ff5432',
  '#1fc8ff',
  '#ad7aff',
  '#33efaa',
  '#ff9e14',
  '#617bfb',
  '#e666d8',
  '#cee3ff',
  '#e1ef47',
  '#12dbcd',
  '#ff427b',
  '#3490ff',
  '#ffe2ad',
  '#7fffe8',
  '#ed665a',
  '#a584ff',
  '#f4f4f5',
  '#85ce38',
  '#ffa34e',
  '#e4364b',
  '#41f3f5',
  '#5ba5ee',
  '#aaffcc',
  '#da84ed',
  '#e27625',
]
export const frames = ['龙虾', '巡隼', '灵猫', '守卫', '信使', '白鲸', '武士']
export const gates = [
  [-0.5, -9],
  [-4, -3],
  [4, 2],
  [-4, -5],
  [2, 4],
].map(([x, y], i) => ({ x, y, z: -62 - i * 38 }))
export type Trial = { count: number; seconds: number; best: number; guide: string }
export type Flight = {
  gate?: import('./realms').Realm
  walking?: boolean
  dock?: Dock
  hub?: number
  trial?: Trial
  x: number
  z: number
  y: number
  speed: number
  heading: number
  near: string
  range: number
  district: string
  target: string
  distance: number
}

export const hubs = [
  {
    name: '项目大厦',
    en: 'PROJECTS',
    key: 'P',
    x: 77,
    z: 0,
    color: '#40e2ff',
    desc: '项目楼层 · 文件与智能体',
  },
  { name: '文件馆', en: 'ARCHIVE', key: 'O', x: 73, z: -24, color: '#ffb36b', desc: '本机目录 · 搜索与预览' },
  { name: '节点站', en: 'NODES', key: 'N', x: 73, z: 24, color: '#89f7bd', desc: '资源监控 · 连接设备' },
]
export type WorkSite = {
  hub: number
  floor: number
  title: string
  count: number
  focus: string
  item?: string
  action?: string
  cursor?: number
}

// A named role keeps its suit when the Gateway changes roster order.
export function suit(id: string, index: number) {
  if (id === 'yanzhou') return '#6ee5c9'
  return isEngineer(id) ? '#9ebaff' : skins[index % skins.length]
}
