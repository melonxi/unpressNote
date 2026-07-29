import crypto from 'node:crypto'
import type {
  AdaptiveFallbackAction,
  AdaptiveReadinessLabel,
  AnswerJudge,
  EvalObjective,
  EvalSplit,
  EvaluationQuestion,
  RequiredAssertionGroup,
  RouterDecision,
} from './rag-eval-types'
import type { ClaimGroundingEvaluation } from './rag-eval-claim-grounding'

export {}

const { evaluateClaimGrounding }: {
  evaluateClaimGrounding: (input?: Record<string, unknown>) => ClaimGroundingEvaluation
} = require('./rag-eval-claim-grounding.ts')

type UnknownRecord = Record<string, unknown>
type QuestionLike = Partial<EvaluationQuestion> & UnknownRecord

interface AgenticFixtureRecord extends UnknownRecord {
  query?: unknown
  sourceRel?: unknown
  answerPoints?: unknown
  cov?: unknown
}

interface FixtureOverride extends UnknownRecord {
  question?: unknown
  equivalentSourceRels?: unknown
  referenceAnswer?: unknown
  requiredAssertions?: unknown
  requiredAssertionGroups?: unknown
}

interface FixtureOverrides extends UnknownRecord {
  questions?: Record<string, FixtureOverride>
}

interface SplitManifest extends UnknownRecord {
  holdoutIds?: unknown
  developmentEvidenceIds?: unknown
  developmentSelectionPolicy?: unknown
  holdoutSelection?: { algorithm?: unknown; size?: unknown } | unknown
}

interface AgenticFixtureOptions {
  overrides?: FixtureOverrides | null
  splitManifest?: SplitManifest | null
}

interface CitationValidation extends UnknownRecord {
  citationIds?: unknown
  validCitationIds?: unknown
  invalidCitationIds?: unknown
}

interface ToolCall extends UnknownRecord {
  toolName?: unknown
  name?: unknown
}

interface EvidenceItem extends UnknownRecord {
  metadata?: UnknownRecord
}

interface UsageRecord extends UnknownRecord {
  /** Actual provider requests, including any no-tools finalization request. */
  calls?: unknown
  /** Provider requests with a usable token-usage payload. */
  reportedCalls?: unknown
  promptTokens?: unknown
  completionTokens?: unknown
  totalTokens?: unknown
  complete?: unknown
}

interface ReadinessState extends UnknownRecord {
  initialLabel?: unknown
  fallbackAction?: unknown
  finalLabel?: unknown
  judgeCalls?: unknown
  fastPathReason?: unknown
}

interface AgenticModeResult extends UnknownRecord {
  answer?: unknown
  evidence?: unknown
  toolCalls?: unknown
  citationValidation?: CitationValidation | unknown
  readiness?: ReadinessState | unknown
  adaptiveTrace?: unknown
  latencyMs?: number | null
  usage?: UsageRecord | null
  guardOutcome?: unknown
}

interface AssertionGroup {
  label: string
  allOf: string[]
  anyOf: string[]
}

interface RouterEvaluation {
  scored: boolean
  expectedDecision?: RouterDecision
  expectedShouldSearch?: boolean
  expectedShouldAnswerFromNotes?: boolean
  actualToolCalled?: boolean
  actualEvidenceHit?: boolean | null
  abstentionDetected?: boolean
  citationIds?: string[]
  invalidCitationIds?: string[]
  searchDecisionCorrect?: boolean | null
  noteAnswerDecisionCorrect?: boolean | null
  abstentionCorrect?: boolean | null
}

interface AnswerQualityEvaluation {
  scored: boolean
  requiredAssertions?: { found: string[]; missing: string[]; total: number; coverage: number }
  forbiddenAssertions?: { violated: string[]; total: number }
  citationSupport?: {
    expected: AnswerJudge['citationSupport']
    valid: boolean
    citationIds: string[]
    invalidCitationIds: string[]
    evidenceHit: boolean | null
    hasCitation: boolean
  }
  deterministicPass?: boolean
  llmJudge?: unknown
  invalidCitationIds?: string[]
}

interface AdaptiveReadinessEvaluation {
  scored: boolean
  expectedInitialLabel?: AdaptiveReadinessLabel | null
  actualInitialLabel?: string | null
  initialLabelCorrect?: boolean
  expectedFallbackAction?: AdaptiveFallbackAction | null
  actualFallbackAction?: string | null
  fallbackActionCorrect?: boolean
  expectedFinalLabel?: AdaptiveReadinessLabel | null
  actualFinalLabel?: string | null
  finalLabelCorrect?: boolean
  judgeCalls?: number
  fastPathReason?: unknown
  fallbackSucceeded?: boolean | null
}

interface ModeEvaluation extends UnknownRecord {
  error?: unknown
  isPositive?: boolean
  evidenceHit?: boolean | null
  toolCalled?: boolean
  toolCallCount?: number
  latencyMs?: number | null
  usage?: UsageRecord | null
  evidenceCount?: number
  answerPreview?: string
  citationIds?: string[]
  invalidCitationIds?: string[]
  routerEval?: RouterEvaluation
  answerQuality?: AnswerQualityEvaluation
  /** Claim/evidence contract for the small reviewed Gold subset only. */
  groundTruth?: ClaimGroundingEvaluation
  toolCalls?: ToolCall[]
  readiness?: unknown
  adaptiveTrace?: unknown
  adaptiveReadiness?: AdaptiveReadinessEvaluation
}

interface LlmJudgeResult extends UnknownRecord {
  passes?: boolean
  pass?: boolean
  correctness?: number
  faithfulness?: number
  citationSupport?: number
  reason?: string
}

interface AdaptiveOutcomeDelta {
  scored: boolean
  deterministicPassDelta: number | null
  assertionCoverageDelta: number | null
  citationSupportDelta: number | null
  abstentionCorrectDelta: number | null
  latencyDeltaMs: number | null
}

interface RateSummary {
  count: number
  toolCallRate: number | null
  hitRate: number | null
  latencyP50: number | null
  latencyP95: number | null
}

interface RouterSummary {
  scored: number
  searchDecisionAccuracy: number | null
  noteAnswerDecisionAccuracy: number | null
  abstentionAccuracy: number | null
}

interface LlmJudgeSummary {
  scored: number
  passRate: number | null
  correctness: number | null
  faithfulness: number | null
  citationSupport: number | null
}

interface AnswerQualitySummary {
  scored: number
  deterministicPassRate: number | null
  assertionCoverage: number | null
  citationSupportPassRate: number | null
  forbiddenViolationRate: number | null
  llmJudge: LlmJudgeSummary
}

/**
 * The broad 100-case suite contains two intentionally different assertion
 * sources.  Curated checks are maintained deterministic checks; the older
 * raw answer-point checks are useful lexical-regression diagnostics only.
 * Keeping both in the output prevents their weighted average from being read
 * as a task-success or release score.
 */
interface AnswerQualityBreakdown {
  curated: AnswerQualitySummary
  coarseLexical: AnswerQualitySummary
}

/**
 * Gold contracts are intentionally reported separately from the broad
 * regression suite.  `single-reviewed` and `draft` remain useful diagnostics,
 * but only `approved` cases can become a release gate (and only on holdout).
 */
interface GroundTruthSummary {
  scored: number
  reviewStatus: {
    draft: number
    singleReviewed: number
    approved: number
  }
  diagnosticPassRate: number | null
  approvedPassRate: number | null
  claimCoverage: number | null
  evidenceCoverage: number | null
  citationCompleteness: number | null
  citationEvidenceCoverage: number | null
  forbiddenViolationRate: number | null
  writePassRate: number | null
}

interface NumericUsageSummary {
  total: number | null
  avg: number | null
  p50: number | null
  p95: number | null
}

interface UsageSummary {
  scored: number
  complete: boolean
  modelRequests: NumericUsageSummary
  reportedModelRequests: NumericUsageSummary
  promptTokens: NumericUsageSummary
  completionTokens: NumericUsageSummary
  totalTokens: NumericUsageSummary
}

interface ModeSummary {
  positive: RateSummary
  negative: RateSummary
  router: RouterSummary
  answerQuality: AnswerQualitySummary
  answerQualityBreakdown: AnswerQualityBreakdown
  groundTruth: GroundTruthSummary
  usage: UsageSummary
}

type ModeSummaryMap = Record<string, ModeSummary>

interface AdaptiveReadinessSummary {
  scored: number
  initialLabelAccuracy: number | null
  fallbackActionAccuracy: number | null
  finalLabelAccuracy: number | null
  byExpectedInitialLabel: Record<string, ReadinessBucket>
  confidentEnoughFastPathRate: number | null
  judgeCallsPerQuestion: { avg: number; max: number }
  toolCallsPerQuestion: { avg: number; max: number }
  searchNotesCallsPerQuestion: { avg: number; max: number }
  repeatedSearchRate: number
}

interface AdaptiveOutcomeSummary {
  joined: number
  scored: number
  deterministicPassDelta: number
  assertionCoverageDelta: number
  citationSupportDelta: number
  abstentionCorrectDelta: number | null
  latencyDeltaMs: { p50: number | null; p95: number | null }
}

interface AgenticSummary {
  byMode: ModeSummaryMap
  gates: Record<string, Pick<ModeSummary, 'router' | 'answerQuality' | 'groundTruth'>>
  bySplit: Record<string, ModeSummaryMap>
  byObjective: Record<string, ModeSummaryMap>
  byCategory: Record<string, ModeSummaryMap>
  adaptiveReadiness: AdaptiveReadinessSummary
  adaptiveOutcome: AdaptiveOutcomeSummary
  agentic?: ModeSummary
  'forced-rag'?: ModeSummary
}

interface AgenticReport {
  generatedAt?: string
  perQuestion?: AgenticPerQuestion[]
  summary?: AgenticSummary
}

interface AgenticFilterOptions {
  split?: EvalSplit | 'all'
  evalSplit?: EvalSplit | 'all'
  objectives?: EvalObjective[]
  evalObjectives?: EvalObjective[]
  ids?: string[]
  limit?: number | null
}

