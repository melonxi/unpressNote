import assert from 'node:assert/strict'
import test from 'node:test'
import { applyStableNodeIdPlan, cloneWithFreshStableNodeIds, planStableNodeIds } from './stableNodeIds'

test('stable node dry-run identifies missing and duplicate block ids without mutating source', () => {
  const source = {
    type: 'doc',
    content: [
      { type: 'paragraph', attrs: { nodeId: 'same' } },
      { type: 'heading', attrs: {} },
      { type: 'paragraph', attrs: { nodeId: 'same' } },
    ],
  }
  let next = 0
  const plan = planStableNodeIds(source, { idFactory: () => `new-${++next}` })
  assert.equal(plan.requiresMigration, true)
  assert.equal(plan.missing.length, 1)
  assert.equal(plan.duplicates.length, 1)
  assert.equal(source.content[1].attrs.nodeId, undefined)

  const migrated = applyStableNodeIdPlan(source, plan)
  // Fixture shape is authored above; asserting non-null keeps this test's
  // focus on stable-id behavior rather than re-deriving JSONContent's
  // optional fields.
  assert.equal(migrated.content![1].attrs!.nodeId, 'new-1')
  assert.equal(migrated.content![2].attrs!.nodeId, 'new-2')
  assert.equal(source.content[2].attrs.nodeId, 'same')
})

test('copying a note assigns fresh ids while preserving its content', () => {
  const source = {
    type: 'doc',
    content: [
      { type: 'paragraph', attrs: { nodeId: 'source-id' }, content: [{ type: 'text', text: 'keep text' }] },
    ],
  }
  const copied = cloneWithFreshStableNodeIds(source, { idFactory: () => 'copy-id' })
  // Fixture shape is authored above; asserting non-null keeps this test's
  // focus on stable-id behavior rather than re-deriving JSONContent's
  // optional fields.
  assert.equal(copied.content![0].attrs!.nodeId, 'copy-id')
  assert.equal(copied.content![0].content![0].text, 'keep text')
  assert.equal(source.content[0].attrs.nodeId, 'source-id')
})
