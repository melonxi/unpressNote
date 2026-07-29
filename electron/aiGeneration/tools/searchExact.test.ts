const test = require('node:test')
const assert = require('node:assert/strict')
const { z } = require('zod')
const { buildSearchExactTool, TOOL_DESCRIPTION } = require('./searchExact')
const { createEvidenceLedger } = require('./evidenceLedger')

function passthroughTool(definition) { return definition }

function row(noteId, chunkIndex, text, timestamp = Date.parse('2026-01-03T00:00:00.000Z')) {
  return {
    noteid: noteId,
    chunkid: `${noteId}:${chunkIndex}`,
    chunkindex: chunkIndex,
    headingpath: ['Heading'],
    text,
    contenthash: `${noteId}-${chunkIndex}`,
    timestamp,
  }
}

test('searchExact scans every frozen catalog document and exposes complete totals', async () => {
  const session = createEvidenceLedger({
    question: '所有包含 API_KEY 的笔记有哪些？',
    scope: { kind: 'document_set', documentIds: ['n1', 'n2'] },
  })
  const tool = buildSearchExactTool({
    tool: passthroughTool,
    z,
    session,
    catalog: [
      { id: 'n1', title: 'One', updatedAt: '2026-01-02T00:00:00.000Z' },
      { id: 'n2', title: 'Two', updatedAt: '2026-01-02T00:00:00.000Z' },
    ],
    ragVector: {
      async readIndexedNoteRows(noteId) {
        return noteId === 'n1'
          ? [row('n1', 0, 'API_KEY=one; API_KEY=two')]
          : [row('n2', 0, 'nothing here')]
      },
    },
  })
  const result = await tool.execute({ pattern: 'API_KEY', limit: 10 })

  assert.equal(result.totalHits, 2)
  assert.equal(result.returned, 2)
  assert.equal(result.truncated, false)
  assert.equal(result.exhaustive, true)
  assert.equal(result.evidenceState.completeness.proven, true)
  assert.equal(result.evidence[0].noteId, 'n1')
})

test('searchExact fails closed for exhaustive claims when any indexed note is stale', async () => {
  const session = createEvidenceLedger({
    question: '所有包含 API_KEY 的笔记有哪些？',
    scope: { kind: 'document_set', documentIds: ['n1'] },
  })
  const tool = buildSearchExactTool({
    tool: passthroughTool,
    z,
    session,
    catalog: [{ id: 'n1', title: 'One', updatedAt: '2026-01-04T00:00:00.000Z' }],
    ragVector: { readIndexedNoteRows: async () => [row('n1', 0, 'API_KEY=one')] },
  })
  const result = await tool.execute({ pattern: 'API_KEY' })

  assert.equal(result.indexFresh, false)
  assert.equal(result.exhaustive, false)
  assert.equal(result.evidenceState.completeness.proven, false)
  assert.equal(result.staleDocuments[0].noteId, 'n1')
})

test('searchExact trusts explicit syncing revision state over a newer row timestamp', async () => {
  const session = createEvidenceLedger({
    question: '没有任何包含 API_KEY 的笔记吗？',
    scope: { kind: 'document_set', documentIds: ['n1'] },
  })
  const tool = buildSearchExactTool({
    tool: passthroughTool,
    z,
    session,
    catalog: [{
      id: 'n1',
      title: 'One',
      updatedAt: '2026-01-01T00:00:00.000Z',
      sourceRevision: '4',
      indexRevision: '3',
      freshnessStatus: 'syncing',
      syncStatus: 'indexing',
    }],
    ragVector: { readIndexedNoteRows: async () => [row('n1', 0, 'nothing', Date.parse('2026-01-05T00:00:00.000Z'))] },
  })

  const result = await tool.execute({ pattern: 'API_KEY' })

  assert.equal(result.status, 'partial_index')
  assert.equal(result.exhaustive, false)
  assert.equal(result.freshness.status, 'syncing')
  assert.equal(result.evidenceState.completeness.proven, false)
})

