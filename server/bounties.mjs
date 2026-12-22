import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeFeed } from './feed.mjs'

const dir = fileURLToPath(new URL('../.local/', import.meta.url))
const providers = new Map()
// Only server code can register a driver. Browser requests select an opaque configured source.
export function registerSource(kind, driver, discoverProjects) {
  if (!/^[a-z][a-z0-9-]*$/.test(kind) || providers.has(kind) || typeof driver !== 'function')
    throw Error('任务适配器无效或已注册')
  providers.set(kind, { list: driver, discover: discoverProjects })
}
const visibility = ({ id, name, kind, recent }) => ({ id, name, kind, recent: recent === true })
function fail(message) {
  throw new SourceError(message)
}
class SourceError extends Error {}
const safe = (e) =>
  e instanceof SourceError
    ? e.message
    : e?.name === 'TimeoutError'
      ? '连接超时'
      : '读取失败，请检查网络、登录或字段映射'
async function readJson(response) {
  if (!response.ok) {
    await response.body?.cancel()
    fail(
      response.status === 401 || response.status === 403
        ? '权限不足，请检查本机凭据'
        : '接口返回 HTTP ' + response.status,
    )
  }
  const chunks = []
  let n = 0
  for await (const part of response.body) {
    n += part.length
    if (n > 4096 * 1024) fail('响应超过 4 MiB，请缩小查询范围')
    chunks.push(part)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}
function endpoint(value) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.hash)
    fail('需要无内嵌凭据的 HTTPS 接口')
  return url
}
async function requestFor(config, load) {
  const gitee = config.kind === 'gitee'
  const headers = { Accept: 'application/json' }
  let token
  if (config.credential === 'gitee-cli' && gitee) {
    token = (await readFile(join(homedir(), '.config/gitee/token'), 'utf8')).trim()
  } else if (config.tokenEnv) {
    if (!/^DECK_FEED_[A-Z0-9_]+$/.test(config.tokenEnv)) fail('凭据配置应使用 DECK_FEED_ 环境变量')
    token = process.env[config.tokenEnv]
    if (!token) fail('未设置该来源的凭据环境变量')
  }
  if (token) {
    if (config.kind === 'gitlab') headers['PRIVATE-TOKEN'] = token
    else headers.Authorization = (gitee ? 'token ' : 'Bearer ') + token
  }
  const signal = AbortSignal.timeout(18000)
  return async (url) => {
    if (gitee && url.origin !== 'https://gitee.com') fail('Gitee 仅允许官方域名')
    return readJson(await load(url, { method: 'GET', headers, signal, redirect: 'error' }))
  }
}
async function forge(config, load) {
  const gitee = config.kind === 'gitee'
  const project = String(config.project || '')
  if (
    !project ||
    project.split('/').some((s) => !s || s === '.' || s === '..') ||
    (gitee && project.split('/').length !== 2)
  )
    fail('请检查来源的项目路径')
  const base = gitee
    ? 'https://gitee.com/api/v5/repos/' + project.split('/').map(encodeURIComponent).join('/')
    : endpoint(config.host || 'https://gitlab.com').href.replace(/\/$/, '') +
      '/api/v4/projects/' +
      encodeURIComponent(project)
  const get = await requestFor(config, load)
  const responses = await Promise.allSettled(
    ['issue', 'pr'].map(async (kind) => {
      const items = []
      for (let page = 1; page <= 4; page++) {
        const url = endpoint(base + '/' + (kind === 'issue' ? 'issues' : gitee ? 'pulls' : 'merge_requests'))
        url.search = new URLSearchParams({
          state: gitee ? 'open' : 'opened',
          page: String(page),
          per_page: '50',
          sort: gitee ? 'updated' : 'desc',
          ...(gitee ? { direction: 'desc' } : { order_by: 'updated_at', scope: 'all' }),
        }).toString()
        const data = await get(url)
        if (!Array.isArray(data)) fail('接口没有返回列表')
        items.push(...normalizeFeed(data, { kind, project }).items)
        if (data.length < 50) return { items }
      }
      return { items, partial: true }
    }),
  )
  if (responses.every((r) => r.status === 'rejected')) throw responses[0].reason
  const warnings = []
  const items = responses.flatMap((r, i) => {
    const label = i ? '合并请求' : '问题单'
    if (r.status === 'rejected') {
      warnings.push(label + ' · ' + safe(r.reason))
      return []
    }
    if (r.value.partial) warnings.push(label + ' · 已取前 200 条')
    return r.value.items
  })
  return { items: [...new Map(items.map((t) => [t.key, t])).values()], warning: warnings.join('，') }
}
registerSource('gitee', forge, discover)
registerSource('gitlab', forge)
async function feed(config, load) {
  const get = await requestFor(config, load)
  const data = await get(endpoint(config.endpoint))
  return normalizeFeed(data, config)
}
registerSource('xiaoxi', feed)
registerSource('json', feed)

