const test = require('node:test')
const assert = require('node:assert/strict')
const { z } = require('zod')
const { buildListDocumentsTool } = require('./listDocuments')
const { createEvidenceLedger } = require('./evidenceLedger')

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
  assert.equal(first.evidenceState.completeness.proven, false)

  const second = await tool.execute({ cursor: first.nextCursor, limit: 1 })
  assert.equal(second.returned, 1)
  assert.equal(second.truncated, false)
})