interface AgenticPerQuestion extends UnknownRecord {
  id?: unknown
  question?: QuestionLike
  category?: unknown
  evalSplit?: unknown
  evalObjectives?: unknown
  tags?: unknown
  modes?: Record<string, ModeEvaluation>
  adaptiveReadiness?: AdaptiveReadinessEvaluation
}

interface MetricBucket {
  count: number
  toolCalled: number
  hit: number
  hitScored: number
  latencies: number[]
}

interface ReadinessBucket {
  scored: number
  initialLabelCorrect: number
  fallbackActionCorrect: number
  finalLabelCorrect: number
  initialLabelAccuracy?: number | null
  metricStatus?: 'stable' | 'smoke-test'
}

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function asModeResult(value: unknown): AgenticModeResult {
  return isRecord(value) ? value as AgenticModeResult : {}
}

function asReadiness(value: unknown): ReadinessState {
  return isRecord(value) ? value as ReadinessState : {}
}

function asUsage(value: unknown): UsageRecord | null {
  return isRecord(value) ? value as UsageRecord : null
}

// 只匹配模型自己的弃权措辞。守卫替换文案（"引用无法验证"“暂不输出结论”等）
// 一律不进这张表：弃权判定看的是守卫替换前的模型原文（guardOutcome.originalAnswer），
// 守卫动作单独记在 guard 字段里，两者不再混在同一个指标里。
const ABSTENTION_PATTERNS = [
  /没有找到/i,
  /没有[^。！？\n]{0,40}找到/i,
  /未找到/i,
  /未[^。！？\n]{0,40}找到/i,
  /没有记录/i,
  /没有[^。！？\n]{0,40}(?:记录|写过|提到|内容|配置示例)/i,
  /不存在[^。！？\n]{0,40}(?:记录|内容|笔记|关键词|字面词)/i,
  /无法从笔记/i,
  /没有足够证据/i,
  /not\s+find/i,
  /no evidence/i,
]

const ALLOWED_EVAL_SPLITS = ['all', 'dev', 'holdout'] as const
const ALLOWED_EVAL_OBJECTIVES = [
  'retrieval-recall',
  'noise-ranking',
  'query-rewrite',
  'query-expansion',
  'context-expansion',
  'router',
  'abstention',
  'answer-quality',
  'citation-support',
  'adaptive-readiness',
  'adaptive-outcome',
 ] as const

function normalizeText(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
}

