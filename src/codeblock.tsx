import { useEffect, useRef, useState } from 'react'
import { Check, Copy, WrapText, ChevronDown, ChevronUp, Terminal } from 'lucide-react'
const ansi = /\u001b\[[0-9;?]*[ -/]*[@-~]/g
export function CodeBlock({
  text,
  language = '',
  output = false,
  visible = true,
}: {
  text: string
  language?: string
  output?: boolean
  visible?: boolean
}) {
  const source = text.replace(ansi, '').replace(/\n$/, '')
  const [label, set] = useState('复制代码')
  const [wrap, change] = useState(output)
  const [full, expand] = useState(false)
  const [code, render] = useState<{ value: string; html: string }>()
  const pre = useRef<HTMLPreElement>(null)
  const lines = source.split('\n').length
  const large = lines > 18 || source.length > 2200
  const lang = language.toLowerCase().slice(0, 30)
  useEffect(() => {
    if (!visible || !lang || source.length > 36000 || !source) return
    let active = true
    const timer = setTimeout(() => {
      import('./highlight')
        .then((m) => {
          if (active) render({ value: source, html: m.highlight(source, lang) })
        })
        .catch(() => {})
    }, 65)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [source, lang, visible])
  const html = code?.value === source ? code.html : ''
  return (
    <div className={'codeblock syntax' + (wrap ? ' wrap' : '') + (full ? ' expanded' : '')}>
      <div className="codeTools">
        <Terminal size={14} />
        <b>{lang || (output ? '输出' : '文本')}</b>
        <small>{lines} 行</small>
        <span className="fill" />
        {large && (
          <button
            title={full ? '收起' : '展开全部'}
            onClick={() => {
              expand(!full)
              if (full) pre.current?.scrollTo(0, 0)
            }}
          >
            {full ? <ChevronUp /> : <ChevronDown />}
          </button>
        )}
        <button title="自动换行" aria-pressed={wrap} onClick={() => change(!wrap)}>
          <WrapText />
        </button>
        <button
          title={label}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(source)
              set('已复制')
            } catch {
              set('复制失败')
            }
            setTimeout(() => set('复制代码'), 2000)
          }}
        >
          {label === '已复制' ? <Check /> : <Copy />}
          <span>{label === '复制代码' ? '复制' : label}</span>
        </button>
      </div>
      <pre ref={pre} tabIndex={0} aria-label={(lang || '文本') + ' · ' + lines + ' 行'}>
        {html ? <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{source}</code>}
      </pre>
    </div>
  )
}
