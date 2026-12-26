import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'

test('agent group names are deduplicated and scoped, including catalog tail pages', async () => {
  const { b, sessions } = fixture()
  await b.overview()
  b.client.request = async (method, p) => {
    assert.equal(method, 'sessions.list')
    assert.equal(p.agentId, 'nova')
    assert.equal(p.offset, 100)
    assert.equal(p.includeDerivedTitles, false)
    const group = { ...sessions[0], category: 'Maps' }
    return {
      sessions: [
        group,
        group,
        { ...group, category: 'Old', archived: true },
        { ...sessions[1], category: 'Other' },
      ],
      hasMore: true,
      nextOffset: 104,
    }
  }
  assert.deepEqual(await b.handle('agentgroups', { agent: 'nova', offset: 100 }), {
    groups: ['Maps'],
    next: 104,
  })
  await assert.rejects(b.handle('agentgroups', { agent: 'nova', offset: -1 }))
})

test('context respects session boundaries, unsupported capabilities, and assistant-only outputs', async () => {
  const { b, sessions } = fixture({ readonly: true })
  const [row] = (await b.overview()).sessions
  const ref = { id: row.id, generation: row.generation }
  const source = b.sessions.get(row.id)
  b.client.request = async (method, p) => {
    if (method === 'sessions.list') {
      assert.equal(p.spawnedBy, source.key)
      const child = { ...sessions[1], parentSessionKey: source.key, parentSessionId: source.sid }
      return {
        sessions: [
          sessions[0],
          child,
          { ...child, key: 'unrelated', parentSessionId: 'previous' },
          sessions[2],
        ],
      }
    }
    assert.equal(p.sessionKey, source.key)
    assert.equal(p.agentId, row.agent)
    if (method === 'sessions.diff') return { sessionKey: 'other', files: [{ path: 'secret' }] }
    if (method === 'progressCard.get') throw Error('not supported')
    assert.equal(method, 'artifacts.list')
    assert.equal(p.messageRole, 'assistant')
    return {
      artifacts: [
        { id: 'one', fileName: 'summary.md' },
        { id: 'two', fileName: 'input.md', messageRole: 'user' },
      ],
    }
  }
  const card = await b.handle('sessioncontext', ref)
  assert.equal(card.plan, undefined)
  assert.equal(card.summary, undefined)
  assert.equal(card.children.length, 1)
  assert.equal(card.children[0].agent, 'orbit')
  assert.deepEqual(
    card.outputs.map((f) => f.name),
    ['summary.md'],
  )
  assert.match(card.outputs[0].path, /^deck-artifact:/)
  assert.ok(!JSON.stringify(card).includes(source.key))
  assert.equal(card.unavailable, false)
  source.blocked = true
  await assert.rejects(b.handle('sessioncontext', ref), /已切换/)
})

test('late card replies cannot cross a generation change or return raw patches', async () => {
  const { b } = fixture()
  const [row] = (await b.overview()).sessions
  const source = b.sessions.get(row.id)
  const pending = Promise.withResolvers()
  b.client.request = async (method, p) => {
    if (method === 'sessions.diff') {
      assert.equal(p.summaryOnly, true)
      return {
        sessionKey: source.key,
        files: [{ path: 'notes.md', patch: 'omitted', additions: 3, deletions: 0 }],
        additions: 3,
        deletions: 0,
      }
    }
    if (method === 'progressCard.get') return pending.promise
    throw Error('unavailable')
  }
  const ref = { id: row.id, generation: row.generation }
  const first = b.handle('sessioncontext', ref)
  pending.resolve({ card: { sessionKey: 'other', markdown: 'not ours' } })
  const result = await first
  assert.equal(result.plan, undefined)
  assert.equal(result.summary.additions, 3)
  assert.ok(!JSON.stringify(result).includes('omitted'))
  const late = b.handle('sessioncontext', ref)
  source.sid = 'replacement'
  await assert.rejects(late, /已切换/)
  await assert.rejects(b.handle('sessioncontext', ref), /已切换/)
})

test('archive pages isolate agents and names even when the gateway ignores a filter', async () => {
  const { b, sessions } = fixture()
  await b.overview()
  let stuck = false
  b.client.request = async (method, p) => {
    assert.equal(method, 'sessions.list')
    assert.equal(p.agentId, 'nova')
    assert.equal(p.archived, true)
    if (p.limit === 100) assert.equal(p.group, 'Archive:Docs')
    return {
      sessions: [
        { ...sessions[0], category: 'Archive:Docs', archived: true },
        { ...sessions[1], category: 'Archive:Docs', archived: true },
        { ...sessions[2], agentId: 'nova', category: 'Archive:Docs', archived: false },
        { ...sessions[3], agentId: 'nova', category: 'Reports', archived: true },
      ],
      totalCount: p.offset + 5,
      ...(stuck ? { hasMore: true, nextOffset: p.offset } : {}),
    }
  }
  const page = await b.handle('agentpage', { agent: 'nova', filter: 'archived:Archive:Docs' })
  assert.deepEqual(
    page.sessions.map((row) => row.group),
    ['Archive:Docs'],
  )
  assert.equal(page.next, 4)
  const ref = { agent: 'nova', archived: true, offset: 100 }
  assert.deepEqual(await b.handle('agentgroups', ref), { groups: ['Archive:Docs', 'Reports'], next: 104 })
  stuck = true
  assert.ok((await b.handle('agentgroups', ref)).incomplete)
})

test('coalesced readers receive completed sections without waiting for another capability', async () => {
  const { b } = fixture()
  const [row] = (await b.overview()).sessions
  const ref = { id: row.id, generation: row.generation }
  const pending = Promise.withResolvers()
  let calls = 0
  b.client.request = async (method, p) => {
    if (method === 'sessions.diff') return pending.promise
    if (method === 'progressCard.get') {
      calls++
      return { card: { sessionKey: p.sessionKey, markdown: 'first' } }
    }
    throw Error('not supported')
  }
  const seen = []
  const slow = b.handle('sessioncontext', ref, (p) => seen.push(p))
  const quick = await b.handle('sessioncontext', { ...ref, parts: ['plan'] })
  assert.equal(calls, 1)
  assert.equal(quick.plan.note, 'first')
  assert.deepEqual(
    seen.filter((x) => x.data).map((x) => x.part),
    ['plan'],
  )
  b.sessions.get(row.id).blocked = true
  pending.resolve({ sessionKey: b.sessions.get(row.id).key, files: [{ path: 'ignored' }] })
  await assert.rejects(slow, /已切换/)
  assert.equal(
    seen.some((x) => x.part === 'changes'),
    false,
  )
  b.sessions.get(row.id).blocked = false
  for (const parts of [[], ['outputs', 'outputs'], ['__proto__'], ['foo']]) {
    await assert.rejects(b.handle('sessioncontext', { ...ref, parts }), /参数无效/)
  }
})
