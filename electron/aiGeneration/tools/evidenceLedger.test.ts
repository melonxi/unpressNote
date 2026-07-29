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

test('Evidence Ledger attaches catalog revisions and aggregates unverified documents', () => {
  const ledger = createEvidenceLedger({
    scope: { kind: 'document_set', documentIds: ['fresh', 'stale', 'syncing'] },
    catalog: [
      { id: 'fresh', sourceRevision: '2', indexRevision: '2', freshnessStatus: 'fresh' },
      { id: 'stale', sourceRevision: '4', indexRevision: '3', freshnessStatus: 'stale' },
      { id: 'syncing', sourceRevision: '5', indexRevision: '4', freshnessStatus: 'syncing' },
    ],
  })
  const [evidence] = ledger.mapEvidence([
    { noteId: 'stale', chunkId: 'c1', content: 'old content' },
  ])
  const snapshot = ledger.getSnapshot()

  assert.equal(evidence.sourceRevision, '4')
  assert.equal(evidence.indexRevision, '3')
  assert.equal(evidence.freshnessStatus, 'stale')
  assert.equal(snapshot.freshness.status, 'stale')
  assert.deepEqual(snapshot.freshness.staleDocumentIds, ['stale'])
  assert.deepEqual(snapshot.freshness.syncingDocumentIds, ['syncing'])
})

test('Evidence Ledger counts failed retrievals and exposes evidence freshness facts', () => {
  const ledger = createEvidenceLedger({
    budgets: { maxRetrievalAttempts: 2 },
    catalog: [{
      id: 'note-stale',
      sourceRevision: 'source-2',
      indexRevision: 'index-1',
      freshnessStatus: 'stale',
    }],
  })
  const failed = ledger.beginAttempt({ toolName: 'searchKnowledge', query: 'failed' })
  ledger.failAttempt(failed.attemptId, new Error('backend unavailable'))
  const successful = ledger.beginAttempt({ toolName: 'searchKnowledge', query: 'hit' })
  const evidence = ledger.mapEvidence([{
    noteId: 'note-stale',
    chunkId: 'chunk-1',
    content: 'stale content',
  }], { sourceTool: 'searchKnowledge', attemptId: successful.attemptId })
  ledger.commitAttempt(successful.attemptId, { evidence })

  const snapshot = ledger.getSnapshot()
  assert.equal(snapshot.budget.retrievalAttemptsRemaining, 0)
  assert.deepEqual(snapshot.freshness.evidenceDocumentIds, ['note-stale'])
  assert.deepEqual(snapshot.freshness.unverifiedEvidenceDocumentIds, ['note-stale'])
})

test('Evidence Ledger enforces operation-specific hard limits before another tool runs', () => {
  const ledger = createEvidenceLedger({
    budgetProfile: { id: 'enumerate', reason: 'test profile' },
    budgets: {
      maxToolCalls: 10,
      maxRetrievalAttempts: 1,
      maxContextReads: 1,
      maxEnumerationPages: 2,
      maxConsecutiveNoProgress: 10,
    },
  })

  assert.equal(ledger.consumeAccess({ toolName: 'searchExact', retrievalAttempts: 1, enumerationPages: 1 }).ok, true)
  const exact = ledger.beginAttempt({ toolName: 'searchExact', query: 'API_KEY' })
  ledger.commitAttempt(exact.attemptId, { evidence: [] })
  const blockedRetrieval = ledger.consumeAccess({ toolName: 'searchKnowledge', retrievalAttempts: 1 })

  assert.equal(blockedRetrieval.ok, false)
  assert.equal(blockedRetrieval.reason, 'retrieval_attempts')
  assert.equal(blockedRetrieval.budget.profile.id, 'enumerate')
  assert.equal(blockedRetrieval.budget.retrievalAttemptsRemaining, 0)
})

