import { homedir, cpus, totalmem, freemem, uptime, loadavg, arch, platform } from 'node:os'
import { basename, extname, isAbsolute, resolve, relative, join, sep, delimiter } from 'node:path'
import { open, opendir, realpath, lstat, statfs } from 'node:fs/promises'
import { constants as C } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const run = promisify(execFile)
const denied =
  /^(?:\.|node_modules$|__pycache__$|credentials?(?:\.|$)|secrets?(?:\.|$)|passwords?(?:\.|$)|id_(?:rsa|ed25519|ecdsa|dsa)|openclaw\.json$|(?:access|auth|api)[_-]?(?:token|key)\b)|\.(?:key|pem|pfx|p12|kdbx|keystore|gpg|env|sqlite\d?|db|ovpn|jks)$/i
const supported =
  /\.(mdx?|markdown|txt|log|html?|json[l5]?|toml|xml|ya?ml|csv|tsv|tsx?|[cm]?jsx?|png|jpe?g|gif|webp|avif|pdf|py|rs|go|sh|css|scss|less|zig|java|cpp|h|c|hpp|kt|sql|vue|svelte|rb|php|swift|dart|gd|tscn|lua|tex|ini|svg|rtf|ipynb|docx?|pptx?|xlsx?|od[tsp]|mp3|wav|ogg|m4a|mp4|webm|mov)$/i
