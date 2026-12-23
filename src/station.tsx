import { useEffect, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  CalendarRange,
  Check,
  ClipboardCopy,
  FilePenLine,
  ListOrdered,
  Pause,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { api, time, type Session } from './api'
import { Modal, CheckBox, Empty } from './ui'
import { labels, type Order } from './orders'
import type { Ticket, TurnQueue } from './turnQueue'
import './station.css'

type Approval = {
  id: string
  stamp: string
  agent: string
  session: string
  expires: number
  allowed: string[]
  command: string
  cwd: string
  path: string
  host: string
  node: string
  warning: string
  env: string[]
}
export function useApprovals(enabled: boolean) {
  const [active, toggle] = useState(false)
  const [items, set] = useState<Approval[]>([])
  const [error, warn] = useState('')
  const [seq, bump] = useState(0)
  const refresh = () => bump((n) => n + 1)
  useEffect(() => {
    if (!enabled || !active) {
      set([])
      if (!enabled) {
        warn('')
        toggle(false)
      }
      return
    }
    let done = false,
      pending = false,
      again = false
    async function load() {
      if (document.hidden) return
      if (pending) {
        again = true
        return
      }
      pending = true
      try {
        const data = await api<{ items: Approval[] }>('approvals', {})
        if (!done) {
          set(data.items)
          warn('')
        }
      } catch (e) {
        if (!done) {
          set([])
          warn((e as Error).message)
          toggle(false)
        }
      } finally {
        pending = false
        if (!done && again) {
          again = false
          void load()
        }
      }
    }
    void load()
    const timer = setInterval(load, 12000)
    const expire = setInterval(
      () =>
        set((old) =>
          old.some((o) => o.expires <= Date.now()) ? old.filter((o) => o.expires > Date.now()) : old,
        ),
      1000,
    )
    window.addEventListener('deck-approvals', load)
    document.addEventListener('visibilitychange', load)
    return () => {
      done = true
      clearInterval(timer)
      clearInterval(expire)
      window.removeEventListener('deck-approvals', load)
      document.removeEventListener('visibilitychange', load)
    }
  }, [active, enabled, seq])
  return { active, toggle, items: enabled && active ? items : [], error, refresh }
}

export function TicketActions({ ticket: t, queue: q }: { ticket: Ticket; queue: TurnQueue }) {
  const list = q.tickets.filter((x) => x.payload.id === t.payload.id)
  const i = list.indexOf(t)
  const [draft, edit] = useState<string>()
  const close = () => edit(undefined)
  return (
    <>
      <button
        title="上移待发消息"
        disabled={t.sending || i <= 0 || list[i - 1]?.sending}
        onClick={() => q.move(t, -1)}
      >
        <ArrowUp size={14} />
      </button>
      <button
        title="下移待发消息"
        disabled={t.sending || i >= list.length - 1 || list[i + 1]?.sending}
        onClick={() => q.move(t, 1)}
      >
        <ArrowDown size={14} />
      </button>
      {!t.blocked && (
        <button title="暂停待发消息" disabled={t.sending} onClick={() => q.pause(t)}>
          <Pause size={14} />
        </button>
      )}
      <button
        title="编辑待发消息"
        disabled={t.sending}
        onClick={() => {
          q.pause(t)
          edit(t.payload.text)
        }}
      >
        <FilePenLine size={14} />
      </button>
      {draft !== undefined && (
        <Modal onClose={close} title="编辑待发消息" variant="narrow stationEdit">
          <textarea rows={6} value={draft} maxLength={32000} onChange={(e) => edit(e.target.value)} />
          <small>编辑时暂停此条。保存后需手动发送，附件保持不变。</small>
          <div className="tools">
            <button className="btn" onClick={close}>
              取消
            </button>
            <button
              className="btn primary"
              disabled={!draft.trim()}
              onClick={() => {
                q.edit(t, draft)
                close()
              }}
            >
              保存修改
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}

function Expiry({ expires }: { expires: number }) {
  const [now, set] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <span className="coral">{Math.max(0, Math.ceil((expires - now) / 1000))} 秒后过期</span>
}
const tabs = ['执行审批', '待发队列', '工作回顾']
export function Station({
  approvals: a,
  queue: q,
  orders,
  sessions,
  write,
  resume,
  inspect,
  confirm,
  close,
  notify,
}: {
  approvals: ReturnType<typeof useApprovals>
  queue: TurnQueue
  orders: Order[]
  sessions: Session[]
  write: boolean
  resume: (s: Session) => void
  inspect: (ref: string) => void
  close: () => void
  notify: (msg: string) => void
  confirm: (title: string, detail: string, fn: () => Promise<void>) => void
}) {
  const [tab, pick] = useState(a.items.length ? 0 : q.tickets.length ? 1 : 0)
  const [day, changeDay] = useState('today')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        !e.altKey ||
        !/^Digit[123]$/.test(e.code) ||
        document.querySelectorAll('dialog[open]').length !== 1
      )
        return
      e.preventDefault()
      pick(+e.code.slice(-1) - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const mask = q.privateMode
  const cutoff = new Date()
  cutoff.setHours(0, 0, 0, 0)
  if (day === 'week') cutoff.setDate(cutoff.getDate() - 6)
  const list = orders.filter((o) => day === 'all' || o.at >= +cutoff)
  const done = list.filter((o) => ['final', 'replied'].includes(o.state)).length
  const bad = list.filter((o) => ['aborted', 'error'].includes(o.state)).length
  const report = () =>
    [
      '# 工作回顾 · ' + new Date().toLocaleDateString(),
      list.length + ' 条指令，已结束 ' + done + '，异常或中止 ' + bad,
      ...list.map(
        (o) =>
          '- ' +
          time(o.at, true) +
          ' · ' +
          o.agent +
          ' · ' +
          (labels[o.state] || o.state) +
          ' · ' +
          (o.text || o.title || o.ref).slice(0, 160).replace(/\s+/g, ' '),
      ),
    ].join('\n')
  function decide(item: Approval, decision: string) {
    confirm(
      decision === 'deny' ? '拒绝执行' : '仅允许本次执行',
      [item.agent, item.host, item.cwd, item.command].filter(Boolean).join('\n'),
      async () => {
        try {
          await api('approvals', { id: item.id, decision, confirm: true, stamp: item.stamp })
        } finally {
          a.refresh()
        }
      },
    )
  }
  return (
    <Modal title="星港驿站" variant="station" onClose={close}>
      <div className="stationTabs">
        {[ShieldCheck, ListOrdered, CalendarRange].map((Icon, i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => pick(i)}>
            <Icon size={17} />
            {tabs[i]}
            <em>{[a.items.length, q.tickets.length, orders.length][i]}</em>
            <kbd>Alt {i + 1}</kbd>
          </button>
        ))}
      </div>
      <div className="scroll stationBody" key={tab} tabIndex={0}>
        {tab === 0 ? (
          <>
            <div className="stationOps">
              <span className="fill">
                {mask
                  ? '隐私模式下暂停审批'
                  : !write
                    ? '当前连接无法审批'
                    : a.active
                      ? '本窗口接收中 · 仅限命令执行'
                      : '开启后，可在甲板接收待审批提醒。'}
              </span>
              <button className="btn" disabled={!write || mask} onClick={() => a.toggle(!a.active)}>
                {a.active ? '暂停接收' : '接收审批'}
              </button>
              {a.active && (
                <button className="ico" title="刷新审批" onClick={a.refresh}>
                  <RefreshCw size={17} />
                </button>
              )}
            </div>
            {a.error && <p className="warn">{a.error}</p>}
            {!a.items.length && (
              <div className="stationBlank">
                <ShieldCheck size={44} />
                <strong>{a.active ? '暂无待审批命令' : '执行前，先看清命令与目录'}</strong>
                <span>只允许单次放行或拒绝。决定前会重新核对网关记录。</span>
              </div>
            )}
            {a.items.map((item) => {
              const s = sessions.find((x) => x.id === item.session)
              return (
                <article key={item.stamp}>
                  <div className="stationOps">
                    <strong>{item.agent || '未知角色'}</strong>
                    <span className="fill">{[item.host, item.node].filter(Boolean).join(' · ')}</span>
                    <Expiry expires={item.expires} />
                  </div>
                  <small>工作目录　{item.cwd || '网关未提供'}</small>
                  <pre dir="ltr">{item.command || '未提供完整命令'}</pre>
                  {item.path && <small>执行文件　{item.path}</small>}
                  {item.env.length > 0 && <small>环境变量名　{item.env.join(' · ')}</small>}
                  {item.warning && <p className="warn">{item.warning}</p>}
                  <div className="stationOps">
                    {s && (
                      <button className="btn" onClick={() => resume(s)}>
                        原会话 <ArrowUpRight size={15} />
                      </button>
                    )}
                    <span className="fill" />
                    {!item.allowed.includes('allow-once') && <small>单次授权不可用，请在原端核对</small>}
                    {item.allowed.includes('deny') && (
                      <button className="btn" onClick={() => decide(item, 'deny')}>
                        <X size={15} />
                        拒绝
                      </button>
                    )}
                    {item.allowed.includes('allow-once') && (
                      <button className="btn primary" onClick={() => decide(item, 'allow-once')}>
                        <Check size={15} />
                        仅允许一次
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </>
        ) : tab === 1 ? (
          <>
            <div className="stationOps">
              {mask ? (
                '隐私模式下不保存队列'
              ) : (
                <CheckBox checked={q.remember} change={q.save}>
                  允许本标签页刷新后恢复待发文字
                </CheckBox>
              )}
            </div>
            <p className="hint">只保存文字，不含附件、模型与思考设置。恢复后逐条暂停，核对原会话后再发送。</p>
            {!q.tickets.length && <Empty>在对话中选择排队，或使用 /queue 添加下一条指令</Empty>}
            {q.tickets.map((t) => {
              const p = t.payload,
                s = sessions.find((x) => x.id === p.id && x.generation === p.generation)
              return (
                <article key={p.requestId}>
                  <div className="stationOps">
                    <strong>{s?.agent || p.agent || p.id.slice(0, 8)}</strong>
                    <small className="fill crop">{!mask && s?.title}</small>
                    <small>{t.sending ? '发送中' : t.blocked || '等待上一轮结束'}</small>
                  </div>
                  <p>
                    {mask ? '内容已隐藏' : p.text}
                    {p.attachments?.length ? ' · 含附件' : ''}
                  </p>
                  <div className="stationOps">
                    {s ? (
                      <button className="btn" onClick={() => resume(s)}>
                        前往会话 <ArrowUpRight size={14} />
                      </button>
                    ) : (
                      <small>请在会话列表载入原会话后核对</small>
                    )}
                    <span className="fill" />
                    {!mask && <TicketActions queue={q} ticket={t} />}
                    <button title="移出队列" disabled={t.sending} onClick={() => q.remove(t)}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                </article>
              )
            })}
          </>
        ) : (
          <>
            <div className="stationOps">
              {[
                ['today', '今天'],
                ['week', '近七天'],
                ['all', '近期记录'],
              ].map(([value, label]) => (
                <button key={value} aria-pressed={day === value} onClick={() => changeDay(value)}>
                  {label}
                </button>
              ))}
              <span className="fill" />
              <button
                className="btn"
                disabled={mask || !list.length}
                onClick={() =>
                  navigator.clipboard.writeText(report()).then(
                    () => notify('已复制 Markdown 回顾草稿'),
                    () => notify('浏览器未允许复制'),
                  )
                }
              >
                <ClipboardCopy size={15} />
                复制回顾
              </button>
            </div>
            <div className="stationStats">
              {[list.length, new Set(list.map((o) => o.agent)).size, done, bad].map((n, i) => (
                <div key={i}>
                  <strong>{n}</strong>
                  {['已发指令', '参与角色', '已结束', '异常或中止'][i]}
                </div>
              ))}
            </div>
            <small>仅统计甲板近期已发记录。选择一条查看回复和文件。</small>
            {list.map((o) => (
              <button key={o.ref} className="row" onClick={() => inspect(o.ref)}>
                <time>{time(o.at, true)}</time>
                <strong>{o.agent}</strong>
                <span className="fill crop">{mask ? '内容已隐藏' : o.text || o.title || '查看原文'}</span>
                <small>{labels[o.state] || o.state}</small>
                <ArrowUpRight size={15} />
              </button>
            ))}
          </>
        )}
      </div>
    </Modal>
  )
}
