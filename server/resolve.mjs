import { join, dirname, isAbsolute, normalize, basename } from 'node:path'
import { artifacts, readMedia, messageFiles, outboundVideo, videoArtifact } from './media.mjs'
import { canList, expand } from './library.mjs'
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
// A basename in a reply often refers to a peer of the linked report. Never
// scan a workspace for it when the message identifies a single directory.
async function workspacePeer(lib, client, params, workspace, name, hints) {
  const paths = new Set()
  let sessionRoot
  for (const hint of (Array.isArray(hints) ? hints : []).slice(0, 12)) {
    let path
    try {
      path = expand(hint, lib.home)
      if (!path.includes('/') || /^[a-z][a-z\d+.-]*:/i.test(path)) continue
      if (isAbsolute(path) && !(workspace && path.startsWith(workspace + '/'))) {
        // The session may be mounted somewhere other than the agent default.
        sessionRoot ??= client
          .request('sessions.files.list', params)
          .then((r) => r.root)
          .catch(() => null)
        const root = await sessionRoot
        if (!root || root === '/') continue
        path = previewPath(path, root)
      } else path = previewPath(path, workspace)
      if (dirname(path) !== '.') paths.add(path)
    } catch {
      /* An unsafe hint cannot grant access. */
    }
  }
  const exact = [...paths].filter((path) => basename(path) === name)
  if (exact.length === 1) return exact[0]
  const dirs = new Set([...paths].map((path) => dirname(path)))
  if (dirs.size === 1) return join([...dirs][0], name)
}
// For an explicit absolute link outside the indexed roots, require a current,
// exact transcript reference. Only the gateway can authorize and read it.
async function mentionedFile(lib, client, s, source, path) {
  if (
    !source ||
    !(path.startsWith(lib.home + '/') || path.startsWith('/tmp/')) ||
    (!outboundVideo(path) && !path.split('/').slice(1).every(canList)) ||
    !/\.[a-z0-9]{1,14}$/i.test(path)
  )
    return false
  const page = await client.request('chat.history', {
    sessionKey: s.key,
    agentId: s.row.agent,
    ...source.edge,
    limit: 100,
    toolResultMaxChars: 24000,
    maxBytes: 500000,
  })
  const sid = page.sessionInfo?.sessionId || page.sessionId
  if (page.kind === 'reset' || page.windowReset || (sid && sid !== s.sid))
    throw Error('会话历史已变化，请重新打开')
  const row = page.messages?.find((m) => m.__openclaw?.id === source.entryId)
  if (!row) return false
  if (outboundVideo(path))
    return (
      row.role === 'assistant' &&
      row.__openclaw?.seq === source.seq &&
      messageFiles(row).some((f) => f.line && f.path === path)
    )
  const text =
    typeof row.content === 'string'
      ? row.content
      : Array.isArray(row.content)
        ? row.content.map((part) => part?.text || part?.arguments?.path || part?.input?.path || '').join('\n')
        : row.text || ''
  const matches = (value) =>
    [
      path,
      'file://' + path,
      ...(path.startsWith(lib.home + '/') ? ['~' + path.slice(lib.home.length)] : []),
    ].some((candidate) => {
      let i = -1
      while ((i = value.indexOf(candidate, i + 1)) >= 0) {
        if (
          (!i || /[\s("'\x60<\[：:]/.test(value[i - 1])) &&
          (!value[i + candidate.length] || /[\s)"'\x60>\]#?:,;，。；]/.test(value[i + candidate.length]))
        )
          return true
      }
      return false
    })
  if (matches(text)) return true
  try {
    return matches(decodeURIComponent(text))
  } catch {
    return false
  }
}
export async function resolvePreview(lib, client, s, workspace, b, source) {
  const raw = expand(b.path, lib.home)
  if (!raw || /^[a-z][a-z\d+.-]*:/i.test(raw)) throw Error('不支持该路径')
  const path = normalize(raw)
  if (outboundVideo(path)) {
    if (s.blocked || !(await mentionedFile(lib, client, s, source, path))) throw Error('视频不属于这条消息')
    // Some releases expose a named video only through the session artifact index.
    const file = await videoArtifact(client, s, source.seq, basename(path))
    return file || preview(client, s, path, workspace, source, true)
  }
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
      try {
        if (!meta?.root || meta.root === '/') throw e
        safe = previewPath(path, meta.root)
      } catch {
        if (!(await mentionedFile(lib, client, s, source, path))) throw e
        return preview(client, s, path, workspace, source, true)
      }
    }
  }
  const siblings = await resolveName(lib, safe, b.hints)
  if (!Array.isArray(siblings)) return siblings
  if (siblings.length > 1) return { choices: siblings }
  if (siblings.length === 1) return lib.read(siblings[0])
  const attempts = new Set()
  if (source && !safe.includes('/')) {
    const peer = await workspacePeer(lib, client, params, workspace, safe, b.hints)
    if (peer) attempts.add(peer)
  }
  attempts.add(safe)
  if (safe.startsWith('workspace/')) attempts.add(safe.slice(10))
  for (const candidate of attempts) {
    try {
      const result = await preview(client, s, candidate, workspace, source)
      return candidate === safe ? result : { ...result, resolved: candidate }
    } catch (e) {
      if (!missing.test(e.message)) throw e
    }
  }
  const name = basename(safe)
  // Never run an unbounded host search. Validate every selected path again on open.
  const [inventory, listed, hist] = await Promise.all([
    artifacts(client, s).catch(() => []),
    client.request('sessions.files.list', { ...params, search: name.slice(0, 120) }).catch(() => null),
    client
      .request('chat.history', {
        sessionKey: s.key,
        agentId: s.row.agent,
        ...source?.edge,
        limit: 100,
        maxBytes: 500000,
      })
      .catch(() => null),
  ])
  const sid = hist?.sessionInfo?.sessionId || hist?.sessionId
  if (hist?.kind === 'reset' || hist?.windowReset || (sid && s.sid && sid !== s.sid))
    throw Error('会话历史已变化，请重新打开')
  // A rewind may reuse the same sequence number on a different branch.
  if (
    safe === name &&
    Number.isSafeInteger(source?.seq) &&
    hist?.messages?.some((m) => m.__openclaw?.id === source.entryId && m.__openclaw.seq === source.seq)
  ) {
    const bound = inventory.filter((file) => file.name === name && file.seq === source.seq)
    if (bound.length === 1) {
      const file = await readMedia(client, s, bound[0].path, async () => hist)
      return { ...file, attachment: true }
    }
  }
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
    if (/^deck-(media|artifact):/.test(target)) {
      const file = await readMedia(client, s, target, async () => hist)
      return { ...file, attachment: true }
    }
    const result = await preview(client, s, target, workspace, source)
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