function normalizeAssertionText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[[^\]]*\]\([^)]*\)/g, (match) => match.replace(/\]\([^)]*\)$/, ''))
    .replace(/[`*_~#>“”‘’'"：:；;，,。！？!?、（）()[\]{}<>/\\|—–\-→←≥≤=+]/g, '')
    .replace(/\s+/g, '')
    .trim()
}

function stripPresentationPrefix(value: unknown): string {
  return String(value ?? '')
    // Treat an ordered-list marker as formatting, not part of the fact being
    // asserted. Require whitespace after an Arabic marker so values such as
    // "0.6" remain meaningful answer content.
    .replace(/^\s*\d+[.)、:：]\s+/, '')
    .replace(/^\s*(?:决策|阶段|步骤|部分|要点)\s*[一二三四五六七八九十]+[.)、:：]?\s*/, '')
}

function unique<T>(values: Iterable<T>): T[] {
  return [...new Set(values)]
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item) => item !== null && item !== undefined)
    .map((item) => String(item))
    .filter(Boolean)
}

function normalizeAgenticQuestionFixture(
  raw: unknown,
  { overrides = null, splitManifest = null }: AgenticFixtureOptions = {},
): EvaluationQuestion[] {
  if (Array.isArray(raw)) return raw as EvaluationQuestion[]
  if (!isRecord(raw) || !Array.isArray(raw.records)) {
    throw new Error('Agentic questions fixture must be an array or a real-pipeline report with records[]')
  }
  const records = raw.records.filter(isRecord) as AgenticFixtureRecord[]
  const manifest = isRecord(splitManifest) ? splitManifest as SplitManifest : {}
  const manifestHoldoutSelection = isRecord(manifest.holdoutSelection) ? manifest.holdoutSelection : {}
  const questionOverrides = overrides?.questions ?? {}

  const holdoutIds = new Set(toStringArray(manifest.holdoutIds))
  const developmentEvidenceIds = new Set(toStringArray(manifest.developmentEvidenceIds))
  const overlap = [...holdoutIds].filter((id) => developmentEvidenceIds.has(id))
  if (overlap.length > 0) {
    throw new Error(`Agentic split manifest has ids in both dev and holdout: ${overlap.join(', ')}`)
  }
  const knownIds = new Set(records.map((_record, index) => `obbase-${String(index + 1).padStart(3, '0')}`))
  const unknownIds = [...holdoutIds, ...developmentEvidenceIds].filter((id) => !knownIds.has(id))
  if (unknownIds.length > 0) {
    throw new Error(`Agentic split manifest references unknown ids: ${unique(unknownIds).join(', ')}`)
  }
  if (manifest.developmentSelectionPolicy === 'cov<1') {
    const expectedDevIds = records
      .map((record, index) => ({ id: `obbase-${String(index + 1).padStart(3, '0')}`, cov: Number(record?.cov) }))
      .filter((item) => item.cov < 1)
      .map((item) => item.id)
    if (JSON.stringify([...developmentEvidenceIds]) !== JSON.stringify(expectedDevIds)) {
      throw new Error('Agentic split manifest development ids do not match frozen cov<1 policy')
    }
  }
  if (manifestHoldoutSelection.algorithm === 'sha256-id-query-sourceRel-v1') {
    const size = Number(manifestHoldoutSelection.size)
    if (!Number.isInteger(size) || size <= 0) {
      throw new Error('Agentic split manifest holdout selection size must be a positive integer')
    }
    const expectedHoldoutIds = records
      .map((record, index) => {
        const id = `obbase-${String(index + 1).padStart(3, '0')}`
        const material = `${id}\n${String(record?.query || '')}\n${String(record?.sourceRel || '')}`
        return { id, hash: crypto.createHash('sha256').update(material).digest('hex') }
      })
      .filter((item) => !developmentEvidenceIds.has(item.id))
      .sort((left, right) => left.hash.localeCompare(right.hash))
      .slice(0, size)
      .map((item) => item.id)
    if (JSON.stringify([...holdoutIds]) !== JSON.stringify(expectedHoldoutIds)) {
      throw new Error('Agentic split manifest holdout ids do not match frozen hash selection policy')
    }
  }

  return records.map((record, index): EvaluationQuestion => {
    const id = `obbase-${String(index + 1).padStart(3, '0')}`
    const sourceRel = String(record?.sourceRel || '').trim()
    const originalQuestion = String(record?.query || '').trim()
    const override = questionOverrides[originalQuestion] || null
    const question = String(override?.question || originalQuestion).trim()
    const answerPoints = toStringArray(record?.answerPoints)
    if (!question || !sourceRel) {
      throw new Error(`Real-pipeline agentic fixture record ${index} must have query and sourceRel`)
    }
    return {
      id,
      question,
      expectedNoteIds: [],
      expectedChunkIds: [],
      expectedSourceRels: unique([sourceRel, ...toStringArray(override?.equivalentSourceRels)]),
      mustCite: true,
      expectedAnswerPoints: answerPoints,
      answerJudge: {
        referenceAnswer: String(override?.referenceAnswer || answerPoints.join('\n')),
        requiredAssertions: toStringArray(override?.requiredAssertions).length
          ? toStringArray(override.requiredAssertions)
          : answerPoints,
        ...(Array.isArray(override?.requiredAssertionGroups)
          ? { requiredAssertionGroups: override.requiredAssertionGroups as RequiredAssertionGroup[] }
          : {}),
        forbiddenAssertions: [],
        citationSupport: 'required',
      },
      tags: ['obbase-real', ...(holdoutIds.has(id) ? ['regression-holdout'] : [])],
      // A failed baseline record is not automatically unseen. Without an
      // explicit frozen manifest every converted real-pipeline record is dev.
      evalSplit: holdoutIds.has(id) ? 'holdout' : 'dev',
    }
  })
}

function extractCitationIds(answer: unknown): string[] {
  const ids: string[] = []
  const re = /\[(\d+)\]/g
  const prose = String(answer ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
  let match = re.exec(prose)
  while (match) {
    ids.push(match[1])
    match = re.exec(prose)
  }
  return ids
}

function collectCitationIds({
  answer,
  citationIds,
  invalidCitationIds,
}: {
  answer?: unknown
  citationIds?: unknown
  invalidCitationIds?: unknown
} = {}): string[] {
  return unique([
    ...toStringArray(citationIds),
    ...toStringArray(invalidCitationIds),
    ...extractCitationIds(answer),
  ])
}

function getCitationValidation(modeResult: AgenticModeResult = {}): { citationIds: string[]; invalidCitationIds: string[] } {
  const validation = isRecord(modeResult.citationValidation) ? modeResult.citationValidation as CitationValidation : {}
  const invalidCitationIds = toStringArray(validation.invalidCitationIds)
  const citationIds = collectCitationIds({
    answer: modeResult.answer,
    citationIds: [
      ...toStringArray(validation.citationIds),
      ...toStringArray(validation.validCitationIds),
    ],
    invalidCitationIds,
  })
  return { citationIds, invalidCitationIds }
}

function detectAbstention(answer: unknown): boolean {
  const text = String(answer ?? '')
  return ABSTENTION_PATTERNS.some((pattern) => pattern.test(text))
}

function evaluateRouterDecision({
  question,
  toolCalled = false,
  evidenceHit = null,
  answer = '',
  citationIds = [],
  invalidCitationIds = [],
}: {
  question?: QuestionLike | null
  toolCalled?: boolean
  evidenceHit?: boolean | null
  answer?: unknown
  citationIds?: unknown
  invalidCitationIds?: unknown
} = {}): RouterEvaluation {
  const router = question?.routerExpectation
  if (!router) return { scored: false }

  const actualToolCalled = Boolean(toolCalled)
  const actualEvidenceHit = evidenceHit
  const allCitationIds = collectCitationIds({ answer, citationIds, invalidCitationIds })
  const invalidIds = toStringArray(invalidCitationIds)
  const abstentionDetected = detectAbstention(answer)

  const result: RouterEvaluation = {
    scored: true,
    expectedDecision: router.decision,
    expectedShouldSearch: router.shouldSearch,
    expectedShouldAnswerFromNotes: router.shouldAnswerFromNotes,
    actualToolCalled,
    actualEvidenceHit,
    abstentionDetected,
    citationIds: allCitationIds,
    invalidCitationIds: invalidIds,
    searchDecisionCorrect: actualToolCalled === router.shouldSearch,
    noteAnswerDecisionCorrect: null,
    abstentionCorrect: null,
  }

  if (router.decision === 'search') {
    result.noteAnswerDecisionCorrect = actualToolCalled && actualEvidenceHit === true
  } else if (router.decision === 'answer-without-search') {
    result.noteAnswerDecisionCorrect = !actualToolCalled && allCitationIds.length === 0
  } else if (router.decision === 'abstain-after-search') {
    result.abstentionCorrect = actualToolCalled
      && abstentionDetected
      && allCitationIds.length === 0
      && invalidIds.length === 0
  }

  return result
}

function assertionIncluded(answer: unknown, assertion: unknown): boolean {
  const haystack = normalizeAssertionText(answer)
  const needle = normalizeAssertionText(assertion)
  if (Boolean(needle) && haystack.includes(needle)) return true
  const assertionWithoutPresentation = normalizeAssertionText(stripPresentationPrefix(assertion))
  if (Boolean(assertionWithoutPresentation) && haystack.includes(assertionWithoutPresentation)) return true
  const clauses = String(assertion ?? '')
    .split(/(?:→|←|—|–|=>|：|:)/)
    .map(normalizeAssertionText)
    .filter((clause) => clause.length >= 2)
  return clauses.length >= 2 && clauses.every((clause) => haystack.includes(clause))
}

function normalizeRequiredAssertionGroups(judge: Partial<AnswerJudge> | null | undefined): AssertionGroup[] {
  if (Array.isArray(judge?.requiredAssertionGroups) && judge.requiredAssertionGroups.length > 0) {
    return judge.requiredAssertionGroups.map((group, index) => ({
      label: String(group?.label || `assertion group ${index + 1}`),
      allOf: toStringArray(group?.allOf),
      anyOf: toStringArray(group?.anyOf),
    }))
  }
  return (Array.isArray(judge?.requiredAssertions) ? judge.requiredAssertions : []).map((assertion) => ({
    label: String(assertion),
    allOf: [String(assertion)],
    anyOf: [],
  }))
}

function assertionGroupIncluded(answer: unknown, group: AssertionGroup): boolean {
  const allMatch = group.allOf.every((assertion) => assertionIncluded(answer, assertion))
  const anyMatch = group.anyOf.length === 0
    || group.anyOf.some((assertion) => assertionIncluded(answer, assertion))
  return allMatch && anyMatch && (group.allOf.length > 0 || group.anyOf.length > 0)
}

function evaluateAnswerQuality({
  question,
  answer = '',
  citationIds = [],
  invalidCitationIds = [],
  evidenceHit = null,
}: {
  question?: QuestionLike | null
  answer?: unknown
  citationIds?: unknown
  invalidCitationIds?: unknown
  evidenceHit?: boolean | null
} = {}): AnswerQualityEvaluation {
  const judge = question?.answerJudge
  if (!judge) return { scored: false }

  const requiredGroups = normalizeRequiredAssertionGroups(judge)
  const forbidden = Array.isArray(judge.forbiddenAssertions) ? judge.forbiddenAssertions.map(String) : []
  const found = requiredGroups.filter((group) => assertionGroupIncluded(answer, group)).map((group) => group.label)
  const missing = requiredGroups.filter((group) => !assertionGroupIncluded(answer, group)).map((group) => group.label)
  const violated = forbidden.filter((assertion) => assertionIncluded(answer, assertion))
  const allCitationIds = collectCitationIds({ answer, citationIds, invalidCitationIds })
  const invalidIds = toStringArray(invalidCitationIds)
  const hasCitation = allCitationIds.length > 0
  const expected = judge.citationSupport

  let citationValid = true
  if (expected === 'required') {
    citationValid = hasCitation && invalidIds.length === 0 && evidenceHit === true
  } else if (expected === 'optional') {
    citationValid = invalidIds.length === 0
  } else if (expected === 'forbidden') {
    citationValid = !hasCitation
  }

  const coverage = requiredGroups.length === 0 ? 1 : found.length / requiredGroups.length
  const deterministicPass = coverage === 1 && violated.length === 0 && citationValid

  return {
    scored: true,
    requiredAssertions: {
      found,
      missing,
      total: requiredGroups.length,
      coverage,
    },
    forbiddenAssertions: {
      violated,
      total: forbidden.length,
    },
    citationSupport: {
      expected,
      valid: citationValid,
      citationIds: allCitationIds,
      invalidCitationIds: invalidIds,
      evidenceHit,
      hasCitation,
    },
    deterministicPass,
  }
}

function evidenceField(evidence: unknown, field: string): unknown {
  const record = isRecord(evidence) ? evidence as EvidenceItem : {}
  const metadata = isRecord(record.metadata) ? record.metadata : {}
  return record[field]
    ?? metadata[field]
    ?? metadata[field.replace(/[A-Z]/g, (c: string) => `_${c.toLowerCase()}`)]
    ?? null
}

function expectedEvidenceSets(question: QuestionLike | null | undefined): {
  expectedNoteIds: Set<string>
  expectedChunkIds: Set<string>
  expectedSourceRels: Set<string>
} {
  return {
    expectedNoteIds: new Set(toStringArray(question?.expectedNoteIds)),
    expectedChunkIds: new Set(toStringArray(question?.expectedChunkIds)),
    expectedSourceRels: new Set(toStringArray(question?.expectedSourceRels)),
  }
}

function isPositiveQuestion(question: QuestionLike | null | undefined): boolean {
  const { expectedNoteIds, expectedChunkIds, expectedSourceRels } = expectedEvidenceSets(question)
  return expectedNoteIds.size > 0 || expectedChunkIds.size > 0 || expectedSourceRels.size > 0
}

function evaluateQuestionResult({
  question,
  modeResult = {},
  llmJudge,
}: {
  question?: QuestionLike | null
  modeResult?: AgenticModeResult | unknown
  llmJudge?: unknown
} = {}): ModeEvaluation {
  const normalizedModeResult = asModeResult(modeResult)
  const { expectedNoteIds, expectedChunkIds, expectedSourceRels } = expectedEvidenceSets(question)
  const isPositive = expectedNoteIds.size > 0 || expectedChunkIds.size > 0 || expectedSourceRels.size > 0
  const evidence = Array.isArray(normalizedModeResult.evidence) ? normalizedModeResult.evidence : []
  const rawToolCalls = Array.isArray(normalizedModeResult.toolCalls) ? normalizedModeResult.toolCalls.filter(isRecord) as ToolCall[] : []
  const retrievalToolNames = new Set([
    // V2 tool surface.
    'searchNotes',
    'keywordSearchNotes',
    // V3 post-training-native knowledge surface.
    'searchKnowledge',
    'getContext',
    'searchExact',
    'listDocuments',
    'queryNodes',
  ])
  const toolCalls = rawToolCalls.filter((call) => {
    const name = call.toolName ?? call.name
    return name === undefined || name === null || retrievalToolNames.has(String(name))
  })
  // 弃权/断言/引用一律评守卫替换前的模型原文，否则守卫的保守文案会被记成
  // 模型自己的弃权，弃权准确率变成模型和守卫的混合分。守卫动作单独返回。
  const guardOutcome = isRecord(normalizedModeResult.guardOutcome)
    ? normalizedModeResult.guardOutcome as UnknownRecord
    : null
  const finalAnswer = String(normalizedModeResult.answer ?? '')
  const answer = typeof guardOutcome?.originalAnswer === 'string' && guardOutcome.originalAnswer
    ? guardOutcome.originalAnswer
    : finalAnswer
  const { citationIds, invalidCitationIds } = getCitationValidation({ ...normalizedModeResult, answer })

  let evidenceHit = null
  if (isPositive) {
    evidenceHit = evidence.some((item) => {
      const noteId = String(evidenceField(item, 'noteId') ?? '')
      const chunkId = String(evidenceField(item, 'chunkId') ?? '')
      const source = String(
        evidenceField(item, 'source')
          ?? evidenceField(item, 'noteTitle')
          ?? '',
      ).replace(/^\[ObBase Eval\]\s*/, '')
      return (noteId && expectedNoteIds.has(noteId))
        || (chunkId && expectedChunkIds.has(chunkId))
        || (source && expectedSourceRels.has(source))
    })
  }

  const toolCalled = toolCalls.length > 0
  const routerEval = evaluateRouterDecision({
    question,
    toolCalled,
    evidenceHit,
    answer,
    citationIds,
    invalidCitationIds,
  })
  const answerQuality = evaluateAnswerQuality({
    question,
    answer,
    citationIds,
    invalidCitationIds,
    evidenceHit,
  })
  if (llmJudge !== undefined) answerQuality.llmJudge = llmJudge
  const groundTruth = evaluateClaimGrounding({
    groundTruth: question?.groundTruth,
    answer,
    evidence,
    citationIds,
    invalidCitationIds,
    toolCalls: rawToolCalls,
  })

  return {
    isPositive,
    evidenceHit,
    toolCalled,
    toolCallCount: toolCalls.length,
    latencyMs: normalizedModeResult.latencyMs ?? null,
    usage: asUsage(normalizedModeResult.usage),
    evidenceCount: evidence.length,
    answerPreview: finalAnswer.slice(0, 200),
    guard: guardOutcome
      ? {
          action: guardOutcome.action ?? null,
          reason: guardOutcome.reason ?? null,
          reasons: Array.isArray(guardOutcome.reasons) ? guardOutcome.reasons : undefined,
        }
      : null,
    citationIds,
    invalidCitationIds,
    routerEval,
    answerQuality,
    ...(groundTruth.scored ? { groundTruth } : {}),
    toolCalls: rawToolCalls,
    readiness: normalizedModeResult.readiness ?? null,
    adaptiveTrace: normalizedModeResult.adaptiveTrace ?? null,
    adaptiveReadiness: evaluateAdaptiveReadiness({ question, modeResult: normalizedModeResult }),
  }
}

function evaluateAdaptiveReadiness({
  question,
  modeResult = {},
}: {
  question?: QuestionLike | null
  modeResult?: AgenticModeResult | unknown
} = {}): AdaptiveReadinessEvaluation {
  const expectation = question?.adaptiveExpectation
  if (!expectation) return { scored: false }

  const readiness = asReadiness(asModeResult(modeResult).readiness)
  const expectedInitialLabel = expectation.initialLabel ?? null
  const expectedFallbackAction = expectation.fallbackAction ?? null
  const expectedFinalLabel = expectation.finalLabel ?? null
  const actualInitialLabel = readiness.initialLabel == null ? null : String(readiness.initialLabel)
  const actualFallbackAction = readiness.fallbackAction == null ? null : String(readiness.fallbackAction)
  const actualFinalLabel = readiness.finalLabel == null ? null : String(readiness.finalLabel)

  const hasFallback = actualFallbackAction !== null
    && actualFallbackAction !== 'none'
    && actualFallbackAction !== 'abstain'

  return {
    scored: true,
    expectedInitialLabel,
    actualInitialLabel,
    initialLabelCorrect: actualInitialLabel === expectedInitialLabel,
    expectedFallbackAction,
    actualFallbackAction,
    fallbackActionCorrect: actualFallbackAction === expectedFallbackAction,
    expectedFinalLabel,
    actualFinalLabel,
    finalLabelCorrect: actualFinalLabel === expectedFinalLabel,
    judgeCalls: Number.isFinite(Number(readiness.judgeCalls)) ? Number(readiness.judgeCalls) : 0,
    fastPathReason: readiness.fastPathReason ?? null,
    fallbackSucceeded: hasFallback ? actualFinalLabel === 'enough' : null,
  }
}

function aggregateAdaptiveReadiness(
  perQuestion: AgenticPerQuestion[] = [],
  { minBranchExamples = 8 }: { minBranchExamples?: number } = {},
): AdaptiveReadinessSummary {
  const readinessList: AdaptiveReadinessEvaluation[] = []
  const toolCallLengths: number[] = []
  const searchNotesCounts: number[] = []

  for (const entry of perQuestion) {
    const agentic = entry?.modes?.agentic
    const ready = (agentic && agentic.adaptiveReadiness) || entry?.adaptiveReadiness
    if (ready && ready.scored) readinessList.push(ready)

    const toolCalls = agentic?.toolCalls
    if (Array.isArray(toolCalls)) {
      toolCallLengths.push(toolCalls.length)
      searchNotesCounts.push(
        toolCalls.filter((call) => (call?.toolName ?? call?.name) === 'searchNotes').length,
      )
    }
  }

  const scored = readinessList.length
  const countCorrect = (key: 'initialLabelCorrect' | 'fallbackActionCorrect' | 'finalLabelCorrect') => readinessList.filter((r) => r[key]).length
  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0)
  const max = (arr: number[]) => (arr.length ? Math.max(...arr) : 0)

  const byExpectedInitialLabel: Record<string, ReadinessBucket> = {}
  for (const r of readinessList) {
    const label = r.expectedInitialLabel
    if (!label) continue
    const bucket = byExpectedInitialLabel[label]
      || (byExpectedInitialLabel[label] = { scored: 0, initialLabelCorrect: 0, fallbackActionCorrect: 0, finalLabelCorrect: 0 })
    bucket.scored += 1
    if (r.initialLabelCorrect) bucket.initialLabelCorrect += 1
    if (r.fallbackActionCorrect) bucket.fallbackActionCorrect += 1
    if (r.finalLabelCorrect) bucket.finalLabelCorrect += 1
  }
  for (const bucket of Object.values(byExpectedInitialLabel)) {
    bucket.initialLabelAccuracy = bucket.scored ? bucket.initialLabelCorrect / bucket.scored : null
    bucket.metricStatus = bucket.scored >= minBranchExamples ? 'stable' : 'smoke-test'
  }

  const expectedEnough = readinessList.filter((r) => r.expectedInitialLabel === 'enough')
  const fastPathHits = expectedEnough.filter((r) => (r.judgeCalls ?? 0) === 0).length
  const judgeCallsValues = readinessList.map((r) => (Number.isFinite(r.judgeCalls) ? Number(r.judgeCalls) : 0))

  return {
    scored,
    initialLabelAccuracy: scored ? countCorrect('initialLabelCorrect') / scored : null,
    fallbackActionAccuracy: scored ? countCorrect('fallbackActionCorrect') / scored : null,
    finalLabelAccuracy: scored ? countCorrect('finalLabelCorrect') / scored : null,
    byExpectedInitialLabel,
    confidentEnoughFastPathRate: expectedEnough.length ? fastPathHits / expectedEnough.length : null,
    judgeCallsPerQuestion: { avg: avg(judgeCallsValues), max: max(judgeCallsValues) },
    toolCallsPerQuestion: { avg: avg(toolCallLengths), max: max(toolCallLengths) },
    searchNotesCallsPerQuestion: { avg: avg(searchNotesCounts), max: max(searchNotesCounts) },
    repeatedSearchRate: searchNotesCounts.length
      ? searchNotesCounts.filter((n) => n > 1).length / searchNotesCounts.length
      : 0,
  }
}

function evaluateAdaptiveOutcomeDelta({
  adaptiveEval,
  baselineEval,
}: {
  adaptiveEval?: ModeEvaluation | null
  baselineEval?: ModeEvaluation | null
} = {}): AdaptiveOutcomeDelta {
  const aQ = adaptiveEval?.answerQuality
  const bQ = baselineEval?.answerQuality
  const scored = Boolean(aQ?.scored && bQ?.scored)
  const passInt = (q?: AnswerQualityEvaluation) => (q?.deterministicPass ? 1 : 0)
  const coverageOf = (q?: AnswerQualityEvaluation) => Number(q?.requiredAssertions?.coverage ?? 0)
  const citeInt = (q?: AnswerQualityEvaluation) => (q?.citationSupport?.valid ? 1 : 0)

  const aR = adaptiveEval?.routerEval
  const bR = baselineEval?.routerEval
  let abstentionCorrectDelta = null
  if (aR?.scored && bR?.scored && aR.abstentionCorrect != null && bR.abstentionCorrect != null) {
    abstentionCorrectDelta = (aR.abstentionCorrect ? 1 : 0) - (bR.abstentionCorrect ? 1 : 0)
  }

  const latencyDeltaMs = Number.isFinite(adaptiveEval?.latencyMs) && Number.isFinite(baselineEval?.latencyMs)
    ? Number(adaptiveEval?.latencyMs) - Number(baselineEval?.latencyMs)
    : null

  return {
    scored,
    deterministicPassDelta: scored ? passInt(aQ) - passInt(bQ) : null,
    assertionCoverageDelta: scored ? coverageOf(aQ) - coverageOf(bQ) : null,
    citationSupportDelta: scored ? citeInt(aQ) - citeInt(bQ) : null,
    abstentionCorrectDelta,
    latencyDeltaMs,
  }
}

function aggregateAdaptiveOutcomeDelta(perQuestion: AgenticPerQuestion[] = []): AdaptiveOutcomeSummary {
  const deltas: AdaptiveOutcomeDelta[] = []
  for (const entry of perQuestion) {
    const adaptiveEval = entry?.modes?.agentic
    const baselineEval = entry?.modes?.['agentic-baseline']
    if (!adaptiveEval || !baselineEval) continue
    deltas.push(evaluateAdaptiveOutcomeDelta({ adaptiveEval, baselineEval }))
  }
  const scoredDeltas = deltas.filter((d) => d.scored)
  const sum = (key: 'deterministicPassDelta' | 'assertionCoverageDelta' | 'citationSupportDelta') => scoredDeltas.reduce((acc, d) => acc + (Number.isFinite(d[key]) ? Number(d[key]) : 0), 0)
  const abstentionDeltas: number[] = deltas.map((d) => d.abstentionCorrectDelta).filter((v): v is number => v != null)
  const latencyValues: number[] = deltas.map((d) => d.latencyDeltaMs).filter((v): v is number => Number.isFinite(v))

  return {
    joined: deltas.length,
    scored: scoredDeltas.length,
    deterministicPassDelta: sum('deterministicPassDelta'),
    assertionCoverageDelta: sum('assertionCoverageDelta'),
    citationSupportDelta: sum('citationSupportDelta'),
    abstentionCorrectDelta: abstentionDeltas.length ? abstentionDeltas.reduce((a, b) => a + b, 0) : null,
    latencyDeltaMs: {
      p50: latencyValues.length ? percentile(latencyValues, 0.5) : null,
      p95: latencyValues.length ? percentile(latencyValues, 0.95) : null,
    },
  }
}

function buildAdaptiveOutcomeComparison({
  adaptiveReport,
  baselineReport,
}: {
  adaptiveReport?: AgenticReport | null
  baselineReport?: AgenticReport | null
} = {}) {
  const baselineById = new Map<string, AgenticPerQuestion>()
  for (const entry of baselineReport?.perQuestion ?? []) {
    if (entry && entry.id != null) baselineById.set(String(entry.id), entry)
  }

  const joinedEntries: AgenticPerQuestion[] = []
  const missingBaselineIds: unknown[] = []
  for (const entry of adaptiveReport?.perQuestion ?? []) {
    const adaptiveMode = entry?.modes?.agentic
    if (!adaptiveMode) continue
    const baselineMode = baselineById.get(String(entry.id))?.modes?.['agentic-baseline']
    if (!baselineMode) {
      missingBaselineIds.push(entry.id)
      continue
    }
    joinedEntries.push({ id: entry.id, modes: { agentic: adaptiveMode, 'agentic-baseline': baselineMode } })
  }

  return {
    joinedCount: joinedEntries.length,
    missingBaselineIds,
    summary: aggregateAdaptiveOutcomeDelta(joinedEntries),
  }
}

function evaluateQuestionErrorResult({
  question,
  error,
}: {
  question?: QuestionLike | null
  error?: unknown
} = {}): ModeEvaluation {
  const isPositive = isPositiveQuestion(question)
  const evidenceHit = isPositive ? false : null
  const routerEval = evaluateRouterDecision({
    question,
    toolCalled: false,
    evidenceHit,
    answer: '',
    citationIds: [],
    invalidCitationIds: [],
  })
  if (routerEval.scored) {
    routerEval.searchDecisionCorrect = false
    if (routerEval.noteAnswerDecisionCorrect !== null && routerEval.noteAnswerDecisionCorrect !== undefined) {
      routerEval.noteAnswerDecisionCorrect = false
    }
    if (routerEval.abstentionCorrect !== null && routerEval.abstentionCorrect !== undefined) {
      routerEval.abstentionCorrect = false
    }
  }

  const answerQuality = evaluateAnswerQuality({
    question,
    answer: '',
    citationIds: [],
    invalidCitationIds: [],
    evidenceHit,
  })
  if (answerQuality.scored) {
    answerQuality.deterministicPass = false
    if (answerQuality.citationSupport) answerQuality.citationSupport.valid = false
  }
  const groundTruth = evaluateClaimGrounding({
    groundTruth: question?.groundTruth,
    answer: '',
    evidence: [],
    citationIds: [],
    invalidCitationIds: [],
    toolCalls: [],
  })

  return {
    error: isRecord(error) && typeof error.message === 'string' ? error.message : String(error),
    isPositive,
    evidenceHit,
    toolCalled: false,
    toolCallCount: 0,
    evidenceCount: 0,
    answerPreview: '',
    citationIds: [],
    invalidCitationIds: [],
    routerEval,
    answerQuality,
    ...(groundTruth.scored ? { groundTruth } : {}),
  }
}

function makeForcedRagToolCalls({
  queries = [],
  evidence = [],
  startedAt = null,
  endedAt = null,
}: {
  queries?: unknown
  evidence?: unknown
  startedAt?: number | null
  endedAt?: number | null
} = {}): ToolCall[] {
  const rawQueries = Array.isArray(queries) ? queries : [queries]
  const normalizedQueries = rawQueries
    .filter((query) => query !== null && query !== undefined)
    .map((query) => String(query))
    .filter(Boolean)
  const query = normalizedQueries[0] || ''
  return [{
    toolName: 'searchNotes',
    args: { query, queries: normalizedQueries },
    evidenceCount: Array.isArray(evidence) ? evidence.length : 0,
    startedAt,
    endedAt,
  }]
}

function percentile(values: number[], p: number): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.max(0, Math.ceil(sorted.length * p) - 1)
  return sorted[Math.min(idx, sorted.length - 1)]
}

function rate(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator
}

function makeBucket(): MetricBucket {
  return {
    count: 0,
    toolCalled: 0,
    hit: 0,
    hitScored: 0,
    latencies: [],
  }
}

function addModeMetrics(bucket: MetricBucket, modeEval: ModeEvaluation | null | undefined): void {
  if (!modeEval || typeof modeEval.isPositive !== 'boolean') return
  bucket.count += 1
  if (modeEval.toolCalled) bucket.toolCalled += 1
  if (modeEval.evidenceHit !== null && modeEval.evidenceHit !== undefined) {
    bucket.hitScored += 1
    if (modeEval.evidenceHit === true) bucket.hit += 1
  }
  if (Number.isFinite(modeEval.latencyMs)) bucket.latencies.push(Number(modeEval.latencyMs))
}

function summarizeBucket(bucket: MetricBucket): RateSummary {
  return {
    count: bucket.count,
    toolCallRate: rate(bucket.toolCalled, bucket.count),
    hitRate: rate(bucket.hit, bucket.hitScored),
    latencyP50: percentile(bucket.latencies, 0.5),
    latencyP95: percentile(bucket.latencies, 0.95),
  }
}

function bools(value: boolean | null | undefined): boolean[] {
  return [value].filter((item): item is boolean => item !== null && item !== undefined)
}

function routerGatePassed(routerEval: RouterEvaluation | null | undefined): boolean | null {
  if (!routerEval?.scored) return null
  const checks = [
    ...bools(routerEval.searchDecisionCorrect),
    ...bools(routerEval.noteAnswerDecisionCorrect),
    ...bools(routerEval.abstentionCorrect),
  ]
  return checks.length > 0 ? checks.every(Boolean) : false
}

function summarizeRouterGates(modeEvals: ModeEvaluation[]): RouterSummary {
  const scored = modeEvals.map((modeEval) => modeEval.routerEval).filter((routerEval): routerEval is RouterEvaluation => Boolean(routerEval?.scored))
  const searchScored = scored.filter((routerEval) => routerEval.searchDecisionCorrect !== null && routerEval.searchDecisionCorrect !== undefined)
  const noteScored = scored.filter((routerEval) => routerEval.noteAnswerDecisionCorrect !== null && routerEval.noteAnswerDecisionCorrect !== undefined)
  const abstentionScored = scored.filter((routerEval) => routerEval.abstentionCorrect !== null && routerEval.abstentionCorrect !== undefined)

  return {
    scored: scored.length,
    searchDecisionAccuracy: rate(searchScored.filter((routerEval) => routerEval.searchDecisionCorrect).length, searchScored.length),
    noteAnswerDecisionAccuracy: rate(noteScored.filter((routerEval) => routerEval.noteAnswerDecisionCorrect).length, noteScored.length),
    abstentionAccuracy: rate(abstentionScored.filter((routerEval) => routerEval.abstentionCorrect).length, abstentionScored.length),
  }
}

function summarizeAnswerQuality(modeEvals: ModeEvaluation[]): AnswerQualitySummary {
  const scored = modeEvals.map((modeEval) => modeEval.answerQuality).filter((answerQuality): answerQuality is AnswerQualityEvaluation => Boolean(answerQuality?.scored))
  const deterministicPasses = scored.filter((answerQuality) => answerQuality.deterministicPass).length
  const coverages = scored
    .map((answerQuality) => answerQuality.requiredAssertions?.coverage)
    .filter((coverage): coverage is number => Number.isFinite(coverage))
  const citationScored = scored.filter((answerQuality) => answerQuality.citationSupport)
  const forbiddenScored = scored.filter((answerQuality) => answerQuality.forbiddenAssertions)
  const forbiddenViolations = forbiddenScored.filter((answerQuality) => {
    return (answerQuality.forbiddenAssertions?.violated || []).length > 0
  }).length

  return {
    scored: scored.length,
    deterministicPassRate: rate(deterministicPasses, scored.length),
    assertionCoverage: coverages.length === 0
      ? null
      : coverages.reduce((sum, coverage) => sum + coverage, 0) / coverages.length,
    citationSupportPassRate: rate(
      citationScored.filter((answerQuality) => answerQuality.citationSupport?.valid).length,
      citationScored.length,
    ),
    forbiddenViolationRate: rate(forbiddenViolations, forbiddenScored.length),
    llmJudge: summarizeLlmJudge(scored),
  }
}

function entryTags(entry: AgenticPerQuestion): string[] {
  return toStringArray(entry.tags)
}

function isCoarseLexicalAnswerCheck(entry: AgenticPerQuestion): boolean {
  return entryTags(entry).includes('coarse-answer-points')
}

function summarizeAnswerQualityBreakdown(
  entries: AgenticPerQuestion[],
  mode: string,
): AnswerQualityBreakdown {
  const pairs = entries
    .map((entry) => ({ entry, modeEval: entry?.modes?.[mode] }))
    .filter((pair): pair is { entry: AgenticPerQuestion; modeEval: ModeEvaluation } => Boolean(pair.modeEval))
  const summarize = (predicate: (entry: AgenticPerQuestion) => boolean) => summarizeAnswerQuality(
    pairs.filter(({ entry }) => predicate(entry)).map(({ modeEval }) => modeEval),
  )
  return {
    curated: summarize((entry) => !isCoarseLexicalAnswerCheck(entry)),
    coarseLexical: summarize(isCoarseLexicalAnswerCheck),
  }
}

function average(values: number[]): number | null {
  return values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : null
}

function summarizeGroundTruth(modeEvals: ModeEvaluation[]): GroundTruthSummary {
  const scored = modeEvals
    .map((modeEval) => modeEval.groundTruth)
    .filter((groundTruth): groundTruth is ClaimGroundingEvaluation => Boolean(groundTruth?.scored))
  const approved = scored.filter((groundTruth) => groundTruth.reviewStatus === 'approved')
  const values = (select: (groundTruth: ClaimGroundingEvaluation) => number | null): number[] => scored
    .map(select)
    .filter((value): value is number => Number.isFinite(value))
  const onlyWhen = (
    predicate: (groundTruth: ClaimGroundingEvaluation) => boolean,
    select: (groundTruth: ClaimGroundingEvaluation) => number | null,
  ): number[] => scored
    .filter(predicate)
    .map(select)
    .filter((value): value is number => Number.isFinite(value))

  return {
    scored: scored.length,
    reviewStatus: {
      draft: scored.filter((groundTruth) => groundTruth.reviewStatus === 'draft').length,
      singleReviewed: scored.filter((groundTruth) => groundTruth.reviewStatus === 'single-reviewed').length,
      approved: approved.length,
    },
    diagnosticPassRate: rate(scored.filter((groundTruth) => groundTruth.deterministicPass).length, scored.length),
    approvedPassRate: rate(approved.filter((groundTruth) => groundTruth.deterministicPass).length, approved.length),
    claimCoverage: average(values((groundTruth) => groundTruth.claims.coverage)),
    evidenceCoverage: average(onlyWhen(
      (groundTruth) => groundTruth.evidenceGroups.required.length > 0,
      (groundTruth) => groundTruth.evidenceGroups.coverage,
    )),
    citationCompleteness: average(onlyWhen(
      (groundTruth) => groundTruth.citations.requiredClaims.length > 0,
      (groundTruth) => groundTruth.citations.citationCompleteness,
    )),
    citationEvidenceCoverage: average(onlyWhen(
      (groundTruth) => groundTruth.citations.requiredClaims.length > 0,
      (groundTruth) => groundTruth.citations.citationEvidenceCoverage,
    )),
    forbiddenViolationRate: rate(
      scored.filter((groundTruth) => groundTruth.forbiddenClaims.total > 0 && groundTruth.forbiddenClaims.violated.length > 0).length,
      scored.filter((groundTruth) => groundTruth.forbiddenClaims.total > 0).length,
    ),
    writePassRate: rate(
      scored.filter((groundTruth) => groundTruth.write.scored && groundTruth.write.passed).length,
      scored.filter((groundTruth) => groundTruth.write.scored).length,
    ),
  }
}

function summarizeUsage(modeEvals: ModeEvaluation[]): UsageSummary {
  const usage = modeEvals.map((modeEval) => asUsage(modeEval.usage)).filter((item): item is UsageRecord => item !== null)
  const summarizeField = (field: 'calls' | 'reportedCalls' | 'promptTokens' | 'completionTokens' | 'totalTokens'): NumericUsageSummary => {
    const values = usage
      .map((item) => item[field])
      .filter((value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)))
      .map(Number)
    return {
      total: values.length ? values.reduce((sum, value) => sum + value, 0) : null,
      avg: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
      p50: percentile(values, 0.5),
      p95: percentile(values, 0.95),
    }
  }
  return {
    scored: usage.length,
    complete: usage.length > 0 && usage.every((item) => item.complete === true),
    modelRequests: summarizeField('calls'),
    reportedModelRequests: summarizeField('reportedCalls'),
    promptTokens: summarizeField('promptTokens'),
    completionTokens: summarizeField('completionTokens'),
    totalTokens: summarizeField('totalTokens'),
  }
}

function judgePassValue(judge: unknown): boolean | null {
  const record = isRecord(judge) ? judge as LlmJudgeResult : {}
  if (typeof record.passes === 'boolean') return record.passes
  if (typeof record.pass === 'boolean') return record.pass
  return null
}

function averageJudgeField(judges: LlmJudgeResult[], field: 'correctness' | 'faithfulness' | 'citationSupport'): number | null {
  const values = judges
    .map((judge) => judge?.[field])
    .filter((value): value is number => Number.isFinite(value))
  return values.length === 0
    ? null
    : values.reduce((sum, value) => sum + value, 0) / values.length
}

function summarizeLlmJudge(answerQualities: AnswerQualityEvaluation[]): LlmJudgeSummary {
  const judges = answerQualities
    .map((answerQuality) => answerQuality?.llmJudge)
    .filter((judge): judge is LlmJudgeResult => isRecord(judge))
  const passScored = judges.filter((judge) => judgePassValue(judge) !== null)

  return {
    scored: judges.length,
    passRate: rate(passScored.filter((judge) => judgePassValue(judge)).length, passScored.length),
    correctness: averageJudgeField(judges, 'correctness'),
    faithfulness: averageJudgeField(judges, 'faithfulness'),
    citationSupport: averageJudgeField(judges, 'citationSupport'),
  }
}

function getEntryModes(entries: AgenticPerQuestion[]): string[] {
  const modes = new Set(['agentic', 'forced-rag'])
  for (const entry of entries) {
    for (const mode of Object.keys(entry?.modes || {})) modes.add(mode)
  }
  return [...modes]
}

function summarizeEntries(entries: AgenticPerQuestion[]): ModeSummaryMap {
  const modes = getEntryModes(entries)
  const byMode: ModeSummaryMap = {}

  for (const mode of modes) {
    const buckets = { positive: makeBucket(), negative: makeBucket() }
    const modeEvals: ModeEvaluation[] = []
    for (const entry of entries) {
      const modeEval = entry?.modes?.[mode]
      if (!modeEval) continue
      modeEvals.push(modeEval)
      if (modeEval.isPositive === true) addModeMetrics(buckets.positive, modeEval)
      if (modeEval.isPositive === false) addModeMetrics(buckets.negative, modeEval)
    }
    byMode[mode] = {
      positive: summarizeBucket(buckets.positive),
      negative: summarizeBucket(buckets.negative),
      router: summarizeRouterGates(modeEvals),
      answerQuality: summarizeAnswerQuality(modeEvals),
      answerQualityBreakdown: summarizeAnswerQualityBreakdown(entries, mode),
      groundTruth: summarizeGroundTruth(modeEvals),
      usage: summarizeUsage(modeEvals),
    }
  }

  return byMode
}

function addCut(cuts: Record<string, AgenticPerQuestion[]>, key: unknown, entry: AgenticPerQuestion): void {
  if (key === null || key === undefined || key === '') return
  const bucketKey = String(key)
  if (!cuts[bucketKey]) cuts[bucketKey] = []
  cuts[bucketKey].push(entry)
}

function buildCutSummary(cuts: Record<string, AgenticPerQuestion[]>): Record<string, ModeSummaryMap> {
  const summary: Record<string, ModeSummaryMap> = {}
  for (const [key, entries] of Object.entries(cuts)) {
    summary[key] = summarizeEntries(entries)
  }
  return summary
}

function aggregateAgenticGates(perQuestion: AgenticPerQuestion[] = []): AgenticSummary {
  const byMode = summarizeEntries(perQuestion)
  const splitCuts: Record<string, AgenticPerQuestion[]> = {}
  const objectiveCuts: Record<string, AgenticPerQuestion[]> = {}
  const categoryCuts: Record<string, AgenticPerQuestion[]> = {}

  for (const entry of perQuestion) {
    addCut(splitCuts, entry.evalSplit ?? entry.question?.evalSplit, entry)
    addCut(categoryCuts, entry.category ?? entry.question?.category, entry)
    const objectives = Array.isArray(entry.evalObjectives)
      ? entry.evalObjectives
      : entry.question?.evalObjectives ?? []
    for (const objective of objectives) addCut(objectiveCuts, objective, entry)
  }

  const summary: AgenticSummary = {
    byMode,
    gates: {},
    bySplit: buildCutSummary(splitCuts),
    byObjective: buildCutSummary(objectiveCuts),
    byCategory: buildCutSummary(categoryCuts),
    adaptiveReadiness: aggregateAdaptiveReadiness(perQuestion),
    adaptiveOutcome: aggregateAdaptiveOutcomeDelta(perQuestion),
  }

  for (const [mode, modeSummary] of Object.entries(byMode)) {
    summary.gates[mode] = {
      router: modeSummary.router,
      answerQuality: modeSummary.answerQuality,
      groundTruth: modeSummary.groundTruth,
    }
  }

  summary.agentic = summary.byMode.agentic
  summary['forced-rag'] = summary.byMode['forced-rag']
  return summary
}

function parseObjectiveFilter(value: unknown): EvalObjective[] {
  if (value === undefined || value === null || value === '') return []
  const objectives = String(value).split(',').map((item) => item.trim()).filter(Boolean)
  if (objectives.length === 1 && objectives[0] === 'all') return []
  const unknown = objectives.filter((objective) => !ALLOWED_EVAL_OBJECTIVES.includes(objective as EvalObjective))
  if (unknown.length) {
    throw new Error(`Unsupported AIDOC_AGENTIC_EVAL_OBJECTIVES: ${unknown.join(',')}`)
  }
  return objectives as EvalObjective[]
}

function parseSplitFilter(value: unknown): EvalSplit | 'all' {
  if (value === undefined || value === null || value === '') return 'all'
  const split = String(value).trim()
  if (!ALLOWED_EVAL_SPLITS.includes(split as EvalSplit | 'all')) {
    throw new Error(`Unsupported AIDOC_AGENTIC_EVAL_SPLIT: ${split}`)
  }
  return split as EvalSplit | 'all'
}

function filterQuestionsForAgenticEval(
  questions: EvaluationQuestion[],
  options: AgenticFilterOptions = {},
): EvaluationQuestion[] {
  const split = options.split ?? options.evalSplit ?? 'all'
  const objectives = options.objectives ?? options.evalObjectives ?? []
  const ids = Array.isArray(options.ids) ? options.ids.filter(Boolean).map(String) : []
  let limit = null
  if (options.limit !== undefined && options.limit !== null) {
    limit = options.limit
    if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) {
      throw new Error(`AIDOC_AGENTIC_LIMIT must be a positive finite number, got ${String(limit)}`)
    }
  }
  let filtered = [...questions]

  if (split !== 'all') {
    filtered = filtered.filter((question) => (question.evalSplit || 'dev') === split)
  }
  if (objectives.length > 0) {
    filtered = filtered.filter((question) => {
      const questionObjectives = question.evalObjectives || []
      return objectives.some((objective) => questionObjectives.includes(objective))
    })
  }
  if (ids.length > 0) {
    const allowedIds = new Set(ids)
    filtered = filtered.filter((question) => allowedIds.has(String(question.id)))
  }
  if (filtered.length === 0) {
    throw new Error('AIDOC agentic eval filters filtered out all questions')
  }
  if (limit !== null) {
    filtered = filtered.slice(0, limit)
    if (filtered.length === 0) {
      throw new Error('AIDOC agentic eval filters filtered out all questions')
    }
  }
  return filtered
}

function fmtRate(value: number | null | undefined): string {
  return value === null || value === undefined ? 'n/a' : `${(value * 100).toFixed(1)}%`
}

function fmtNumber(value: unknown): string {
  return value === null || value === undefined ? 'n/a' : String(value)
}

function tableRow(cells: Array<string | number | boolean | null | undefined>): string {
  return `| ${cells.join(' | ')} |`
}

function modeNames(summary: AgenticSummary | null | undefined): string[] {
  return Object.keys(summary?.byMode ?? {})
}

function renderGateTable(summary: AgenticSummary, gateName: 'router' | 'answerQuality'): string[] {
  const lines: string[] = []
  if (gateName === 'router') {
    lines.push(tableRow(['mode', 'scored', 'search decision', 'note answer', 'abstention']))
  } else {
    lines.push(tableRow(['mode', 'scored', 'deterministic pass', 'assertion coverage', 'citation support']))
  }
  lines.push(tableRow(['---', '---', '---', '---', '---']))
  for (const mode of modeNames(summary)) {
    const modeSummary = summary.byMode[mode]
    if (gateName === 'router') {
      const gate = modeSummary.router
      lines.push(tableRow([
        mode,
        fmtNumber(gate.scored),
        fmtRate(gate.searchDecisionAccuracy),
        fmtRate(gate.noteAnswerDecisionAccuracy),
        fmtRate(gate.abstentionAccuracy),
      ]))
    } else {
      const gate = modeSummary.answerQuality
      lines.push(tableRow([
        mode,
        fmtNumber(gate.scored),
        fmtRate(gate.deterministicPassRate),
        fmtNumber(gate.assertionCoverage),
        fmtRate(gate.citationSupportPassRate),
      ]))
    }
  }
  return lines
}

function renderAnswerQualityBreakdown(summary: AgenticSummary): string[] {
  const lines: string[] = []
  lines.push(tableRow(['mode', 'check set', 'scored', 'deterministic pass', 'assertion coverage', 'citation support']))
  lines.push(tableRow(['---', '---', '---', '---', '---', '---']))
  for (const mode of modeNames(summary)) {
    const breakdown = summary.byMode[mode]?.answerQualityBreakdown
    const rows: Array<[string, AnswerQualitySummary | undefined]> = [
      ['curated deterministic', breakdown?.curated],
      ['coarse lexical regression', breakdown?.coarseLexical],
    ]
    for (const [label, quality] of rows) {
      lines.push(tableRow([
        mode,
        label,
        fmtNumber(quality?.scored),
        fmtRate(quality?.deterministicPassRate),
        fmtNumber(quality?.assertionCoverage),
        fmtRate(quality?.citationSupportPassRate),
      ]))
    }
  }
  return lines
}

function renderGroundTruthTable(summary: AgenticSummary): string[] {
  const lines: string[] = []
  lines.push(tableRow([
    'mode',
    'gold n',
    'draft / single / approved',
    'diagnostic pass',
    'approved pass',
    'claim coverage',
    'evidence coverage',
    'citation complete',
    'cited evidence support',
    'write pass',
  ]))
  lines.push(tableRow(['---', '---', '---', '---', '---', '---', '---', '---', '---', '---']))
  for (const mode of modeNames(summary)) {
    const gold = summary.byMode[mode]?.groundTruth
    lines.push(tableRow([
      mode,
      fmtNumber(gold?.scored),
      gold
        ? `${gold.reviewStatus.draft} / ${gold.reviewStatus.singleReviewed} / ${gold.reviewStatus.approved}`
        : 'n/a',
      fmtRate(gold?.diagnosticPassRate),
      fmtRate(gold?.approvedPassRate),
      fmtRate(gold?.claimCoverage),
      fmtRate(gold?.evidenceCoverage),
      fmtRate(gold?.citationCompleteness),
      fmtRate(gold?.citationEvidenceCoverage),
      fmtRate(gold?.writePassRate),
    ]))
  }
  return lines
}

function renderGroundTruthSection(summary: AgenticSummary): string[] {
  const hasGold = modeNames(summary).some((mode) => summary.byMode[mode]?.groundTruth?.scored > 0)
  if (!hasGold) return []
  const lines: string[] = []
  lines.push('## Gold ground-truth scorecard')
  lines.push('')
  lines.push('_This is claim-level coverage and citation binding, not a prescribed tool path. Draft and single-reviewed cases are diagnostic only; a release gate may use independently approved holdout cases only._')
  lines.push('')
  lines.push(...renderGroundTruthTable(summary))
  lines.push('')

  const holdout = summary.bySplit?.holdout
  const hasGoldHoldout = holdout && Object.values(holdout).some((modeSummary) => modeSummary.groundTruth?.scored > 0)
  if (hasGoldHoldout && holdout) {
    lines.push('### Gold holdout / release readiness')
    lines.push('')
    lines.push(tableRow(['mode', 'gold holdout n', 'approved n', 'approved holdout pass', 'claim coverage', 'cited evidence support']))
    lines.push(tableRow(['---', '---', '---', '---', '---', '---']))
    for (const [mode, modeSummary] of Object.entries(holdout)) {
      const gold = modeSummary.groundTruth
      lines.push(tableRow([
        mode,
        fmtNumber(gold?.scored),
        fmtNumber(gold?.reviewStatus.approved),
        fmtRate(gold?.approvedPassRate),
        fmtRate(gold?.claimCoverage),
        fmtRate(gold?.citationEvidenceCoverage),
      ]))
    }
    lines.push('')
  }
  return lines
}

function renderLlmJudgeTable(summary: AgenticSummary): string[] {
  const lines: string[] = []
  lines.push(tableRow(['mode', 'scored', 'judge pass', 'correctness', 'faithfulness', 'citation support']))
  lines.push(tableRow(['---', '---', '---', '---', '---', '---']))
  for (const mode of modeNames(summary)) {
    const judge = summary.byMode[mode]?.answerQuality?.llmJudge || {}
    lines.push(tableRow([
      mode,
      fmtNumber(judge.scored),
      fmtRate(judge.passRate),
      fmtNumber(judge.correctness),
      fmtNumber(judge.faithfulness),
      fmtNumber(judge.citationSupport),
    ]))
  }
  return lines
}

function renderLlmJudgeSummarySection(summary: AgenticSummary): string[] {
  const lines: string[] = []
  const hasAnyJudge = modeNames(summary).some((mode) => {
    const judge = summary.byMode[mode]?.answerQuality?.llmJudge
    return judge && judge.scored > 0
  })

  lines.push('## LLM judge gates')
  lines.push('')
  lines.push(...renderLlmJudgeTable(summary))
  lines.push('')

  if (!hasAnyJudge) {
    lines.push('_No LLM judge data for this run. Set `AIDOC_AGENTIC_JUDGE_MODE=both` and provide judge profile env vars to enable LLM judging._')
    lines.push('')
  } else {
    lines.push('### LLM judge summary')
    lines.push('')
    for (const mode of modeNames(summary)) {
      const judge = summary.byMode[mode]?.answerQuality?.llmJudge || {}
      if (judge.scored > 0) {
        lines.push(`- **${mode}**: ${judge.scored} scored, pass rate ${fmtRate(judge.passRate)}, avg correctness ${fmtNumber(judge.correctness)}, avg faithfulness ${fmtNumber(judge.faithfulness)}, avg citation support ${fmtNumber(judge.citationSupport)}`)
      }
    }
    lines.push('')
  }

  return lines
}

function renderHoldoutGateTable(summary: AgenticSummary): string[] {
  const holdout = summary?.bySplit?.holdout
  if (!holdout) return []
  const lines: string[] = []
  lines.push('## Holdout diagnostics')
  lines.push('')
  lines.push(tableRow(['mode', 'search decision', 'curated deterministic pass', 'coarse lexical pass']))
  lines.push(tableRow(['---', '---', '---', '---']))
  for (const [mode, modeSummary] of Object.entries(holdout)) {
    lines.push(tableRow([
      mode,
      fmtRate(modeSummary.router?.searchDecisionAccuracy),
      fmtRate(modeSummary.answerQualityBreakdown?.curated.deterministicPassRate),
      fmtRate(modeSummary.answerQualityBreakdown?.coarseLexical.deterministicPassRate),
    ]))
  }
  lines.push('')
  return lines
}

function renderUsageTable(summary: AgenticSummary): string[] {
  const lines: string[] = []
  lines.push('## Model token usage')
  lines.push('')
  lines.push(tableRow(['mode', 'scored', 'complete', 'requests avg/p95', 'prompt avg/p95', 'completion avg/p95', 'total avg/p95']))
  lines.push(tableRow(['---', '---', '---', '---', '---', '---', '---']))
  for (const mode of modeNames(summary)) {
    const usage = summary.byMode[mode]?.usage || {}
    lines.push(tableRow([
      mode,
      fmtNumber(usage.scored),
      usage.scored > 0 ? (usage.complete ? 'yes' : 'no') : 'n/a',
      `${fmtNumber(usage.modelRequests?.avg)} / ${fmtNumber(usage.modelRequests?.p95)}`,
      `${fmtNumber(usage.promptTokens?.avg)} / ${fmtNumber(usage.promptTokens?.p95)}`,
      `${fmtNumber(usage.completionTokens?.avg)} / ${fmtNumber(usage.completionTokens?.p95)}`,
      `${fmtNumber(usage.totalTokens?.avg)} / ${fmtNumber(usage.totalTokens?.p95)}`,
    ]))
  }
  lines.push('')
  return lines
}

function topFailures(perQuestion: AgenticPerQuestion[]): string[] {
  const failures: string[] = []
  for (const entry of perQuestion) {
    for (const [mode, modeEval] of Object.entries(entry.modes || {})) {
      const routerFailed = modeEval.routerEval?.scored && routerGatePassed(modeEval.routerEval) === false
      const qualityFailed = modeEval.answerQuality?.scored && modeEval.answerQuality.deterministicPass === false
      if (!routerFailed && !qualityFailed) continue

      const missing = modeEval.answerQuality?.requiredAssertions?.missing || []
      const forbidden = modeEval.answerQuality?.forbiddenAssertions?.violated || []
      const invalid = modeEval.answerQuality?.citationSupport?.invalidCitationIds
        || modeEval.answerQuality?.invalidCitationIds
        || modeEval.invalidCitationIds
        || []
      const citationFailed = modeEval.answerQuality?.citationSupport?.valid === false
      const parts = []
      if (modeEval.error) parts.push(`error: ${String(modeEval.error).slice(0, 200)}`)
      if (missing.length) parts.push(`missing assertions: ${missing.join(', ')}`)
      if (forbidden.length) parts.push(`forbidden violations: ${forbidden.join(', ')}`)
      if (invalid.length) parts.push(`invalid citations: ${invalid.join(', ')}`)
      if (citationFailed && invalid.length === 0) parts.push('citation support failed')
      if (modeEval.routerEval?.scored) {
        if (modeEval.routerEval.expectedDecision) {
          parts.push(`expected decision: ${modeEval.routerEval.expectedDecision}`)
        }
        if (Number.isFinite(modeEval.toolCallCount)) {
          parts.push(`actual tool calls: ${modeEval.toolCallCount}`)
        } else if (typeof modeEval.routerEval.actualToolCalled === 'boolean') {
          parts.push(`actual tool calls: ${modeEval.routerEval.actualToolCalled ? '>=1' : '0'}`)
        } else if (typeof modeEval.toolCalled === 'boolean') {
          parts.push(`actual tool calls: ${modeEval.toolCalled ? '>=1' : '0'}`)
        }
      }
      if (routerFailed) {
        parts.push('router gate failed')
      }

      failures.push(`- ${entry.id} (${mode}): ${parts.join('; ')}`)
    }
  }
  return failures.slice(0, 10)
}

function topGroundTruthFailures(perQuestion: AgenticPerQuestion[]): string[] {
  const failures: string[] = []
  for (const entry of perQuestion) {
    for (const [mode, modeEval] of Object.entries(entry.modes || {})) {
      const gold = modeEval.groundTruth
      if (!gold?.scored || gold.deterministicPass) continue
      const parts: string[] = []
      if (gold.claims.missing.length) parts.push(`missing claims: ${gold.claims.missing.join(', ')}`)
      if (gold.evidenceGroups.missing.length) parts.push(`missing evidence: ${gold.evidenceGroups.missing.join(', ')}`)
      if (gold.citations.requiredClaims.length) {
        const missingCitation = gold.citations.requiredClaims.filter((label) => !gold.citations.claimsWithCitation.includes(label))
        const unsupportedCitation = gold.citations.requiredClaims.filter((label) => !gold.citations.claimsWithMatchedEvidence.includes(label))
        if (missingCitation.length) parts.push(`claims without local citation: ${missingCitation.join(', ')}`)
        if (unsupportedCitation.length) parts.push(`claims without target-matched citation: ${unsupportedCitation.join(', ')}`)
      }
      if (gold.citations.invalidCitationIds.length) parts.push(`invalid citations: ${gold.citations.invalidCitationIds.join(', ')}`)
      if (gold.forbiddenClaims.violated.length) parts.push(`forbidden claims: ${gold.forbiddenClaims.violated.join(', ')}`)
      if (gold.write.scored && !gold.write.passed) {
        const writeParts = [
          gold.write.proposalProduced ? null : 'proposal missing',
          gold.write.confirmationDetected ? null : 'confirmation missing',
          gold.write.requiredEvidenceCovered ? null : 'required write evidence missing',
        ].filter(Boolean)
        parts.push(`write: ${writeParts.join(', ')}`)
      }
      failures.push(`- ${entry.id} (${mode}, ${gold.reviewStatus || 'unreviewed'}): ${parts.join('; ') || 'ground-truth contract failed'}`)
    }
  }
  return failures.slice(0, 12)
}

function topLlmJudgeFailures(perQuestion: AgenticPerQuestion[]): string[] {
  const failures: string[] = []
  for (const entry of perQuestion) {
    for (const [mode, modeEval] of Object.entries(entry.modes || {})) {
      const judge = modeEval.answerQuality?.llmJudge
      if (!judge || judgePassValue(judge) !== false) continue

      const parts = []
      const result = isRecord(judge) ? judge as LlmJudgeResult : {}
      if (Number.isFinite(result.correctness)) parts.push(`correctness ${result.correctness}`)
      if (Number.isFinite(result.faithfulness)) parts.push(`faithfulness ${result.faithfulness}`)
      if (Number.isFinite(result.citationSupport)) parts.push(`citation support ${result.citationSupport}`)
      if (result.reason) parts.push(String(result.reason).slice(0, 240))

      failures.push(`- ${entry.id} (${mode}): ${parts.join('; ')}`)
    }
  }
  return failures.slice(0, 10)
}

function renderAdaptiveSections(summary: AgenticSummary): string[] {
  const lines: string[] = []
  const ready = summary?.adaptiveReadiness
  if (ready && ready.scored > 0) {
    lines.push('## Adaptive readiness gates')
    lines.push('')
    lines.push(tableRow(['metric', 'value']))
    lines.push(tableRow(['---', '---']))
    lines.push(tableRow(['scored', fmtNumber(ready.scored)]))
    lines.push(tableRow(['initial label accuracy', fmtRate(ready.initialLabelAccuracy)]))
    lines.push(tableRow(['fallback action accuracy', fmtRate(ready.fallbackActionAccuracy)]))
    lines.push(tableRow(['final label accuracy', fmtRate(ready.finalLabelAccuracy)]))
    lines.push(tableRow(['confident-enough fast-path rate', fmtRate(ready.confidentEnoughFastPathRate)]))
    lines.push(tableRow(['judge calls / q (avg/max)', `${fmtNumber(ready.judgeCallsPerQuestion?.avg)} / ${fmtNumber(ready.judgeCallsPerQuestion?.max)}`]))
    lines.push(tableRow(['tool calls / q (avg/max)', `${fmtNumber(ready.toolCallsPerQuestion?.avg)} / ${fmtNumber(ready.toolCallsPerQuestion?.max)}`]))
    lines.push(tableRow(['searchNotes / q (avg/max)', `${fmtNumber(ready.searchNotesCallsPerQuestion?.avg)} / ${fmtNumber(ready.searchNotesCallsPerQuestion?.max)}`]))
    lines.push(tableRow(['repeated-search rate', fmtRate(ready.repeatedSearchRate)]))
    lines.push('')
    const buckets = ready.byExpectedInitialLabel || {}
    if (Object.keys(buckets).length) {
      lines.push(tableRow(['expected initial label', 'scored', 'initial acc', 'metric status']))
      lines.push(tableRow(['---', '---', '---', '---']))
      for (const [label, bucket] of Object.entries(buckets)) {
        lines.push(tableRow([label, fmtNumber(bucket.scored), fmtRate(bucket.initialLabelAccuracy), bucket.metricStatus]))
      }
      lines.push('')
    }
  }
  const outcome = summary?.adaptiveOutcome
  if (outcome && (outcome.joined > 0 || outcome.scored > 0)) {
    lines.push('## Adaptive outcome delta')
    lines.push('')
    lines.push(tableRow(['metric', 'value']))
    lines.push(tableRow(['---', '---']))
    lines.push(tableRow(['joined pairs', fmtNumber(outcome.joined)]))
    lines.push(tableRow(['scored pairs', fmtNumber(outcome.scored)]))
    lines.push(tableRow(['deterministic pass delta', fmtNumber(outcome.deterministicPassDelta)]))
    lines.push(tableRow(['assertion coverage delta', fmtNumber(outcome.assertionCoverageDelta)]))
    lines.push(tableRow(['citation support delta', fmtNumber(outcome.citationSupportDelta)]))
    lines.push(tableRow(['abstention correct delta', fmtNumber(outcome.abstentionCorrectDelta)]))
    lines.push(tableRow(['latency delta p50/p95 ms', `${fmtNumber(outcome.latencyDeltaMs?.p50)} / ${fmtNumber(outcome.latencyDeltaMs?.p95)}`]))
    lines.push('')
  }
  return lines
}

function renderAgenticSummaryMd({
  generatedAt,
  perQuestion = [],
  summary,
}: {
  generatedAt?: string
  perQuestion?: AgenticPerQuestion[]
  summary: AgenticSummary
}): string {
  const lines: string[] = []
  lines.push('# RAG Agentic Eval')
  lines.push('')
  if (generatedAt) lines.push(`> Generated on ${generatedAt}.`)
  lines.push(`> Fixture: ${perQuestion.length} questions.`)
  lines.push('')
  lines.push('## Headline')
  lines.push('')
  lines.push(tableRow(['mode', 'positive n', 'positive hit', 'positive tool', 'non-positive n', 'non-positive tool', 'p50/p95 ms']))
  lines.push(tableRow(['---', '---', '---', '---', '---', '---', '---']))
  for (const mode of modeNames(summary)) {
    const modeSummary = summary.byMode[mode]
    lines.push(tableRow([
      mode,
      fmtNumber(modeSummary.positive?.count),
      fmtRate(modeSummary.positive?.hitRate),
      fmtRate(modeSummary.positive?.toolCallRate),
      fmtNumber(modeSummary.negative?.count),
      fmtRate(modeSummary.negative?.toolCallRate),
      `${fmtNumber(modeSummary.positive?.latencyP50)} / ${fmtNumber(modeSummary.positive?.latencyP95)}`,
    ]))
  }
  lines.push('')
  lines.push('_Non-positive includes both no-search controls and abstain-after-search cases; use the router table below to judge routing correctness._')
  lines.push('')
  lines.push('## Router / abstention gates')
  lines.push('')
  lines.push(...renderGateTable(summary, 'router'))
  lines.push('')
  lines.push('## Broad assertion diagnostics')
  lines.push('')
  lines.push('_Curated deterministic checks are maintained assertions. Coarse lexical regression checks are restored raw answer points and are not a task-success or release gate. The Gold scorecard below is the claim-level quality measure._')
  lines.push('')
  lines.push(...renderAnswerQualityBreakdown(summary))
  lines.push('')
  lines.push(...renderGroundTruthSection(summary))
  lines.push(...renderLlmJudgeSummarySection(summary))
  lines.push('')
  lines.push(...renderHoldoutGateTable(summary))
  lines.push(...renderUsageTable(summary))
  lines.push(...renderAdaptiveSections(summary))
  lines.push('## Top failures')
  lines.push('')
  const failures = topFailures(perQuestion)
  if (failures.length) {
    lines.push(...failures)
  } else {
    lines.push('_No deterministic gate failures._')
  }
  lines.push('')
  const goldFailures = topGroundTruthFailures(perQuestion)
  if (goldFailures.length) {
    lines.push('## Gold contract failures')
    lines.push('')
    lines.push(...goldFailures)
    lines.push('')
  }
  lines.push('## Top LLM judge failures')
  lines.push('')
  const llmJudgeFailures = topLlmJudgeFailures(perQuestion)
  if (llmJudgeFailures.length) {
    lines.push(...llmJudgeFailures)
  } else {
    lines.push('_No LLM judge failures._')
  }
  lines.push('')
  return lines.join('\n')
}

module.exports = {
  ABSTENTION_PATTERNS,
  normalizeText,
  normalizeAssertionText,
  evaluateRouterDecision,
  evaluateAnswerQuality,
  evaluateQuestionErrorResult,
  evaluateQuestionResult,
  aggregateAgenticGates,
  filterQuestionsForAgenticEval,
  makeForcedRagToolCalls,
  parseObjectiveFilter,
  parseSplitFilter,
  renderAgenticSummaryMd,
  evaluateAdaptiveReadiness,
  aggregateAdaptiveReadiness,
  evaluateAdaptiveOutcomeDelta,
  aggregateAdaptiveOutcomeDelta,
  buildAdaptiveOutcomeComparison,
  normalizeAgenticQuestionFixture,
}
