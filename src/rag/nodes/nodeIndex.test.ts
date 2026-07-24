import assert from 'node:assert/strict'
import test from 'node:test'
import type { JSONContent } from '@tiptap/core'

import { buildNodeRecords, toNodeCatalogSnapshot } from './nodeIndex'

test('node index serializes stable task, table and code nodes with deterministic metadata', () => {
  const document: JSONContent = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1, nodeId: 'h1' }, content: [{ type: 'text', text: 'Project' }] },
      {
        type: 'taskItem',
        attrs: { nodeId: 'task-1', checked: false },
        content: [{ type: 'paragraph', attrs: { nodeId: 'p1' }, content: [{ type: 'text', text: 'Ship node index' }] }],
      },
      { type: 'codeBlock', attrs: { nodeId: 'code-1' }, content: [{ type: 'text', text: 'const stable = true' }] },
    ],
  }
  const records = buildNodeRecords({ noteId: 'n1', noteTitle: 'Roadmap', document, isInKnowledgeBase: true })

  assert.deepEqual(records.map((record) => record.nodeId), ['h1', 'task-1', 'p1', 'code-1'])
  assert.equal(records[1].nodeType, 'taskItem')
  assert.equal(records[1].taskChecked, false)
  assert.deepEqual(records[1].headingPath, ['Project'])
  assert.equal(records[2].parentNodeId, 'task-1')
  assert.match(records[3].text, /const stable/)
  assert.equal(records[0].isInKnowledgeBase, true)

  const snapshot = toNodeCatalogSnapshot(records)
  assert.equal('key' in snapshot[0], false)
  assert.equal(snapshot[1].nodeId, 'task-1')
})