test('searchExact rejects a cursor that is not bound to the current scan', async () => {
  const session = createEvidenceLedger({
    question: '查找 API_KEY',
    scope: { kind: 'document_set', documentIds: ['n1'] },
  })
  const tool = buildSearchExactTool({
    tool: passthroughTool,
    z,
    session,
    catalog: [{ id: 'n1', title: 'One' }],
    ragVector: { async readIndexedNoteRows() { return [] } },
  })
  const forged = Buffer.from(JSON.stringify({ v: 1, offset: 1 }), 'utf8').toString('base64url')

  const result = await tool.execute({ pattern: 'API_KEY', cursor: forged })

  assert.equal(result.status, 'invalid_cursor')
})

test('searchExact v3 returns every hit in one call and proves completeness without paging', async () => {
  const session = createEvidenceLedger({
    question: '所有包含 API_KEY 的笔记有哪些？',
    scope: { kind: 'document_set', documentIds: ['n1'] },
  })
  const tool = buildSearchExactTool({
    tool: passthroughTool,
    z,
    session,
    contractVersion: 'v3',
    catalog: [{ id: 'n1', title: 'One', sourceRevision: 'r1', indexRevision: 'r1' }],
    ragVector: {
      async readIndexedNoteRows() {
        return [row('n1', 0, Array.from({ length: 40 }, (_, i) => `API_KEY=${i}`).join(' '))]
      },
    },
  })

  const result = await tool.execute({ text: 'API_KEY' })

  assert.equal(result.data.total, 40)
  assert.equal(result.data.items.length, 40)
  assert.equal(result.data.complete, true)
  assert.equal(result.data.nextCursor, undefined)
  assert.equal(result.data.matchStatus, 'matches')
  // locations 模式只带短预览，正文留给 getContext。
  assert.ok(result.data.items[0].text.length <= 80)
})

test('searchExact v3 content mode carries full excerpts only for the requested count', async () => {
  const session = createEvidenceLedger({
    question: '笔记里 API_KEY 附近写了什么？',
    scope: { kind: 'document_set', documentIds: ['n1'] },
  })
  const tool = buildSearchExactTool({
    tool: passthroughTool,
    z,
    session,
    contractVersion: 'v3',
    catalog: [{ id: 'n1', title: 'One', sourceRevision: 'r1', indexRevision: 'r1' }],
    ragVector: {
      async readIndexedNoteRows() {
        return [row('n1', 0, Array.from({ length: 5 }, (_, i) => `API_KEY=${i} ${'padding '.repeat(30)}`).join(' '))]
      },
    },
  })

  const result = await tool.execute({ text: 'API_KEY', mode: 'content', maxResults: 2 })

  assert.equal(result.data.total, 5)
  assert.equal(result.data.items.length, 5)
  assert.ok(result.data.items[0].text.length > 80)
  assert.ok(result.data.items[4].text.length <= 80)
})

test('searchExact v3 keeps an exact total but refuses to claim a full list when hits overflow', async () => {
  const session = createEvidenceLedger({
    question: '笔记里出现过多少次 the？',
    scope: { kind: 'document_set', documentIds: ['n1'] },
  })
  const tool = buildSearchExactTool({
    tool: passthroughTool,
    z,
    session,
    contractVersion: 'v3',
    catalog: [{ id: 'n1', title: 'One', sourceRevision: 'r1', indexRevision: 'r1' }],
    ragVector: {
      async readIndexedNoteRows() {
        return [row('n1', 0, 'the '.repeat(150))]
      },
    },
  })

  const result = await tool.execute({ text: 'the' })

  assert.equal(result.status, 'partial')
  assert.equal(result.data.total, 150)
  assert.equal(result.data.items.length, 100)
  assert.equal(result.data.complete, false)
  assert.equal(result.data.matchStatus, 'too_many_matches')
  assert.equal(result.data.nextCursor, undefined)
})

test('searchExact tool description is Chinese and explicitly excludes regex', () => {
  assert.match(TOOL_DESCRIPTION, /全量扫描.*字面词/)
  assert.match(TOOL_DESCRIPTION, /不支持正则表达式/)
})
