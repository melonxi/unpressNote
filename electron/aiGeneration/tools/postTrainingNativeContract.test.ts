const test = require('node:test')
const assert = require('node:assert/strict')
const { z } = require('zod')

const { buildSearchKnowledgeTool } = require('./searchKnowledge')
const { buildGetContextTool } = require('./getContext')
const { buildSearchExactTool } = require('./searchExact')
const { buildListDocumentsTool } = require('./listDocuments')
const { createCorpusAccessSession } = require('./corpusAccessSession')

const identityTool = (definition) => definition

function freshCatalog() {
  return [{
    id: 'n1',
    title: 'Alpha',
    sourceRevision: 'rev-1',
    indexRevision: 'rev-1',
  }]
}

function createSession(overrides = {}) {
  return createCorpusAccessSession({
    question: 'Alpha 使用什么数据库？',
    scope: { kind: 'document_set', documentIds: ['n1'], corpusRevision: 'rev-1' },
    catalog: freshCatalog(),
    ...overrides,
  })
}

test('V3 searchKnowledge exposes only the canonical single-query schema', async () => {
  const session = createSession()
  const calls = []
  const searchKnowledge = buildSearchKnowledgeTool({
    tool: identityTool,
    z,
    contractVersion: 'v3',
    session,
    ragVector: {
      performRAG: async (queries, limit, noteId) => {
        calls.push({ queries, limit, noteId })
        return [{ noteId: 'n1', chunkId: 'n1:1', content: 'Alpha 使用 SQLite 数据库。' }]
      },
    },
    toEvidenceList: (items) => items,
    getNoteTitle: () => 'Alpha',
  })

  assert.equal(searchKnowledge.inputSchema.safeParse({ query: 'Alpha 数据库', limit: 3 }).success, true)
  assert.equal(searchKnowledge.inputSchema.safeParse({
    queries: [{ queryId: 'q1', text: 'Alpha 数据库' }],
  }).success, false)

  const result = await searchKnowledge.execute({ query: 'Alpha 数据库', limit: 3 })
  assert.deepEqual(calls, [{ queries: ['Alpha 数据库'], limit: 3, noteId: null }])
  assert.equal(result.schemaVersion, 3)
  assert.equal(result.status, 'success')
  assert.equal(result.data.coverage, 'top_k')
  assert.equal(result.data.items[0].text, 'Alpha 使用 SQLite 数据库。')
  assert.deepEqual(result.data.items[0].anchor, { chunkId: 'n1:1' })
  assert.equal(result.instruction, undefined)
  assert.equal(result.queryExecution, undefined)

  const internal = session.getSnapshot().toolResults.at(-1)
  assert.equal(internal.toolName, 'searchKnowledge')
  assert.equal(internal.result.queryExecution.queries[0].executedQuery, 'Alpha 数据库')
})

test('V3 knowledge tools expose one unambiguous schema each', () => {
  const session = createSession({ noteIdHint: 'n1' })
  const ragVector = {
    readIndexedNoteRows: async () => [],
  }
  const getContext = buildGetContextTool({
    tool: identityTool,
    z,
    session,
    ragVector,
    contractVersion: 'v3',
  })
  const searchExact = buildSearchExactTool({
    tool: identityTool,
    z,
    session,
    ragVector,
    catalog: freshCatalog(),
    contractVersion: 'v3',
  })
  const listDocuments = buildListDocumentsTool({
    tool: identityTool,
    z,
    session,
    catalog: freshCatalog(),
    contractVersion: 'v3',
  })

  assert.equal(getContext.inputSchema.safeParse({
    noteId: 'n1',
    anchorChunkId: 'n1:1',
    beforeChunks: 4,
  }).success, false)
  assert.equal(getContext.inputSchema.safeParse({ noteId: 'n1', anchorChunkId: 'n1:1' }).success, true)

  assert.equal(searchExact.inputSchema.safeParse({
    text: 'SQLite',
    caseSensitive: true,
    pageSize: 10,
  }).success, true)
  assert.equal(searchExact.inputSchema.safeParse({ pattern: 'SQLite', match: 'literal' }).success, false)

  assert.equal(listDocuments.inputSchema.safeParse({ titleContains: 'Alpha', pageSize: 10 }).success, true)
  assert.equal(listDocuments.inputSchema.safeParse({ titleContains: 'Alpha', limit: 10 }).success, false)
})

test('V3 exhaustive zero-match observation exposes a citation-free proof policy', async () => {
  const session = createSession()
  const searchExact = buildSearchExactTool({
    tool: identityTool,
    z,
    session,
    ragVector: { readIndexedNoteRows: async () => [] },
    catalog: freshCatalog(),
    contractVersion: 'v3',
  })

  const result = await searchExact.execute({ text: 'not-present' })
  assert.equal(result.data.complete, true)
  assert.equal(result.data.total, 0)
  assert.equal(result.data.matchStatus, 'zero_matches')
  assert.equal(result.data.citationPolicy, 'no_citation_for_zero_matches')
})

test('V3 observations use stable error codes and compact limits', async () => {
  const session = createSession({ budgets: { maxToolCalls: 1 } })
  const searchKnowledge = buildSearchKnowledgeTool({
    tool: identityTool,
    z,
    contractVersion: 'v3',
    session,
    ragVector: { performRAG: async () => [] },
    toEvidenceList: (items) => items,
  })

  const first = await searchKnowledge.execute({ query: 'missing' })
  const second = await searchKnowledge.execute({ query: 'retry' })

  assert.equal(first.status, 'success')
  assert.deepEqual(first.data.items, [])
  assert.equal(first.limits.toolCallsRemaining, 0)
  assert.equal(second.status, 'error')
  assert.equal(second.error.code, 'BUDGET_EXCEEDED')
  assert.equal(second.error.retryable, false)
  assert.equal(second.limits.stopReason, 'budget')
})

test('V3 searchKnowledge supports independent calls issued in the same model step', async () => {
  const session = createSession({
    budgets: {
      maxToolCalls: 4,
      maxRetrievalAttempts: 4,
      maxConsecutiveNoProgress: 3,
    },
  })
  const searchKnowledge = buildSearchKnowledgeTool({
    tool: identityTool,
    z,
    contractVersion: 'v3',
    session,
    ragVector: {
      performRAG: async ([query]) => [{
        noteId: 'n1',
        chunkId: `n1:${query}`,
        content: `evidence for ${query}`,
      }],
    },
    toEvidenceList: (items) => items,
  })

  const [first, second] = await Promise.all([
    searchKnowledge.execute({ query: 'subgoal A' }),
    searchKnowledge.execute({ query: 'subgoal B' }),
  ])

  assert.equal(first.status, 'success')
  assert.equal(second.status, 'success')
  assert.notEqual(first.data.items[0].citationId, second.data.items[0].citationId)
  assert.equal(session.getSnapshot().attempts.length, 2)
})
