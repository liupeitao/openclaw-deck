import { scrollReading } from './readKeys'
import {
  memo,
  lazy,
  Suspense,
  isValidElement,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import Markdown from 'react-markdown'
import { attachments, fileHints, fileLinks, inlineFile, parseRef, outputPaths } from './links'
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
  ZoomIn,
  ZoomOut,
  RotateCw,
  FileCode2,
  BookOpen,
  ScanLine,
  Layers,
  Image as ImageIcon,
} from 'lucide-react'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { api, type Session, type ToolCall } from './api'
import { Modal, Empty } from './ui'
import { FileStrip } from './attachments'
import { mimeFor } from '../server/formats.mjs'
import { CodeBlock } from './codeblock'
const Office = lazy(() => import('./office'))

type Preview = { name: string; mime: string; base64: boolean; content: string }
function PDF({ content }: { content: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [doc, ready] = useState<import('pdfjs-dist').PDFDocumentProxy>()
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
      ready(doc)
    }
    load().catch((e) => {
      if (!closed) fail(e.message)
    })
    return () => {
      closed = true
      void task?.destroy()
    }
  }, [content])
  useEffect(() => {
    if (!doc) return
    let closed = false
    let drawing: import('pdfjs-dist').RenderTask | undefined
    ref.current?.closest('.fileview')?.scrollTo(0, 0)
    async function draw(doc: import('pdfjs-dist').PDFDocumentProxy) {
      const page = await doc.getPage(index)
      if (!ref.current || closed) return
      const canvas = ref.current
      const raw = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: Math.min(2, 1680 / raw.width, 2200 / raw.height) })
      canvas.width = viewport.width
      canvas.height = viewport.height
      drawing = page.render({ canvas, viewport })
      await drawing.promise
    }
    draw(doc).catch((e) => {
      if (!closed) fail(e.message)
    })
    return () => {
      closed = true
      drawing?.cancel()
    }
  }, [doc, index])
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
type ViewFile = Preview & {
  attachment?: boolean
  bundle?: boolean
  choices?: string[]
  resolved?: string
  labels?: Record<string, string>
  partial?: boolean
  local?: string
  notice?: string
  size?: number
  truncated?: boolean
}
const FileText = memo(function FileText({
  text,
  line,
  numbered,
}: {
  text: string
  line: number
  numbered?: boolean
}) {
  const row = useRef<HTMLElement>(null)
  useEffect(() => {
    row.current?.scrollIntoView({ block: 'center' })
  }, [line, text])
  if (!line && !numbered) return <pre>{text}</pre>
  const lines = text.split('\n')
  if (numbered && lines.length <= 2400)
    return (
      <pre className="scriptSource">
        {lines.map((part, i) => (
          <span data-line={i + 1} className={line === i + 1 ? 'atLine' : ''} key={i}>
            {line === i + 1 ? <mark ref={row}>{part}</mark> : part}
            {i + 1 < lines.length ? '\n' : ''}
          </span>
        ))}
      </pre>
    )
  if (!line) return <pre>{text}</pre>
  return (
    <pre>
      {lines.slice(0, line - 1).join('\n')}
      {line > 1 ? '\n' : ''}
      <mark ref={row}>{lines[line - 1] ?? ''}</mark>
      {'\n' + lines.slice(line).join('\n')}
    </pre>
  )
})
export function FilePreview({
  picked,
  sourceRef,
  startLine,
  id,
  generation,
  path,
  close,
  local = false,
  base,
  ask,
  hints,
  guide,
  skill,
}: {
  picked?: File
  sourceRef?: string
  startLine?: number
  skill?: { agent: string; ref: string; name: string; provider: string }
  hints?: string[]
  guide?: string
  id?: string
  generation?: string
  path: string
  close: () => void
  local?: boolean
  base?: string
  ask?: (file: string) => void
}) {
  const [file, set] = useState<ViewFile>(),
    [err, fail] = useState(''),
    [note, say] = useState(''),
    [stack, visit] = useState([
      local || picked ? encodeURI(path).replace(/#/g, '%23').replace(/\?/g, '%3F') : path,
    ])
  const { path: name, line: anchor } = parseRef(stack.at(-1)!)
  const line = stack.length === 1 && startLine ? startLine : anchor
  const pane = useRef<HTMLDivElement>(null)
  const positions = useRef(new Map<string, number>())
  useEffect(() => {
    const el = pane.current
    if (!el) return
    el.focus({ preventScroll: true })
    if (file && !line) el.scrollTop = positions.current.get(name) || 0
  }, [name, file])
  const [zoom, magnify] = useState(100),
    [rotation, rotate] = useState(0),
    [source, toggle] = useState(false)
  const [outline, index] = useState<string[]>([]),
    [progress, advance] = useState(0),
    [active, section] = useState(0)
  const [retry, again] = useState(0)
  const picker = useRef<HTMLInputElement>(null)
  const rev = useRef(0)
  useEffect(() => {
    set(undefined)
    toggle(false)
    magnify(100)
    rotate(0)
    index([])
    advance(0)
    section(0)
    if (pane.current) pane.current.scrollTop = 0
    fail('')
    say('')
    const version = ++rev.current
    if (picked && stack.length === 1) {
      void chosen(picked, true)
      return () => {
        rev.current++
      }
    }
    api<ViewFile>(
      skill ? 'skillfile' : guide ? 'guide' : local ? 'local' : 'preview',
      skill
        ? { agent: skill.agent, ref: skill.ref }
        : {
            id,
            path: name,
            source: sourceRef,
            generation,
            base,
            agent: guide,
            name,
            hints: stack.length === 1 ? hints : undefined,
          },
    )
      .then((f) => {
        if (version === rev.current) set(f)
      })
      .catch((e) => {
        if (version === rev.current) fail(e.message)
      })
    return () => {
      rev.current++
    }
  }, [id, generation, name, local, base, guide, retry, skill?.ref, skill?.agent, picked, sourceRef])
  const managed = /^deck-(media|artifact):/.test(name)
  const literal = file?.local || file?.resolved || (managed ? file?.name || '会话附件' : name)
  const next = useCallback(
    (path: string) => {
      if (pane.current) positions.current.set(name, pane.current.scrollTop)
      const escaped = (s: string) => encodeURI(s).replace(/#/g, '%23').replace(/\?/g, '%3F')
      if (!/^(?:\/|[a-z]+:|~\/)/i.test(path)) {
        const dir = literal.split('/').slice(0, -1)
        while (path.startsWith('../') && dir.length && dir.at(-1)) {
          dir.pop()
          path = path.slice(3)
        }
        if (dir.length) path = escaped(dir.join('/') + '/') + path
      }
      visit((old) => [...old, path])
    },
    [literal, name],
  )
  const isImage = file?.mime?.startsWith('image/')
  const markdown = file && !file.base64 && !line && /\.(mdx?|markdown)$/i.test(file.name)
  const reading = !!(markdown && !source)
  const headings = 'h1,h2,h3,h4'
  useEffect(() => {
    const el = pane.current
    if (!el) return
    let entries: HTMLElement[] = []
    function headingsChanged() {
      entries = [...el!.querySelectorAll<HTMLElement>(headings)].slice(0, 120)
      index(entries.map((h) => h.innerText))
      track()
    }
    headingsChanged()
    function track() {
      if (!el) return
      const max = el.scrollHeight - el.clientHeight
      advance(max > 0 ? Math.round((el.scrollTop * 100) / max) : 100)
      if (!entries.length) return
      const top = el.getBoundingClientRect().top + 92
      let i = 0
      while (i + 1 < entries.length && entries[i + 1].getBoundingClientRect().top <= top) i++
      section(i)
    }
    track()
    el.addEventListener('scroll', track, { passive: true })
    const resize = new ResizeObserver(headingsChanged)
    if (el.firstElementChild) resize.observe(el.firstElementChild)
    return () => {
      resize.disconnect()
      el.removeEventListener('scroll', track)
    }
  }, [file, reading, zoom])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = pane.current
      const t = e.target as HTMLElement
      if (
        !el ||
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.isComposing ||
        e.keyCode === 229 ||
        t.closest('input,textarea,select,video,audio,[contenteditable=true]')
      )
        return
      if (el.closest('dialog') !== [...document.querySelectorAll('dialog[open]')].at(-1)) return
      if (e.altKey) {
        if (e.key === 'ArrowLeft' && stack.length > 1) {
          e.preventDefault()
          visit(stack.slice(0, -1))
        }
        return
      }
      if (scrollReading(e, el)) return
      const key = e.key
      if (['+', '=', '-', '0'].includes(key)) {
        magnify((z) => (key === '0' ? 100 : Math.max(60, Math.min(300, z + (key === '-' ? -10 : 10)))))
      } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
        if (t.closest('pre,table')) return
        const forward = key === 'ArrowRight'
        const pdf = el.querySelector<HTMLButtonElement>(
          '.pdfbar button:' + (forward ? 'last-child' : 'first-child'),
        )
        if (pdf) pdf.click()
        else el.scrollBy({ left: forward ? 100 : -100 })
      } else if (key === '[' || key === ']') {
        const items = el.querySelectorAll<HTMLElement>(headings)
        if (!items.length) return
        items[Math.max(0, Math.min(items.length - 1, active + (key === '[' ? -1 : 1)))]?.scrollIntoView({
          block: 'start',
        })
      } else {
        const target = t.closest<HTMLElement>('pre')
        const view = target && target.scrollHeight > target.clientHeight ? target : el
        if (key === 'Home' || key === 'End') view.scrollTo(0, key === 'Home' ? 0 : view.scrollHeight)
        else if (['ArrowDown', 'ArrowUp'].includes(key)) view.scrollBy(0, key === 'ArrowDown' ? 65 : -65)
        else if (['PageUp', 'PageDown', ' '].includes(key)) {
          if (key === ' ' && t.closest('button,a,summary')) return
          view.scrollBy(
            0,
            Math.round(view.clientHeight * 0.86) * (key === 'PageUp' || (key === ' ' && e.shiftKey) ? -1 : 1),
          )
        } else return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [stack, active])
  async function chosen(f?: File, fromChat = false) {
    if (!f) return
    if (f.size > (fromChat ? 16777216 : 12582912)) {
      fail('手动预览上限为 12 MiB')
      return
    }
    const version = ++rev.current
    try {
      const mime = mimeFor(f.name) || f.type
      const binary =
        /\.(docx?|pptx?|xlsx?)$/i.test(f.name) ||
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
      say(fromChat ? '本页附件 · 当前文件副本' : '手动选取 · 仅在本页显示')
    } catch {
      fail('该文件不能在浏览器中预览')
    }
  }
  const url = file?.base64 ? 'data:' + file.mime + ';base64,' + file.content : ''
  const ready = file && !file.choices && !file.notice && !err
  const kind = (file?.name || name).split('/').pop()?.split('.').pop()?.slice(0, 9).toUpperCase()
  const origin = skill
    ? '技能手册'
    : file?.bundle
      ? '安装脚本 · 只读'
      : guide
        ? '引导文件'
        : file?.local
          ? '本机文件'
          : picked || note?.startsWith('手动')
            ? '本页文件'
            : managed || file?.attachment
              ? '消息附件'
              : file?.resolved
                ? '工作区文件'
                : '会话文件'
  return (
    <Modal
      title={
        skill
          ? '技能手册  /  ' + skill.name
          : '文件预览  /  ' + (file?.name || (managed ? '会话附件' : name.split('/').pop()))
      }
      variant="preview"
      onClose={close}
    >
      <div className="readerBar">
        <span className="sourceTag">
          <ScanLine size={16} /> {ready ? origin : '文件定位'}
        </span>
        {stack.length > 1 && <button onClick={() => visit(stack.slice(0, -1))}>← 返回</button>}
        <code className="fill crop" title={skill?.name || literal}>
          {skill ? '@' + skill.agent + '　/　' + skill.provider + '　/　SKILL.md' : literal}
          {line ? ' · L' + line : ''}
        </code>
        {(!skill || ready) && (
          <button
            title={skill ? '复制技能说明' : '复制路径'}
            onClick={() =>
              navigator.clipboard.writeText(skill ? file!.content : literal).then(
                () => say(skill ? '已复制技能说明' : '已复制路径'),
                () => say('复制失败'),
              )
            }
          >
            <Copy size={15} />
          </button>
        )}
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
        {ready && !file.truncated && (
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
      <div className="documentBay">
        <aside className="fileRail">
          <div className="artifactSeal">
            <div>
              {isImage ? <ImageIcon /> : <Layers />}
              <b>{kind}</b>
            </div>
          </div>
          {ready && (
            <>
              <strong>{file.name}</strong>
              <small>
                {file.size != null ? Math.ceil(file.size / 1024) + ' KB' : kind}{' '}
                {file.base64 ? '' : ' · ' + file.content.split('\n').length + ' 行'}
              </small>
            </>
          )}
          {outline.length > 0 && (
            <div className="outline scroll">
              <h4>文档导航</h4>
              {outline.map((t, i) => (
                <button
                  key={i}
                  className={i === active ? 'active' : ''}
                  onClick={() =>
                    pane.current?.querySelectorAll(headings)[i]?.scrollIntoView({ block: 'start' })
                  }
                >
                  <small>{String(i + 1).padStart(2, '0')}</small>
                  <span className="crop">{t}</span>
                </button>
              ))}
            </div>
          )}
        </aside>
        <div
          className={'scroll fileview' + (isImage ? ' lightTable' : '')}
          tabIndex={0}
          ref={pane}
          key={name}
        >
          {file?.choices ? (
            <div className="readerError">
              <strong>发现多个可能的位置，请选择文件</strong>
              {file.choices.map((p) => (
                <button
                  key={p}
                  className="readerChoice"
                  onClick={() =>
                    visit((old) => [...old, encodeURI(p).replace(/#/g, '%23').replace(/\?/g, '%3F')])
                  }
                >
                  <FileSearch size={16} />
                  {file.labels?.[p] || p}
                </button>
              ))}
              {file.partial && <small>已达到目录查找上限，只列出部分结果。</small>}
            </div>
          ) : (
            <>
              <div className="pageContent" style={{ zoom: zoom / 100 }}>
                {err || file?.notice ? (
                  <div className="readerError">
                    <FileSearch size={34} />
                    <strong>{err || file?.notice}</strong>
                    <code>{literal}</code>
                    <button className="btn" onClick={() => again(retry + 1)}>
                      重新定位
                    </button>
                    {!skill && (
                      <>
                        <button className="btn" onClick={() => picker.current?.click()}>
                          选择本机文件
                        </button>
                        <input
                          hidden
                          ref={picker}
                          type="file"
                          onChange={(e) => void chosen(e.target.files?.[0])}
                        />
                        <small>手动选择的文件仅在此页读取，不会上传。</small>
                      </>
                    )}
                  </div>
                ) : !file ? (
                  <Empty loading>正在读取文件</Empty>
                ) : file.base64 ? (
                  file.mime === 'application/pdf' ? (
                    <PDF content={file.content} />
                  ) : /\.(docx|xlsx|pptx)$/i.test(file.name) ? (
                    <Suspense fallback={<Empty loading>正在准备文档阅读器</Empty>}>
                      <Office name={file.name} content={file.content} />
                    </Suspense>
                  ) : isImage ? (
                    <img
                      src={url}
                      alt={file.name}
                      style={{ transform: 'rotate(' + rotation + 'deg)' }}
                      onClick={() => magnify(zoom === 100 ? 175 : 100)}
                      onError={() => fail('图片解码失败，请使用本机查看器')}
                    />
                  ) : file.mime.startsWith('video/') ? (
                    <video
                      preload="metadata"
                      playsInline
                      src={url}
                      controls
                      onError={() => say('浏览器无法解码此视频，可用右上角另存原文件。')}
                    />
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
                ) : reading ? (
                  <div className="msg">
                    <Rich
                      text={
                        skill
                          ? file.content
                              .replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '')
                              .trim() || file.content
                          : file.content
                      }
                      preview={guide || skill ? undefined : next}
                    />
                  </div>
                ) : (
                  <FileText
                    text={file.content}
                    line={line}
                    numbered={/\.([cm]?jsx?|tsx?|py|go|rs|sh|sql|java|cpp|json|ya?ml|css)$/i.test(file.name)}
                  />
                )}
              </div>
            </>
          )}
        </div>
      </div>
      <footer className="docTools">
        <div className="docProgress">
          <i style={{ width: progress + '%' }} />
        </div>
        {ready && (
          <>
            <small>{progress}%</small>
            <small className="readingKeys">
              J K 滚动　D U 半屏　
              {file.mime === 'application/pdf' ? '← → 换页' : outline.length ? '[ ] 章节' : ''}
            </small>
            {markdown && (
              <button
                onClick={() => {
                  toggle(!source)
                  if (pane.current) pane.current.scrollTop = 0
                }}
              >
                {source ? <BookOpen size={16} /> : <FileCode2 size={16} />}
                {source ? '阅读视图' : '查看源码'}
              </button>
            )}
            {isImage && (
              <button onClick={() => rotate(rotation + 90)}>
                <RotateCw size={15} />
                旋转
              </button>
            )}
            <span className="fill" />
            <button title="缩小" onClick={() => magnify(Math.max(60, zoom - 10))}>
              <ZoomOut size={18} />
            </button>
            <button
              title="恢复原始大小"
              onClick={() => {
                magnify(100)
                rotate(0)
              }}
            >
              {zoom}%
            </button>
            <button title="放大" onClick={() => magnify(Math.min(300, zoom + 10))}>
              <ZoomIn size={18} />
            </button>
          </>
        )}
      </footer>
    </Modal>
  )
}

function CopyPre({ children }: { children: ReactNode }) {
  const props = isValidElement<{ className?: string; children?: string }>(children)
    ? children.props
    : undefined
  const lang = props?.className?.match(/language-([a-z0-9_+#.-]+)/i)?.[1] || ''
  return <CodeBlock text={String(props?.children ?? children)} language={lang} />
}
function readable(text: string) {
  const value = text.trim()
  if (value.startsWith('{') || value.startsWith('[')) {
    try {
      return { text: JSON.stringify(JSON.parse(value), null, 2), lang: 'json' }
    } catch {}
  }
  return { text, lang: /^diff --git|^@@ /m.test(text) ? 'diff' : '' }
}
export const Rich = memo(function Rich({
  source,
  text,
  preview,
}: {
  text: string
  source?: string
  preview?: (path: string, hints?: string[], source?: string) => void
}) {
  function link(href: string, children: ReactNode) {
    if (/^https?:\/\//i.test(href))
      return (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {children}
          <ExternalLink size={12} />
        </a>
      )
    if (!preview || !href || /^(?!file:|sandbox:|media:)[a-z]+:|^\/\/|^#/i.test(href))
      return <span>{children}</span>
    return (
      <button
        className="fileLink"
        title={'预览 ' + href}
        onClick={(e) => {
          e.stopPropagation()
          preview(href, fileHints(attachments(text)), source)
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
        a: ({ href, children, node }) => {
          // A file name in backticks can itself be the label of a Markdown link.
          // Preserve the outer destination and avoid nesting a second button.
          const label = node?.children.length === 1 ? node.children[0] : undefined
          const text = label?.type === 'element' && label.tagName === 'code' ? label.children[0] : undefined
          return link(href || '', text?.type === 'text' ? text.value : children)
        },
        img: ({ src, alt }) => link(typeof src === 'string' ? src : '', alt || '查看图片'),
        table: ({ children }) => (
          <div tabIndex={0} className="mdTable">
            <table>{children}</table>
          </div>
        ),
        pre: ({ children }) => <CopyPre>{children}</CopyPre>,
        code: ({ children, className }) => {
          const code = String(children)
          if (!className && !code.includes('\n') && inlineFile.test(code))
            return link(code.replace(/^MEDIA:(?!\/\/)/i, ''), code)
          return <code className={className}>{children}</code>
        },
      }}
    >
      {text}
    </Markdown>
  )
})
export function ToolGroup({
  calls,
  session,
  preview,
}: {
  calls: ToolCall[]
  session?: Session
  preview?: (path: string, hints?: string[], source?: string) => void
}) {
  const [opened, open] = useState(false)
  const [pos, select] = useState<number | null>(null)
  const running = calls.filter((t) => t.phase === 'running').length
  const errors = calls.filter((t) => t.phase === 'error').length
  const firstError = calls.findIndex((t) => t.phase === 'error')
  const index = Math.min(
    pos ?? (firstError !== -1 && !running ? firstError : calls.length - 1),
    calls.length - 1,
  )
  const call = calls[index]
  const active = call.phase === 'running'
  const output = readable(!opened ? '' : call.output || (active ? '等待工具返回…' : '网关未提供输出'))
  const args = readable(opened ? call.args : '')
  let summary = ''
  try {
    const a = JSON.parse(call.args)
    summary = String(a?.command || a?.path || a?.file_path || a?.url || a?.query || '')
      .replace(/\s+/g, ' ')
      .slice(0, 140)
  } catch {}
  const names = Array.from(new Set(calls.map((c) => c.name || '工具')))
  const resources = !opened
    ? []
    : Array.from(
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
    <details
      onToggle={(e) => open(e.currentTarget.open)}
      className={'toolcall trace ' + (running ? 'running' : errors ? 'error' : 'done')}
    >
      <summary
        title="T 展开或收起 · [ ] 切换工具组"
        aria-keyshortcuts="t [ ]"
        onKeyDown={(e) => {
          if (
            // The browser can receive an arrow before the async toggle event.
            !e.currentTarget.closest('details')?.open ||
            calls.length < 2 ||
            e.defaultPrevented ||
            e.nativeEvent.isComposing ||
            e.keyCode === 229 ||
            e.altKey ||
            e.ctrlKey ||
            e.metaKey ||
            e.shiftKey
          )
            return
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          select(Math.max(0, Math.min(calls.length - 1, index + (e.key === 'ArrowRight' ? 1 : -1))))
        }}
      >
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
          {summary ? '　·　' + summary : ''}
        </span>
        {errors > 0 && <em>{errors} 次异常</em>}
        <kbd className="toolKeys" aria-hidden="true">
          {opened && calls.length > 1 ? '← → 切换 · T 收起' : opened ? 'T 收起' : 'T 展开'}
        </kbd>
        <ChevronRight size={14} />
      </summary>
      <div className="traceBody">
        <div className="tracePick" style={calls.length <= 1 ? { display: 'none' } : undefined}>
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
        <div className="traceContext">
          <b>{call.name}</b>
          <span className="crop fill" title={summary}>
            {summary}
          </span>
          {errors > 0 && <button onClick={() => select(firstError)}>定位异常</button>}
          <small>
            {call.phase === 'error'
              ? '异常'
              : active
                ? '运行中'
                : call.phase === 'recorded'
                  ? '已记录'
                  : '完成'}
          </small>
        </div>
        {!!call.args && (
          <details className="traceArgs">
            <summary>查看输入参数</summary>
            <CodeBlock language={args.lang} text={args.text} output visible={opened} />
          </details>
        )}
        <CodeBlock language={output.lang} text={output.text} output visible={opened} />
        <FileStrip files={call.files} session={session} preview={preview} />
        {preview && resources.length > 0 && (
          <div className="toolFiles">
            {resources.slice(0, 10).map((p) => (
              <button
                key={p}
                title={p}
                className="fileLink"
                onClick={() => preview(p, resources, call.source)}
              >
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
