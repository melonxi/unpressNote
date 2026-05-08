const test = require('node:test')
const assert = require('node:assert/strict')
const { z } = require('zod')

const { buildSearchNotesTool } = require('./searchNotes')

const passthroughTool = (def) => def

function makeRagVector(performRAG = async () => []) {
  return { performRAG }
}

function makeStubs(overrides = {}) {
  return {
    standaloneQuery: overrides.standaloneQuery
      ?? (async ({ question }) => ({ rewritten: question })),
    expandQuery: overrides.expandQuery
      ?? (async ({ question }) => ({ queries: [question, `${question} 的同义改写`] })),
    toEvidenceList: overrides.toEvidenceList
      ?? ((results) => results.map(([doc, score], idx) => ({
        citationId: idx + 1,
        noteId: doc.metadata?.noteId ?? '',
        chunkId: doc.metadata?.chunkId ?? `chunk-${idx}`,
        preview: String(doc.pageContent || '').slice(0, 60),
        content: String(doc.pageContent || ''),
        score,
      }))),
    generate: overrides.generate ?? (async () => ({ text: 'noop' })),
    getHistory: overrides.getHistory ?? (() => []),
  }
}

test('searchNotes happy path: rewrites + expands + retrieves + shapes evidence', async () => {
  const calls = { performRAG: null, standalone: null, expand: null }

  const stubs = makeStubs({
    standaloneQuery: async (opts) => {
      calls.standalone = opts
      return { rewritten: '改写后的问题' }
    },
    expandQuery: async (opts) => {
      calls.expand = opts
      return { queries: ['改写后的问题', '同义改写 1', '同义改写 2'] }
    },
  })

  const ragVector = makeRagVector(async (queries, k, noteId) => {
    calls.performRAG = { queries, k, noteId }
    return [
      [{ pageContent: '笔记 A 的内容', metadata: { noteId: 'n1', chunkId: 'n1::0' } }, 0.1],
      [{ pageContent: '笔记 B 的内容', metadata: { noteId: 'n2', chunkId: 'n2::0' } }, 0.2],
    ]
  })

  const tool = buildSearchNotesTool({
    tool: passthroughTool,
    z,
    ragVector,
    ...stubs,
    noteIdHint: null,
  })

  const result = await tool.execute({ query: '原始问题', k: 5 })

  assert.equal(calls.standalone.question, '原始问题')
  assert.equal(calls.expand.question, '改写后的问题')
  assert.deepEqual(calls.performRAG.queries, ['改写后的问题', '同义改写 1', '同义改写 2'])
  assert.equal(calls.performRAG.k, 5)
  assert.equal(calls.performRAG.noteId, null)

  assert.equal(result.rewrittenQuery, '改写后的问题')
  assert.deepEqual(result.expandedQueries, ['改写后的问题', '同义改写 1', '同义改写 2'])
  assert.equal(result.count, 2)
  assert.equal(result.evidence[0].noteId, 'n1')
  assert.equal(result.evidence[1].noteId, 'n2')
  assert.equal(result.evidence[0].citationId, 1)
  assert.equal(result.evidence[1].citationId, 2)
  assert.equal(result.evidence[0].localId, 1)
  assert.equal(result.evidence[1].localId, 2)
})

test('searchNotes: citationId is globally monotonic across multiple tool calls', async () => {
  const stubs = makeStubs()
  const ragVector = makeRagVector(async () => [
    [{ pageContent: 'hit', metadata: { noteId: 'n', chunkId: 'n::0' } }, 0.1],
    [{ pageContent: 'hit2', metadata: { noteId: 'n', chunkId: 'n::1' } }, 0.2],
  ])

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs })

  const first = await tool.execute({ query: 'q1' })
  const second = await tool.execute({ query: 'q2' })

  assert.deepEqual(first.evidence.map((e) => e.citationId), [1, 2])
  assert.deepEqual(second.evidence.map((e) => e.citationId), [3, 4])
  assert.deepEqual(second.evidence.map((e) => e.localId), [1, 2])
})

test('searchNotes: standaloneQuery failure falls back to original query', async () => {
  const stubs = makeStubs({
    standaloneQuery: async () => { throw new Error('boom') },
    expandQuery: async ({ question }) => ({ queries: [question] }),
  })
  let receivedQueries = null
  const ragVector = makeRagVector(async (queries) => {
    receivedQueries = queries
    return []
  })

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs })
  const result = await tool.execute({ query: '原始问题' })

  assert.deepEqual(receivedQueries, ['原始问题'])
  assert.equal(result.rewrittenQuery, '原始问题')
})

test('searchNotes: expandQuery failure falls back to single rewritten query', async () => {
  const stubs = makeStubs({
    standaloneQuery: async () => ({ rewritten: '独立化的问题' }),
    expandQuery: async () => { throw new Error('expand boom') },
  })
  let receivedQueries = null
  const ragVector = makeRagVector(async (queries) => {
    receivedQueries = queries
    return []
  })

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs })
  const result = await tool.execute({ query: '原始问题' })

  assert.deepEqual(receivedQueries, ['独立化的问题'])
  assert.deepEqual(result.expandedQueries, ['独立化的问题'])
})

test('searchNotes: explicit noteId in args overrides noteIdHint', async () => {
  const stubs = makeStubs()
  let receivedNoteId = null
  const ragVector = makeRagVector(async (_q, _k, noteId) => {
    receivedNoteId = noteId
    return []
  })

  const tool = buildSearchNotesTool({
    tool: passthroughTool, z, ragVector, ...stubs,
    noteIdHint: 'hint-note',
  })
  await tool.execute({ query: 'q', noteId: 'explicit-note' })

  assert.equal(receivedNoteId, 'explicit-note')
})

test('searchNotes: no args.noteId falls back to noteIdHint', async () => {
  const stubs = makeStubs()
  let receivedNoteId = null
  const ragVector = makeRagVector(async (_q, _k, noteId) => {
    receivedNoteId = noteId
    return []
  })

  const tool = buildSearchNotesTool({
    tool: passthroughTool, z, ragVector, ...stubs,
    noteIdHint: 'hint-note',
  })
  await tool.execute({ query: 'q' })

  assert.equal(receivedNoteId, 'hint-note')
})

test('searchNotes: invalid k coerces to default 5', async () => {
  const stubs = makeStubs()
  let receivedK = null
  const ragVector = makeRagVector(async (_q, k) => {
    receivedK = k
    return []
  })

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs })

  await tool.execute({ query: 'q' })
  assert.equal(receivedK, 5)

  await tool.execute({ query: 'q', k: 0 })
  assert.equal(receivedK, 5)

  await tool.execute({ query: 'q', k: 7 })
  assert.equal(receivedK, 7)
})

test('searchNotes: throws on missing required deps', () => {
  assert.throws(() => buildSearchNotesTool({}), /requires a `tool` factory/)
  assert.throws(
    () => buildSearchNotesTool({ tool: passthroughTool }),
    /requires zod/,
  )
  assert.throws(
    () => buildSearchNotesTool({ tool: passthroughTool, z }),
    /requires a ragVector/,
  )
})
