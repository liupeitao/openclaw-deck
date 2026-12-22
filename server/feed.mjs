const pick = (row, path) => {
  if (typeof path !== 'string') return
  for (const part of path.split('.')) {
    if (!row || !Object.hasOwn(row, part)) return
    row = row[part]
  }
  return row
}
const scalar = (value, max = 160) =>
  typeof value === 'number' || typeof value === 'string' ? String(value).trim().slice(0, max) : ''
function external(value) {
  try {
    const u = new URL(value)
    if (['http:', 'https:'].includes(u.protocol) && !u.username && !u.password) return u.href
  } catch {}
  return ''
}
// Shared by server drivers and the browser's local, non-uploading JSON reader.
export function normalizeFeed(data, options = {}) {
  const rows = options.list
    ? pick(data, options.list)
    : [
        data,
        data?.items,
        data?.issues,
        data?.rows,
        data?.records,
        data?.data,
        data?.data?.list,
        data?.data?.records,
        data?.data?.items,
        data?.data?.rows,
      ].find(Array.isArray)
  if (!Array.isArray(rows)) throw Error('请提供 JSON 数组或配置列表字段')
  const items = new Map()
  let missing = 0,
    bytes = 0,
    cut = false
  for (const row of rows.slice(0, 800)) {
    if (!row || typeof row !== 'object') {
      missing++
      continue
    }
    const field = (name, ...keys) => {
      const configured = options.fields?.[name]
      if (configured) return pick(row, configured)
      for (const k of [name, ...keys]) {
        const v = pick(row, k)
        if (scalar(v)) return v
      }
    }
    const state = scalar(field('state', 'status.name', 'status', '状态', 'bugStatus'))
    if (
      options.openStates?.length
        ? !options.openStates.includes(state)
        : /^(closed|merged|resolved|done|rejected|已关闭|已合并|已完成|取消|已取消)$/i.test(state)
    )
      continue
    const title = scalar(field('title', 'name', 'summary', 'subject', 'bugTitle', '标题', '缺陷标题'), 360)
    const number = scalar(field('number', 'iid', 'issueKey', 'bugId', 'code', 'id', '编号', '缺陷编号'), 80)
    if (!title || !number) {
      missing++
      continue
    }
    const kind = ['issue', 'pr'].includes(options.kind)
      ? options.kind
      : /^(pr|mr|pull_request|merge_request|合并请求)$/i.test(field('kind', 'type'))
        ? 'pr'
        : 'issue'
    const project = scalar(options.project || field('project', 'projectName', 'project.name', '项目'))
    const key = JSON.stringify([kind, project, number])
    const url = external(field('html_url', 'web_url', 'url', 'link', '链接'))
    const raw = scalar(field('body', 'description', 'content', 'detail', '描述', 'bugDesc'), 64001)
    const body = raw.length > 64000 ? raw.slice(0, 64000) + '\n\n… 内容过长，请在来源查看全文。' : raw
    bytes += body.length
    if (bytes > 3000000) {
      cut = true
      break
    }
    const updated = field('updated', 'updated_at', 'updatedAt', 'updateTime', 'created_at', '更新时间')
    items.set(key, {
      key,
      kind,
      number,
      title,
      state: state || '待处理',
      project,
      url,
      body,
      updated: typeof updated === 'number' ? updated : Date.parse(updated) || 0,
      assignee: scalar(
        field(
          'assignee',
          'assignee.name',
          'assignee.login',
          'assignees.0.name',
          'owner',
          'assigneeName',
          'handler',
          '负责人',
        ),
      ),
      priority: scalar(field('priority', 'priority.name', 'severity', '优先级')),
      labels: Array.isArray(row.labels)
        ? row.labels
            .slice(0, 8)
            .map((l) => scalar(l?.name || l, 40))
            .filter(Boolean)
        : [],
    })
  }
  if (rows.length === missing && missing) throw Error('没有识别到编号和标题，请检查字段映射')
  return {
    items: [...items.values()],
    warning: [
      missing ? '跳过 ' + missing + ' 条缺少编号或标题的记录' : '',
      cut || rows.length > 800 ? '已达本次读取上限' : '',
    ]
      .filter(Boolean)
      .join(' · '),
  }
}
