import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileSearch,
  LoaderCircle,
  Terminal,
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
export function FilePreview({ id, path, close }: { id: string; path: string; close: () => void }) {
  const [file, set] = useState<Preview>(),
    [err, fail] = useState('')
  useEffect(() => {
    let gone = false
    let name = path.split('#')[0].split('?')[0]
    try {
      name = decodeURIComponent(name)
    } catch {}
    api<Preview>('preview', { id, path: name })
      .then((data) => {
        if (!gone) set(data)
      })
      .catch((e) => {
        if (!gone) fail(e.message)
      })
    return () => {
      gone = true
    }
  }, [id, path])
  return (
    <Modal title={'文件预览  /  ' + (file?.name || path)} variant="preview" onClose={close}>
      <div className="scroll fileview">
        {err ? (
          <Empty>{err}</Empty>
        ) : !file ? (
          <Empty loading>正在通过网关读取文件</Empty>
        ) : file.base64 ? (
          file.mime === 'application/pdf' ? (
            <PDF content={file.content} />
          ) : (
            <img src={'data:' + file.mime + ';base64,' + file.content} alt={file.name} />
          )
        ) : /\.md(x|own)?$/i.test(file.name) ? (
          <div className="msg">
            <Rich text={file.content} />
          </div>
        ) : (
          <pre>{file.content}</pre>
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
const looksLikeFile =
  /(?:^|[\s，。；：（、])((?:file:\/\/|sandbox:|\.{0,2}\/)?[\p{L}\d_.@-]+(?:\/[\p{L}\d_.@-]+)*\.(?:md|txt|log|html?|json|toml|yml|yaml|csv|tsx?|jsx?|png|jpe?g|gif|webp|pdf|py|rs|go|sh|css))(?:#L\d+)?(?=$|\s|[,.;:，。；：)])/gu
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
      <button className="fileLink" title={'预览 ' + href} onClick={() => preview(href)}>
        <FileSearch size={14} />
        {children}
      </button>
    )
  }
  return (
    <Markdown
      remarkPlugins={[gfm]}
      urlTransform={(url) => url}
      components={{
        a: ({ href, children }) => link(href || '', children),
        img: ({ src, alt }) => link(typeof src === 'string' ? src : '', alt || '查看图片'),
        pre: ({ children }) => <CopyPre>{children}</CopyPre>,
        code: ({ children, className }) => {
          const code = String(children)
          if (
            !className &&
            !code.includes('\n') &&
            [...code.matchAll(looksLikeFile)].some((m) => m[1] === code)
          )
            return link(code, code)
          return <code className={className}>{children}</code>
        },
        p: ({ children }) => (
          <p>
            {(Array.isArray(children) ? children : [children]).map((part, k) => {
              if (typeof part !== 'string' || !preview) return part
              let pos = 0
              const nodes: ReactNode[] = []
              for (const match of part.matchAll(looksLikeFile)) {
                const path = match[1],
                  end = match.index! + match[0].length - (match[0].match(/#L\d+$/)?.[0].length || 0)
                nodes.push(
                  part.slice(pos, end - path.length),
                  <span key={k + '-' + end}>{link(path, path)}</span>,
                )
                pos = end
              }
              return [...nodes, part.slice(pos)]
            })}
          </p>
        ),
      }}
    >
      {text}
    </Markdown>
  )
})
export function ToolOutput({ call: t }: { call: ToolCall }) {
  const active = t.phase === 'running'
  return (
    <details className={'toolcall ' + t.phase}>
      <summary>
        {active ? <LoaderCircle size={16} className="spin" /> : <Terminal size={16} />}
        <b className="crop fill">{t.name || '工具调用'}</b>
        <small>
          {(
            { error: '出错', running: '调用中', recorded: '调用记录', done: '完成' } as Record<string, string>
          )[t.phase] || t.phase}
        </small>
        <ChevronRight size={15} />
      </summary>
      {t.args && (
        <>
          <small>输入</small>
          <pre>{t.args}</pre>
        </>
      )}
      <small>输出</small>
      <pre>{t.output || (active ? '等待工具返回…' : '网关未提供输出')}</pre>
    </details>
  )
}