test('Evidence Ledger deadline_only records fine-grained usage without rejecting it', () => {
  let now = 1_000
  const ledger = createEvidenceLedger({
    now: () => now,
    budgetEnforcement: 'deadline_only',
    budgets: {
      maxToolCalls: 1,
      maxRetrievalAttempts: 1,
      maxContextReads: 1,
      maxEnumerationPages: 1,
      maxReadTokens: 1,
      maxFailedAttempts: 1,
      maxConsecutiveNoProgress: 1,
      deadlineMs: 100,
    },
  })

  assert.equal(ledger.consumeAccess({ toolName: 'searchKnowledge', retrievalAttempts: 1 }).ok, true)
  const failed = ledger.beginAttempt({ toolName: 'searchKnowledge', query: 'first' })
  ledger.failAttempt(failed.attemptId, new Error('backend unavailable'))

  assert.equal(ledger.consumeAccess({ toolName: 'getContext', contextReads: 1 }).ok, true)
  ledger.recordReadTokens('中文')
  assert.equal(ledger.consumeAccess({
    toolName: 'searchExact',
    retrievalAttempts: 1,
    enumerationPages: 1,
  }).ok, true)

  const beforeDeadline = ledger.getBudgetSnapshot()
  assert.equal(beforeDeadline.enforcement, 'deadline_only')
  assert.equal(beforeDeadline.toolCallsUsed, 3)
  assert.equal(beforeDeadline.toolCallsRemaining, 0)
  assert.equal(beforeDeadline.retrievalAttemptsUsed, 2)
  assert.equal(beforeDeadline.contextReadsUsed, 1)
  assert.equal(beforeDeadline.enumerationPagesUsed, 1)
  assert.equal(beforeDeadline.readTokensUsed, 2)
  assert.equal(beforeDeadline.failedAttemptsUsed, 1)
  assert.equal(beforeDeadline.limitReached, false)
  assert.equal(beforeDeadline.exhausted, false)
  assert.equal(beforeDeadline.noProgressThresholdReached, false)

  now = 1_101
  const blockedByDeadline = ledger.consumeAccess({ toolName: 'searchKnowledge' })
  assert.equal(blockedByDeadline.ok, false)
  assert.equal(blockedByDeadline.reason, 'deadline')
  assert.equal(blockedByDeadline.budget.limitReason, 'deadline')
  assert.equal(blockedByDeadline.budget.exhaustionReason, 'deadline')
})

test('Evidence Ledger reserves parallel operation budgets before attempts finish', () => {
  const ledger = createEvidenceLedger({
    budgets: {
      maxToolCalls: 10,
      maxRetrievalAttempts: 2,
      maxContextReads: 2,
      maxConsecutiveNoProgress: 10,
    },
  })

  assert.equal(ledger.consumeAccess({ toolName: 'getContext', contextReads: 1 }).ok, true)
  assert.equal(ledger.consumeAccess({ toolName: 'getContext', contextReads: 1 }).ok, true)
  const blockedContext = ledger.consumeAccess({ toolName: 'getContext', contextReads: 1 })
  assert.equal(blockedContext.ok, false)
  assert.equal(blockedContext.reason, 'context_reads')
  assert.equal(blockedContext.budget.contextReadsUsed, 2)
  assert.equal(blockedContext.budget.contextReadsRemaining, 0)

  const firstContext = ledger.beginAttempt({ toolName: 'getContext', query: 'first' })
  const secondContext = ledger.beginAttempt({ toolName: 'getContext', query: 'second' })
  ledger.commitAttempt(firstContext.attemptId, { evidence: [] })
  ledger.commitAttempt(secondContext.attemptId, { evidence: [] })
  assert.equal(ledger.getBudgetSnapshot().contextReadsUsed, 2)

  assert.equal(ledger.consumeAccess({ toolName: 'searchKnowledge', retrievalAttempts: 1 }).ok, true)
  assert.equal(ledger.consumeAccess({ toolName: 'searchKnowledge', retrievalAttempts: 1 }).ok, true)
  const blockedRetrieval = ledger.consumeAccess({ toolName: 'searchKnowledge', retrievalAttempts: 1 })
  assert.equal(blockedRetrieval.ok, false)
  assert.equal(blockedRetrieval.reason, 'retrieval_attempts')
  assert.equal(blockedRetrieval.budget.retrievalAttemptsUsed, 2)
  assert.equal(blockedRetrieval.budget.retrievalAttemptsRemaining, 0)
})

