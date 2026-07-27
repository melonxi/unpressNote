type RecordValue = Record<string, unknown>

export interface AgentTraceExpectation {
  requiredTools?: string[]
  anyOfTools?: string[]
  forbiddenTools?: string[]
  minToolCalls?: number
  maxToolCalls?: number
}

export interface AgentTraceEvaluation {
  scored: boolean
  passed: boolean | null
  toolNames: string[]
  requiredToolsMissing: string[]
  anyOfToolsSatisfied: boolean | null
  forbiddenToolsUsed: string[]
  toolCallCount: number
  toolCallCountValid: boolean
  duplicateCallCount: number
  duplicateCallRate: number
  argumentSchemaValidRate: number | null
  toolErrorCount: number
  timedOut: boolean
  finishReason: unknown
}

function asRecord(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as RecordValue
    : {}
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value as RecordValue)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, stableValue(item)]),
  )
}

function callKey(call: RecordValue): string {
  return JSON.stringify({
    toolName: call.toolName ?? null,
    args: stableValue(call.args ?? null),
  })
}

export function evaluateAgentTrace({
  expectation,
  toolCalls,
  timedOut = false,
  finishReason = null,
}: {
  expectation?: AgentTraceExpectation | null
  toolCalls?: unknown
  timedOut?: boolean
  finishReason?: unknown
}): AgentTraceEvaluation {
  const calls = (Array.isArray(toolCalls) ? toolCalls : []).map(asRecord)
  const toolNames = calls.map((call) => String(call.toolName || '')).filter(Boolean)
  const requiredTools = expectation?.requiredTools || []
  const anyOfTools = expectation?.anyOfTools || []
  const forbiddenTools = expectation?.forbiddenTools || []
  const requiredToolsMissing = requiredTools.filter((name) => !toolNames.includes(name))
  const anyOfToolsSatisfied = anyOfTools.length
    ? anyOfTools.some((name) => toolNames.includes(name))
    : null
  const forbiddenToolsUsed = forbiddenTools.filter((name) => toolNames.includes(name))
  const minimum = Number.isFinite(expectation?.minToolCalls)
    ? Number(expectation?.minToolCalls)
    : null
  const maximum = Number.isFinite(expectation?.maxToolCalls)
    ? Number(expectation?.maxToolCalls)
    : null
  const toolCallCountValid = (minimum == null || calls.length >= minimum)
    && (maximum == null || calls.length <= maximum)

  const seen = new Set<string>()
  let duplicateCallCount = 0
  let validArgs = 0
  let toolErrorCount = 0
  for (const call of calls) {
    const key = callKey(call)
    if (seen.has(key)) duplicateCallCount += 1
    seen.add(key)
    if (call.args && typeof call.args === 'object' && !Array.isArray(call.args)) validArgs += 1
    const observation = asRecord(call.observation)
    const status = String(observation.status || '')
    if (status && !['ok', 'success', 'partial', 'proposed'].includes(status)) toolErrorCount += 1
  }

  const scored = Boolean(expectation)
  const passed = scored
    ? requiredToolsMissing.length === 0
      && (anyOfToolsSatisfied !== false)
      && forbiddenToolsUsed.length === 0
      && toolCallCountValid
      && toolErrorCount === 0
      && !timedOut
    : null
  return {
    scored,
    passed,
    toolNames,
    requiredToolsMissing,
    anyOfToolsSatisfied,
    forbiddenToolsUsed,
    toolCallCount: calls.length,
    toolCallCountValid,
    duplicateCallCount,
    duplicateCallRate: calls.length ? duplicateCallCount / calls.length : 0,
    argumentSchemaValidRate: calls.length ? validArgs / calls.length : null,
    toolErrorCount,
    timedOut,
    finishReason,
  }
}

export function aggregateAgentTrace(entries: unknown[]): RecordValue {
  const evaluations = entries
    .map((entry) => asRecord(asRecord(asRecord(entry).modes).agentic).traceQuality)
    .filter((value) => value && typeof value === 'object')
    .map(asRecord)
  const scored = evaluations.filter((item) => item.scored === true)
  const sum = (key: string) => evaluations.reduce((total, item) => total + Number(item[key] || 0), 0)
  const calls = sum('toolCallCount')
  return {
    count: evaluations.length,
    scored: scored.length,
    passRate: scored.length
      ? scored.filter((item) => item.passed === true).length / scored.length
      : null,
    totalToolCalls: calls,
    duplicateCallCount: sum('duplicateCallCount'),
    duplicateCallRate: calls ? sum('duplicateCallCount') / calls : 0,
    argumentSchemaValidRate: calls
      ? evaluations.reduce((total, item) => (
          total + Number(item.argumentSchemaValidRate || 0) * Number(item.toolCallCount || 0)
        ), 0) / calls
      : null,
    toolErrorCount: sum('toolErrorCount'),
    timeoutCount: evaluations.filter((item) => item.timedOut === true).length,
    toolUsage: evaluations.reduce((usage: Record<string, number>, item) => {
      for (const name of Array.isArray(item.toolNames) ? item.toolNames : []) {
        usage[String(name)] = (usage[String(name)] || 0) + 1
      }
      return usage
    }, {}),
  }
}
