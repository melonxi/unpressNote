const test = require('node:test')
const assert = require('node:assert/strict')

const { createEvidenceLedger } = require('./evidenceLedger')

test('Evidence Ledger preserves legacy citation behavior while recording attempts', () => {
  let now = 100
  const ledger = createEvidenceLedger({
    sessionId: 'session-1',
    noteIdHint: 'hint',
    now: () => now,
  })

  assert.equal(ledger.consumeAccess().ok, true)
  const attempt = ledger.beginAttempt({ toolName: 'searchNotes', query: 'embeddingDim' })
  const evidence = ledger.mapEvidence([{
    citationId: 1,
    noteId: 'n1',
    chunkId: 'c1',
    content: 'embeddingDim 是 1024',
  }], { sourceTool: 'searchNotes', attemptId: attempt.attemptId })
  now = 135
  ledger.commitAttempt(attempt.attemptId, { evidence, trace: { retriever: 'hybrid' } })

  assert.equal(evidence[0].citationId, 1)
  assert.equal(evidence[0].localId, 1)
  assert.equal(JSON.stringify(evidence[0]).includes('localId'), false)
  assert.equal(ledger.isAuthorized('hint'), true)
  assert.equal(ledger.isAuthorized('n1'), true)
  assert.equal(ledger.getSnapshot().attempts[0].elapsedMs, 35)
  assert.deepEqual(ledger.getSnapshot().attempts[0].citationIds, [1])
  assert.equal(ledger.getBudgetSnapshot().retrievalAttemptsRemaining, 5)
})

test('Evidence Ledger applies an explicit document-set scope to follow-up authorization', () => {
  const ledger = createEvidenceLedger({
    scope: { kind: 'document_set', documentIds: ['n2', 'n1'] },
  })

  ledger.authorizeNoteId('n1')
  ledger.authorizeNoteId('other')
  assert.equal(ledger.isAuthorized('n1'), true)
  assert.equal(ledger.isAuthorized('n2'), true)
  assert.equal(ledger.isAuthorized('other'), false)
  assert.deepEqual(ledger.scope.documentIds, ['n1', 'n2'])
})

test('Evidence Ledger keeps assessment cache at the current evidence version', () => {
  const ledger = createEvidenceLedger({ sessionId: 'session-cache' })
  const before = ledger.sessionVersion
  ledger.setLatestAssessment({ cacheKey: 'cache', status: 'partial' })
  assert.equal(ledger.sessionVersion, before)
  assert.equal(ledger.getLatestAssessment().cacheKey, 'cache')
})

test('Evidence Ledger deduplicates evidence keys and retains attempt provenance', () => {
  const ledger = createEvidenceLedger({ sessionId: 'session-dedupe' })
  const firstAttempt = ledger.beginAttempt({ toolName: 'searchKnowledge', query: 'same' })
  const first = ledger.mapEvidence([{ noteId: 'n1', chunkId: 'c1', contentHash: 'h1', content: 'same' }], {
    sourceTool: 'searchKnowledge',
    attemptId: firstAttempt.attemptId,
  })
  const secondAttempt = ledger.beginAttempt({ toolName: 'getContext', query: 'same' })
  const second = ledger.mapEvidence([{ noteId: 'n1', chunkId: 'c1', contentHash: 'h1', content: 'same' }], {
    sourceTool: 'getContext',
    attemptId: secondAttempt.attemptId,
  })

  assert.equal(first[0].citationId, second[0].citationId)
  assert.equal(ledger.citationCount, 1)
  assert.equal(ledger.getSnapshot().evidence.length, 1)
  assert.deepEqual(ledger.getSnapshot().evidence[0].provenance, [
    { sourceTool: 'searchKnowledge', attemptId: firstAttempt.attemptId },
    { sourceTool: 'getContext', attemptId: secondAttempt.attemptId },
  ])
})
