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

test('searchExact tool description is Chinese and explicitly excludes regex', () => {
  assert.match(TOOL_DESCRIPTION, /全量扫描.*字面词/)
  assert.match(TOOL_DESCRIPTION, /不支持正则表达式/)
})
