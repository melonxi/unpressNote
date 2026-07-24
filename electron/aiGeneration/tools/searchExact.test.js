const test = require('node:test')
const assert = require('node:assert/strict')
const { z } = require('zod')
const { buildSearchExactTool } = require('./searchExact')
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
      async readNoteRows(noteId) {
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
    ragVector: { readNoteRows: async () => [row('n1', 0, 'API_KEY=one')] },
  })
  const result = await tool.execute({ pattern: 'API_KEY' })

  assert.equal(result.indexFresh, false)
  assert.equal(result.exhaustive, false)
  assert.equal(result.evidenceState.completeness.proven, false)
  assert.equal(result.staleDocuments[0].noteId, 'n1')
})
