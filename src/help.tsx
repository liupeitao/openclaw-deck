import { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  Building2,
  Command,
  Contact,
  MessageCircle,
  Navigation,
  Radar,
  Search,
  X,
} from 'lucide-react'
import { Modal, Empty } from './ui'
const buildGroups = (engineer: string) => [
  [
    '常用操作',
    Command,
    '场景里用单键打开功能。列表里直接输入即可搜索。',
    [
      ['?', '系统快捷键，Alt 加分类序号切页'],
      ['F', '建筑入口进门，其他位置给头顶角色或当前角色新建会话'],
      ['T', '展开头顶消息的原会话，汇报直达对应轮次，审批提醒打开审批页'],
      ['Z · Shift Z', '星港天色 · 切换光照、恢复跟随本机时间'],
      ['Alt C', '呼叫 ' + engineer + ' · 需网关已配置该角色'],
      ['F8', '性能监视器 · 帧率、绘制调用、内存、同步耗时和缓存命中率'],
      ['/ · Ctrl K', '全局搜索与命令'],
      ['Alt N', '档案、会话列表、对话或智能体与会话目镜中，新建对话'],
      ['1 · 2', '智能体、会话台'],
      ['3 · 4', '调度台、实时动态'],
      ['5', '星港驿站 · Alt 1–3 切换审批、待发队列、工作回顾'],
      ['6', '开发接力 · Alt 1–6 切换阶段，按步骤确认派发与验收'],
      ['Ctrl F', '选中当前搜索词'],
      ['↑ ↓ · Enter', '在列表中选择、打开'],
      ['Tab · Shift Tab', '下一个、上一个控件'],
      ['Esc', '逐层退出，返回上个窗口'],
    ],
  ],
  [
    '对话与附件',
    MessageCircle,
    'Alt L 阅读记录，Alt I 回到输入框。阅读快捷键只在记录区生效。',
    [
      ['Ctrl F', '在对话顶部检索正文、书签，自动查找更早记录'],
      ['↑ ↓ / Enter / Esc', '预览匹配 / 定位原文 / 取消并回到原位'],
      ['Alt L · Alt I', '阅读对话、返回输入框'],
      ['Alt S · Alt Q', '聚焦会话树、查看任务追踪'],
      ['J · K', '向下、向上滚动三行'],
      ['D · U', '向下、向上翻半屏'],
      ['T', '展开或收起执行过程、工具组'],
      ['[ · ]', '上一项、下一项执行摘要或工具组'],
      ['← · →', '在展开的工具组标题上切换调用'],
      ['Shift T', '收起全部执行过程和工具组'],
      ['Enter · Shift Enter', '发送、换行'],
      ['/ · Tab', '打开命令和技能候选，↑ ↓ 选择，Tab 补全且不发送'],
      ['Alt Y', '会话信息 · 上下文、Token、缓存、技能和 MCP'],
      ['/new · /reset', '新会话，旧记录保留'],
      ['/continue', '继续当前会话'],
      ['/compact', '确认后压缩上下文'],
      ['Alt A', '切换智能体'],
      ['Alt M · Alt T', '切换模型、思考等级'],
      ['Alt P', '会话权限，确认后更改'],
      ['Alt PageUp', '提前加载上一页，滚到顶部也会自动加载'],
      ['Ctrl / ⌘ Enter', '运行时改用另一种发送方式'],
      ['/steer · /queue', '补充当前任务、排队到下一轮'],
      ['/branch · /sessions', '创建子会话、切换会话'],
      ['Alt ↑ · Alt ↓', '上一轮、下一轮对话'],
      ['Alt R', '立即刷新对话历史'],
      ['Alt Z', '回退到当前轮之前，确认后重新编辑'],
      ['Alt V', '查看会话版本，切回原对话'],
      ['Alt U', '选择附件，也可拖放文件'],
      ['Ctrl V', '在输入框粘贴图片或文件'],
      ['Alt B', '查找会话附件和产物'],
      ['Alt W', '随行，漫游时按 T 展开'],
    ],
  ],
  [
    '文件阅读',
    BookOpen,
    '预览打开后即可滚动。聚焦视频、输入框或工作表选择器时保留原生按键。',
    [
      ['J · K', '向下、向上滚动三行'],
      ['D · U', '向下、向上翻半屏'],
      ['↓ · ↑', '向下、向上滚动'],
      ['PgDn · PgUp', '下翻、上翻一屏'],
      ['空格 · Shift 空格', '下翻、上翻一屏'],
      ['Home · End', '回到开头、跳到末尾'],
      ['[ · ]', '上一节、下一节'],
      ['← · →', 'PDF 上一页、下一页，宽表横移'],
      ['+ · − · 0', '放大、缩小、还原比例'],
      ['Alt ←', '返回上份文件'],
      ['Esc', '关闭预览，回到原位置'],
    ],
  ],
  [
    '智能体档案',
    Contact,
    'Alt 加数字按页面从左至右排列。输入转达内容时也能切换。',
    [
      ['I · J', '当前角色档案、会话列表'],
      ['Alt 1 · 2 · 3', '档案、会话、执行'],
      ['Alt 4 · 5 · 6', '技能、MCP、转达'],
      ['Alt A', '按名称、ID 或模型搜索智能体，↑ ↓ 选择，Enter 切换'],
      ['Alt [ · Alt ]', '上一个、下一个角色'],
      ['Alt M', '档案页 · 记忆星图，查引导文件与任务'],
      ['Alt L', '该角色已发指令'],
      ['Shift F10', '会话行菜单 · N 新建，S 同组，B 子会话，C 复制 ID，E 导出，A 归档或恢复，D 删除'],
      ['F2 · Alt G', '重命名、移动到分组'],
      ['Tab · Enter', '分组时补全候选、按输入原文确认'],
      ['Alt Q', '会话页查看任务追踪'],
      ['Alt S', '选择工具所属会话'],
      ['Alt R', '强制更新当前清单'],
      ['方向键 · Enter', '预览技能或 MCP，进入详情'],
      ['Ctrl Enter', '核对转达草稿，再次确认发送'],
    ],
  ],
  [
    '任务与协作',
    Radar,
    '从甲板发起任务，在任务追踪里查看进度，已发指令里查看原文。',
    [
      ['U · /tasks', '任务追踪和待收汇报'],
      ['L', '已发指令，搜索后回车定位原文'],
      ['G', '协作小队与编队跟随'],
      ['X · Shift X', '现场搭话、新开会话'],
      ['Y', '委托当前智能体转达'],
      ['F', '离开建筑入口后新建完整会话，发送前不创建记录'],
      ['T', '展开头顶消息、汇报或随行的原会话，L 查看指令回执'],
      ['Ctrl Enter', '从甲板发送并展开完整对话'],
    ],
  ],
  [
    '项目与目录',
    Building2,
    '进入目录后直接输入可筛选本层。用 Alt 加方向键在层级和历史间移动。',
    [
      ['P · O · N', '前往项目大厦、文件馆、节点站'],
      ['F', '看到入口提示时进入建筑'],
      ['Alt 1–3', '在三座建筑间切换'],
      ['Alt ↑', '目录上一级'],
      ['退格', '搜索为空时返回父目录'],
      ['Alt ← · Alt Home', '回到上次位置、回到入口'],
      ['Alt G', '版本轨迹 · 工作树、近期提交、文件差异与 Ken 审查'],
      ['Alt C', '在当前目录起草 ' + engineer + ' 审查请求，确认后发送'],
      ['Alt A', '在问津书院拆读当前项目'],
      ['Alt D', '选中目录完整路径'],
      ['Ctrl Enter', '深搜当前目录下的文件名'],
    ],
  ],
  [
    '飞行与漫游',
    Navigation,
    '退出输入框后使用移动键。Esc 逐层关闭互动，回到场景后保留当前位置与视角。',
    [
      ['W A S D', '行走或飞行'],
      ['Q · E', '下降、上升'],
      ['Shift', '移动时加速'],
      ['拖动', '环顾四周，保持当前航线'],
      ['方向键 · WASD', '接管自动飞行'],
      ['Esc', '停止自动飞行，保留当前位置'],
      ['滚轮', '推近或拉远'],
      ['空格', '飞行刹停，步行跳跃'],
      ['B · E', '进入步行街、重新起飞'],
      ['M', '星港全舆图，可搜功能和地点导航'],
      ['F', '抵达建筑时进站，其他位置新建会话'],
      ['Z · Shift Z', '切换天色或恢复自动，演示模式两分钟一昼夜'],
      ['[ · ]', '切换智能体'],
      ['1–4', '原地打开目镜，输入搜索，↑ ↓ 选择，PgUp / PgDn 跳选，Enter 确认'],
      ['← →', '调度台切换最近执行和即将执行。搜索时用 Alt + ← →'],
      ['Alt 1–4', '目镜内切换智能体、会话台、调度台、实时动态'],
      ['Alt I · Alt J', '智能体目镜打开档案、查看会话'],
      ['Alt R · Alt PgDn', '刷新目镜、在会话台加载更多'],
      ['Esc', '收起目镜。飞行中恢复原航线，再按可停止自动飞行'],
      ['V · C', '穿环计时、环城巡航'],
      ['H', '隐藏或显示界面'],
      ['R · Home', '回到初始视角'],
    ],
  ],
  [
   '全舆图与游艺',BookOpen,
   '按 M 搜索地名。选地名直接进入，选飞机图标可亲自飞抵。书院与悬赏令都只起草指令。',
   [
     ['M · F','打开全舆图 · 在门前进入'],
     ['← · →','书院上一课、下一课'],
     ['Alt 1–4','仓库全景、引用图、符号图、调用链'],
     ['Alt Q','研习室 · 读码自测、Git 变更影响与运行证据'],
     ['Alt Enter','放大或还原书院窗口'],
     ['↑ ↓ · Enter','选分支，深入文件或查看符号'],
     ['+ / − · 0','缩放脑图、居中复位'],
     ['/ · Esc','搜索文件和符号、返回上一层'],
     ['V · T','在书院打开原文、请教砚舟'],
     ['↑ ↓ · Enter','在云阙关选择悬赏令、阅读详情'],
     ['J K · D U','读令时滚动、翻半屏'],
     ['方向键 · Tab','飞靶瞄准、切换锁定目标'],
     ['Space · P','开始或射击、暂停或继续'],
     ['Esc','靶场先暂停，再离场'],
   ],
  ],
] as const
const norm = (s: string) => s.toLowerCase().replace(/[\s+·]/g, '')
export function Help({ close, engineer = 'Ken' }: { close: () => void; engineer?: string }) {
  const groups = buildGroups(engineer)
  const [tab, set] = useState(0),
    [q, search] = useState('')
  const input = useRef<HTMLInputElement>(null),
    pane = useRef<HTMLDivElement>(null)
  function change(i: number) {
    set(i)
    search('')
    input.current?.focus()
  }
  const filter = norm(q)
  const matches = groups
    .map(([name, , , rows], i) => ({
      name,
      i,
      rows: rows.filter((r) =>
        filter ? filter === 'alt' + (i + 1) || norm(name + r.join(' ')).includes(filter) : i === tab,
      ),
    }))
    .filter((g) => g.rows.length)
  useEffect(() => {
    pane.current?.scrollTo(0, 0)
  }, [tab, q])
  return (
    <Modal title="操作指南" variant="keyGuide" onClose={close}>
      <section
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey) return
          if (e.key === 'Escape' && q) {
            e.preventDefault()
            search('')
            return
          }
          const digit = /^Digit([1-9])$/.exec(e.code)
          if (e.altKey && !e.shiftKey && digit && Number(digit[1]) <= groups.length) {
            e.preventDefault()
            change(Number(digit[1]) - 1)
            return
          }
          if (e.altKey) return
          if (!q && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault()
            change((tab + groups.length + (e.key === 'ArrowDown' ? 1 : -1)) % groups.length)
          } else if (['PageUp', 'PageDown', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault()
            pane.current?.scrollBy(
              0,
              (e.key.startsWith('Page') ? pane.current.clientHeight * 0.85 : 64) *
                (e.key.endsWith('Down') ? 1 : -1),
            )
          }
        }}
      >
        <div className="keyQuery">
          <Search size={18} />
          <input
            ref={input}
            autoFocus
            data-search=""
            aria-label="搜索快捷键"
            placeholder="搜索功能或按键，如 Alt R"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
          {q ? (
            <button aria-label="清空搜索" onClick={() => change(tab)}>
              <X size={15} />
            </button>
          ) : (
            <kbd>Ctrl F</kbd>
          )}
        </div>
        <div className="keyBody">
          <div role="navigation" className="scroll keyNav" aria-label="快捷键分类">
            {groups.map(([name, Icon], i) => (
              <button
                key={name}
                ref={(el) => {
                  if (i === tab) el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                }}
                aria-pressed={!q && i === tab}
                onClick={() => change(i)}
              >
                <Icon size={16} />
                <span>{name}</span>
                <kbd>Alt {i + 1}</kbd>
              </button>
            ))}
          </div>
          <div className="scroll keyPage" ref={pane}>
            {!filter && <p>{groups[tab][2]}</p>}
            {!matches.length && <Empty>没有匹配的快捷键，按 Esc 清空搜索</Empty>}
            {matches.map((g) => (
              <section key={g.name}>
                <h3>
                  {g.name}
                  <small>{g.rows.length} 项</small>
                </h3>
                <div className="keyList">
                  {g.rows.map(([key, label]) => (
                    <div key={key + label}>
                      <span>{label}</span>
                      <kbd>{key}</kbd>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
        <footer>Alt 1–{groups.length} 切换分类　·　输入搜索　·　PgUp / PgDn 翻屏　·　Esc 返回</footer>
      </section>
    </Modal>
  )
}
