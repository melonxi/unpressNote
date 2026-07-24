const test = require('node:test')
const assert = require('node:assert/strict')

const { runGroundedRetrieval } = require('./groundedRetrieval')

function strongTrace() {
  return {
    retriever: 'multi-query',
    candidates: [
      { rerankScore: 9, rerankSignals: { tokenOverlap: 1, exactPhrase: 1 } },
      { rerankScore: 2, rerankSignals: { tokenOverlap: 0 } },
    ],
  }
}

function makeInput(overrides = {}) {
  const calls = []
  const ragVector = {
    lastRetrievalTrace: strongTrace(),
    async performRAG(queries, k, noteId, options) {
      calls.push({ queries, k, noteId, options })
      return [[{
        pageContent: 'embeddingDim 是 1024。',
        metadata: { noteId: 'note-1', chunkId: 'chunk-1' },
      }, 0.9]]
    },
  }
  return {
    calls,
    input: {
      question: 'embeddingDim 是多少？',
      ragVector,
      generate: async () => ({ text: '{}' }),
      standaloneQuery: async ({ question }) => ({ rewritten: question, skipped: true }),
      expandQuery: async ({ question }) => ({ queries: [question], skipped: true }),
      toEvidenceList: (results) => results.map(([doc, score], index) => ({
        citationId: index + 1,
        noteId: doc.metadata.noteId,
        chunkId: doc.metadata.chunkId,
        content: doc.pageContent,
        preview: doc.pageContent,
        score,
      })),
      getNoteTitle: () => '测试笔记',
      getLastTrace: () => ragVector.lastRetrievalTrace,
      ...overrides,
    },
  }
}

test('Grounded retrieval returns ledger evidence and state without agent tool semantics', async () => {
  const { input, calls } = makeInput()
  const phases = []
  const result = await runGroundedRetrieval({ ...input, onProgress: (event) => phases.push(event.phase) })

  assert.equal(result.schemaVersion, 1)
  assert.equal(result.policy, 'adaptive-grounded')
  assert.equal(result.evidence[0].citationId, 1)
  // A single semantic snippet is intentionally conservative under the
  // existing readiness threshold; it may only support a partial answer.
  assert.equal(result.evidenceState.answerPolicy, 'answer_supported_parts_only')
  assert.equal(result.attempts[0].toolName, 'groundedRetrieval')
  // adaptive-grounded is permitted one bounded repair when its initial
  // evidence cannot satisfy the current readiness threshold.
  assert.equal(calls.length, 2)
  assert.deepEqual(phases, ['prepare', 'assess', 'done'])
})

test('single-pass policy disables the adaptive fallback', async () => {
  const { input, calls } = makeInput({
    generate: async () => ({ text: JSON.stringify({
      label: 'query_mismatch', confidence: 0.6, missingAspects: [], followUpQueries: ['retry'],
    }) }),
  })
  const result = await runGroundedRetrieval({ ...input, policy: 'single-pass' })

  assert.equal(result.policy, 'single-pass')
  assert.equal(result.retrievalTrace.policy, 'single-pass-v1')
  assert.equal(calls.length, 1)
})
