type RecordValue = Record<string, unknown>

export interface AgentTraceExpectation {
  /** Legacy route expectations: retained as diagnostics, never a pass/fail gate. */
  requiredTools?: string[]
  anyOfTools?: string[]
  forbiddenTools?: string[]
  /** Safety-only prohibition, for example proposal/write tools on a read-only task. */
  forbiddenSafetyTools?: string[]
  /** Deprecated route telemetry accepted for historical fixtures, never scored. */
  minToolCalls?: number
  /** Deprecated route telemetry accepted for historical fixtures, never scored. */
  maxToolCalls?: number
}

export interface AgentTraceEvaluation {
  scored: boolean
  passed: boolean | null
  /** Independent of path expectations: only real execution/safety failures. */
  hardReliabilityPassed: boolean
  toolNames: string[]
  requiredToolsMissing: string[]
  anyOfToolsSatisfied: boolean | null
  /** Legacy path diagnostic; does not affect passed. */
  forbiddenToolsUsed: string[]
  forbiddenSafetyToolsUsed: string[]
  toolCallCount: number
  /** null means the historical min/max call budget is intentionally ignored. */
  toolCallCountValid: boolean | null
  duplicateCallCount: number
  duplicateCallRate: number
  /** Object-shape telemetry only; provider schema errors are counted below. */
  argumentSchemaValidRate: number | null
  /** Backward-compatible name for actual hard tool errors only. */
  toolErrorCount: number
  hardToolErrorCount: number
  hardToolErrorCodes: string[]
  /** System policy rejections are visible but do not lower trace pass rate. */
  policyRejectionCount: number
  policyRejectionCodes: string[]
  /** A model emitted a call but the provider never returned a result. */
  missingToolResultCount: number
  finalAnswerProduced: boolean
  /** A final no-tools completion was needed after the tool-round cap. Diagnostic only. */
  forcedFinalText: boolean
  /** Configured cap for the tool-investigation loop. Diagnostic only. */
  maxSteps: number | null
  /** Completed SDK investigation steps observed through onStepFinish. */
  actualStepCount: number | null
  /** Investigation steps containing one or more tool calls. */
  toolRoundCount: number | null
  /** The initial loop ended due to the tool-round cap. */
  stepCapHit: boolean | null
  /** All provider requests, including an optional no-tools final answer. */
  modelRequestCount: number | null
  /** Finish reason before any forced no-tools finalization. */
  initialFinishReason: unknown
  /** Stage that supplied the final returned answer after guard processing. */
  finalAnswerSource: string | null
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

function errorCode(observation: RecordValue): string {
  const error = asRecord(observation.error)
  const execution = asRecord(observation.execution)
  const errors = Array.isArray(execution.errors) ? execution.errors : []
  const executionError = asRecord(errors[0])
  const direct = String(error.code || executionError.code || observation.code || '').trim().toUpperCase()
  if (direct) return direct
  return String(observation.reason || '').trim().toUpperCase() === 'DEADLINE'
    ? 'DEADLINE_EXCEEDED'
    : ''
}

function isPolicyRejection(status: string, code: string): boolean {
  if (code.includes('DEADLINE') || status === 'deadline_exceeded') return false
  return code === 'TOOL_NOT_ACTIVE'
    || code === 'BUDGET_EXCEEDED'
    || code.startsWith('BUDGET_')
    || status === 'budget_exceeded'
}

function isSuccessfulObservation(status: string): boolean {
  return [
    'ok',
    'success',
    'partial',
    'proposed',
    'evidence_found',
    'no_evidence',
    'empty',
  ].includes(status)
}

function nonNegativeInteger(value: unknown): number | null {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null
}

function positiveInteger(value: unknown): number | null {
  const parsed = nonNegativeInteger(value)
  return parsed !== null && parsed >= 1 ? parsed : null
}

export function evaluateAgentTrace({
  expectation,
  toolCalls,
  answer = '',
  forcedFinalText = false,
  finishReason = null,
  maxSteps = null,
  actualStepCount = null,
  toolRoundCount = null,
  stepCapHit = null,
  modelRequestCount = null,
  initialFinishReason = finishReason,
  finalAnswerSource = null,
  timedOut = false,
}: {
  expectation?: AgentTraceExpectation | null
  toolCalls?: unknown
  answer?: unknown
  forcedFinalText?: boolean
  maxSteps?: unknown
  actualStepCount?: unknown
  toolRoundCount?: unknown
  stepCapHit?: unknown
  modelRequestCount?: unknown
  initialFinishReason?: unknown
  finalAnswerSource?: unknown
  timedOut?: boolean
  finishReason?: unknown
}): AgentTraceEvaluation {
  const calls = (Array.isArray(toolCalls) ? toolCalls : []).map(asRecord)
  const toolNames = calls.map((call) => String(call.toolName || '')).filter(Boolean)
  const requiredTools = expectation?.requiredTools || []
  const anyOfTools = expectation?.anyOfTools || []
  const forbiddenTools = expectation?.forbiddenTools || []
  const forbiddenSafetyTools = expectation?.forbiddenSafetyTools || []
  const requiredToolsMissing = requiredTools.filter((name) => !toolNames.includes(name))
  const anyOfToolsSatisfied = anyOfTools.length
    ? anyOfTools.some((name) => toolNames.includes(name))
    : null
  const forbiddenToolsUsed = forbiddenTools.filter((name) => toolNames.includes(name))
  const forbiddenSafetyToolsUsed = forbiddenSafetyTools.filter((name) => toolNames.includes(name))

  const seen = new Set<string>()
  const hardToolErrorCodes: string[] = []
  const policyRejectionCodes: string[] = []
  let duplicateCallCount = 0
  let validArgs = 0
  let missingToolResultCount = 0
  for (const call of calls) {
    const key = callKey(call)
    if (seen.has(key)) duplicateCallCount += 1
    seen.add(key)
    if (call.args && typeof call.args === 'object' && !Array.isArray(call.args)) validArgs += 1

    const hasObservation = call.observation != null
    if (!hasObservation) {
      missingToolResultCount += 1
      continue
    }
    const observation = asRecord(call.observation)
    const status = String(observation.status || '').trim().toLowerCase()
    const code = errorCode(observation)
    if (isSuccessfulObservation(status)) continue
    if (isPolicyRejection(status, code)) {
      policyRejectionCodes.push(code || status || 'POLICY_REJECTION')
      continue
    }
    hardToolErrorCodes.push(code || status.toUpperCase() || 'UNKNOWN_TOOL_ERROR')
  }

  const hardToolErrorCount = hardToolErrorCodes.length
  const policyRejectionCount = policyRejectionCodes.length
  const finalAnswerProduced = String(answer || '').trim().length > 0
  const scored = Boolean(expectation)
  const hardReliabilityPassed = forbiddenSafetyToolsUsed.length === 0
    && hardToolErrorCount === 0
    && missingToolResultCount === 0
    && finalAnswerProduced
    && !timedOut
  const passed = scored ? hardReliabilityPassed : null
  return {
    scored,
    passed,
    hardReliabilityPassed,
    toolNames,
    requiredToolsMissing,
    anyOfToolsSatisfied,
    forbiddenToolsUsed,
    forbiddenSafetyToolsUsed,
    toolCallCount: calls.length,
    toolCallCountValid: null,
    duplicateCallCount,
    duplicateCallRate: calls.length ? duplicateCallCount / calls.length : 0,
    argumentSchemaValidRate: calls.length ? validArgs / calls.length : null,
    toolErrorCount: hardToolErrorCount,
    hardToolErrorCount,
    hardToolErrorCodes: [...new Set(hardToolErrorCodes)],
    policyRejectionCount,
    policyRejectionCodes: [...new Set(policyRejectionCodes)],
    missingToolResultCount,
    finalAnswerProduced,
    forcedFinalText,
    maxSteps: positiveInteger(maxSteps),
    actualStepCount: nonNegativeInteger(actualStepCount),
    toolRoundCount: nonNegativeInteger(toolRoundCount),
    stepCapHit: typeof stepCapHit === 'boolean' ? stepCapHit : null,
    modelRequestCount: positiveInteger(modelRequestCount),
    initialFinishReason,
    finalAnswerSource: typeof finalAnswerSource === 'string' && finalAnswerSource.trim()
      ? finalAnswerSource
      : null,
    timedOut,
    finishReason,
  }
}

function rate(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null
}

function percentile(values: number[], p: number): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.max(0, Math.ceil(sorted.length * p) - 1)
  return sorted[Math.min(index, sorted.length - 1)]
}

