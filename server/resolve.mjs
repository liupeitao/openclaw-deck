import { join, dirname, isAbsolute, normalize, basename } from 'node:path'
import { expand } from './library.mjs'
import { preview, previewPath } from './conversation.mjs'

const missing = /session file not found|file not found|文件不存在|找不到该文件|enoent|does not exist/i
const notFound = '没有找到这份文件。请检查文件是否已移动，或从本机选择副本。'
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
  const safe = previewPath(path, workspace)
  const siblings = await resolveName(lib, safe, b.hints)
  if (!Array.isArray(siblings)) return siblings
  if (siblings.length > 1) return { choices: siblings }
  if (siblings.length === 1) return lib.read(siblings[0])
  try {
    return await preview(client, s, path, workspace)
  } catch (e) {
    if (!missing.test(e.message)) throw e
    throw Error(notFound)
  }
}
