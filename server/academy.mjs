import { basename, dirname, extname, join, relative } from 'node:path'

const code = /\.(?:[cm]?[jt]sx?|py|go|rs|java|cpp|hpp|c|h|kt|sh|vue|svelte|rb|php|swift|gd|dart)$/i
const test = /(?:^|\/)(?:__tests__|tests?|specs?|test_[^/]+)(?:\/|\.)|[._-](?:test|spec)\.|_test\.go$/i
const manifest =
  /^(?:package\.json|pyproject\.toml|go\.mod|Cargo\.toml|pom\.xml|build\.gradle|CMakeLists\.txt|project\.godot|composer\.json|Makefile)$/i
const entry = /^(?:main|app|index|cli|server|__main__|start|manage|lib)\./i
const ignored = /^(?:dist|target|vendor|build|coverage|out|venv|cache|generated|third_party|Pods|tmp|env)$/i
const skip = /\.(?:min\.[cm]?js|d\.ts|bundle\.js)$/i
const exts = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
  '.vue',
  '.svelte',
  '.py',
  '.rs',
  '.h',
  '.hpp',
]
function kind(path) {
  const name = basename(path)
  return test.test(path)
    ? 'test'
    : /^readme(?:\.|$)/i.test(name)
      ? 'readme'
      : manifest.test(name)
        ? 'manifest'
        : entry.test(name)
          ? 'entry'
          : 'module'
}
function references(path, source, index) {
  const result = new Map()
  const resolve = (base, line) => {
    const choices = [
      base,
      ...exts.map((e) => base + e),
      ...exts.map((e) => join(base, 'index' + e)),
      join(base, '__init__.py'),
      join(base, 'mod.rs'),
    ]
    if (/\.js$/.test(base)) choices.push(base.slice(0, -3) + '.ts', base.slice(0, -3) + '.tsx')
    const target = choices.find((c) => index.has(c))
    if (target && target !== path && !result.has(target)) result.set(target, line)
  }
  // Prefer declarations and exported names over local scratch variables in long modules.
  const primary = [],
    other = []
  const bindings = new Map()
  const lines = source.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].slice(0, 600)
    if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) continue
    const decl = line.match(
      /^\s*(?:(?:export|default|async|public|pub|static|abstract)\s+)*(class|function|def|fn|func|interface|const|struct|enum)\s+([\w$]{1,120})\b/,
    )
    if (decl) {
      const bucket = decl[1] !== 'const' || /^export\b/.test(line) ? primary : other
      if (bucket.length < 24) bucket.push({ name: decl[2], kind: decl[1], line: i + 1 })
    }
    if (result.size >= 48) continue
    // Include identifier hints only for unambiguous single-line named imports.
    const named = line.match(/^\s*(?:import|export)\s+(?:type\s+)?\{([^}]{1,240})\}\s+from\s+['"]\./)
    if (named) {
      const names = named[1]
        .split(',')
        .map((p) => p.trim().match(/^(?:type\s+)?([\w$]+)(?:\s+as\s+[\w$]+)?$/)?.[1])
        .filter(Boolean)
        .slice(0, 4)
      if (names.length) bindings.set(i + 1, names)
    }
    for (const hit of line.matchAll(
      /(?:\b(?:from|import|require)\s*\(?\s*|#include\s*)['"](\.[^'"]{1,200}|[\w/.-]+\.h(?:pp)?)['"]/g,
    ))
      resolve(join(dirname(path), hit[1]), i + 1)
    if (path.endsWith('.py')) {
      const hit = line.match(/^\s*(?:from|import)\s+([\w.]+)/)
      if (hit) {
        const dots = hit[1].match(/^\.+/)?.[0].length || 0
        const base = hit[1].slice(dots).replaceAll('.', '/')
        if (dots) resolve(join(dirname(path), '../'.repeat(dots - 1), base), i + 1)
        else {
          resolve(base, i + 1)
          resolve(join('src', base), i + 1)
        }
      }
    }
    if (path.endsWith('.rs')) {
      const hit = line.match(/^\s*(?:pub\s+)?mod\s+(\w+)\s*;/)
      if (hit) resolve(join(dirname(path), hit[1]), i + 1)
    }
  }
  return {
    lines: lines.length - Number(source.endsWith('\n')),
    symbols: [...primary, ...other].slice(0, 24).sort((a, b) => a.line - b.line),
    imports: Array.from(result, ([path, line]) => ({
      path,
      line,
      ...(bindings.has(line) ? { names: bindings.get(line) } : {}),
    })),
  }
}
// Walk only the existing Library view. No git, build tool, package hook or project code runs.
export async function inspectRepo(library, input, jobs) {
  const sources = []
  const { full } = await library.entry(input, 'dir')
  const queue = [full],
    files = [],
    languages = {}
  let partial = false,
    dirs = 0,
    budget = 24 * 1024 * 1024,
    pages = 0
  while (queue.length && dirs < 512 && pages < 640 && files.length < 3000) {
    const path = queue.shift()
    dirs++
    let offset = 0
    do {
      const page = await library.list({ path, offset }).catch(() => null)
      pages++
      if (!page) {
        partial = true
        break
      }
      for (const f of page.items) {
        if (f.dir) {
          if (!ignored.test(f.name)) queue.push(f.path)
          continue
        }
        const path = relative(full, f.path)
        if (
          skip.test(path) ||
          !(code.test(path) || manifest.test(f.name) || /^README(?:\.md|\.rst|\.txt)?$/i.test(f.name))
        )
          continue
        if (files.length === 3000) {
          partial = true
          break
        }
        const type = kind(path)
        files.push({ path, type, size: f.size, imports: [], symbols: [], usedBy: [] })
        if (code.test(path)) {
          const key = extname(path).slice(1).toLowerCase()
          languages[key] = (languages[key] || 0) + 1
        }
      }
      offset = page.next
      if (page.partial || (offset != null && (files.length >= 3000 || pages >= 640))) partial = true
    } while (offset != null && pages < 640 && files.length < 3000)
  }
  if (queue.length) partial = true
  if (!files.length) throw Error('没有找到可读的源码、README 或构建清单。请换到项目根目录。')
  const index = new Map(files.map((f) => [f.path, f]))
  const rank = { readme: 0, manifest: 1, entry: 2, module: 3, test: 4 }
  files.sort(
    (a, b) =>
      rank[a.type] - rank[b.type] ||
      a.path.split('/').length - b.path.split('/').length ||
      a.path.localeCompare(b.path),
  )
  let declared
  const candidates = files.filter((f) => {
    if (f.size > 192 * 1024 || budget < f.size) {
      partial = true
      return false
    }
    budget -= f.size
    return true
  })
  for (let i = 0; i < candidates.length; i += 8) {
    await Promise.all(
      candidates.slice(i, i + 8).map(async (f) => {
        const file = await library.read(join(full, f.path), 192 * 1024).catch(() => null)
        if (!file || file.base64 || file.notice) {
          partial = true
          return
        }
        if (f.path === 'package.json') {
          try {
            const pkg = JSON.parse(file.content)
            const start = pkg.scripts?.start
            const script =
              typeof start === 'string' &&
              start.trim().match(/^(?:node|tsx|ts-node|bun|deno run)\s+(?:\.\/)?([\w][\w./-]*)(?:\s|$)/)?.[1]
            for (const target of [
              pkg.source,
              pkg.main,
              pkg.module,
              ...(typeof pkg.bin === 'string' ? [pkg.bin] : Object.values(pkg.bin || {})),
              script,
            ]) {
              if (
                typeof target === 'string' &&
                code.test(target) &&
                index.has(target.replace(/^\.\//, '')) &&
                !test.test(target)
              ) {
                declared = target.replace(/^\.\//, '')
                break
              }
            }
          } catch {}
        }
        if (code.test(f.path)) {
          Object.assign(f, references(f.path, file.content, index))
          if (jobs && f.lines) sources.push({ path: f.path, lines: f.lines, content: file.content })
        } else f.lines = file.content.split('\n').length - Number(file.content.endsWith('\n'))
      }),
    )
  }
  const quick = course(files, index, declared)
  const report = { name: basename(full), path: full, partial, dirs, languages, files, steps: quick }
  if (jobs) {
    // Parallel reads finish out of order. Feed identical snapshots to the resolver in a stable order.
    sources.sort((a, b) => a.path.localeCompare(b.path, 'en'))
    report.graph = jobs.start(input, sources, applyGraph(report, declared))
  }
  return report
}

function applyGraph(report, declared) {
  return ({ parsed, ...graph }) => {
    const patches = new Map(parsed.map((file) => [file.path, file]))
    const files = report.files.map((file) => ({ ...file, ...patches.get(file.path), usedBy: [] }))
    const index = new Map(files.map((file) => [file.path, file]))
    const steps = course(files, index, declared)
    return { ...report, files, steps, graph: { ...graph, parsed: parsed.length } }
  }
}

function course(files, index, declared) {
  for (const file of files) for (const edge of file.imports) index.get(edge.path).usedBy.push(file.path)
  const steps = []
  function add(file, stage, why, prompt) {
    if (file && !steps.some((s) => s.path === file.path)) steps.push({ stage, path: file.path, why, prompt })
  }
  const first = (type) => files.find((f) => f.type === type)
  const main =
    index.get(declared) ||
    files.find((f) => f.type === 'entry' && f.imports.length) ||
    first('entry') ||
    first('module')
  add(first('readme'), '辨用途', '从项目自己的说明确认目标、用法和限制。', '使用者给它什么，又能得到什么？')
  add(
    first('manifest'),
    '寻线索',
    '核对构建清单中的依赖和启动约定。先读配置，无需执行。',
    '有哪些启动命令或依赖值得回到源码验证？',
  )
  add(
    main,
    '找入口',
    declared ? '清单指向这份文件。' : '按文件名和目录深度推选的入口，实际入口需结合启动配置核对。',
    '谁先接收输入？第一处调用把它交给了谁？',
  )
  let cursor = main
  for (let n = 0; n < 3 && cursor; n++) {
    const prev = cursor
    const edge = prev.imports
      .filter((e) => index.get(e.path).type !== 'test' && !steps.some((s) => s.path === e.path))
      .sort((a, b) => index.get(b.path).imports.length - index.get(a.path).imports.length)[0]
    if (!edge) break
    cursor = index.get(edge.path)
    add(
      cursor,
      '追依赖',
      prev.path + ' 第 ' + edge.line + ' 行引用了此模块。',
      '沿导入的符号回到上一文件，找出它实际在哪里被调用。',
    )
  }
  const route = new Set(steps.map((s) => s.path))
  const hub = files
    .filter((f) => f.type !== 'test' && !steps.some((s) => s.path === f.path))
    .map((f) => ({ path: f.path, usedBy: f.usedBy.filter((p) => index.get(p).type !== 'test') }))
    .filter(
      (f) =>
        f.usedBy.length > 1 &&
        (f.usedBy.some((path) => route.has(path)) ||
          index.get(f.path).imports.some((e) => route.has(e.path))),
    )
    .sort((a, b) => b.usedBy.length - a.usedBy.length)[0]
  if (hub)
    add(
      hub,
      '看枢纽',
      '采样内有 ' + hub.usedBy.length + ' 个非测试文件引用此处。',
      '如果改变它的返回值，哪些使用方会受影响？',
    )
  const specs = files.filter(
    (f) =>
      f.type === 'test' && !/^(?:fixtures?|helpers?|samples?|setup|utils?)(?:\.|$)/i.test(basename(f.path)),
  )
  // Many suites reach production files through a shared fixture. Prefer a named
  // test covering this route over a direct test of a side module.
  const spec =
    specs
      .map((file) => {
        const names = basename(file.path).split(/[._-]/)
        const direct = new Set(file.imports.map((e) => e.path))
        const indirect = new Set(
          file.imports.flatMap((e) => {
            const helper = index.get(e.path)
            return helper.type === 'test' ? helper.imports.map((i) => i.path) : []
          }),
        )
        let score = Number(names.includes('test') || names.includes('spec'))
        for (const path of route) {
          if (!direct.has(path) && !indirect.has(path)) continue
          score += (direct.has(path) ? 4 : 1) + (names.includes(basename(path, extname(path))) ? 6 : 0)
        }
        return { file, score }
      })
      .sort((a, b) => b.score - a.score)[0]?.file || first('test')
  add(spec, '验理解', '按测试目录、文件名和对路线的引用筛选。', '找一个断言，预测输入变化后它是否会失败。')
  return steps
}
