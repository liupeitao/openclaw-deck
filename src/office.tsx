import { useEffect, useState, useRef } from 'react'
import { ZipReader, Uint8ArrayReader, type FileEntry } from '@zip.js/zip.js'
import { ChevronLeft, ChevronRight, Sheet, FileText } from 'lucide-react'
import { Empty } from './ui'

type Block = { text: string; heading?: boolean; table?: string[][] }
type SheetData = { name: string; rows: string[][]; partial?: boolean }
type DocumentData = { blocks: Block[]; sheets: SheetData[] }
const nodes = (root: Element | XMLDocument, name: string) =>
  Array.from(root.getElementsByTagNameNS('*', name))
const child = (root: Element, name: string) => root.getElementsByTagNameNS('*', name)[0]
const textOf = (el: Element) =>
  nodes(el, 't')
    .map((t) => t.textContent)
    .join('')
const number = (s: string) => Array.from(s).reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0)
const letter = (n: number): string =>
  n > 26
    ? letter(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26))
    : String.fromCharCode(64 + n)
const limit = () => {
  throw Error('内容超出轻量预览上限，请另存后在办公软件中打开。')
}
async function read(content: string, name: string, signal: AbortSignal): Promise<DocumentData> {
  const bytes = Uint8Array.from(atob(content), (s) => s.charCodeAt(0))
  const reader = new ZipReader(new Uint8ArrayReader(bytes), {
    useWebWorkers: false,
    useCompressionStream: true,
  })
  const parts = new Map<string, FileEntry>()
  const blocks: Block[] = [],
    sheets: SheetData[] = []
  try {
    let count = 0,
      total = 0
    for await (const entry of reader.getEntriesGenerator()) {
      if (++count > 5000) limit()
      if (!entry.directory) parts.set(entry.filename, entry)
    }
    async function xml(key: string) {
      signal.throwIfAborted()
      const part = parts.get(key)
      if (!part || part.encrypted) throw Error('此文档缺少可读正文或已加密，请另存后查看。')
      if (part.uncompressedSize > 10 * 1024 * 1024) limit()
      let size = 0,
        body = ''
      const decoder = new TextDecoder()
      await part.getData(
        new WritableStream<Uint8Array>({
          write(buf) {
            total += buf.length
            size += buf.length
            if (size > 10 * 1024 * 1024 || total > 24 * 1024 * 1024) limit()
            body += decoder.decode(buf, { stream: true })
          },
        }),
        { signal, checkSignature: true },
      )
      body += decoder.decode()
      if (/<!DOCTYPE|<!ENTITY/i.test(body)) throw Error('无法安全预览此文档')
      const doc = new DOMParser().parseFromString(body, 'application/xml')
      if (doc.getElementsByTagName('parsererror').length) throw Error('文档结构不完整，请下载原件。')
      return doc
    }
    if (/\.docx$/i.test(name)) {
      const body = nodes(await xml('word/document.xml'), 'body')[0]
      if (!body) throw Error('未找到 Word 正文')
      for (const node of Array.from(body.children)) {
        if (blocks.length > 4000) limit()
        if (node.localName === 'p') {
          const style = child(node, 'pStyle')?.getAttribute('w:val') || ''
          blocks.push({ text: textOf(node), heading: /heading|title|标题/i.test(style) })
        }
        if (node.localName === 'tbl') {
          const data = nodes(node, 'tr')
            .slice(0, 400)
            .map((r) => nodes(r, 'tc').slice(0, 50).map(textOf))
          blocks.push({ text: '', table: data })
        }
      }
    } else if (/\.pptx$/i.test(name)) {
      const slides = Array.from(parts.keys())
        .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      for (const [i, key] of slides.slice(0, 100).entries()) {
        blocks.push(
          { text: '第 ' + (i + 1) + ' 页', heading: true },
          ...nodes(await xml(key), 'p').map((el) => ({ text: textOf(el) })),
        )
      }
    } else {
      const book = await xml('xl/workbook.xml')
      const strings = parts.has('xl/sharedStrings.xml')
        ? nodes(await xml('xl/sharedStrings.xml'), 'si').map(textOf)
        : []
      const rels = parts.has('xl/_rels/workbook.xml.rels')
        ? nodes(await xml('xl/_rels/workbook.xml.rels'), 'Relationship')
        : []
      let cells = 0
      for (const [i, sheet] of nodes(book, 'sheet').slice(0, 16).entries()) {
        if (['hidden', 'veryHidden'].includes(sheet.getAttribute('state') || '')) continue
        const rel = rels.find((r) => r.getAttribute('Id') === sheet.getAttribute('r:id'))
        const target = (rel?.getAttribute('Target') || 'worksheets/sheet' + (i + 1) + '.xml').replace(
          /^\/?xl\//,
          '',
        )
        if (!/^worksheets\/[\w.-]+\.xml$/.test(target)) continue
        const root = await xml('xl/' + target)
        const rows: string[][] = []
        const data = nodes(root, 'row')
        let width = 0,
          partial = data.length > 5000
        for (const row of data.slice(0, 5000)) {
          const rowData = [row.getAttribute('r') || String(rows.length + 1)]
          for (const cell of nodes(row, 'c')) {
            if (++cells > 120000) limit()
            const col = number(cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0] || '') || rowData.length
            if (col > 64) {
              partial = true
              continue
            }
            const type = cell.getAttribute('t')
            const v = child(cell, 'v')?.textContent || ''
            rowData[col] =
              (type === 's'
                ? strings[Number(v)]
                : type === 'inlineStr'
                  ? textOf(cell)
                  : type === 'b'
                    ? v === '1'
                      ? '是'
                      : '否'
                    : v) || ''
            width = Math.max(width, col)
          }
          rows.push(rowData)
        }
        for (const r of rows) r.length = width + 1
        sheets.push({ name: sheet.getAttribute('name') || 'Sheet ' + (i + 1), rows, partial })
      }
    }
    if (!sheets.length && !blocks.length) throw Error('没有可显示的正文，请另存原文件查看。')
    return { blocks, sheets }
  } finally {
    await reader.close()
  }
}
export default function Office({ name, content }: { name: string; content: string }) {
  const [doc, set] = useState<DocumentData>(),
    [error, fail] = useState(''),
    [sheet, pick] = useState(0),
    [page, move] = useState(0)
  useEffect(() => {
    const abort = new AbortController()
    read(content, name, abort.signal)
      .then((result) => {
        if (!abort.signal.aborted) set(result)
      })
      .catch((e) => {
        if (!abort.signal.aborted) fail(e.message)
      })
    return () => abort.abort()
  }, [name, content])
  const view = useRef<HTMLDivElement>(null)
  useEffect(() => {
    view.current?.closest('.fileview')?.scrollTo(0, 0)
  }, [sheet, page])
  if (!doc) return <Empty loading={!error}>{error || '正在本页解析文档…'}</Empty>
  const current = doc.sheets[sheet],
    start = page * 120
  return (
    <div ref={view} className="officeRead">
      {current ? (
        <>
          <div className="sheetTabs">
            <Sheet size={17} />
            <select
              aria-label="工作表"
              value={sheet}
              onChange={(e) => {
                pick(+e.target.value)
                move(0)
              }}
            >
              {doc.sheets.map((tab, i) => (
                <option key={i} value={i}>
                  {tab.name}
                </option>
              ))}
            </select>
            <span>
              {current.rows.length} 行 · {Math.max(0, (current.rows[0]?.length || 1) - 1)} 列
            </span>
            <button aria-label="上一组行" disabled={!page} onClick={() => move(page - 1)}>
              <ChevronLeft size={16} />
            </button>
            {page + 1}/{Math.max(1, Math.ceil(current.rows.length / 120))}
            <button
              aria-label="下一组行"
              disabled={start + 120 >= current.rows.length}
              onClick={() => move(page + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <small>
            读取已保存的单元格值，不执行公式或宏。{current.partial && '仅显示前 5000 行、64 列。'}
          </small>
          <table>
            <thead>
              <tr>
                {Array.from({ length: current.rows[0]?.length || 0 }, (_, i) => (
                  <th key={i}>{i ? letter(i) : '#'}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {current.rows.slice(start, start + 120).map((r, i) => (
                <tr key={i}>{Array.from(r, (v, j) => (j ? <td key={j}>{v}</td> : <th key={j}>{v}</th>))}</tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <article>
          <small>
            <FileText size={14} />
            　文档正文 · 文字与表格预览
          </small>
          {doc.blocks.map((b, i) =>
            b.heading ? (
              <h2 key={i}>{b.text}</h2>
            ) : b.table ? (
              <table key={i}>
                <tbody>
                  {b.table.map((row, k) => (
                    <tr key={k}>
                      {row.map((v, j) => (
                        <td key={j}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : b.text ? (
              <p key={i}>{b.text}</p>
            ) : null,
          )}
        </article>
      )}
    </div>
  )
}
