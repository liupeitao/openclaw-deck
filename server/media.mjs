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
const mediaRoot = () => join(process.env.OPENCLAW_STATE_DIR || join(homedir(), '.openclaw'), 'media')
function managedFile(input) {
  if (typeof input !== 'string' || input.length > 2048) return
  const path = input.replace(/^file:\/\/(?:localhost)?(?=\/)/i, '').replace(/^~(?=\/)/, homedir())
  const root = mediaRoot() + '/'
  const link = path.startsWith(root) ? 'media://' + path.slice(root.length) : path
  const match = managed.exec(link)
  if (!match) return
  return {
    base: join(mediaRoot(), match[1].toLowerCase()),
    name: match[2],
    path: 'deck-media:' + token(link),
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
export function messageFiles(m) {
  const entries = []
  for (const item of (Array.isArray(m.__openclaw?.media) ? m.__openclaw.media : []).slice(0, 24)) {
    if (typeof item?.url !== 'string') continue
    const ref = managedFile(item.url)
    const name = safeName(item.fileName || ref?.name || item.path || item.url)
    const path = ref?.path || item.path || item.url
    if (
      !name ||
      typeof path !== 'string' ||
      path.length > 2048 ||
      /^(?!deck-media:|file:|sandbox:)[a-z]+:|^\/\//i.test(path)
    )
      continue
    entries.push({ name, path, size: item.sizeBytes, mime: mimeFor(name) || item.contentType })
  }
  for (const part of Array.isArray(m.content) ? m.content : []) {
    if (entries.length >= 24) break
    const data = part?.data || part?.source?.data
    const mime = part?.mimeType || part?.source?.media_type
    if (
      !['image', 'file', 'document', 'video', 'audio'].includes(part?.type) ||
      typeof data !== 'string' ||
      data.length > cap * 1.35
    )
      continue
    const name =
      safeName(part.fileName || part.name) ||
      '附件.' +
        ({ 'image/jpeg': 'jpg', 'application/pdf': 'pdf', 'video/mp4': 'mp4' }[mime] ||
          String(mime || '').split('/')[1] ||
          'bin')
    entries.push({ name, path: 'deck-media:' + token(data), mime, size: Buffer.byteLength(data, 'base64') })
  }
  return entries
}
export async function artifacts(client, s) {
  const res = await client.request('artifacts.list', { sessionKey: s.key, agentId: s.row.agent })
  return (res.artifacts || [])
    .filter((a) => a.download?.mode !== 'unsupported' && typeof a.id === 'string' && a.id.length <= 512)
    .slice(0, 200)
    .map((a) => ({
      path: 'deck-artifact:' + token(a.id),
      name: safeName(a.fileName || a.filename || a.title) || '附件',
      mime: a.mimeType,
      size: a.sizeBytes,
      seq: a.messageSeq,
      id: a.id,
    }))
}
export async function readMedia(
  client,
  s,
  path,
  getHistory = () =>
    client.request('chat.history', {
      sessionKey: s.key,
      limit: 100,
      toolResultMaxChars: 24000,
      maxBytes: 500000,
    }),
) {
  if (s.blocked) throw Error('网关禁止读取该会话工作区。')
  if (path.startsWith('deck-artifact:')) {
    const ref = (await artifacts(client, s)).find((a) => a.path === path)
    if (!ref) throw Error('当前会话中已找不到这份附件')
    if (ref.size > cap) throw Error('附件超过 24 MiB 预览限制')
    const grant = await client.request('artifacts.download', {
      sessionKey: s.key,
      agentId: s.row.agent,
      artifactId: ref.id,
      transport: 'http',
    })
    if (grant.artifact?.id && grant.artifact.id !== ref.id) throw Error('附件版本已变化')
    const bytes =
      grant.encoding === 'base64' && grant.data
        ? Buffer.from(grant.data, 'base64')
        : await client.readArtifact(grant.url, cap)
    return asFile(grant.filename || ref.name, ref.mime || grant.artifact?.mimeType, bytes)
  }
  // Only structured gateway records in this exact session can authorize a managed upload.
  const history = await getHistory()
  for (const msg of history.messages || []) {
    const entry = messageFiles(msg).find((f) => f.path === path)
    if (!entry) continue
    for (const item of Array.isArray(msg.__openclaw?.media) ? msg.__openclaw.media : []) {
      const ref = managedFile(item?.url)
      if (!ref || ref.path !== path) continue
      const file = await Library.readUpload(ref.base, ref.name)
      return { ...file, name: entry.name, local: undefined }
    }
    for (const item of Array.isArray(msg.content) ? msg.content : []) {
      const data = item?.data || item?.source?.data
      if (typeof data === 'string' && 'deck-media:' + token(data) === path)
        return asFile(entry.name, entry.mime, Buffer.from(data, 'base64'))
    }
  }
  throw Error('附件已过期或已不在该会话的最近记录中')
}
