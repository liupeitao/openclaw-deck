import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import { fileLinks, inlineFile, parseRef, outputPaths } from './links'
import gfm from 'remark-gfm'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileSearch,
  LoaderCircle,
  FolderOpen,
  Download,
  AlertCircle,
} from 'lucide-react'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { api, type ToolCall } from './api'
import { Modal, Empty } from './ui'

type Preview = { name: string; mime: string; base64: boolean; content: string }
function PDF({ content }: { content: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [index, show] = useState(1),
    [total, set] = useState(0),
    [error, fail] = useState('')
  useEffect(() => {
    let closed = false
    let task: import('pdfjs-dist').PDFDocumentLoadingTask | undefined
    async function load() {
      const pdf = await import('pdfjs-dist')
      if (closed) return
      pdf.GlobalWorkerOptions.workerSrc = worker
      task = pdf.getDocument({
        data: Uint8Array.from(atob(content), (ch) => ch.charCodeAt(0)),
        useSystemFonts: true,
        enableXfa: false,
        maxImageSize: 16000000,
      })
      const doc = await task.promise
      if (closed) return
      set(doc.numPages)
      const page = await doc.getPage(index)
      if (!ref.current || closed) return
      const canvas = ref.current
      const raw = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: Math.min(2, 1680 / raw.width, 2200 / raw.height) })
      canvas.width = viewport.width
      canvas.height = viewport.height
      await page.render({ canvas, viewport }).promise
    }
    load().catch((e) => {
      if (!closed) fail(e.message)
    })
    return () => {
      closed = true
      void task?.destroy()
    }
  }, [index, content])
  return (
    <>
      <div className="pdfbar">
        <button className="ico" disabled={index <= 1} onClick={() => show(index - 1)} aria-label="上一页">
          <ChevronLeft />
        </button>
        <time>
          {index} / {total || '…'}
        </time>
        <button className="ico" disabled={index >= total} onClick={() => show(index + 1)} aria-label="下一页">
          <ChevronRight />
        </button>
      </div>
      {error && <p className="warn">{error}</p>}
      <canvas className="pdf" ref={ref} />
    </>
  )
}
type ViewFile = Preview & { local?: string; notice?: string; size?: number; truncated?: boolean }
function FileText({ text, line }: { text: string; line: number }) {
  const row = useRef<HTMLElement>(null)
  useEffect(() => {
    row.current?.scrollIntoView({ block: 'center' })
  }, [line, text])
  if (!line) return <pre>{text}</pre>
  const lines = text.split('\n')
  return (
    <pre>
      {lines.slice(0, line - 1).join('\n')}
      {line > 1 ? '\n' : ''}
      <mark ref={row}>{lines[line - 1] ?? ''}</mark>
      {'\n' + lines.slice(line).join('\n')}
    </pre>
  )
}
export function FilePreview({
  id,
  path,
  close,
  local = false,
  base,
  ask,
}: {
  id?: string
  path: string
  close: () => void
  local?: boolean
  base?: string
  ask?: (file: string) => void
}) {
  const [file, set] = useState<ViewFile>(),
    [err, fail] = useState(''),
    [note, say] = useState(''),
    [stack, visit] = useState([local ? encodeURI(path).replace(/#/g, '%23').replace(/\?/g, '%3F') : path])
  const { path: name, line } = parseRef(stack.at(-1)!)
  const picker = useRef<HTMLInputElement>(null)
  const rev = useRef(0)
  useEffect(() => {
    set(undefined)
    fail('')
    say('')
    const version = ++rev.current
    api<ViewFile>(local ? 'local' : 'preview', { id, path: name, base })
      .then((f) => {
        if (version === rev.current) set(f)
      })
      .catch((e) => {
        if (version === rev.current) fail(e.message)
      })
    return () => {
      rev.current++
    }
  }, [id, name, local, base])
  function next(path: string) {
    if (!/^(?:\/|[a-z]+:|~\/)/i.test(path))
      path =
        encodeURI(name.slice(0, name.lastIndexOf('/') + 1))
          .replace(/#/g, '%23')
          .replace(/\?/g, '%3F') + path
    visit([...stack, path])
  }
  async function chosen(f?: File) {
    if (!f) return
    if (f.size > 12582912) {
      fail('手动预览上限为 12 MiB')
      return
    }
    const version = ++rev.current
    try {
      const mime = f.type
      const binary =
        /^(image\/(png|jpeg|webp|gif|avif)|audio\/[\w.-]+|video\/[\w.-]+|application\/pdf)$/.test(mime)
      const content = binary
        ? await new Promise<string>((ok, no) => {
            const r = new FileReader()
            r.onload = () => ok(String(r.result).split(',')[1])
            r.onerror = no
            r.readAsDataURL(f)
          })
        : await f.slice(0, 480000).text()
      if (version !== rev.current) return
      if (!binary && content.includes('\0')) throw Error()
      set({
        name: f.name,
        mime,
        base64: binary,
        content,
        size: f.size,
        truncated: !binary && f.size > 480000,
      })
      fail('')
      say('手动选取 · 仅在本页显示')
    } catch {
      fail('该文件不能在浏览器中预览')
    }
  }
  const url = file?.base64 ? 'data:' + file.mime + ';base64,' + file.content : ''
  const literal = file?.local || name
  return (
    <Modal title={'文件预览  /  ' + (file?.name || name)} variant="preview" onClose={close}>
      <div className="readerBar">
        {stack.length > 1 && <button onClick={() => visit(stack.slice(0, -1))}>← 返回</button>}
        <code className="fill crop" title={literal}>
          {literal}
          {line ? ' · L' + line : ''}
        </code>
        <button
          title="复制路径"
          onClick={() =>
            navigator.clipboard.writeText(literal).then(
              () => say('已复制路径'),
              () => say('复制失败'),
            )
          }
        >
          <Copy size={15} />
        </button>
        {file?.local && (
          <button
            onClick={() =>
              api('locate', { path: file.local, confirm: true }).then(
                () => say('已请求系统定位文件'),
                (e) => say(e.message),
              )
            }
          >
            <FolderOpen size={16} />
            在文件夹中显示
          </button>
        )}
        {ask && file?.local && <button onClick={() => ask(file.local!)}>询问智能体</button>}
        {file && !file.notice && !file.truncated && (
          <a
            href={url || 'data:text/plain;charset=utf-8,' + encodeURIComponent(file.content)}
            download={file.name}
            title="另存副本"
          >
            <Download size={16} />
          </a>
        )}
      </div>
      {(note || file?.truncated) && <small className="readerNote">{note || '仅预览前 480 KB'}</small>}
      <div className="scroll fileview" tabIndex={0}>
        {err || file?.notice ? (
          <div className="readerError">
            <FileSearch size={34} />
            <strong>{err || file?.notice}</strong>
            <button className="btn" onClick={() => picker.current?.click()}>
              选择本机文件
            </button>
            <input hidden ref={picker} type="file" onChange={(e) => void chosen(e.target.files?.[0])} />
            <small>手动选择的文件仅在此页读取，不会上传。</small>
          </div>
        ) : !file ? (
          <Empty loading>正在读取文件</Empty>
        ) : file.base64 ? (
          file.mime === 'application/pdf' ? (
            <PDF content={file.content} />
          ) : file.mime.startsWith('image/') ? (
            <img src={url} alt={file.name} />
          ) : file.mime.startsWith('video/') ? (
            <video src={url} controls />
          ) : file.mime.startsWith('audio/') ? (
            <audio src={url} controls />
          ) : (
            <div className="readerError">
              此格式请在办公软件中查看
              <a download={file.name} href={url} className="btn">
                保存 {file.name}
              </a>
            </div>
          )
        ) : !line && /\.(mdx?|markdown)$/i.test(file.name) ? (
          <div className="msg">
            <Rich text={file.content} preview={next} />
          </div>
        ) : (
          <FileText text={file.content} line={line} />
        )}
      </div>
    </Modal>
  )
}

function CopyPre({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null)
  const [label, set] = useState('复制代码')
  return (
    <div className="codeblock">
      <button
        className="ico"
        title={label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(ref.current?.innerText || '')
            set('已复制')
          } catch {
            set('复制失败')
          }
          setTimeout(() => set('复制代码'), 2000)
        }}
      >
        {label === '已复制' ? <Check /> : <Copy />}
      </button>
      <pre ref={ref}>{children}</pre>
    </div>
  )
}
export const Rich = memo(function Rich({
  text,
  preview,
}: {
  text: string
  preview?: (path: string) => void
}) {
  function link(href: string, children: ReactNode) {
    if (/^https?:\/\//i.test(href))
      return (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {children}
          <ExternalLink size={12} />
        </a>
      )
    if (!preview || !href || /^(?!file:|sandbox:)[a-z]+:|^\/\/|^#/i.test(href)) return <span>{children}</span>
    return (
      <button
        className="fileLink"
        title={'预览 ' + href}
        onClick={(e) => {
          e.stopPropagation()
          preview(href)
        }}
      >
        <FileSearch size={14} />
        {children}
      </button>
    )
  }
  return (
    <Markdown
      remarkPlugins={[gfm, fileLinks]}
      urlTransform={(url) => url}
      components={{
        a: ({ href, children }) => link(href || '', children),
        img: ({ src, alt }) => link(typeof src === 'string' ? src : '', alt || '查看图片'),
        pre: ({ children }) => <CopyPre>{children}</CopyPre>,
        code: ({ children, className }) => {
          const code = String(children)
          if (!className && !code.includes('\n') && inlineFile.test(code))
            return link(code.replace(/^MEDIA:/i, ''), code)
          return <code className={className}>{children}</code>
        },
      }}
    >
      {text}
    </Markdown>
  )
})
export function ToolGroup({ calls, preview }: { calls: ToolCall[]; preview?: (path: string) => void }) {
  const [pos, select] = useState<number | null>(null)
  const running = calls.filter((t) => t.phase === 'running').length
  const errors = calls.filter((t) => t.phase === 'error').length
  const index = Math.min(pos ?? calls.length - 1, calls.length - 1)
  const call = calls[index]
  const active = call.phase === 'running'
  const names = Array.from(new Set(calls.map((c) => c.name || '工具')))
  const resources = Array.from(
    new Set([
      ...outputPaths(call.output),
      ...calls.flatMap((t) => {
        try {
          const a = JSON.parse(t.args)
          return [a?.path, a?.file_path, a?.filePath].filter(
            (p): p is string => typeof p === 'string' && inlineFile.test(p),
          )
        } catch {
          return []
        }
      }),
    ]),
  )
  return (
    <details className={'toolcall trace ' + (running ? 'running' : errors ? 'error' : 'done')}>
      <summary>
        {running ? (
          <LoaderCircle className="spin" size={15} />
        ) : errors ? (
          <AlertCircle size={15} />
        ) : (
          <Check size={16} />
        )}
        <b>
          {running ? '执行中' : '工具调用'} · {calls.length}
        </b>
        <span className="fill crop">
          {names.slice(0, 3).join('  /  ')}
          {names.length > 3 ? ' …' : ''}
        </span>
        {errors > 0 && <em>{errors} 次异常</em>}
        <ChevronRight size={14} />
      </summary>
      <div className="traceBody">
        <div className="tracePick">
          <button title="上一次调用" disabled={!index} onClick={() => select(index - 1)}>
            <ChevronLeft size={16} />
          </button>
          <select
            value={index}
            aria-label="查看某次工具调用"
            onChange={(e) => select(Number(e.target.value))}
          >
            {calls.map((t, i) => (
              <option key={i} value={i}>
                {i + 1} / {calls.length}　{t.name} ·{' '}
                {(
                  { done: '完成', running: '调用中', recorded: '记录', error: '出错' } as Record<
                    string,
                    string
                  >
                )[t.phase] || t.phase}
              </option>
            ))}
          </select>
          <button title="下一次调用" disabled={index === calls.length - 1} onClick={() => select(index + 1)}>
            <ChevronRight size={16} />
          </button>
        </div>
        {!!call.args && (
          <details className="traceArgs">
            <summary>查看输入参数</summary>
            <CopyPre>{call.args}</CopyPre>
          </details>
        )}
        <CopyPre>{call.output || (active ? '等待工具返回…' : '网关未提供输出')}</CopyPre>
        {preview && resources.length > 0 && (
          <div className="toolFiles">
            {resources.slice(0, 10).map((p) => (
              <button key={p} title={p} className="fileLink" onClick={() => preview(p)}>
                <FileSearch size={14} />
                {p.split('/').pop()}
              </button>
            ))}
          </div>
        )}
      </div>
    </details>
  )
}
