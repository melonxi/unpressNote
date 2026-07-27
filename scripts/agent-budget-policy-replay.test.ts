const test = require('node:test')
const assert = require('node:assert/strict')

const {
  BUDGET_REPLAY_POLICIES,
  BUDGET_REPLAY_SCENARIOS,
  replayBudgetPolicy,
  runBudgetPolicyReplay,
} = require('./agent-budget-policy-replay')

interface ReplayNamedItem {
  id: string
}

interface ReplayResult {
  policyId: string
  executedCalls: number
  skippedRepeats: number
  evidenceFound: boolean
  stopReason: string
}

test('current two-empty policy stops before a distinct fallback can find evidence', () => {
  const scenario = BUDGET_REPLAY_SCENARIOS.find((item: ReplayNamedItem) => item.id === 'screenshot_then_fallback_hit')
  const policy = BUDGET_REPLAY_POLICIES.find((item: ReplayNamedItem) => item.id === 'current_two_empty')
  const result = replayBudgetPolicy(scenario, policy)

  assert.deepEqual(result, {
    policyId: 'current_two_empty',
    executedCalls: 2,
    skippedRepeats: 0,
    evidenceFound: false,
    stopReason: 'no_progress',
  })
})

test('only the full policy deterministically activates a third distinct fallback', () => {
  const results = runBudgetPolicyReplay().screenshot_then_fallback_hit
  const turnCap = results.find((item: ReplayResult) => item.policyId === 'turn_cap_finalize')
  const repeatAware = results.find((item: ReplayResult) => item.policyId === 'turn_cap_repeat_aware')
  const fullPolicy = results.find((item: ReplayResult) => item.policyId === 'turn_cap_repeat_aware_fallback')

  assert.equal(turnCap.evidenceFound, false)
  assert.equal(repeatAware.evidenceFound, false)
  assert.equal(fullPolicy.evidenceFound, true)
  assert.equal(fullPolicy.executedCalls, 3)
})

test('repeat-aware policies avoid wasting calls on an identical empty search', () => {
  const results = runBudgetPolicyReplay().repeated_search_then_fallback_hit
  const turnCap = results.find((item: ReplayResult) => item.policyId === 'turn_cap_finalize')
  const repeatAware = results.find((item: ReplayResult) => item.policyId === 'turn_cap_repeat_aware')
  const fullPolicy = results.find((item: ReplayResult) => item.policyId === 'turn_cap_repeat_aware_fallback')

  assert.equal(turnCap.executedCalls, 3)
  assert.equal(repeatAware.evidenceFound, false)
  assert.equal(repeatAware.executedCalls, 1)
  assert.equal(repeatAware.skippedRepeats, 2)
  assert.equal(fullPolicy.evidenceFound, true)
  assert.equal(fullPolicy.executedCalls, 2)
  assert.equal(fullPolicy.skippedRepeats, 2)
})

test('all policies remain bounded when every distinct strategy is empty', () => {
  const results = runBudgetPolicyReplay().distinct_strategies_all_empty

  assert.deepEqual(results.map((result: ReplayResult) => result.executedCalls), [2, 2, 2, 4])
  assert.equal(results.every((result: ReplayResult) => result.evidenceFound === false), true)
})
