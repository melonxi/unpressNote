export interface BudgetReplayEvent {
  toolName: string
  fingerprint: string
  evidenceAdded: number
  fallbackCandidate?: boolean
}

export interface BudgetReplayPolicy {
  id: string
  maxToolCalls: number
  maxConsecutiveEmpty: number | null
  skipExactRepeats: boolean
  enableDistinctFallback: boolean
}

export interface BudgetReplayResult {
  policyId: string
  executedCalls: number
  skippedRepeats: number
  evidenceFound: boolean
  stopReason: 'evidence_found' | 'no_progress' | 'tool_cap' | 'trace_end'
}

export interface BudgetReplayScenario {
  id: string
  events: BudgetReplayEvent[]
}

export const BUDGET_REPLAY_POLICIES: BudgetReplayPolicy[] = [
  {
    id: 'current_two_empty',
    maxToolCalls: 3,
    maxConsecutiveEmpty: 2,
    skipExactRepeats: false,
    enableDistinctFallback: false,
  },
  {
    id: 'turn_cap_finalize',
    maxToolCalls: 6,
    maxConsecutiveEmpty: null,
    skipExactRepeats: false,
    enableDistinctFallback: false,
  },
  {
    id: 'turn_cap_repeat_aware',
    maxToolCalls: 6,
    maxConsecutiveEmpty: null,
    skipExactRepeats: true,
    enableDistinctFallback: false,
  },
  {
    id: 'turn_cap_repeat_aware_fallback',
    maxToolCalls: 6,
    maxConsecutiveEmpty: null,
    skipExactRepeats: true,
    enableDistinctFallback: true,
  },
]

export const BUDGET_REPLAY_SCENARIOS: BudgetReplayScenario[] = [
  {
    id: 'screenshot_then_fallback_hit',
    events: [
      { toolName: 'getContext', fingerprint: 'getContext:note-id', evidenceAdded: 0 },
      { toolName: 'searchKnowledge', fingerprint: 'searchKnowledge:semantic-query', evidenceAdded: 0 },
      { toolName: 'searchExact', fingerprint: 'searchExact:literal-query', evidenceAdded: 2, fallbackCandidate: true },
    ],
  },
  {
    id: 'repeated_search_then_fallback_hit',
    events: [
      { toolName: 'searchKnowledge', fingerprint: 'searchKnowledge:same-query', evidenceAdded: 0 },
      { toolName: 'searchKnowledge', fingerprint: 'searchKnowledge:same-query', evidenceAdded: 0 },
      { toolName: 'searchKnowledge', fingerprint: 'searchKnowledge:same-query', evidenceAdded: 0 },
      { toolName: 'searchExact', fingerprint: 'searchExact:literal-query', evidenceAdded: 1, fallbackCandidate: true },
    ],
  },
  {
    id: 'distinct_strategies_all_empty',
    events: [
      { toolName: 'getContext', fingerprint: 'getContext:note-id', evidenceAdded: 0 },
      { toolName: 'searchKnowledge', fingerprint: 'searchKnowledge:semantic-query', evidenceAdded: 0 },
      { toolName: 'searchExact', fingerprint: 'searchExact:literal-query', evidenceAdded: 0, fallbackCandidate: true },
      { toolName: 'listDocuments', fingerprint: 'listDocuments:scope', evidenceAdded: 0, fallbackCandidate: true },
    ],
  },
]

export function replayBudgetPolicy(
  scenario: BudgetReplayScenario,
  policy: BudgetReplayPolicy,
): BudgetReplayResult {
  let executedCalls = 0
  let skippedRepeats = 0
  let consecutiveEmpty = 0
  const seen = new Set<string>()

  for (const event of scenario.events) {
    if (event.fallbackCandidate && !policy.enableDistinctFallback) continue

    if (executedCalls >= policy.maxToolCalls) {
      return {
        policyId: policy.id,
        executedCalls,
        skippedRepeats,
        evidenceFound: false,
        stopReason: 'tool_cap',
      }
    }

    if (policy.skipExactRepeats && seen.has(event.fingerprint)) {
      skippedRepeats += 1
      continue
    }

    seen.add(event.fingerprint)
    executedCalls += 1

    if (event.evidenceAdded > 0) {
      return {
        policyId: policy.id,
        executedCalls,
        skippedRepeats,
        evidenceFound: true,
        stopReason: 'evidence_found',
      }
    }

    consecutiveEmpty += 1
    if (
      policy.maxConsecutiveEmpty != null
      && consecutiveEmpty >= policy.maxConsecutiveEmpty
    ) {
      return {
        policyId: policy.id,
        executedCalls,
        skippedRepeats,
        evidenceFound: false,
        stopReason: 'no_progress',
      }
    }
  }

  return {
    policyId: policy.id,
    executedCalls,
    skippedRepeats,
    evidenceFound: false,
    stopReason: 'trace_end',
  }
}

export function runBudgetPolicyReplay(): Record<string, BudgetReplayResult[]> {
  return Object.fromEntries(BUDGET_REPLAY_SCENARIOS.map((scenario) => [
    scenario.id,
    BUDGET_REPLAY_POLICIES.map((policy) => replayBudgetPolicy(scenario, policy)),
  ]))
}

if (require.main === module) {
  process.stdout.write(`${JSON.stringify(runBudgetPolicyReplay(), null, 2)}\n`)
}
