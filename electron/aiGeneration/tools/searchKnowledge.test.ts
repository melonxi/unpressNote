const test = require('node:test')
const assert = require('node:assert/strict')
const { z } = require('zod')
const { buildSearchKnowledgeTool } = require('./searchKnowledge')
const { createEvidenceLedger } = require('./evidenceLedger')

function passthroughTool(definition) { return definition }

function evidence(content = '证据正文') {
  return {
    noteId: 'note-1',
    noteTitle: 'Agent Design',
    chunkId: 'note-1:1',
    chunkIndex: 1,
    headingPath: ['工具链', '限制'],
    blockType: 'paragraph',
    contentHash: 'hash-1',
    score: 0.8,
    content,
    preview: content,
  }
}

test('searchKnowledge V1 adapter executes the exact input query without LLM work', async () => {
  const calls = []
  let generateCalls = 0
  const tool = buildSearchKnowledgeTool({
    tool: passthroughTool,
    z,
    ragVector: {
      async performRAG(queries, k, noteId, options) {
        calls.push({ queries, k, noteId, options })
        return []
      },
    },
    toEvidenceList: (results) => results,
    // These legacy dependencies are deliberately ignored by the V2 builder.
    generate: async () => { generateCalls += 1 },
    standaloneQuery: async () => { generateCalls += 1 },
    expandQuery: async () => { generateCalls += 1 },
  })

  const result = await tool.execute({ query: '  原样 query  ', k: 3 })

  assert.match(tool.description, /按照 Agent 已规划的查询检索/)
  assert.match(tool.description, /不会改写查询/)
  assert.equal(result.schemaVersion, 2)
  assert.equal(result.execution.status, 'ok')
  assert.deepEqual(calls[0].queries, ['  原样 query  '])
  assert.equal(calls[0].k, 3)
  assert.equal(calls[0].options.rerankStrategyName, 'cross-encoder')
  assert.equal(calls[0].options.relevanceGate, true)
  assert.equal(result.queryExecution.queries[0].inputQuery, '  原样 query  ')
  assert.equal(result.queryExecution.queries[0].executedQuery, '  原样 query  ')
  assert.equal(generateCalls, 0)
})

test('searchKnowledge exposes a gated zero-result without authorizing rejected candidates', async () => {
  const session = createEvidenceLedger({ question: '什么是元气森林' })
  const tool = buildSearchKnowledgeTool({
    tool: passthroughTool,
    z,
    session,
    contractVersion: 'v3',
    ragVector: {
      async performRAG() {
        return {
          results: [],
          trace: {
            retriever: 'hybrid-cross-encoder',
            relevanceGate: {
              enabled: true,
              strategy: 'cross-encoder',
              threshold: 0,
              inputCount: 5,
              acceptedCount: 0,
              rejectedCount: 5,
              reasonCounts: { below_threshold: 5 },
            },
          },
          stages: {
            hybrid: [1, 2, 3, 4, 5],
            relevanceAccepted: [],
            relevanceRejected: [1, 2, 3, 4, 5],
            final: [],
          },
        }
      },
    },
    toEvidenceList: (results) => results,
  })

  const result = await tool.execute({ query: '什么是元气森林' })

  assert.equal(result.status, 'success')
  assert.equal(result.data.items.length, 0)
  assert.equal(result.data.matchStatus, 'no_relevant_candidates')
  assert.equal(result.data.citationPolicy, 'no_citation_for_no_relevant_candidates')
  assert.equal(session.getSnapshot().evidence.length, 0)
  assert.equal(session.getSnapshot().authorizedNoteIds.length, 0)
  const internal = session.getSnapshot().toolResults.at(-1).result
  assert.equal(internal.queryExecution.queries[0].candidateCount, 5)
  assert.equal(internal.queryExecution.queries[0].acceptedCount, 0)
  assert.equal(internal.retrievalMeta.matchStatus, 'no_relevant_candidates')
})

test('searchKnowledge executes bounded subgoal queries and preserves deduplicated attribution', async () => {
  const calls = []
  const session = createEvidenceLedger({
    question: '比较两个方面',
    scope: { kind: 'document_set', documentIds: ['note-1'], corpusRevision: 'corpus-1' },
    catalog: [{
      id: 'note-1',
      title: 'Agent Design',
      sourceRevision: 'rev-1',
      indexRevision: 'rev-1',
      freshnessStatus: 'fresh',
    }],
  })
  const tool = buildSearchKnowledgeTool({
    tool: passthroughTool,
    z,
    session,
    ragVector: {
      async performRAG(queries) {
        calls.push(queries)
        return {
          results: [evidence()],
          trace: { retriever: 'hybrid-rerank' },
          stages: { hybrid: [1, 2, 3], final: [1] },
        }
      },
    },
    toEvidenceList: (results) => results,
  })

  const result = await tool.execute({
    queries: [
      { queryId: 'q-design', subgoalId: 'design', text: '设计边界' },
      { queryId: 'q-runtime', subgoalId: 'runtime', text: '运行时作用' },
    ],
    kPerQuery: 4,
  })

  assert.equal(result.execution.status, 'ok')
  assert.deepEqual(calls, [['设计边界'], ['运行时作用']])
  assert.equal(result.queryExecution.queries.length, 2)
  assert.equal(result.queryExecution.queries[0].candidateCount, 3)
  assert.equal(result.queryExecution.queries[0].truncation, 'yes')
  assert.equal(result.evidence.length, 1)
  assert.deepEqual(result.evidence[0].retrievalMatches, [
    { queryId: 'q-design', subgoalId: 'design', rank: 1, score: 0.8 },
    { queryId: 'q-runtime', subgoalId: 'runtime', rank: 1, score: 0.8 },
  ])
  assert.deepEqual(result.contextTargets, [{
    noteId: 'note-1',
    anchorChunkId: 'note-1:1',
    headingPath: ['工具链', '限制'],
    citationIds: [1],
    rank: 1,
  }])
  assert.equal(result.retrievalMeta.scopeFreshness, 'fresh')
  assert.equal(result.retrievalMeta.evidenceFreshness, 'fresh')
  assert.equal(session.getSnapshot().attempts.length, 2)
})

