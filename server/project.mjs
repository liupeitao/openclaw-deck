import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join, dirname, basename, resolve } from 'node:path'
import { lstat, readFile, realpath } from 'node:fs/promises'
import { canList } from './library.mjs'

const run = promisify(execFile)
const safePath = (name) =>
  typeof name === 'string' && name.length > 0 && name.split('/').every((part) => part && canList(part))
const verified = async (path) => (await realpath(path).catch(() => null)) === path
const clean = (s) => s.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 200)
const env = {
  PATH: '/usr/bin:/bin',
  HOME: '/nonexistent',
  LC_ALL: 'C',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_TERMINAL_PROMPT: '0',
  GIT_ALLOW_PROTOCOL: '',
  GIT_NO_LAZY_FETCH: '1',
  GIT_NO_REPLACE_OBJECTS: '1',
  GIT_LITERAL_PATHSPECS: '1',
  GIT_ATTR_NOSYSTEM: '1',
}

// Pin the worktree and its administration directory. A .git pointer may only
// reference a registered worktree of a different in-library repository.
async function repository(library, path) {
  const { full, base } = await library.entry(path, 'dir')
  for (let root = full; ; root = dirname(root)) {
    const marker = join(root, '.git')
    const info = await lstat(marker).catch(() => null)
    if (info) {
      if (info.isDirectory()) return { root, meta: marker, common: marker }
      if (info.isFile() && info.size < 4096 && info.nlink === 1) {
        const ref = /^gitdir: (.+)$/.exec((await readFile(marker, 'utf8')).trim())
        if (ref) {
          const meta = resolve(root, ref[1]),
            common = dirname(dirname(meta))
          if (
            basename(common) === '.git' &&
            basename(dirname(meta)) === 'worktrees' &&
            (await verified(meta))
          ) {
            await library.entry(dirname(common), 'dir')
            const admin = join(meta, 'gitdir')
            const back = join(meta, 'commondir')
            if (
              (await verified(admin)) &&
              (await verified(back)) &&
              resolve(meta, (await readFile(admin, 'utf8')).trim()) === marker &&
              resolve(meta, (await readFile(back, 'utf8')).trim()) === common
            )
              return { root, meta, common }
          }
        }
      }
      throw Error('不支持该 Git 工作树，或主仓库不在文件库范围内')
    }
    if (root === base || dirname(root) === root) break
  }
  throw Error('此目录不在文件库内的 Git 仓库中')
}

