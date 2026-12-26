import { createHash } from 'node:crypto'
import { basename, join } from 'node:path'
import { homedir } from 'node:os'
import { checkFiles, maxBytes, maxCount, mimeFor } from './formats.mjs'
import { Library } from './library.mjs'

const cap = 24 * 1024 * 1024
const managed =
  /^media:\/\/(inbound|outbound)\/([\p{L}\p{M}\p{N}_. -]*[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:\.[\w-]{1,14})?)$/iu
const safeName = (v) =>
  typeof v === 'string'
    ? basename(v)
        .replace(/[\x00-\x1f]/g, '')
        .slice(0, 240)
    : ''
const token = (key) => createHash('sha256').update(key).digest('hex').slice(0, 32)
const namedVideo = /^[\p{L}\p{N}_-][\p{L}\p{M}\p{N}_. -]{0,222}\.(?:mp4|webm|mov)$/iu
const mediaRoot = () => join(process.env.OPENCLAW_STATE_DIR || join(homedir(), '.openclaw'), 'media')
function managedFile(input, projected = false) {
  if (typeof input !== 'string' || input.length > 2048) return
  const path = input.replace(/^file:\/\/(?:localhost)?(?=\/)/i, '').replace(/^~(?=\/)/, homedir())
  const root = mediaRoot() + '/'
  const link = path.startsWith(root) ? 'media://' + path.slice(root.length) : path
  let canonical = link.replace(/^\/(?:__openclaw__\/)?media\/(inbound|outbound)\//i, 'media://$1/')
  if (canonical.includes('%')) {
    try {
      canonical = decodeURIComponent(canonical)
    } catch {
      return
    }
  }
  // A named delivery is accepted only from the gateway's attachment projection.
  const outbound = 'media://outbound/'
  const name = projected && canonical.startsWith(outbound) && canonical.slice(outbound.length)
  const match = managed.exec(canonical) || (name && namedVideo.test(name) && [canonical, 'outbound', name])
  if (!match) return
  return {
    base: join(mediaRoot(), match[1].toLowerCase()),
    name: match[2],
    path: 'deck-media:' + token(canonical),
  }
}
export function mediaLink(input) {
  return managedFile(input)?.path
}
export function prepareUploads(files) {
  if (files === undefined) return
  if (!Array.isArray(files) || files.length > maxCount) throw Error('附件列表无效')
  let total = 0
  const uploads = files.map((f) => {
    if (
      !f ||
      typeof f.content !== 'string' ||
      f.content.length > Math.ceil(maxBytes / 3) * 4 ||
      typeof f.fileName !== 'string'
    )
      throw Error('附件数据无效')
    const data = Buffer.from(f.content, 'base64')
    total += data.length
    if (total > maxBytes || data.toString('base64') !== f.content) throw Error('附件过大或编码无效')
    const mimeType = mimeFor(f.fileName)
    return {
      type: mimeType.startsWith('image/') ? 'image' : 'file',
      fileName: f.fileName,
      mimeType,
      content: f.content,
      size: data.length,
    }
  })
  checkFiles(uploads.map((f) => ({ name: f.fileName, size: f.size })))
  return uploads.map(({ size, ...f }) => f)
}
export function asFile(name, mime, buf) {
  if (!buf.length || buf.length > cap) throw Error('文件为空或超过 24 MiB 预览限制')
  name = safeName(name) || '附件'
  const known = mimeFor(name)
  const specific = String(mime || '')
    .split(';')[0]
    .toLowerCase()
  const type =
    known || (/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(specific) ? specific : 'application/octet-stream')
  if (!known) {
    const suffix = ['doc', 'docx', 'xls', 'xlsx', 'pptx', 'pdf', 'mp4', 'png', 'jpg'].find(
      (ext) => mimeFor('file.' + ext) === type,
    )
    if (suffix) name += '.' + suffix
  }
  const binary =
    /^(image\/(png|jpeg|webp|gif|avif)|video\/(mp4|webm|quicktime)|audio\/(wav|ogg|mp4|mpeg)|application\/pdf)$/.test(
      type,
    ) || /\.(?:docx?|pptx?|xlsx?|od[tsp])$/i.test(name)
  if (!binary && buf.includes(0)) throw Error('未识别的二进制格式')
  return {
    name: safeName(name),
    size: buf.length,
    mime: binary ? known || type : 'text/plain',
    base64: binary,
    content: binary ? buf.toString('base64') : buf.subarray(0, 480000).toString('utf8'),
    truncated: !binary && buf.length > 480000,
  }
}
// Keep only display metadata on the wire. The private fields below are rebuilt
// from this session's own gateway response whenever the user opens a file.
function mediaEntries(m) {
  const entries = new Map()
  const projected = Array.isArray(m?.__openclaw?.media) ? m.__openclaw.media : []
  const parts = Array.isArray(m?.content) ? m.content : []
  function add(item, projection) {
    if (!item || entries.size >= 24) return
    let id = typeof item.artifactId === 'string' && item.artifactId.length <= 512 && item.artifactId
    const mime = String(item.mimeType || item.contentType || item.source?.media_type || '')
      .split(';')[0]
      .toLowerCase()
    const url =
      item.url ||
      item.source?.url ||
      item.image_url?.url ||
      (typeof item.image_url === 'string' ? item.image_url : undefined)
    const managed = managedFile(url, projection) || managedFile(item.path, projection)
    if (!id && projection && typeof url === 'string') {
      const match =
        /^\/api\/chat\/media\/outgoing\/[^/]+\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\/full(?:\?|$)/i.exec(
          url,
        )
      if (match && (item.kind === 'video' || mime.startsWith('video/')))
        id = 'artifact_managed_media_' + match[1]
    }
    let data = item.data || item.source?.data
    let type = mime
    if (!data && typeof url === 'string' && url.startsWith('data:image/')) {
      const match = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,/i.exec(url)
      if (match) {
        type = match[1].toLowerCase()
        data = url.slice(match[0].length)
      }
    }
    const inline = typeof data === 'string' && data.length && data.length <= cap * 1.35 && data
    const ext =
      { 'image/jpeg': 'jpg', 'application/pdf': 'pdf', 'video/mp4': 'mp4' }[type] ||
      type.split('/')[1] ||
      'bin'
    const name =
      safeName(
        item.fileName ||
          item.filename ||
          item.name ||
          item.label ||
          managed?.name ||
          item.path ||
          (!id && !inline && typeof url === 'string' && url.length <= 2048 ? url : ''),
      ) || '附件.' + ext
    let path
    if (id) path = 'deck-artifact:' + token(id)
    else if (managed) path = managed.path
    else if (inline) path = 'deck-media:' + token(inline)
    else {
      path = item.path || url
      if (!projection && !item.path && !item.url && !item.source?.url) return
      if (
        typeof path !== 'string' ||
        !path ||
        path.length > 2048 ||
        /^(?!file:|sandbox:)[a-z][a-z\d.+-]*:|^\/\/|^\/(?:__openclaw__|api)\//i.test(path)
      )
        return
    }
    if (!entries.has(path))
      entries.set(path, {
        file: {
          name,
          path,
          mime: mimeFor(name) || type,
          size: inline ? Buffer.byteLength(inline, 'base64') : (item.sizeBytes ?? item.size),
        },
        id,
        managed,
        inline,
      })
  }
  for (const item of projected.slice(0, 24)) add(item, true)
  for (const part of parts)
    if (part?.type === 'attachment') add(part.attachment || part, false)
    else if (['image', 'image_url', 'input_image', 'file', 'document', 'video', 'audio'].includes(part?.type))
      add(part, false)
  return [...entries.values()]
}

export function outboundVideo(path) {
  const root = join(mediaRoot(), 'outbound') + '/'
  return path.startsWith(root) && namedVideo.test(path.slice(root.length))
}
export function messageFiles(m) {
  const files = mediaEntries(m).map(({ file }) => file)
  if (m.role !== 'assistant') return files
  // Older history can contain only a MEDIA line. It is a reference, never a file grant.
  const body =
    typeof m.content === 'string'
      ? m.content
      : Array.isArray(m.content)
        ? m.content.map((p) => p?.text || '').join('\n')
        : m.text
  if (typeof body !== 'string' || !/\.(mp4|webm|mov)/i.test(body)) return files
  for (const raw of body.split('\n')) {
    if (files.length >= 24) break
    const path = raw
      .trim()
      .replace(/^MEDIA:\s*/i, '')
      .replace(/^`([^`]+)`$/, '$1')
      .replace(/^\[[^\]]+\]\(([^)]+)\)$/, '$1')
      .replace(/^file:\/\//i, '')
      .replace(/^~(?=\/)/, homedir())
    if (!outboundVideo(path)) continue
    const name = basename(path)
    const existing =
      files.find((f) => f.name === name || f.path === path) ||
      (files.length === 1 && files[0].name === '附件.mp4' && !files[0].line && files[0].mime === 'video/mp4'
        ? files[0]
        : undefined)
    if (existing) {
      existing.name = name
      existing.line = raw.trim()
    } else files.push({ name, path, mime: mimeFor(name), line: raw.trim() })
  }
  return files
}

async function inventory(client, s, outputsOnly = false) {
  const res = await client.request('artifacts.list', {
    sessionKey: s.key,
    agentId: s.row.agent,
    ...(outputsOnly ? { messageRole: 'assistant' } : {}),
  })
  const attachments = res.attachments
  if (attachments?.sessionId && s.sid && attachments.sessionId !== s.sid)
    throw Error('会话已切换，请重新打开')
  const rows = new Map()
  for (const a of (res.artifacts || []).slice(0, 200)) {
    if (outputsOnly && a?.messageRole && a.messageRole !== 'assistant') continue
    if (a?.download?.mode === 'unsupported' || typeof a?.id !== 'string' || !a.id || a.id.length > 512)
      continue
    const path = 'deck-artifact:' + token(a.id)
    rows.set(path, {
      file: {
        path,
        name: safeName(a.fileName || a.filename || a.title) || '附件',
        mime: a.mimeType,
        size: a.sizeBytes,
        seq: a.messageSeq,
      },
      id: a.id,
    })
  }
  // Files on older pages may only appear in the gateway's attachment index.
  if (!outputsOnly && Array.isArray(attachments?.messages))
    for (const msg of attachments.messages) {
      for (const entry of mediaEntries(msg)) {
        if (!entry.file.path.startsWith('deck-')) continue
        entry.file.seq = msg.__openclaw?.seq
        if (!rows.has(entry.file.path)) rows.set(entry.file.path, entry)
      }
    }
  return rows
}
export async function artifacts(client, s, outputsOnly = false) {
  return [...(await inventory(client, s, outputsOnly)).values()].map(({ file }) => file)
}

export async function readMedia(
  client,
  s,
  path,
  getHistory = () =>
    client.request('chat.history', {
      sessionKey: s.key,
      agentId: s.row.agent,
      limit: 100,
      toolResultMaxChars: 24000,
      maxBytes: 500000,
    }),
  thumbnail = false,
) {
  if (s.blocked) throw Error('网关禁止读取该会话工作区。')
  const artifact = path.startsWith('deck-artifact:')
  let entry
  // Prefer the original page for uploads. For generated files look up the
  // stable artifact id, never a transient WebUI URL or arbitrary remote URL.
  const lookup = async () => {
    const history = await getHistory()
    const sid = history?.sessionInfo?.sessionId || history?.sessionId
    if (s.sid && sid && sid !== s.sid) throw Error('会话已切换，请重新打开')
    if (history?.kind === 'reset' || history?.windowReset) throw Error('会话历史已变化，请重新打开')
    for (const msg of history?.messages || []) {
      const found = mediaEntries(msg).find((e) => e.file.path === path)
      if (found) return found
    }
  }
  const indexed = async () => {
    try {
      return (await inventory(client, s)).get(path)
    } catch (e) {
      if (/会话已切换|无权|拒绝|forbidden|unauthorized|denied/i.test(e.message)) throw e
    }
  }
  entry = artifact ? (await indexed()) || (await lookup()) : (await lookup()) || (await indexed())
  if (!entry) throw Error('附件已过期或已不在该会话的记录中')
  return downloadEntry(client, s, entry, thumbnail)
}

// The caller has verified the message reference. A matching inventory entry
// already binds the download to this session, so do not list all artifacts twice.
export async function videoArtifact(client, s, seq, name) {
  if (s.blocked || !Number.isSafeInteger(seq)) return
  let files
  try {
    files = await inventory(client, s, true)
  } catch (e) {
    if (/unsupported|unknown method|not implemented|method not found/i.test(e.message)) return
    throw e
  }
  const exact = [...files.values()].filter(({ file }) => file.seq === seq && file.name === name)
  if (exact.length > 1) throw Error('此消息包含多个同名视频，请从会话附件选择')
  if (exact.length === 1) return downloadEntry(client, s, exact[0], false)
}
async function downloadEntry(client, s, entry, thumbnail) {
  const { file, inline, managed, id } = entry
  if (file.size > cap) throw Error('附件超过 24 MiB 预览限制')
  const thumb = thumbnail && file.mime?.startsWith('image/')
  if (id) {
    const params = { sessionKey: s.key, agentId: s.row.agent, artifactId: id }
    const download = async (http) => {
      const payload = { ...params, ...(http ? { transport: 'http' } : {}) }
      if (!thumb) return client.request('artifacts.download', payload)
      try {
        return await client.request('artifacts.download', { ...payload, previewWidth: 720 })
      } catch (e) {
        if (!/previewWidth/i.test(e.message) || !/unexpected|unknown|unsupported|invalid/i.test(e.message))
          throw e
        return client.request('artifacts.download', payload)
      }
    }
    let grant = await download(true)
    const read = async (r) => {
      if (r.artifact?.id && r.artifact.id !== id) throw Error('附件版本已变化')
      if (r.encoding === 'base64' && r.data) return Buffer.from(r.data, 'base64')
      return client.readArtifact(r.url, cap, s.key)
    }
    let bytes
    try {
      bytes = await read(grant)
    } catch (e) {
      if (!grant?.url || /版本已变化|超过/.test(e.message)) throw e
      grant = await download(false)
      bytes = await read(grant)
    }
    return asFile(grant.filename || file.name, grant.mimeType || file.mime || grant.artifact?.mimeType, bytes)
  }
  if (managed) {
    try {
      const data = await Library.readUpload(managed.base, managed.name)
      return { ...data, name: file.name, local: undefined }
    } catch (e) {
      if (!inline) {
        if (e.code === 'ENOENT') throw Error('会话中仍有附件记录，但托管文件已移动或过期。')
        throw e
      }
    }
  }
  if (inline) return asFile(file.name, file.mime, Buffer.from(inline, 'base64'))
  throw Error('当前会话没有可读取的附件内容')
}
