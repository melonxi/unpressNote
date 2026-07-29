const test = require('node:test')
const assert = require('node:assert/strict')

const {
  budgetExceededResult,
  createCorpusAccessSession,
} = require('./corpusAccessSession')

test('session shares a monotonic citation registry and authorizes returned notes', () => {
  const session = createCorpusAccessSession({ noteIdHint: 'hint' })
  const mapped = session.mapEvidence([
    { citationId: 1, noteId: 'n1', content: 'one' },
    { citationId: 1, noteId: 'n2', content: 'two' },
  ])
  const next = session.mapEvidence([{ citationId: 1, noteId: 'n1', content: 'three' }])

  assert.deepEqual(mapped.map((item) => item.citationId), [1, 2])
  assert.equal(next[0].citationId, 3)
  assert.equal(session.isAuthorized('hint'), true)
  assert.equal(session.isAuthorized('n1'), true)
  assert.equal(session.isAuthorized('other'), false)
})

test('Agentic sessions record repeated accesses without enforcing per-tool call quotas', () => {
  const session = createCorpusAccessSession()
  assert.equal(session.consumeAccess().ok, true)
  assert.equal(session.consumeAccess().ok, true)
  assert.equal(session.consumeAccess().ok, true)
  assert.equal(session.consumeAccess().ok, true)
  assert.equal(session.getBudgetSnapshot().enforcement, 'deadline_only')
})

test('legacy callers can explicitly opt into finite follow-up enforcement', () => {
  const session = createCorpusAccessSession({ maxFollowUps: 2, budgetEnforcement: 'enforce' })
  assert.equal(session.consumeAccess().ok, true)
  assert.equal(session.consumeAccess().ok, true)
  assert.equal(session.consumeAccess().ok, true)
  const blocked = session.consumeAccess()
  assert.equal(blocked.ok, false)
  assert.equal(blocked.followUpsUsed, 2)
  assert.equal(budgetExceededResult(session).status, 'budget_exceeded')
})

test('noteIdHint is authorized before the first tool call', () => {
  const session = createCorpusAccessSession({ noteIdHint: 'n-hint' })
  assert.equal(session.isAuthorized('n-hint'), true)
})
