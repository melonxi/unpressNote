import assert from 'node:assert/strict'
import test from 'node:test'
import 'fake-indexeddb/auto'

import {
  createAgentProposalDatabase,
  createAgentProposalRepository,
} from './agentProposalRepository'

test('pending proposals persist and recover after repository restart', async () => {
  const name = `AgentProposalTest-${crypto.randomUUID()}`
  const firstDatabase = createAgentProposalDatabase(name)
  const first = createAgentProposalRepository(firstDatabase)
  await first.putPending({ proposalId: 'p1', source: 'mcp', title: 'Draft', proposedAt: '2026-01-01T00:00:00.000Z' })
  firstDatabase.close()

  const secondDatabase = createAgentProposalDatabase(name)
  const second = createAgentProposalRepository(secondDatabase)
  try {
    const restored = await second.list()
    assert.equal(restored.length, 1)
    assert.equal(restored[0].proposalStatus, 'pending')
  } finally {
    await secondDatabase.delete()
  }
})

test('accept and reject resolution is idempotent', async () => {
  const database = createAgentProposalDatabase(`AgentProposalTest-${crypto.randomUUID()}`)
  const repository = createAgentProposalRepository(database)
  try {
    await repository.putPending({ proposalId: 'p1', source: 'mcp', title: 'Draft' })
    const accepted = await repository.resolve('p1', 'accepted', { createdNoteId: 'note-1' })
    const repeated = await repository.resolve('p1', 'rejected')
    assert.equal(accepted.proposalStatus, 'accepted')
    assert.equal(repeated.proposalStatus, 'accepted')
    assert.equal(repeated.createdNoteId, 'note-1')
  } finally {
    await database.delete()
  }
})

test('duplicate delivery keeps a single pending proposal', async () => {
  const database = createAgentProposalDatabase(`AgentProposalTest-${crypto.randomUUID()}`)
  const repository = createAgentProposalRepository(database)
  try {
    await repository.putPending({ proposalId: 'p1', source: 'mcp', title: 'First' })
    await repository.putPending({ proposalId: 'p1', source: 'mcp', title: 'Duplicate' })
    const items = await repository.list()
    assert.equal(items.length, 1)
    assert.equal(items[0].title, 'First')
  } finally {
    await database.delete()
  }
})

test('failed execution attempts remain pending and are counted', async () => {
  const database = createAgentProposalDatabase(`AgentProposalTest-${crypto.randomUUID()}`)
  const repository = createAgentProposalRepository(database)
  try {
    await repository.putPending({ proposalId: 'p1', source: 'mcp', title: 'Draft' })
    await repository.recordAttempt('p1')
    const failed = await repository.recordFailure('p1', 'execution_failed')
    assert.equal(failed?.proposalStatus, 'pending')
    assert.equal(failed?.acceptAttempts, 1)
    assert.equal(failed?.lastErrorCode, 'execution_failed')
  } finally {
    await database.delete()
  }
})