test('searchKnowledge runs the queries that fit instead of rejecting the whole batch', async () => {
  const calls = []
  const session = createEvidenceLedger({
    budgets: {
      maxToolCalls: 4,
      maxRetrievalAttempts: 1,
      maxConsecutiveNoProgress: 2,
    },
  })
  const tool = buildSearchKnowledgeTool({
    tool: passthroughTool,
    z,
    session,
    ragVector: {
      async performRAG(queries) {
        calls.push(queries)
        return []
      },
    },
    toEvidenceList: (results) => results,
  })

  const result = await tool.execute({
    queries: [
      { queryId: 'q1', text: 'first' },
      { queryId: 'q2', text: 'second' },
    ],
  })

  assert.equal(result.execution.status, 'partial')
  assert.equal(result.execution.errors[0].code, 'BUDGET_RETRIEVAL_ATTEMPTS_TRUNCATED')
  assert.deepEqual(calls, [['first']])
  assert.equal(session.getBudgetSnapshot().retrievalAttemptsUsed, 1)
  assert.equal(session.getBudgetSnapshot().rejectionOccurred, false)
})

test('searchKnowledge returns partial execution facts without readiness or next-action fields', async () => {
  const tool = buildSearchKnowledgeTool({
    tool: passthroughTool,
    z,
    ragVector: {
      async performRAG(queries) {
        if (queries[0] === '失败查询') throw new Error('backend unavailable')
        return [evidence('成功证据')]
      },
    },
    toEvidenceList: (results) => results,
  })

  const result = await tool.execute({
    queries: [
      { text: '成功查询' },
      { text: '失败查询' },
    ],
  })

  assert.equal(result.execution.status, 'partial')
  assert.equal(result.execution.errors[0].queryId, 'q2')
  assert.equal(result.execution.errors[0].code, 'RETRIEVAL_FAILED')
  assert.equal(result.evidence.length, 1)
  for (const removed of [
    'readiness',
    'evidenceState',
    'answerPolicy',
    'contextHandoff',
    'readHint',
    'instruction',
    'rewrittenQuery',
    'expandedQueries',
    'mustPreserveTerms',
    'adaptiveTrace',
  ]) {
    assert.equal(Object.hasOwn(result, removed), false, `${removed} must not be returned`)
  }
})

test('searchKnowledge fails closed for an out-of-scope noteId', async () => {
  let retrievalCalls = 0
  const session = createEvidenceLedger({
    scope: { kind: 'document_set', documentIds: ['note-1'] },
  })
  const tool = buildSearchKnowledgeTool({
    tool: passthroughTool,
    z,
    session,
    ragVector: {
      async performRAG() {
        retrievalCalls += 1
        return []
      },
    },
    toEvidenceList: (results) => results,
  })

  const result = await tool.execute({ query: 'query', noteId: 'note-2' })

  assert.equal(result.execution.status, 'error')
  assert.equal(result.execution.errors[0].code, 'NOTE_OUT_OF_SCOPE')
  assert.equal(retrievalCalls, 0)
})

test('searchKnowledge rejects duplicate query ids before retrieval', async () => {
  let retrievalCalls = 0
  const tool = buildSearchKnowledgeTool({
    tool: passthroughTool,
    z,
    ragVector: {
      async performRAG() {
        retrievalCalls += 1
        return []
      },
    },
    toEvidenceList: (results) => results,
  })

  const result = await tool.execute({
    queries: [
      { queryId: 'same', text: 'one' },
      { queryId: 'same', text: 'two' },
    ],
  })

  assert.equal(result.execution.status, 'error')
  assert.equal(result.execution.errors[0].code, 'INVALID_ARGUMENT')
  assert.equal(retrievalCalls, 0)
})

test('searchKnowledge aborts an in-flight retrieval at the task wall-clock deadline', async () => {
  const session = createEvidenceLedger({
    question: 'slow query',
    budgets: {
      maxToolCalls: 3,
      maxRetrievalAttempts: 2,
      maxConsecutiveNoProgress: 2,
      deadlineMs: 20,
    },
  })
  const tool = buildSearchKnowledgeTool({
    tool: passthroughTool,
    z,
    session,
    ragVector: {
      async performRAG(_queries, _k, _noteId, options) {
        return new Promise((resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true })
        })
      },
    },
    toEvidenceList: (results) => results,
  })

  const result = await tool.execute({ query: 'slow query' })

  assert.equal(result.execution.status, 'error')
  assert.equal(result.execution.errors[0].code, 'RETRIEVAL_FAILED')
  assert.equal(result.budget.exhausted, true)
  assert.equal(result.budget.exhaustionReason, 'deadline')
})