const types = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  pdf: 'application/pdf',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  webm: 'video/webm',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
}
const markers = [
  '.git',
  'package.json',
  'pyproject.toml',
  'Cargo.toml',
  'go.mod',
  'project.godot',
  'pom.xml',
  'build.gradle',
  'CMakeLists.txt',
  'requirements.txt',
  'composer.json',
  'pubspec.yaml',
  'Package.swift',
]
const cap = 12 * 1024 * 1024
export const canList = (n) => n.length <= 255 && !denied.test(n) && !/[\\\x00-\x1f]/.test(n)
const within = (base, path) => path === base || path.startsWith(base + sep)
const miss = '不在已开放的目录内，或该文件受保护。可用“选择本机文件”手动预览。'
const bad = () => {
  throw Error(miss)
}
export function expand(path, home = homedir()) {
  if (typeof path !== 'string' || !path.trim() || path.length > 4096 || /[\\\x00-\x1f]/.test(path)) bad()
  const value = path
    .trim()
    .replace(/^file:\/\/(?:localhost)?(?=\/)/i, '')
    .replace(/^sandbox:/i, '')
    .replace(/^~(?=\/)/, home)
  if (value.split('/').includes('..') || /^\/\//.test(value)) bad()
  return value
}
export class Library {
  constructor(home = homedir(), extra = process.env.DECK_LIBRARY_ROOTS || '') {
    this.home = home
    // Installation files never appear as browse, project, search or hint roots.
    this.gitInstall = join(home, '.openclaw', 'git-install')
    this.bases = [
      ...new Set([
        ...[
          'Projects',
          'mytasks',
          'projects',
          'workspace',
          'Code',
          'AndroidStudioProjects',
          'Documents',
          'Desktop',
          'Downloads',
          'Pictures',
          'Music',
          'Videos',
          '项目',
          '文档',
          '下载',
          '桌面',
          '图片',
          '视频',
        ].map((n) => join(home, n)),
        ...extra
          .split(delimiter)
          .filter(isAbsolute)
          .map((p) => resolve(p))
          .filter((p) => p !== '/' && p !== home && !p.split('/').some((s) => s.startsWith('.'))),
      ]),
    ]
  }
  accepts(input) {
    const path = expand(input, this.home)
    return isAbsolute(path) && this.bases.some((root) => within(root, resolve(path)))
  }
  isInstallPath(path) {
    return within(this.gitInstall, path)
  }
  async #bundle(path) {
    // Only the active install alias may resolve through a symlink. Pin its
    // canonical target before applying the normal file and descriptor checks.
    const alias = join(this.gitInstall, 'openclaw')
    const releases = join(this.gitInstall, 'releases')
    const active = await realpath(alias).catch(() => null)
    if (!active) throw Error('找不到当前 OpenClaw 安装目录，请检查是否已更新或移动。')
    if (active !== alias && !/^[a-zA-Z0-9_-]+\/openclaw$/.test(relative(releases, active))) bad()
    const base = join(active, 'dist')
    const prefix = join(alias, 'dist')
    const full = within(prefix, path) ? join(base, relative(prefix, path)) : path
    if (!within(base, full) || !/\.[cm]?js$/i.test(full))
      throw Error('仅可预览当前 OpenClaw 安装版本 dist 目录内的 JavaScript 文件。')
    return { full, base }
  }
  async entry(input, kind) {
    const path = expand(input, this.home)
    if (!isAbsolute(path)) bad()
    const requested = resolve(path)
    const bundle = kind === 'file' && this.isInstallPath(requested)
    const { full, base } = bundle
      ? await this.#bundle(requested)
      : {
          full: requested,
          base: this.bases.find((b) => within(b, requested)),
        }
    if (
      !base ||
      relative(base, full)
        .split(sep)
        .some((n) => !canList(n))
    )
      bad()
    const norm = await realpath(full).catch(() => null)
    if (!norm && bundle) throw Error('当前安装版本中找不到这份脚本。升级后文件名可能已改变，请使用新链接。')
    if (!norm) throw Error('找不到该文件或目录，请确认原路径仍存在。')
    if (norm !== full) bad()
    const stat = await lstat(full)
    if (kind === 'dir' ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1) bad()
    return { full, stat, base, requested, bundle }
  }
  async roots() {
    const out = []
    for (const base of this.bases) {
      const e = await this.entry(base, 'dir').catch(() => null)
      if (e) out.push({ name: basename(base), path: base, dir: true, updated: e.stat.mtimeMs })
    }
    return { items: out }
  }
  async list({ path, search = '', offset = 0 }) {
    if (!path) return this.roots()
    const { full, base } = await this.entry(path, 'dir')
    if (!Number.isSafeInteger(offset) || offset < 0 || typeof search !== 'string' || search.length > 150)
      bad()
    const q = search.trim().toLowerCase(),
      queue = [full],
      matched = []
    let visited = 0,
      partial = false
    const limit = q ? 180 : 1
    let scanned = 0
    while (queue.length && visited++ < limit) {
      const parent = queue.shift()
      const safe = await this.entry(parent, 'dir').catch(() => null)
      if (!safe) continue
      const dir = await opendir(parent).catch(() => null)
      if (!dir) {
        if (parent === full) throw Error('该目录不可读')
        continue
      }
      for await (const d of dir) {
        if (++scanned > 14000) {
          partial = true
          break
        }
        if (!canList(d.name) || (!d.isDirectory() && !d.isFile())) continue
        const target = join(parent, d.name)
        if (q && d.isDirectory() && queue.length < 600) queue.push(target)
        if (q && !d.name.toLowerCase().includes(q)) continue
        matched.push({ path: target, name: d.name, dir: d.isDirectory(), sub: relative(full, parent) })
      }
      if (partial) break
    }
    matched.sort(
      (a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, 'zh', { numeric: true }),
    )
    const items = await Promise.all(
      matched.slice(offset, offset + 120).map(async (item) => {
        const stat = await lstat(item.path).catch(() => null)
        return stat && (item.dir ? stat.isDirectory() : stat.isFile() && stat.nlink === 1)
          ? { ...item, size: stat.size, updated: stat.mtimeMs }
          : null
      }),
    )
    return {
      path: full,
      root: base,
      items: items.filter(Boolean),
      total: matched.length,
      partial: partial || queue.length > 0,
      next: offset + 120 < matched.length ? offset + 120 : null,
    }
  }
  async projects() {
    const roots = (await this.roots()).items.filter(
      (i) => !/^(Downloads|Pictures|Music|Videos|下载|图片|视频)$/.test(i.name),
    )
    const queue = roots.map((r) => [r.path, 0]),
      items = []
    let count = 0
    while (queue.length && count++ < 400) {
      const [path, depth] = queue.shift()
      const e = await this.entry(path, 'dir').catch(() => null)
      if (!e) continue
      const dir = await opendir(path).catch(() => null)
      if (!dir) continue
      const keys = [],
        dirs = []
      let seen = 0
      for await (const d of dir) {
        if (d.isSymbolicLink()) continue
        if (markers.includes(d.name)) keys.push(d.name)
        if (
          d.isDirectory() &&
          canList(d.name) &&
          !['venv', 'target', 'dist', 'build', 'coverage', 'vendor'].includes(d.name)
        )
          dirs.push(d.name)
        if (++seen > 750) break
      }
      if (keys.length)
        items.push({
          name: basename(path),
          path,
          dir: true,
          updated: e.stat.mtimeMs,
          sub:
            keys
              .filter((k) => k !== '.git')
              .slice(0, 2)
              .join(' · ') || 'Git',
        })
      if (!keys.length && depth < 3) for (const d of dirs.slice(0, 80)) queue.push([join(path, d), depth + 1])
    }
    items.sort((a, b) => b.updated - a.updated)
    return { items, partial: queue.length > 0 }
  }
  static async readUpload(base, name) {
    if (!canList(name) || basename(name) !== name) bad()
    const reader = new Library(base, '')
    reader.bases = [base]
    return reader.read(join(base, name), 24 * 1024 * 1024)
  }
  async read(path, maximum = cap) {
    const { full, stat, requested, bundle } = await this.entry(path, 'file')
    const name = basename(full),
      ext = extname(full).slice(1).toLowerCase()
    const meta = {
      name,
      local: requested,
      bundle,
      size: stat.size,
      base64: false,
      mime: 'text/plain',
      content: '',
    }
    if (stat.size > maximum)
      return { ...meta, notice: '大于 ' + maximum / 1048576 + ' MiB，请在文件管理器中查看。' }
    const handle = await open(full, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK)
    try {
      const current = await handle.stat()
      if (
        !current.isFile() ||
        current.nlink !== 1 ||
        current.ino !== stat.ino ||
        current.dev !== stat.dev ||
        (await realpath('/proc/self/fd/' + handle.fd)) !== full
      )
        bad()
      const buf = Buffer.alloc(Math.min(stat.size, maximum))
      let off = 0
      while (off < buf.length) {
        const { bytesRead } = await handle.read(buf, off, buf.length - off, null)
        if (!bytesRead) break
        off += bytesRead
      }
      const data = buf.subarray(0, off)
      if (types[ext] || /^(docx?|pptx?|xlsx?|od[tsp])$/.test(ext))
        return {
          ...meta,
          mime: types[ext] || 'application/octet-stream',
          base64: true,
          content: data.toString('base64'),
        }
      if (data.includes(0) || (!supported.test(name) && data.length > 200000))
        return { ...meta, notice: '该格式需要在本机应用中查看。' }
      return { ...meta, content: data.subarray(0, 480000).toString('utf8'), truncated: data.length > 480000 }
    } finally {
      await handle.close()
    }
  }
  async reveal(path, dir = false) {
    const { full } = await this.entry(path, dir ? 'dir' : 'file')
    const url = pathToFileURL(full).href
    try {
      await run(
        'gdbus',
        [
          'call',
          '--session',
          '--dest',
          'org.freedesktop.FileManager1',
          '--object-path',
          '/org/freedesktop/FileManager1',
          '--method',
          'org.freedesktop.FileManager1.' + (dir ? 'ShowFolders' : 'ShowItems'),
          JSON.stringify([url]),
          "''",
        ],
        { timeout: 4200 },
      )
    } catch {
      throw Error('系统文件管理器未响应，可以复制路径手动定位。')
    }
    return { ok: true }
  }
  async metrics() {
    const d = await statfs(this.home)
    const cpu = cpus()
    return {
      os: platform() + ' · ' + arch(),
      cores: cpu.length,
      load: loadavg()[0],
      ram: totalmem(),
      free: freemem(),
      disk: d.blocks * d.bsize,
      available: d.bavail * d.bsize,
      uptime: uptime(),
    }
  }
}
