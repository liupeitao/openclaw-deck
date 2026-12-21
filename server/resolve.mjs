import { join, dirname, isAbsolute, normalize, basename } from 'node:path'
import { artifacts, readMedia, messageFiles } from './media.mjs'
import { expand } from './library.mjs'
import { preview, previewPath } from './conversation.mjs'

const missing = /(?:session[ _-])?file[ _-]not[ _-]found|文件不存在|找不到该文件|enoent|does not exist/i
function locations(lib, path) {
  const first = path.split('/')[0]
  return lib.bases.filter((b) => basename(b) === first).map((b) => join(dirname(b), path))
}
async function resolveName(lib, path, hints) {
  if (isAbsolute(path) || path.includes('/')) return []
  const dirs = new Set()
  for (const hint of (Array.isArray(hints) ? hints : []).slice(0, 12)) {
    try {
      const normalized = normalize(expand(hint, lib.home))
      if (!normalized.includes('/')) continue
      for (const f of isAbsolute(normalized) ? [normalized] : locations(lib, normalized)) {
        // An existing sibling reference anchors a bounded search. Never scan all user directories.
        const entry = await lib.entry(f, 'file')
        if (dirname(f) !== entry.base) dirs.add(dirname(f))
      }
    } catch {}
  }
  const found = new Set()
  for (const dir of [...dirs].slice(0, 3)) {
    const list = await lib.list({ path: dir, search: path }).catch(() => null)
    if (!list) continue
    for (const f of list.items) if (!f.dir && f.name === path) found.add(f.path)
    if (list.partial || list.next != null) {
      if (found.size) return { choices: [...found], partial: true }
    }
  }
  return [...found]
}
export async function resolvePreview(lib, client, s, workspace, b) {
  const raw = expand(b.path, lib.home)
  if (!raw || /^[a-z][a-z\d+.-]*:/i.test(raw)) throw Error('不支持该路径')
  const path = normalize(raw)
  if (
    isAbsolute(path) &&
    (lib.accepts(path) || lib.isInstallPath(path)) &&
    !(workspace && path.startsWith(workspace + '/'))
  )
    return lib.read(path)
  const localRoots = (!isAbsolute(path) && locations(lib, path)) || []
  if (!isAbsolute(path) && b.base && lib.accepts(b.base)) {
    try {
      return await lib.read(join(b.base, path))
    } catch (e) {
      if (!missing.test(e.message)) throw e
    }
  }
  if (!isAbsolute(path) && localRoots.length === 1) {
    try {
      return await lib.read(localRoots[0])
    } catch (e) {
      if (!missing.test(e.message)) throw e
    }
  }
  if (s.blocked) throw Error('网关禁止读取该会话工作区。')
  const params = { sessionKey: s.key, agentId: s.row.agent, path: '' }
  // A session can have its own project root, distinct from the default agent workspace.
  let safe
  try {
    safe = previewPath(path, workspace)
  } catch (e) {
    if (!isAbsolute(path)) throw e
    if (/^sandbox:\/mnt\/data\//i.test(b.path)) safe = previewPath(path.slice('/mnt/data/'.length))
    else {
      const meta = await client.request('sessions.files.list', params).catch(() => null)
      if (!meta?.root || meta.root === '/') throw e
      safe = previewPath(path, meta.root)
    }
  }
  const siblings = await resolveName(lib, safe, b.hints)
  if (!Array.isArray(siblings)) return siblings
  if (siblings.length > 1) return { choices: siblings }
  if (siblings.length === 1) return lib.read(siblings[0])
  const attempts = new Set([safe])
  if (safe.startsWith('workspace/')) attempts.add(safe.slice(10))
  for (const candidate of attempts) {
    try {
      return await preview(client, s, candidate, workspace)
    } catch (e) {
      if (!missing.test(e.message)) throw e
    }
  }
  const name = basename(safe)
  // Never run an unbounded host search. Validate every selected path again on open.
  const [inventory, listed, hist] = await Promise.all([
    artifacts(client, s).catch(() => []),
    client.request('sessions.files.list', { ...params, search: name.slice(0, 120) }).catch(() => null),
    client.request('chat.history', { sessionKey: s.key, limit: 100, maxBytes: 500000 }).catch(() => null),
  ])
  const options = new Map()
  for (const file of [...inventory, ...(hist?.messages || []).flatMap(messageFiles)]) {
    if (file.name === name && file.path.startsWith('deck-'))
      options.set(
        file.path,
        [
          file.name,
          file.path.startsWith('deck-media:') ? '会话附件' : '产物',
          file.seq ? '消息 #' + file.seq : '',
          file.size ? file.size + ' B' : '',
          '#' + (options.size + 1),
        ]
          .filter(Boolean)
          .join(' · '),
      )
  }
  const rows = listed?.browser?.entries || listed?.files || []
  for (const entry of rows) {
    if ((entry.kind && entry.kind !== 'file') || !entry.path || basename(entry.path) !== name) continue
    try {
      const candidate = previewPath(entry.path, listed.root)
      if (attempts.has(candidate)) continue
      options.set(candidate, candidate)
    } catch {}
  }
  const choices = [...options.keys()]
  const partial = !!(listed?.browser?.truncated || listed?.browser?.hasMore)
  if (choices.length === 1 && !partial) {
    const target = choices[0]
    if (/^deck-(media|artifact):/.test(target)) return readMedia(client, s, target, async () => hist)
    const result = await preview(client, s, target, workspace)
    return { ...result, resolved: target }
  }
  if (choices.length)
    return {
      choices: choices.slice(0, 24),
      labels: Object.fromEntries([...options.entries()].slice(0, 24)),
      partial: partial || choices.length > 24,
    }
  throw Error('当前会话的工作区和附件中未找到「' + name + '」。请核对文件是否已移动或过期。')
}