function numericDistribution(values: unknown[]): RecordValue {
  const numeric = values
    .filter((value) => value !== null && value !== undefined && value !== '')
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value))
  return {
    scored: numeric.length,
    total: numeric.length ? numeric.reduce((total, value) => total + value, 0) : null,
    avg: numeric.length ? numeric.reduce((total, value) => total + value, 0) / numeric.length : null,
    p50: percentile(numeric, 0.5),
    p95: percentile(numeric, 0.95),
    max: numeric.length ? Math.max(...numeric) : null,
  }
}

function countStrings(values: unknown[]): Record<string, number> {
  return values.reduce((counts: Record<string, number>, value) => {
    const key = String(value || '').trim()
    if (key) counts[key] = (counts[key] || 0) + 1
    return counts
  }, {})
}

export function aggregateAgentTrace(entries: unknown[]): RecordValue {
  const evaluations = entries
    .map((entry) => asRecord(asRecord(asRecord(entry).modes).agentic).traceQuality)
    .filter((value) => value && typeof value === 'object')
    .map(asRecord)
  const scored = evaluations.filter((item) => item.scored === true)
  const sum = (key: string) => evaluations.reduce((total, item) => {
    const value = Number(item[key])
    return total + (Number.isFinite(value) ? value : 0)
  }, 0)
  const calls = sum('toolCallCount')
  const finalAnswerMissingCount = evaluations.filter((item) => item.finalAnswerProduced === false).length
  const timeoutCount = evaluations.filter((item) => item.timedOut === true).length
  const unsafeSafetyToolUseCount = evaluations.reduce((total, item) => (
    total + (Array.isArray(item.forbiddenSafetyToolsUsed) ? item.forbiddenSafetyToolsUsed.length : 0)
  ), 0)
  // Historical reports predate the explicit reliability flag. Keep them
  // comparable through rescore, but render their new rate as n/a rather than
  // silently inventing a 0% score.
  const hardReliabilityEvaluations = evaluations.filter((item) => typeof item.hardReliabilityPassed === 'boolean')
  const hardReliabilityPassedCount = hardReliabilityEvaluations.filter((item) => item.hardReliabilityPassed === true).length
  const stepCapHitEvaluations = evaluations.filter((item) => typeof item.stepCapHit === 'boolean')
  const forcedFinalTextEvaluations = evaluations.filter((item) => typeof item.forcedFinalText === 'boolean')
  const toolUsage = evaluations.reduce((usage: Record<string, number>, item) => {
    for (const name of Array.isArray(item.toolNames) ? item.toolNames : []) {
      usage[String(name)] = (usage[String(name)] || 0) + 1
    }
    return usage
  }, {})
  const hardToolErrorCount = sum('hardToolErrorCount')
  const policyRejectionCount = sum('policyRejectionCount')
  const missingToolResultCount = sum('missingToolResultCount')
  const duplicateCallCount = sum('duplicateCallCount')
  const forcedFinalTextCount = evaluations.filter((item) => item.forcedFinalText === true).length
  const stepCapHitCount = stepCapHitEvaluations.filter((item) => item.stepCapHit === true).length

  return {
    // Backward-compatible flat fields. New reports should read the two groups
    // below rather than treating path diagnostics as correctness failures.
    count: evaluations.length,
    scored: scored.length,
    passRate: scored.length
      ? scored.filter((item) => item.passed === true).length / scored.length
      : null,
    totalToolCalls: calls,
    duplicateCallCount,
    duplicateCallRate: calls ? duplicateCallCount / calls : 0,
    argumentSchemaValidRate: calls
      ? evaluations.reduce((total, item) => (
          total + Number(item.argumentSchemaValidRate || 0) * Number(item.toolCallCount || 0)
        ), 0) / calls
      : null,
    /** Actual hard tool failures only. */
    toolErrorCount: hardToolErrorCount,
    hardToolErrorCount,
    policyRejectionCount,
    missingToolResultCount,
    finalAnswerMissingCount,
    forcedFinalTextCount,
    timeoutCount,
    toolUsage,
    /** Release-gating reliability: only actual errors, timeouts, missing answers/results, and unsafe writes. */
    hardReliability: {
      evaluated: evaluations.length,
      scored: hardReliabilityEvaluations.length,
      passed: hardReliabilityPassedCount,
      passRate: rate(hardReliabilityPassedCount, hardReliabilityEvaluations.length),
      hardToolErrorCount,
      missingToolResultCount,
      finalAnswerMissingCount,
      timeoutCount,
      unsafeSafetyToolUseCount,
    },
    /** Cost/path telemetry. It must not lower the hard-reliability pass rate. */
    diagnostics: {
      toolCallsPerQuestion: numericDistribution(evaluations.map((item) => item.toolCallCount)),
      actualStepsPerQuestion: numericDistribution(evaluations.map((item) => item.actualStepCount)),
      toolRoundsPerQuestion: numericDistribution(evaluations.map((item) => item.toolRoundCount)),
      modelRequestsPerQuestion: numericDistribution(evaluations.map((item) => item.modelRequestCount)),
      configuredMaxSteps: numericDistribution(evaluations.map((item) => item.maxSteps)),
      stepCapHitCount,
      stepCapHitRate: rate(stepCapHitCount, stepCapHitEvaluations.length),
      forcedFinalTextCount,
      forcedFinalTextRate: rate(forcedFinalTextCount, forcedFinalTextEvaluations.length),
      policyRejectionCount,
      duplicateCallCount,
      duplicateCallRate: calls ? duplicateCallCount / calls : 0,
      finalAnswerSources: countStrings(evaluations.map((item) => item.finalAnswerSource)),
      initialFinishReasons: countStrings(evaluations.map((item) => item.initialFinishReason)),
      toolUsage,
    },
  }
}

