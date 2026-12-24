import { useEffect, useRef, useState, useMemo } from 'react'
import {
  AlertCircle,
  FileText,
  FileImage,
  Film,
  Paperclip,
  Sheet,
  Music,
  X,
  Download,
  ChevronRight,
} from 'lucide-react'
import { api, type Asset, type Session, type Msg } from './api'
import { mimeFor } from '../server/formats.mjs'
import { Modal, Empty } from './ui'
import { attachments, fileHints, parseRef } from './links'

export function byteLabel(n?: number) {
  return n === undefined
    ? ''
    : n < 1024
      ? n + ' B'
      : n < 1048576
        ? Math.ceil(n / 1024) + ' KB'
        : (n / 1048576).toFixed(1) + ' MB'
}
export function FileGlyph({ name }: { name: string }) {
  const mime = mimeFor(name)
  const Glyph = mime.startsWith('image/')
    ? FileImage
    : mime.startsWith('video/')
      ? Film
      : mime.startsWith('audio/')
        ? Music
        : /\.(xlsx?|csv|tsv)$/i.test(name)
          ? Sheet
          : FileText
  return <Glyph size={20} />
}
export function readUpload(file: File) {
  return new Promise<{ fileName: string; content: string }>((ok, no) => {
    const reader = new FileReader()
    reader.onload = () => ok({ fileName: file.name, content: String(reader.result).split(',')[1] })
    reader.onerror = () => no(Error('无法读取附件 ' + file.name))
    reader.readAsDataURL(file)
  })
}
function DraftIcon({ file }: { file: File }) {
  const [img, set] = useState('')
  useEffect(() => {
    if (!mimeFor(file.name).startsWith('image/')) return
    const url = URL.createObjectURL(file)
    set(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return img ? <img alt="" src={img} /> : <FileGlyph name={file.name} />
}
export function DraftFiles({
  files,
  open,
  remove,
  locked,
}: {
  files: File[]
  open: (file: File) => void
  remove: (i: number) => void
  locked: boolean
}) {
  return (
    <div className="draftFiles" aria-label="待发送附件">
      {files.map((f, i) => (
        <div key={i + f.name} title={f.name}>
          <button
            type="button"
            className="draftOpen"
            disabled={locked}
            aria-label={'预览 ' + f.name}
            onClick={() => open(f)}
          >
            <DraftIcon file={f} />
            <span>
              <b className="crop">{f.name}</b>
              <small>{byteLabel(f.size)}</small>
            </span>
          </button>
          <button disabled={locked} aria-label={'移除 ' + f.name} onClick={() => remove(i)}>
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  )
}
type Open = (path: string, hints?: string[], source?: string, picked?: File) => void
type CardProps = { item: Asset; preview: Open; session?: Session }
function MediaCard({ item, preview, session }: CardProps) {
  const [src, set] = useState('')
  const image = (item.mime || mimeFor(item.name)).startsWith('image/')
  const ref = useRef<HTMLButtonElement>(null)
  // Only fetch small, gateway-projected images, never arbitrary URLs supplied by a message.
  const id = session?.id,
    generation = session?.generation
  useEffect(() => {
    const el = ref.current
    if (
      !el ||
      !id ||
      item.picked ||
      !/^deck-(media|artifact):/.test(item.path) ||
      !image ||
      (item.size != null && item.size > 6 * 1024 * 1024)
    )
      return
    let active = true
    const observer = new IntersectionObserver((events) => {
      if (!events.some((e) => e.isIntersecting)) return
      observer.disconnect()
      api('preview', { id, generation, path: item.path, thumbnail: true })
        .then((f) => {
          if (active && f.base64 && /^image\/(png|jpeg|gif|webp|avif)$/.test(f.mime))
            set('data:' + f.mime + ';base64,' + f.content)
        })
        .catch(() => {})
    })
    observer.observe(el)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [id, generation, item.path, item.size, item.picked, image])
  return (
    <button
      ref={ref}
      className={'assetCard' + (src || (image && item.picked) ? ' hasImage' : '')}
      onClick={() => preview(item.path, [], item.source, item.picked)}
      title={'预览 ' + item.name}
    >
      {item.picked ? (
        <DraftIcon file={item.picked} />
      ) : src ? (
        <img alt={item.name} src={src} onError={() => set('')} />
      ) : (
        <FileGlyph name={item.name} />
      )}
      <span>
        <b className="crop">{item.name}</b>
        <small>
          {item.name.includes('.') ? item.name.split('.').pop()?.toUpperCase() : '文件'}　
          {byteLabel(item.size)}
        </small>
      </span>
      <ChevronRight size={15} />
    </button>
  )
}
export function FileStrip({
  files,
  preview,
  session,
}: {
  files?: Asset[]
  preview?: Open
  session?: Session
}) {
  if (!files?.length || !preview) return null
  return (
    <div className="assetStrip">
      {files.map((item, i) => (
        <MediaCard
          key={session?.id + ':' + session?.generation + ':' + item.path + ':' + i}
          item={item}
          session={session}
          preview={preview}
        />
      ))}
    </div>
  )
}
type ShelfItem = Asset & { hints?: string[] }
export function AttachmentShelf({
  session,
  rows,
  preview,
  close,
}: {
  session: Session
  rows: Msg[]
  preview: Open
  close: () => void
}) {
  const [remote, set] = useState<Asset[]>(),
    [warning, warn] = useState('')
  const [query, search] = useState(''),
    [cursor, select] = useState(0)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let active = true
    api<{ files: Asset[] }>('artifacts', { id: session.id, generation: session.generation })
      .then((r) => {
        if (active) set(r.files)
      })
      .catch(() => {
        if (active) {
          set([])
          warn('当前网关未能列出产物，已保留消息内的文件。')
        }
      })
    return () => {
      active = false
    }
  }, [session.id, session.generation])
  const files = useMemo(() => {
    const files = new Map<string, ShelfItem>()
    for (const m of [...rows].reverse()) {
      const shown = m.files || m.tool?.files || []
      const source = m.tool?.source || m.source
      const paths = attachments(m.text + '\n' + (m.tool?.output || ''))
      const hints = fileHints(paths)
      for (const f of shown) if (!files.has(f.path)) files.set(f.path, { ...f, hints })
      for (const path of paths) {
        const value = parseRef(path).path
        if (shown.some((f) => f.name === value && f.path.startsWith('deck-'))) continue
        // Bare names from different replies can identify unrelated projects.
        const key = source && !value.includes('/') ? JSON.stringify([source, path]) : path
        if (!files.has(key))
          files.set(key, { name: value.split('/').pop() || path, path, source, hints, seq: m.seq })
      }
    }
    for (const f of remote || []) files.set(f.path, f)
    return files
  }, [rows, remote])
  const entries = [...files.values()].filter((f) =>
    (f.name + ' ' + f.path).toLowerCase().includes(query.toLowerCase()),
  )
  const index = Math.min(cursor, entries.length - 1)
  useEffect(() => {
    body.current?.querySelector('.picked')?.scrollIntoView({ block: 'nearest' })
  }, [index, query])
  function open(f: ShelfItem) {
    preview(f.path, f.hints, f.source, f.picked)
  }
  return (
    <Modal title={'会话附件  /  ' + entries.length} onClose={close} variant="assetShelf narrow">
      <label>
        <Paperclip size={15} />
        <input
          autoFocus
          data-search=""
          placeholder="搜索文件 · ↑ ↓ 选择 · Enter 预览"
          value={query}
          onChange={(e) => {
            search(e.target.value)
            select(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || !entries.length) return
            if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
              e.preventDefault()
              select((index + (e.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length)
            }
            if (e.key === 'Enter') {
              e.preventDefault()
              open(entries[index])
            }
          }}
        />
      </label>
      <div className="scroll" ref={body}>
        {warning && (
          <p className="assetHint">
            <AlertCircle size={14} />
            {warning}
          </p>
        )}
        {entries.map((item, i) => (
          <button
            key={JSON.stringify([item.source, item.path])}
            onClick={() => open(item)}
            className={'assetCard ' + (i === index ? 'picked' : '')}
            title={item.path.startsWith('deck-') ? item.name : item.path}
          >
            <FileGlyph name={item.name} />
            <span>
              <b className="crop">{item.name}</b>
              <small className="crop">
                {item.path.startsWith('deck-')
                  ? (item.path.startsWith('deck-artifact:') ? '会话产物' : '消息附件') +
                    '　' +
                    byteLabel(item.size) +
                    (item.seq ? '　#' + item.seq : '')
                  : item.path + (!item.path.includes('/') && item.seq ? '　·　消息 #' + item.seq : '')}
              </small>
            </span>
            <Download size={15} />
          </button>
        ))}
        {!remote ? (
          <Empty loading>正在核对网关附件</Empty>
        ) : (
          !entries.length && <Empty>{query ? '没有匹配项' : '最近消息中没有可预览的文件'}</Empty>
        )}
      </div>
    </Modal>
  )
}
