import { createContext, useContext, useEffect, useRef, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  Copy,
  Download,
  FolderInput,
  GitBranch,
  Layers,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { api, requestId, time, type Session, type Msg } from './api'
import { lists, agentPrefix } from './cache'
import { primeHistory } from './history'
import { Modal } from './ui'
import { isEngineer } from '../server/codex.mjs'
import './sessionActions.css'

type Action = 'new' | 'sibling' | 'child' | 'rename' | 'group' | 'archive' | 'copy' | 'export' | 'delete'
export type SessionRequest = {
  s: Session
  action?: Action
  x: number
  y: number
  groups?: string[]
  changed?: (action: Action, value: string) => void
}
export const SessionContext = createContext<(request: SessionRequest) => void>(() => {})
export function useSessionMenu(extra: Pick<SessionRequest, 'groups' | 'changed'> = {}) {
  const request = useContext(SessionContext)
  function show(s: Session, e: React.MouseEvent) {
    e.preventDefault()
    const rect = e.currentTarget.getBoundingClientRect()
    request({ s, x: e.clientX || rect.left, y: e.clientY || rect.bottom, ...extra })
  }
  function key(s: Session | undefined, e: KeyboardEvent, anchor?: Element | null) {
    if (
      !s ||
      e.defaultPrevented ||
      e.metaKey ||
      e.ctrlKey ||
      e.isComposing ||
      e.keyCode === 229 ||
      e.getModifierState('AltGraph')
    )
      return false
    const action =
      e.altKey && !e.shiftKey && e.code === 'KeyG'
        ? 'group'
        : !e.altKey && !e.shiftKey && e.key === 'F2'
          ? 'rename'
          : undefined
    if (!action && (e.altKey || !(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)))) return false
    e.preventDefault()
    const box = (anchor || (e.target as HTMLElement)).getBoundingClientRect()
    if (!e.repeat) request({ s, action, x: box.left + 24, y: box.bottom, ...extra })
    return true
  }
  return { show, key }
}
export function download(text: string, name: string) {
  const href = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = href
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(href), 3000)
}
async function exportMarkdown(s: Session, progress: (n: number) => void, cancelled: () => boolean) {
  type Edge = { cursor: string } | { offset: number }
  let edge: Edge | undefined
  const seen = new Set<string>(),
    pages: string[] = []
  let size = 0
  do {
    const key = JSON.stringify(edge || {})
    if (seen.has(key) || size > 32_000_000 || pages.length >= 1000)
      throw Error('历史过长或翻页重复，未导出不完整的文件')
    seen.add(key)
    progress(pages.length + 1)
    const page: { messages: (Msg & { names?: string[] })[]; older?: Edge } = await api('history', {
      id: s.id,
      generation: s.generation,
      export: true,
      ...edge,
    })
    if (cancelled()) return
    const body = page.messages
      .filter((m) => !m.tool && ['assistant', 'user'].includes(m.role))
      .map((m) =>
        [
          '### ' + (m.role === 'user' ? '我' : s.agent) + ' · ' + time(m.time, true),
          m.text,
          m.names?.length ? '附件 · ' + m.names.join('、') : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
      )
      .join('\n\n')
    pages.push(body)
    size += body.length
    edge = page.older
  } while (edge)
  download('# ' + s.title + '\n\n' + pages.reverse().join('\n\n') + '\n', 'Deck-' + s.id.slice(0, 8) + '.md')
}
export function SessionActions({
  request,
  write,
  close,
  start,
  created,
  update,
  notify,
}: {
  request: SessionRequest
  write: boolean
  close: () => void
  start: () => void
  created: (s: Session) => void
  update: (s: Session, deleted: boolean) => void
  notify: (text: string) => void
}) {
  const { s, x, y } = request
  const [action, choose] = useState(request.action)
  const [saving, save] = useState(false),
    [error, warn] = useState(''),
    [page, progress] = useState(0)
  const [name, set] = useState(''),
    [groups, list] = useState<string[]>([]),
    [index, select] = useState(0)
  const menu = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    cancelled = useRef(false)
  const ref = { id: s.id, generation: s.generation }
  const create = write && !isEngineer(s.agent)
  const editable = create && !!s.generation && !s.readOnly && !s.archived
  const idle = s.status !== 'running' && !s.permissionPending
  const manage = create && !!s.generation && (editable || !!s.archived) && !s.main && !s.background && idle
  const options = [
    ['new', '新会话', Plus, 'N', create],
    ['sibling', '新建同组会话', Layers, 'S', editable],
    ['child', '新建子会话', GitBranch, 'B', editable && !s.permissionPending],
    ['group', '移动到分组', FolderInput, 'G', editable],
    ['rename', '重命名', Pencil, 'R', editable && idle],
    ['copy', '复制会话 ID', Copy, 'C', !!s.generation],
    ['export', '导出 Markdown', Download, 'E', !!s.generation],
    ['archive', s.archived ? '取消归档' : '归档', s.archived ? ArchiveRestore : Archive, 'A', manage],
    ['delete', '删除会话', Trash2, 'D', manage],
  ] as const
  const option = options.find(([id]) => id === action)
  const group = action === 'group'
  const value = name.trim(),
    q = value.toLowerCase()
  const matches = [...new Set([...(request.groups || []), ...groups, s.group || ''])]
    .filter((n) => n && n.toLowerCase().includes(q))
    .sort((a, b) => Number(b.toLowerCase().startsWith(q)) - Number(a.toLowerCase().startsWith(q)))
  const suggestion = matches[index] || matches[0]
  useEffect(() => {
    if (group && suggestion)
      input.current?.form
        ?.querySelector('.groupTags button[aria-pressed=true]')
        ?.scrollIntoView({ block: 'nearest' })
  }, [group, suggestion])
  useEffect(() => {
    if (group)
      void lists
        .read('groups', () => api<{ groups: string[] }>('groups'), 30000)
        .then((d) => list(d.groups))
        .catch(() => {})
  }, [group])
  useEffect(() => {
    if (action === 'rename' || action === 'group') {
      set(action === 'group' ? s.group || '' : s.title)
      requestAnimationFrame(() => {
        input.current?.focus()
        input.current?.select()
      })
    }
    if (action) return
    const node = menu.current!,
      dialog = node.closest('dialog')!
    function position() {
      dialog.style.left = Math.max(8, Math.min(x, innerWidth - dialog.offsetWidth - 8)) + 'px'
      dialog.style.top = Math.max(8, Math.min(y, innerHeight - dialog.offsetHeight - 8)) + 'px'
    }
    position()
    node.querySelector<HTMLButtonElement>('button:enabled')?.focus()
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [action, x, y, s])
  function dismiss() {
    if (saving && !page) return
    cancelled.current = true
    close()
  }
  async function run(id: Action) {
    if (saving || !options.find((item) => item[0] === id)?.[4]) return
    warn('')
    if (id === 'new') {
      close()
      start()
      return
    }
    if (!action && id !== 'copy' && id !== 'export') {
      choose(id)
      return
    }
    save(true)
    try {
      if (id === 'copy') {
        const data = await api<{ sessionId: string }>('sessionid', ref)
        if (!data.sessionId) throw Error('会话 ID 不可用')
        await navigator.clipboard.writeText(data.sessionId)
      } else if (id === 'export') {
        await exportMarkdown(s, progress, () => cancelled.current)
        if (cancelled.current) return
      } else if (id === 'child' || id === 'sibling') {
        const child = id === 'child'
        const res = await api('create', {
          agent: s.agent,
          confirm: true,
          requestId: requestId(),
          ...(child
            ? { parent: s.id, parentGeneration: s.generation, parentPermission: s.permission || null }
            : { sibling: s.id, siblingGeneration: s.generation, group: s.group || '' }),
        })
        const row: Session = {
          agent: s.agent,
          id: res.id,
          generation: res.generation,
          permission: res.permission,
          group: s.group,
          ...(child ? { parent: s.id, parentGeneration: s.generation } : {}),
          category: child ? '子任务' : '对话',
          title: child ? '子会话' : '新建会话',
          model: '',
          updated: Date.now(),
          status: '',
        }
        primeHistory(row)
        close()
        created(row)
        return
      } else {
        await api(id, {
          ...ref,
          confirm: true,
          requestId: requestId(),
          ...(id === 'group'
            ? { group: value, previous: s.group || '' }
            : id === 'rename'
              ? { name: value }
              : { previous: !!s.archived, archived: !s.archived }),
        })
        lists.drop(agentPrefix(s.agent))
        if (id === 'group') lists.drop('groups')
        request.changed?.(id, value)
        update(
          {
            ...s,
            ...(id === 'group'
              ? { group: value }
              : id === 'rename'
                ? { title: value }
                : { archived: !s.archived, readOnly: !s.archived }),
          },
          id === 'delete',
        )
      }
      close()
      notify(
        id === 'copy'
          ? '已复制完整会话 ID'
          : id === 'export'
            ? '已导出 Markdown'
            : id === 'delete'
              ? '会话已删除'
              : '已保存到 OpenClaw',
      )
    } catch (e) {
      if (cancelled.current) return
      warn((e as Error).message)
      save(false)
      progress(0)
    }
  }
  const editing = group || action === 'rename'
  const valid =
    !!option?.[4] &&
    !saving &&
    (group ? value !== (s.group || '') : action !== 'rename' || (!!value && value !== s.title))
  const details = {
    child:
      '保留父子关系和分组，不复制历史。继承权限为「' +
      ({
        'read-only': '只读',
        guarded: '先询问我',
        workspace: '自动审核',
        full: '完全访问，可在任意目录执行命令，无需审核',
      }[s.permission || ''] || '角色默认') +
      '」。',
    sibling: '在「' + (s.group || '未分组') + '」新建独立会话。使用角色默认权限，不继承历史或父子关系。',
    archive: s.archived ? '恢复到正常会话列表，保留原分组。' : '移入已归档，可在会话列表中恢复。',
    delete: (s.archived ? '' : '将先归档，再') + '删除此会话及聊天记录。Deck 无法撤销。',
  }
  if (!action)
    return (
      <Modal title="会话操作" variant="sessionMenu" onClose={dismiss}>
        <div
          role="menu"
          ref={menu}
          className="scroll"
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.altKey) return
            const buttons = [...e.currentTarget.querySelectorAll('button:enabled')] as HTMLButtonElement[]
            const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
            const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: buttons.length - 1 }[e.key]
            const choice = options.find((item) => item[3] === e.key.toUpperCase())
            if (next != null) {
              e.preventDefault()
              buttons[(next + buttons.length) % buttons.length]?.focus()
            }
            if (choice) {
              e.preventDefault()
              if (!e.repeat) void run(choice[0])
            }
          }}
        >
          <strong className="crop">{s.title}</strong>
          {options.map(([id, label, Icon, k, allowed]) => (
            <button
              key={id}
              role="menuitem"
              disabled={!allowed || saving}
              title={!allowed ? '当前会话或权限不支持此操作' : label}
              data-action={id}
              onClick={() => void run(id)}
            >
              <Icon size={16} />
              {label}
              <kbd>{k}</kbd>
            </button>
          ))}
          {page > 0 && <small>正在导出第 {page} 页 · Esc 取消</small>}
          {error && <small role="alert">{error}</small>}
        </div>
      </Modal>
    )
  return (
    <Modal key={action} title={group ? '会话分组' : option![1]} variant="groupEditor" onClose={dismiss}>
      <form
        className="groupForm"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) void run(action)
        }}
      >
        <strong className="crop">{s.title}</strong>
        {!option?.[4] ? (
          <small>当前会话或权限不支持此操作</small>
        ) : editing ? (
          <input
            ref={input}
            data-search=""
            disabled={saving}
            aria-label={group ? '分组名' : '会话名'}
            maxLength={group ? 256 : 140}
            autoComplete="off"
            placeholder={group ? '输入分组名，留空移出分组' : '输入新名称'}
            value={name}
            onChange={(e) => {
              set(e.target.value)
              select(0)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Enter') {
                e.preventDefault()
                if (valid && !e.repeat) void run(action)
                return
              }
              if (!group || !suggestion || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
              if (e.key === 'Tab' && value && suggestion !== name) {
                e.preventDefault()
                set(suggestion)
                select(0)
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                select((index + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length)
              }
            }}
          />
        ) : (
          <p>{details[action as keyof typeof details]}</p>
        )}
        {group && option?.[4] && (
          <>
            <div className="groupTags scroll">
              {['', ...matches]
                .filter((n) => n || !value)
                .map((n) => (
                  <button
                    type="button"
                    key={n}
                    aria-pressed={!!n && suggestion === n}
                    onClick={() => {
                      set(n)
                      select(0)
                      input.current?.focus()
                    }}
                  >
                    {n || '未分组'}
                  </button>
                ))}
            </div>
            <small>
              {value && suggestion && suggestion !== name ? (
                <>
                  ↑ ↓ 选择 · Tab 补全为「{suggestion}」<br />
                </>
              ) : null}
              Enter{' '}
              {value ? (matches.includes(value) ? '移入' : '新建并移入') + '「' + value + '」' : '移到未分组'}
            </small>
          </>
        )}
        {error && <small role="alert">{error}</small>}
        <div className="manageButtons">
          <button type="button" disabled={saving} onClick={dismiss}>
            取消
          </button>
          <button
            type="submit"
            className={'btn ' + (action === 'delete' ? 'danger' : 'primary')}
            disabled={!valid}
          >
            {saving ? '保存中…' : group ? '确认分组' : '确认' + option![1]}
          </button>
        </div>
      </form>
    </Modal>
  )
}