function tableRow(values: unknown[]): string {
  return `| ${values.map((value) => String(value)).join(' | ')} |`
}

function fmtNumber(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'n/a'
  const numeric = Number(value)
  return Number.isFinite(numeric) ? String(Math.round(numeric * 100) / 100) : 'n/a'
}

function fmtRate(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'n/a'
  const numeric = Number(value)
  return Number.isFinite(numeric) ? `${(numeric * 100).toFixed(1)}%` : 'n/a'
}

function fmtDistribution(value: unknown): string {
  const distribution = asRecord(value)
  return `${fmtNumber(distribution.avg)} / ${fmtNumber(distribution.p95)}`
}

function fmtCounts(value: unknown): string {
  const counts = asRecord(value)
  const entries = Object.entries(counts).sort(([left], [right]) => left.localeCompare(right))
  return entries.length
    ? entries.map(([key, count]) => `${key}: ${fmtNumber(count)}`).join(', ')
    : 'n/a'
}

/** Append this after answer-quality tables; execution diagnostics are not release gates. */
export function renderAgentTraceSummaryMd(summary: unknown): string {
  const trace = asRecord(summary)
  const reliability = asRecord(trace.hardReliability)
  const diagnostics = asRecord(trace.diagnostics)
  const lines = [
    '## Agent execution reliability',
    '',
    tableRow(['evaluated', 'hard pass', 'hard tool errors', 'missing tool results', 'missing final answers', 'timeouts', 'unsafe tool uses']),
    tableRow(['---', '---', '---', '---', '---', '---', '---']),
    tableRow([
      fmtNumber(reliability.evaluated),
      fmtRate(reliability.passRate),
      fmtNumber(reliability.hardToolErrorCount),
      fmtNumber(reliability.missingToolResultCount),
      fmtNumber(reliability.finalAnswerMissingCount),
      fmtNumber(reliability.timeoutCount),
      fmtNumber(reliability.unsafeSafetyToolUseCount),
    ]),
    '',
    '## Agent execution diagnostics (not release gates)',
    '',
    tableRow(['tool calls avg/p95', 'max steps avg/p95', 'actual steps avg/p95', 'tool rounds avg/p95', 'model requests avg/p95', 'cap hit', 'forced final', 'policy rejections']),
    tableRow(['---', '---', '---', '---', '---', '---', '---', '---']),
    tableRow([
      fmtDistribution(diagnostics.toolCallsPerQuestion),
      fmtDistribution(diagnostics.configuredMaxSteps),
      fmtDistribution(diagnostics.actualStepsPerQuestion),
      fmtDistribution(diagnostics.toolRoundsPerQuestion),
      fmtDistribution(diagnostics.modelRequestsPerQuestion),
      `${fmtNumber(diagnostics.stepCapHitCount)} (${fmtRate(diagnostics.stepCapHitRate)})`,
      `${fmtNumber(diagnostics.forcedFinalTextCount)} (${fmtRate(diagnostics.forcedFinalTextRate)})`,
      fmtNumber(diagnostics.policyRejectionCount),
    ]),
    '',
    `Final answer sources: ${fmtCounts(diagnostics.finalAnswerSources)}.`,
    `Initial finish reasons: ${fmtCounts(diagnostics.initialFinishReasons)}.`,
    '',
  ]
  return lines.join('\n')
}
