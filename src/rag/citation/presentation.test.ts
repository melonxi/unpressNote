import test from 'node:test'
import assert from 'node:assert/strict'

import {
  collectMessageEvidence,
  normalizeCitationId,
  partitionCitationEvidence,
} from './presentation'

test('normalizeCitationId accepts persisted numeric and bracketed string ids', () => {
  assert.equal(normalizeCitationId(3), 3)
  assert.equal(normalizeCitationId('3'), 3)
  assert.equal(normalizeCitationId('[3]'), 3)
  assert.equal(normalizeCitationId('citation-3'), null)
  assert.equal(normalizeCitationId(0), null)
})

test('collectMessageEvidence recovers and deduplicates evidence from tool calls', () => {
  const evidence = collectMessageEvidence({
    content: '答案 [1][2]',
    citations: [{ citationId: 1, noteId: 'note-1', chunkId: 'chunk-1' }],
    ragInfo: [{ citationId: '1', noteId: 'note-1', chunkId: 'chunk-1' }],
    toolCalls: [{
      evidence: [
        { citationId: '[1]', noteId: 'note-1', chunkId: 'chunk-1', content: '完整证据一' },
        { citationId: '2', noteId: 'note-2', chunkId: 'chunk-2', content: '完整证据二' },
      ],
    }],
  })

  assert.equal(evidence.length, 2)
  assert.equal(evidence[0].content, '完整证据一')
  assert.equal(evidence[1].content, '完整证据二')
})

test('partitionCitationEvidence separates cited, candidate, and invalid evidence', () => {
  const evidence = [
    { citationId: '1', chunkId: 'chunk-1' },
    { citationId: '[2]', chunkId: 'chunk-2' },
    { citationId: 3, chunkId: 'chunk-3' },
  ]
  const result = partitionCitationEvidence('采用第一条 [1] 和第二条 [2]，误引 [9]。', evidence)

  assert.deepEqual(result.cited.map((item) => item.chunkId), ['chunk-1', 'chunk-2'])
  assert.deepEqual(result.candidates.map((item) => item.chunkId), ['chunk-3'])
  assert.deepEqual(result.invalidCitationIds, [9])
})
