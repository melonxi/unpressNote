import assert from 'node:assert/strict'
import test from 'node:test'
import { isAnonymousEvidenceMetric, summarizeEvidenceMetrics } from './evidenceMetrics.js'

test('evidence metrics aggregate only anonymous counts', () => {
  const metrics = summarizeEvidenceMetrics({
    docChats: [{ messages: [{
      role: 'assistant',
      chatMode: 'forced-rag',
      retrievalAttempts: [{}, {}],
      evidenceState: {
        status: 'partial',
        assessmentTrace: { judgeUsed: true },
        completeness: { required: true, proven: false },
      },
      guardOutcome: { action: 'safe_replace', safeAnswer: 'PRIVATE_BODY' },
    }] }],
  })
  assert.equal(metrics.turns, 1)
  assert.equal(metrics.byMode.grounded, 1)
  assert.equal(metrics.evidenceStates.partial, 1)
  assert.equal(metrics.retrievalAttempts, 2)
  assert.equal(metrics.guardOutcomes.safe_replace, 1)
  assert.equal(isAnonymousEvidenceMetric(metrics), true)
})
