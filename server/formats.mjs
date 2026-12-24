const office = 'application/vnd.openxmlformats-officedocument.'
export const formats = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: office + 'wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: office + 'spreadsheetml.sheet',
  pptx: office + 'presentationml.presentation',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  json: 'application/json',
  log: 'text/plain',
  py: 'text/plain',
  js: 'text/plain',
  ts: 'text/plain',
  css: 'text/plain',
  yaml: 'text/plain',
  yml: 'text/plain',
}
export const accept = Object.keys(formats)
  .map((k) => '.' + k)
  .join(',')
export const maxBytes = 16 * 1024 * 1024
export const maxCount = 8
export function mimeFor(name) {
  const ext = name.split('.').at(-1)?.toLowerCase()
  return Object.hasOwn(formats, ext) ? formats[ext] : ''
}
export function checkFiles(files) {
  if (files.length > maxCount) throw Error('每条消息最多添加 8 个附件')
  let total = 0
  for (const { name, size } of files) {
    if (
      typeof name !== 'string' ||
      !name.includes('.') ||
      name.length > 200 ||
      /^[. ]|[\\/\u0000-\u001f]/.test(name) ||
      !mimeFor(name)
    )
      throw Error('不支持该文件类型或文件名')
    if (!Number.isSafeInteger(size) || size <= 0) throw Error('不能发送空文件')
    if (mimeFor(name).startsWith('image/') && size > 6 * 1024 * 1024) throw Error('单张图片不能超过 6 MiB')
    total += size
  }
  if (total > maxBytes) throw Error('每条消息附件合计不能超过 16 MiB')
}
