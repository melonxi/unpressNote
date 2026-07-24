const test = require('node:test')
const assert = require('node:assert/strict')
const { z } = require('zod')
const { buildQueryNodesTool } = require('./queryNodes')
const { createEvidenceLedger } = require('./evidenceLedger')

function passthroughTool(definition) { return definition }

const catalog = [
  { noteId: 'n1', noteTitle: 'Roadmap', nodeId: 'task-1', nodeType: 'taskItem', taskChecked: false, text: 'Ship node index', contentHash: 'a', updatedAt: '2026-07-24' },
  { noteId: 'n1', noteTitle: 'Roadmap', nodeId: 'task-2', nodeType: 'taskItem', taskChecked: true, text: 'Write plan', contentHash: 'b', updatedAt: '2026-07-24' },
  { noteId: 'n2', noteTitle: 'Architecture', nodeId: 'code-1', nodeType: 'codeBlock', text: 'queryNodes()', contentHash: 'c', updatedAt: '2026-07-24' },
]

test('queryNodes scans the frozen structured index and proves totals after pagination', async () => {
  const session = createEvidenceLedger({
    question: '所有未完成任务有哪些？',
    scope: { kind: 'document_set', documentIds: ['n1', 'n2'] },
  })
  const tool = buildQueryNodesTool({ tool: passthroughTool, z, session, nodeCatalog: catalog })
  const result = await tool.execute({ types: ['taskItem'], checked: false })

  assert.equal(result.total, 1)
  assert.equal(result.returned, 1)
  assert.equal(result.truncated, false)
  assert.equal(result.exhaustive, true)
  assert.equal(result.nodes[0].nodeId, 'task-1')
  assert.equal(result.evidence[0].nodeId, 'task-1')
  assert.equal(result.evidenceState.completeness.proven, true)
})

test('queryNodes does not claim a complete list for a truncated page', async () => {
  const session = createEvidenceLedger({ question: '所有任务有哪些？' })
  const tool = buildQueryNodesTool({ tool: passthroughTool, z, session, nodeCatalog: catalog })
  const first = await tool.execute({ types: ['taskItem'], limit: 1 })

  assert.equal(first.total, 2)
  assert.equal(first.truncated, true)
  assert.equal(first.evidenceState.completeness.proven, false)
  const second = await tool.execute({ types: ['taskItem'], limit: 1, cursor: first.nextCursor })
  assert.equal(second.returned, 1)
  assert.equal(second.truncated, false)
})
