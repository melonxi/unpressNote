import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildAnonymousDogfoodingSnapshot,
  collectDogfoodingData,
  percentile,
  summarizeProposals,
} from './proposalMetrics.js'

const now = new Date('2026-07-18T12:00:00.000Z')

test('pending proposals stay out of the resolved acceptance denominator', () => {
  const summary = summarizeProposals([
    { proposalStatus: 'accepted', acceptAttempts: 1 },
    { proposalStatus: 'rejected', acceptAttempts: 1 },
    { proposalStatus: 'pending', acceptAttempts: 0 },
  ])
  assert.equal(summary.resolved, 2)
  assert.equal(summary.pending, 1)
  assert.equal(summary.rates.resolvedAcceptance, null)
})

test('rates appear only when their denominator reaches 20', () => {
  const proposals = Array.from({ length: 20 }, (_, index) => ({
    proposalStatus: index < 15 ? 'accepted' : 'rejected',
    acceptAttempts: 1,
  }))
  const summary = summarizeProposals(proposals)
  assert.equal(summary.rates.resolvedAcceptance, 0.75)
  assert.equal(summary.rates.executionSuccess, 0.75)
})

test('historical proposals without proposedAt enter all-time but not a time window', () => {
  const snapshot = buildAnonymousDogfoodingSnapshot({
    now,
    windowDays: 30,
    mcpProposals: [
      { proposalId: 'old', action: 'createNote', proposalStatus: 'accepted' },
      { proposalId: 'new', action: 'createNote', proposalStatus: 'pending', proposedAt: '2026-07-17T00:00:00.000Z' },
    ],
  })
  assert.equal(snapshot.proposals.allTime.overall.n, 2)
  assert.equal(snapshot.proposals.window.overall.n, 1)
})

test('duplicate proposal ids do not double count repeated delivery or acceptance', () => {
  const data = collectDogfoodingData({
    mcpProposals: [
      { proposalId: 'p1', proposalStatus: 'pending' },
      { proposalId: 'p1', proposalStatus: 'accepted', resolvedAt: '2026-07-18T00:00:00.000Z' },
    ],
  })
  assert.equal(data.proposals.length, 1)
  assert.equal(data.proposals[0].proposalStatus, 'accepted')
})

test('snapshot aggregates tool latency and tokens without copying user text or ids', () => {
  const snapshot = buildAnonymousDogfoodingSnapshot({
    now,
    noteCount: 42,
    docChats: [{
      messages: [{
        role: 'assistant',
        chatMode: 'agentic',
        content: 'PRIVATE_BODY_MARKER',
        usageInfo: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        toolCalls: [{
          toolName: 'searchNotes',
          args: { query: 'PRIVATE_QUERY_MARKER', noteId: 'PRIVATE_NOTE_ID' },
          trace: { timings: { totalMs: 120 } },
        }, {
          toolName: 'readNote',
          startedAt: 100,
          endedAt: 400,
        }],
      }],
    }],
  })
  const serialized = JSON.stringify(snapshot)
  assert.equal(snapshot.activity.agentTurns, 1)
  assert.equal(snapshot.activity.retrievalLatencyMs.p50, 120)
  assert.equal(snapshot.activity.retrievalLatencyMs.p95, 300)
  assert.equal(snapshot.activity.usage.totalTokens, 15)
  assert.equal(serialized.includes('PRIVATE_'), false)
  assert.equal(/"(?:content|title|query|noteId|apiKey)"/.test(serialized), false)
})

test('percentile uses nearest-rank calculation', () => {
  assert.equal(percentile([10, 20, 30, 40], 0.5), 20)
  assert.equal(percentile([10, 20, 30, 40], 0.95), 40)
  assert.equal(percentile([], 0.95), null)
})
