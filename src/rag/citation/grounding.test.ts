import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildGroundedMessages,
  parseCitationMarkers,
  validateCitations,
  toEvidenceList,
} from './grounding'

const retrievalResults = [
  [
    {
      pageContent: 'BGE-M3 是当前本地 embedding 主模型，维度为 1024。',
      metadata: {
        noteId: 'note-embedding',
        chunkId: 'note-embedding::0',
        headingPath: ['RAG', 'Embedding'],
        chunkIndex: 0,
      },
    },
    0.12,
  ],
  [
    {
      pageContent: 'Hybrid 检索已经通过 RRF 融合 vector 与 keyword 两路结果。',
      metadata: {
        noteId: 'note-hybrid',
        chunkId: 'note-hybrid::2',
        headingPath: ['RAG', 'Retrieval'],
        chunkIndex: 2,
      },
    },
    0.33,
  ],
]

test('toEvidenceList maps retrieval tuples into numbered source evidence', () => {
  const evidence = toEvidenceList(retrievalResults, {
    getNoteTitle: (noteId) => noteId === 'note-embedding' ? 'Embedding 方案' : 'Hybrid 方案',
  })

  assert.deepEqual(evidence.map((item) => ({
    citationId: item.citationId,
    noteId: item.noteId,
    chunkId: item.chunkId,
    headingPath: item.headingPath,
    noteTitle: item.noteTitle,
    score: item.score,
  })), [
    {
      citationId: 1,
      noteId: 'note-embedding',
      chunkId: 'note-embedding::0',
      headingPath: ['RAG', 'Embedding'],
      noteTitle: 'Embedding 方案',
      score: 0.12,
    },
    {
      citationId: 2,
      noteId: 'note-hybrid',
      chunkId: 'note-hybrid::2',
      headingPath: ['RAG', 'Retrieval'],
      noteTitle: 'Hybrid 方案',
      score: 0.33,
    },
  ])
  assert.equal(evidence[0].preview, 'BGE-M3 是当前本地 embedding 主模型，维度为 1024。')
})

test('toEvidenceList falls back to the title recorded in the index', () => {
  const indexed = [[
    {
      pageContent: '正文',
      metadata: { noteId: 'note-1', chunkId: 'note-1::0', source: '建索引时的标题' },
    },
    0.2,
  ]]

  assert.equal(toEvidenceList(indexed)[0].noteTitle, '建索引时的标题')
  assert.equal(
    toEvidenceList(indexed, { getNoteTitle: () => '当前标题' })[0].noteTitle,
    '当前标题',
  )
  assert.equal(
    toEvidenceList([[{ pageContent: '正文', metadata: { noteId: 'note-1' } }, 0.2]])[0].noteTitle,
    'Unknown Note',
  )
})

test('buildGroundedMessages includes numbered evidence and citation instructions', () => {
  const evidence = toEvidenceList(retrievalResults, {
    getNoteTitle: (noteId) => noteId,
  })
  const messages = buildGroundedMessages({
    history: [{ role: 'user', content: '之前的问题' }],
    question: '现在 embedding 用什么？',
    evidence,
  })
  const lastMessage = messages.at(-1)
  const systemMessage = messages.at(-2)
  assert.ok(lastMessage)
  assert.ok(systemMessage)

  assert.equal(lastMessage.role, 'user')
  assert.equal(lastMessage.content, '现在 embedding 用什么？')
  assert.match(systemMessage.content, /\[1\] note-embedding/)
  assert.match(systemMessage.content, /\[2\] note-hybrid/)
  assert.match(systemMessage.content, /必须在关键结论后使用引用编号/)
  assert.match(systemMessage.content, /直接支撑/)
  assert.match(systemMessage.content, /只.*相关.*不.*支撑/)
  assert.match(systemMessage.content, /有效.*citationId/)
  assert.match(systemMessage.content, /方括号/)
  assert.match(systemMessage.content, /不要用.*①/)
  assert.match(systemMessage.content, /如果证据不足/)
})

test('parseCitationMarkers extracts unique numeric citation markers in order', () => {
  assert.deepEqual(parseCitationMarkers('BGE-M3 是主模型 [2]，Hybrid 已落地 [1][2]，但 [99] 不存在。'), [2, 1, 99])
})

test('parseCitationMarkers ignores numeric array indexes inside Markdown code', () => {
  assert.deepEqual(parseCitationMarkers([
    '正文事实 [2]。',
    '内联代码 `messages[0]` 不是引用。',
    '```ts',
    'const first = toolCalls[1]',
    '```',
    '结尾事实 [3]。',
  ].join('\n')), [2, 3])
})

test('validateCitations returns used evidence and invalid markers', () => {
  const evidence = toEvidenceList(retrievalResults, {
    getNoteTitle: (noteId) => noteId,
  })
  const validation = validateCitations('答案引用了 embedding [1]，也误引了 [7]。', evidence)

  assert.deepEqual(validation.citationIds, [1, 7])
  assert.deepEqual(validation.invalidCitationIds, [7])
  assert.deepEqual(validation.usedCitations.map((item) => item.chunkId), ['note-embedding::0'])
})