test('Evidence Ledger tracks no-progress diagnostically but only hard-stops failed retries', () => {
  const noProgress = createEvidenceLedger({
    budgets: { maxToolCalls: 10, maxConsecutiveNoProgress: 2, maxFailedAttempts: 5 },
  })
  assert.equal(noProgress.consumeAccess({ toolName: 'testTool' }).ok, true)
  assert.equal(noProgress.consumeAccess({ toolName: 'testTool' }).ok, true)
  const thirdStrategy = noProgress.consumeAccess({ toolName: 'differentTool' })
  assert.equal(thirdStrategy.ok, true)
  assert.equal(thirdStrategy.reason, null)
  assert.equal(thirdStrategy.budget.noProgressThresholdReached, true)
  assert.equal(thirdStrategy.budget.exhausted, false)

  const failures = createEvidenceLedger({
    budgets: { maxToolCalls: 10, maxConsecutiveNoProgress: 5, maxFailedAttempts: 1 },
  })
  assert.equal(failures.consumeAccess({ toolName: 'searchKnowledge' }).ok, true)
  const failed = failures.beginAttempt({ toolName: 'searchKnowledge', query: 'broken' })
  failures.failAttempt(failed.attemptId, new Error('broken'))
  const failureBlocked = failures.consumeAccess()
  assert.equal(failureBlocked.ok, false)
  assert.equal(failureBlocked.reason, 'failed_attempts')
})

test('Evidence Ledger keeps one-loop fallback capacity after an empty context read plus empty search', () => {
  const ledger = createEvidenceLedger({
    sessionId: 'agent-loop-2',
    budgets: {
      maxToolCalls: 3,
      maxRetrievalAttempts: 2,
      maxContextReads: 1,
      maxConsecutiveNoProgress: 2,
    },
  })

  assert.equal(ledger.consumeAccess({ toolName: 'getContext', contextReads: 1 }).ok, true)
  const contextRead = ledger.beginAttempt({ toolName: 'getContext', query: 'note-id' })
  ledger.commitAttempt(contextRead.attemptId, { evidence: [], returned: 0 })

  assert.equal(ledger.consumeAccess({ toolName: 'searchKnowledge', retrievalAttempts: 1 }).ok, true)
  const search = ledger.beginAttempt({ toolName: 'searchKnowledge', query: '大模型架构技术 训练 推理优化' })
  ledger.commitAttempt(search.attemptId, { evidence: [], returned: 0 })

  const budget = ledger.getBudgetSnapshot()
  assert.equal(budget.toolCallsUsed, 2)
  assert.equal(budget.toolCallsRemaining, 1)
  assert.equal(budget.noProgressThresholdReached, true)
  assert.equal(budget.limitReached, false)
  assert.equal(budget.exhausted, false)
  assert.equal(budget.exhaustionReason, null)
})