const diffOpts = ['--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--ignore-submodules=all']
function remoteSlug(remote) {
  const match =
    /^(?:git@gitee\.com:|https:\/\/gitee\.com\/|ssh:\/\/git@gitee\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(
      remote.trim(),
    )
  return match?.[1]
}
export async function inspectProject(library, { path, from, to, file, head }) {
  const { root, meta, common } = await repository(library, path)
  const git = async (...args) => {
    try {
      return (
        await run(
          'git',
          [
            '--no-optional-locks',
            '--no-pager',
            '--git-dir=' + meta,
            '--work-tree=' + root,
            '-c',
            'core.fsmonitor=false',
            '-c',
            'core.hooksPath=/dev/null',
            '-c',
            'core.attributesFile=/dev/null',
            '-c',
            'diff.external=',
            '-c',
            'log.showSignature=false',
            '-c',
            'submodule.recurse=false',
            '-c',
            'core.untrackedCache=false',
            ...args,
          ],
          { cwd: root, env, timeout: 6500, maxBuffer: 1600000 },
        )
      ).stdout
    } catch (e) {
      throw Error(
        e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
          ? 'Git 输出过大，请缩小范围'
          : 'Git 读取失败，请检查仓库状态和文件权限',
      )
    }
  }
  for (const config of [join(common, 'config'), join(meta, 'config.worktree')]) {
    const info = await lstat(config).catch(() => null)
    if (!info) continue
    if (!info.isFile() || info.nlink !== 1 || info.size > 256000) throw Error('不支持的 Git 配置')
    const keys = await git('config', '--file', config, '--no-includes', '--name-only', '--list')
    if (
      /^(?:include(?:if)?\.|filter\.|extensions\.partialclone|core\.alternaterefscommand|diff\..+\.(?:command|textconv))/im.test(
        keys,
      )
    )
      throw Error('仓库使用外部配置或处理器，已暂停 Git 预览')
  }
  for (const part of ['objects', 'refs', 'HEAD']) {
    const p = join(part === 'HEAD' ? meta : common, part)
    if (!(await verified(p))) throw Error('Git 元数据不可用')
  }
  if (await lstat(join(common, 'objects/info/alternates')).catch(() => null))
    throw Error('暂不支持外部对象库')
  const rev = (await git('rev-parse', '--verify', 'HEAD^{commit}').catch(() => '')).trim()
  if (!rev && to) throw Error('仓库尚无提交')
  if (head && rev !== head) throw Error('分支已更新，请刷新项目')
  const log = rev
    ? (await git('log', '--format=%H%x00%P%x00%ct%x00%s', '-40', rev, '--'))
        .trimEnd()
        .split('\n')
        .map((line) => {
          const [id, parents, at, title] = line.split('\0')
          return { id, parent: parents.split(' ')[0], at: Number(at) * 1000, title: clean(title || '') }
        })
    : []
  if (to) {
    const target = log.find((c) => c.id === to)
    if (!target || (from && !log.some((c) => c.id === from))) throw Error('请选择近期提交')
    const base = from || target.parent
    const args = base
      ? ['diff', ...diffOpts, base, to, '--']
      : ['diff-tree', '--root', '--no-commit-id', '-r', ...diffOpts, to, '--']
    const result = async (flag, name) => git(args[0], ...flag, ...args.slice(1), ...(name ? [name] : []))
    const changes = (await result(['--numstat', '-z'])).split('\0').filter(Boolean)
    const files = changes
      .flatMap((line) => {
        const [add, del, name, ...other] = line.split('\t')
        return !other.length && safePath(name) ? [{ add, del, name }] : []
      })
      .slice(0, 300)
    if (file !== undefined && !files.some((item) => item.name === file))
      throw Error('所选文件不在本次可见差异内')
    const patch = file ? await result(['--patch', '--unified=3'], file) : ''
    return {
      files,
      base,
      to,
      omitted: changes.length - files.length,
      patch: patch.slice(0, 90000),
      truncated: patch.length > 90000,
    }
  }
  const [status, branches, worktrees, remote] = await Promise.all([
    git('status', '--porcelain=v2', '--branch', '--untracked-files=normal', '--ignore-submodules=all', '-z'),
    git(
      'for-each-ref',
      '--count=80',
      '--sort=-committerdate',
      '--format=%(refname:short)%00%(objectname)',
      'refs/heads',
    ),
    git('worktree', 'list', '--porcelain', '-z'),
    git('config', '--local', '--get', 'remote.origin.url').catch(() => ''),
  ])
  const stats = {},
    changed = []
  let excluded = 0
  const rows = status.split('\0')
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i]
    if (!line) continue
    if (line.startsWith('# branch.')) {
      const [key, ...value] = line.slice(9).split(' ')
      stats[key] = clean(value.join(' '))
      continue
    }
    const name = line
      .split(' ')
      .slice({ 1: 8, 2: 9, u: 10, '?': 1 }[line[0]] ?? Infinity)
      .join(' ')
    if (line[0] === '2') i++
    if (!safePath(name.replace(/\/$/, '')) || changed.length >= 300) {
      excluded++
      continue
    }
    changed.push({ name, kind: line[0] === '?' ? '??' : line.slice(2, 4) })
  }
  const trees = []
  for (const record of worktrees.split('\0\0').slice(0, 30)) {
    const [where, , branch] = record.split('\0')
    const location = where.slice(9)
    if (
      where.startsWith('worktree ') &&
      library.accepts(location) &&
      (await library.entry(location, 'dir').catch(() => null))
    ) {
      trees.push({ path: location, branch: clean((branch || '').replace('branch refs/heads/', '')) })
    }
  }
  return {
    root,
    head: rev,
    log,
    branch: stats.head || '未命名',
    upstream: stats.upstream,
    delta: stats.ab,
    changed,
    excluded,
    branches: branches
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((s) => {
        const [name, id] = s.split('\0')
        return { name: clean(name), id }
      }),
    trees,
    project: remoteSlug(remote),
  }
}