async function discover(config, request, page) {
  const get = await requestFor(config, request)
  const url = endpoint('https://gitee.com/api/v5/user/repos')
  const since = Date.now() - 30 * 86400000
  url.search = new URLSearchParams({
    page: String(page),
    per_page: '30',
    sort: 'pushed',
    direction: 'desc',
  }).toString()
  const data = await get(url)
  if (!Array.isArray(data)) fail('仓库目录格式无效')
  let older = false
  const projects = []
  for (const repo of data) {
    const time = Date.parse(repo.pushed_at)
    if (!Number.isFinite(time)) continue
    if (time < since) {
      older = true
      continue
    }
    const project = repo.full_name
    if (typeof project === 'string' && project.length < 450) projects.push(project)
  }
  const more = !older && data.length >= 30
  return { projects, next: more && page < 10 ? page + 1 : null, partial: more && page === 10 }
}

export class Bounties {
  constructor({ configFile = join(dir, 'sources.json'), request = fetch, sources } = {}) {
    this.configFile = configFile
    this.request = request
    this.sources = sources
    this.cache = new Map()
    this.pending = new Map()
    this.discovery = new Map()
    this.allowed = new Map()
  }
  async catalog() {
    if (!this.sources) {
      let doc
      try {
        doc = JSON.parse(await readFile(this.configFile, 'utf8'))
      } catch (e) {
        if (e.code === 'ENOENT') return { sources: [] }
        throw Error('无法读取 .local/sources.json，请检查格式')
      }
      this.sources = doc.sources
    }
    if (
      !Array.isArray(this.sources) ||
      this.sources.length > 48 ||
      this.sources.some(
        (s) =>
          !s ||
          !providers.has(s.kind) ||
          (s.recent != null &&
            (typeof s.recent !== 'boolean' || (s.recent && !providers.get(s.kind).discover))) ||
          !/^[-a-z0-9_]{1,60}$/i.test(s.id) ||
          typeof s.id !== 'string' ||
          typeof s.name !== 'string' ||
          !s.name.trim() ||
          s.name.length > 90,
      ) ||
      new Set(this.sources.map((s) => s.id)).size !== this.sources.length
    )
      throw Error('来源配置无效，请核对类型、名称和唯一 ID')
    return { sources: this.sources.map(visibility) }
  }
  async discover({ id, page = 1, fresh = false }) {
    await this.catalog()
    const config = this.sources.find((s) => s.id === id && s.recent === true)
    if (!config || !Number.isInteger(page) || page < 1 || page > 10) throw Error('无效的仓库目录请求')
    const k = id + ':' + page
    const hit = this.discovery.get(k)
    if (hit && !fresh && Date.now() - hit.at < 300000) return hit
    if (!this.pending.has(k))
      this.pending.set(
        k,
        providers
          .get(config.kind)
          .discover(config, this.request, page)
          .then((data) => {
            const result = { ...data, at: Date.now() }
            for (const project of data.projects) this.allowed.set(JSON.stringify([id, project]), result.at)
            this.discovery.set(k, result)
            return result
          })
          .catch((e) => {
            throw Error(safe(e))
          })
          .finally(() => this.pending.delete(k)),
      )
    return this.pending.get(k)
  }
  async list({ id, project, fresh = false }) {
    await this.catalog()
    let config = this.sources.find((s) => s.id === id)
    if (!config) throw Error('未登记的任务来源')
    if (config.recent) {
      const key = JSON.stringify([id, project])
      if (!this.allowed.has(key) || Date.now() - this.allowed.get(key) > 1800000)
        throw Error('请先刷新最近项目')
      config = { ...config, project }
      id = key
    }
    let result = this.cache.get(id)
    if (!result || fresh || Date.now() - result.at > 60000) {
      if (!this.pending.has(id)) {
        const refresh = Promise.resolve()
          .then(() => providers.get(config.kind).list(config, this.request))
          .then((data) => {
            const next = { ...data, at: Date.now() }
            if (this.cache.size >= 340) this.cache.delete(this.cache.keys().next().value)
            this.cache.set(id, next)
            return next
          })
          .catch((e) => {
            const last = this.cache.get(id)
            if (last) return { ...last, stale: true, warning: safe(e) + '，暂时保留上次结果' }
            throw Error(safe(e))
          })
          .finally(() => this.pending.delete(id))
        this.pending.set(id, refresh)
      }
      result = await this.pending.get(id)
    }
    return { ...result, items: result.items.map(({ body, ...item }) => item) }
  }
  async detail({ id, key, project }) {
    if (this.sources?.some((s) => s.id === id && s.recent)) id = JSON.stringify([id, project])
    const item = this.cache.get(id)?.items.find((t) => t.key === key)
    if (!item) throw Error('记录已更新，请刷新列表后重试')
    return item
  }
}