test('Evidence Ledger budget state is independent for consecutive agent loops in one conversation', () => {
  const firstLoop = createEvidenceLedger({
    sessionId: 'agent-loop-1',
    budgets: { maxToolCalls: 3, maxConsecutiveNoProgress: 1 },
  })
  assert.equal(firstLoop.consumeAccess({ toolName: 'searchKnowledge' }).ok, true)
  const firstSearch = firstLoop.beginAttempt({ toolName: 'searchKnowledge', query: 'first question' })
  firstLoop.commitAttempt(firstSearch.attemptId, { evidence: [], returned: 0 })
  assert.equal(firstLoop.getBudgetSnapshot().noProgressThresholdReached, true)
  assert.equal(firstLoop.getBudgetSnapshot().exhaustionReason, null)

  const secondLoop = createEvidenceLedger({
    sessionId: 'agent-loop-2',
    budgets: { maxToolCalls: 3, maxConsecutiveNoProgress: 1 },
  })
  const secondBudget = secondLoop.getBudgetSnapshot()

  assert.equal(secondBudget.toolCallsUsed, 0)
  assert.equal(secondBudget.toolCallsRemaining, 3)
  assert.equal(secondBudget.consecutiveNoProgress, 0)
  assert.equal(secondBudget.exhausted, false)
  assert.equal(secondBudget.exhaustionReason, null)
})

test('using the final allowed call reaches a limit without claiming that a call was rejected', () => {
  const ledger = createEvidenceLedger({ budgets: { maxToolCalls: 1 } })

  const allowed = ledger.consumeAccess({ toolName: 'searchKnowledge' })
  assert.equal(allowed.ok, true)
  assert.equal(allowed.budget.limitReached, true)
  assert.equal(allowed.budget.limitReason, 'tool_calls')
  assert.equal(allowed.budget.rejectionOccurred, false)
  assert.equal(allowed.budget.exhausted, false)

  const rejected = ledger.consumeAccess({ toolName: 'searchExact' })
  assert.equal(rejected.ok, false)
  assert.equal(rejected.budget.rejectionOccurred, true)
  assert.equal(rejected.budget.exhausted, true)
  assert.equal(rejected.budget.exhaustionReason, 'tool_calls')
})

test('Evidence Ledger does not score parallel running attempts as no progress', () => {
  const ledger = createEvidenceLedger({
    budgets: {
      maxToolCalls: 4,
      maxRetrievalAttempts: 4,
      maxEnumerationPages: 4,
      maxConsecutiveNoProgress: 1,
    },
  })
  assert.equal(ledger.consumeAccess({ toolName: 'searchExact' }).ok, true)
  const first = ledger.beginAttempt({ toolName: 'searchExact', query: 'first' })

  assert.equal(ledger.consumeAccess({ toolName: 'searchExact' }).ok, true)
  const second = ledger.beginAttempt({ toolName: 'searchExact', query: 'second' })

  ledger.commitAttempt(first.attemptId, { evidence: [], returned: 0 })
  ledger.commitAttempt(second.attemptId, { evidence: [], returned: 0 })
  assert.equal(ledger.getBudgetSnapshot().consecutiveNoProgress, 1)
})

test('Evidence Ledger tracks estimated read tokens and wall-clock deadline', () => {
  let now = 1_000
  const ledger = createEvidenceLedger({
    now: () => now,
    budgets: {
      maxToolCalls: 10,
      maxContextReads: 3,
      maxReadTokens: 2,
      maxConsecutiveNoProgress: 10,
      deadlineMs: 100,
    },
  })
  assert.equal(ledger.consumeAccess({ toolName: 'getContext', contextReads: 1 }).ok, true)
  assert.equal(ledger.recordReadTokens('中文'), 2)
  const read = ledger.beginAttempt({ toolName: 'getContext', query: 'context' })
  ledger.commitAttempt(read.attemptId, { evidence: [] })
  const readBlocked = ledger.consumeAccess({ toolName: 'getContext', contextReads: 1 })
  assert.equal(readBlocked.reason, 'read_tokens')

  const deadlineLedger = createEvidenceLedger({
    now: () => now,
    budgets: { maxToolCalls: 10, maxConsecutiveNoProgress: 10, deadlineMs: 100 },
  })
  now = 1_101
  const deadlineBlocked = deadlineLedger.consumeAccess()
  assert.equal(deadlineBlocked.reason, 'deadline')
  assert.equal(deadlineBlocked.budget.deadlineRemainingMs, 0)
})
