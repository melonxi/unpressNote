import test from 'node:test'
import assert from 'node:assert/strict'

import { evidenceFromToolResult, mergeEvidenceByCitationId } from './toolObservation'

const observation = {
  schemaVersion: 3,
  status: 'success',
  data: {
    coverage: 'top_k',
    items: [
      {
        citationId: 1,
        noteId: 'note-1',
        noteTitle: '发布流程',
        location: '发布 / 灰度',
        text: '  灰度阶段先放  10% 流量。 ',
        anchor: { chunkId: 'note-1::3' },
        freshness: 'fresh',
      },
      {
        citationId: 2,
        noteId: 'note-2',
        noteTitle: '回滚预案',
        text: '回滚窗口是 15 分钟。',
        freshness: 'stale',
      },
    ],
  },
  warnings: [],
  limits: { toolCallsRemaining: 3 },
}

test('evidenceFromToolResult maps a schemaVersion 3 observation to citation evidence', () => {
  const evidence = evidenceFromToolResult(observation)

  assert.equal(evidence.length, 2)
  assert.deepEqual(evidence[0], {
    citationId: 1,
    noteId: 'note-1',
    chunkId: 'note-1::3',
    headingPath: ['发布', '灰度'],
    headingLabel: '发布 / 灰度',
    noteTitle: '发布流程',
    preview: '灰度阶段先放 10% 流量。',
    content: '  灰度阶段先放  10% 流量。 ',
  })
  assert.equal(evidence[1].chunkId, '')
  assert.deepEqual(evidence[1].headingPath, [])
})

test('evidenceFromToolResult drops items that cannot be cited', () => {
  const evidence = evidenceFromToolResult({
    data: {
      items: [
        { citationId: 0, noteId: 'note-1', text: '编号无效' },
        { citationId: 2, noteId: '', text: '没有笔记归属' },
        { citationId: 3, noteId: 'note-3', text: '可引用' },
      ],
    },
  })

  assert.deepEqual(evidence.map((item) => item.citationId), [3])
})

test('evidenceFromToolResult tolerates results without evidence', () => {
  assert.deepEqual(evidenceFromToolResult(null), [])
  assert.deepEqual(evidenceFromToolResult({ status: 'error' }), [])
  assert.deepEqual(evidenceFromToolResult({ data: { items: 'nope' } }), [])
})

test('mergeEvidenceByCitationId keeps one entry per citation id', () => {
  const first = evidenceFromToolResult(observation)
  const second = evidenceFromToolResult({
    data: {
      items: [
        { citationId: 2, noteId: 'note-2', noteTitle: '回滚预案', text: '回滚窗口是 15 分钟，超时人工介入。' },
        { citationId: 3, noteId: 'note-3', noteTitle: '值班表', text: '周三由 A 值班。' },
      ],
    },
  })
  const merged = mergeEvidenceByCitationId(first, second)

  assert.deepEqual(merged.map((item) => item.citationId), [1, 2, 3])
  assert.equal(merged[1].content, '回滚窗口是 15 分钟，超时人工介入。')
})
