const test = require('node:test')
const assert = require('node:assert/strict')
const { z } = require('zod')
const { buildListDocumentsTool, TOOL_DESCRIPTION } = require('./listDocuments')
const { createEvidenceLedger } = require('./evidenceLedger')
const { resolveAgenticTaskBudgetProfile } = require('./taskBudgetProfile')

function passthroughTool(definition) { return definition }

test('listDocuments reports pagination and only proves completeness for the full result', async () => {
  const session = createEvidenceLedger({ question: '所有笔记有哪些？' })
  const tool = buildListDocumentsTool({
    tool: passthroughTool,
    z,
    session,
    catalog: [
      { id: 'n2', title: 'Beta', updatedAt: '2026-01-02' },
      { id: 'n1', title: 'Alpha', updatedAt: '2026-01-01' },
    ],
  })
  const first = await tool.execute({ limit: 1 })
  assert.equal(first.total, 2)
  assert.equal(first.returned, 1)
  assert.equal(first.truncated, true)
  assert.equal(first.hasMore, true)
  assert.equal(first.documents[0].title, 'Alpha')
  assert.equal(first.evidenceState.completeness.proven, false)

  const second = await tool.execute({ cursor: first.nextCursor, limit: 1 })
  assert.equal(second.returned, 1)
  assert.equal(second.truncated, false)
  assert.equal(second.hasMore, false)
  assert.equal(second.documents[0].title, 'Beta')
  assert.equal(second.evidenceState.completeness.proven, true)
})

test('listDocuments proves an exact count from the first exhaustive catalog scan', async () => {
  const catalog = [
    { id: 'n1', title: 'Alpha', sourceRevision: '2', indexRevision: '1', freshnessStatus: 'stale' },
    { id: 'n2', title: 'Beta', sourceRevision: '1', indexRevision: '1', freshnessStatus: 'fresh' },
  ]
  const session = createEvidenceLedger({
    question: '知识库中有多少篇文档？',
    scope: { kind: 'document_set', documentIds: catalog.map((document) => document.id) },
    catalog,
  })
  const tool = buildListDocumentsTool({ tool: passthroughTool, z, session, catalog })

  const result = await tool.execute({ limit: 1 })

  assert.equal(result.total, 2)
  assert.equal(result.truncated, true)
  assert.equal(result.evidenceState.completeness.proven, true)
  assert.equal(result.evidenceState.completeness.coverage, 'count')
  assert.equal(result.evidenceState.completeness.reason, 'exhaustive_count_proof')
  assert.equal(result.evidenceState.answerPolicy, 'answer_from_evidence')
})

test('listDocuments rejects forged or filter-mismatched cursors', async () => {
  const session = createEvidenceLedger({
    question: '列出全部文档',
    budgets: { maxFollowUps: 4, maxEnumerationPages: 4 },
  })
  const tool = buildListDocumentsTool({
    tool: passthroughTool,
    z,
    session,
    catalog: [
      { id: 'n1', title: 'Alpha' },
      { id: 'n2', title: 'Beta' },
    ],
  })
  const forged = Buffer.from(JSON.stringify({ v: 1, offset: 1 }), 'utf8').toString('base64url')
  const invalid = await tool.execute({ cursor: forged, limit: 1 })
  assert.equal(invalid.status, 'invalid_cursor')

  const first = await tool.execute({ limit: 1 })
  const changedFilter = await tool.execute({ cursor: first.nextCursor, titleContains: 'Beta', limit: 1 })
  assert.equal(changedFilter.status, 'invalid_cursor')
})

test('listDocuments tool description is Chinese and states the content-search boundary', () => {
  assert.match(TOOL_DESCRIPTION, /枚举.*知识库文档目录/)
  assert.match(TOOL_DESCRIPTION, /不检索正文/)
})

test('listDocuments proves that an explicitly frozen empty catalog contains zero documents', async () => {
  const session = createEvidenceLedger({
    question: '知识库中有多少篇文档？',
    scope: { kind: 'document_set', documentIds: [], corpusRevision: 'empty' },
    catalog: [],
  })
  const tool = buildListDocumentsTool({ tool: passthroughTool, z, session, catalog: [] })

  const result = await tool.execute({})

  assert.equal(result.status, 'no_evidence')
  assert.equal(result.total, 0)
  assert.equal(result.truncated, false)
  assert.equal(result.evidenceState.completeness.proven, true)
})

test('enumerate task profile completes a reasonable multi-page document listing', async () => {
  const profile = resolveAgenticTaskBudgetProfile('列出全部文档标题')
  const catalog = ['Delta', 'Beta', 'Alpha', 'Gamma'].map((title, index) => ({
    id: `n${index + 1}`,
    title,
  }))
  const session = createEvidenceLedger({
    question: '列出全部文档标题',
    scope: { kind: 'document_set', documentIds: catalog.map((document) => document.id) },
    catalog,
    budgetProfile: { id: profile.id, reason: profile.reason },
    budgets: { deadlineMs: profile.deadlineMs },
    budgetEnforcement: 'deadline_only',
  })
  const tool = buildListDocumentsTool({ tool: passthroughTool, z, session, catalog })

  const titles = []
  let cursor
  let result
  do {
    result = await tool.execute({ limit: 1, ...(cursor ? { cursor } : {}) })
    titles.push(...result.documents.map((document) => document.title))
    cursor = result.nextCursor
  } while (cursor)

  assert.deepEqual(titles, ['Alpha', 'Beta', 'Delta', 'Gamma'])
  assert.equal(result.evidenceState.completeness.proven, true)
  assert.equal(result.evidenceState.stopReason, 'exhaustive_complete')
  assert.equal(result.evidenceState.budget.profile.id, 'enumerate')
  assert.equal(result.evidenceState.budget.enumerationPagesUsed, 4)
})
