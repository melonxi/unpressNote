import {
  READINESS_THRESHOLDS,
  resolveReadinessThresholds,
  buildReadinessConfigFingerprint,
  inferStrategyFromTrace,
  THRESHOLD_BUNDLE_VERSION,
  checkReadinessCalibration,
  type ReadinessStrategy,
  type ReadinessThresholds,
  type ReadinessTrace,
} from './readinessThresholds'
import type { AnswerPolicy } from '../../../src/types/evidence'

export { READINESS_THRESHOLDS, THRESHOLD_BUNDLE_VERSION, resolveReadinessThresholds, buildReadinessConfigFingerprint, inferStrategyFromTrace }

export const READINESS_LABELS = ['enough', 'query_mismatch', 'ranking_uncertain', 'no_evidence'] as const
export type ReadinessLabel = (typeof READINESS_LABELS)[number]
export const FALLBACK_ACTIONS = ['none', 'second-search', 'cross-rerank', 'abstain'] as const

type RecordValue = Record<string, unknown>
type RerankSignals = {
  tokenOverlap?: unknown
  headingOverlap?: unknown
  exactPhrase?: unknown
  crossEncoderScore?: unknown
}

export interface EvidenceLike extends RecordValue {
  noteId?: unknown
  content?: unknown
  preview?: unknown
  text?: unknown
  pageContent?: unknown
  citationId?: unknown
}

export interface TraceCandidate extends RecordValue {
  rerankScore?: unknown
  rerankSignals?: RerankSignals
}

export interface RetrievalTrace extends ReadinessTrace {
  candidates?: TraceCandidate[]
}

export interface ReadinessResult {
  label: ReadinessLabel
  confidence: number
  reason: string
  missingAspects: string[]
  followUpQueries: string[]
  parseError?: string
}

export interface DeterministicReadiness {
  label: ReadinessLabel | null
  final: boolean
  confidence: number
  reason: string
  strategy?: ReadinessStrategy
}

type EvidenceReadinessInput = {
  rewrittenQuery?: unknown
  question?: unknown
  evidence?: unknown
  trace?: RetrievalTrace | null
  strategy?: unknown
  thresholds?: ReadinessThresholds | null
}

type EvidenceGenerate = (input: {
  messages: Array<{ role: 'user'; content: string }>
  signal?: AbortSignal | null
}) => Promise<{ text?: unknown }>

function isRecord(value: unknown): value is RecordValue {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isReadinessLabel(value: unknown): value is ReadinessLabel {
  return typeof value === 'string' && (READINESS_LABELS as readonly string[]).includes(value)
}

// Score-absolute gates live in readinessThresholds.js and are strategy-specific
// (heuristic vs cross-encoder). Calibrate with scripts/rag-calibrate-readiness-thresholds.js.

const ANSWER_POLICIES: Record<string, AnswerPolicy> = {
  ANSWER_FROM_EVIDENCE: 'answer_from_evidence',
  ANSWER_SUPPORTED_PARTS_ONLY: 'answer_supported_parts_only',
  ABSTAIN_NO_EVIDENCE: 'abstain_no_evidence',
}

export function deriveAnswerPolicy({ finalLabel, evidenceCount }: { finalLabel?: unknown; evidenceCount?: unknown } = {}): AnswerPolicy {
  const count = Number(evidenceCount) || 0
  if (count <= 0 || finalLabel === 'no_evidence') {
    return ANSWER_POLICIES.ABSTAIN_NO_EVIDENCE
  }
  if (finalLabel === 'enough') {
    return ANSWER_POLICIES.ANSWER_FROM_EVIDENCE
  }
  if (finalLabel === 'query_mismatch' || finalLabel === 'ranking_uncertain') {
    return ANSWER_POLICIES.ANSWER_SUPPORTED_PARTS_ONLY
  }
  return ANSWER_POLICIES.ANSWER_SUPPORTED_PARTS_ONLY
}

function normalizeStringArray(value: unknown, { limit = Infinity }: { limit?: number } = {}): string[] {
  if (!Array.isArray(value)) return []
  const out = []
  for (const item of value) {
    const str = String(item == null ? '' : item).trim()
    if (!str) continue
    out.push(str)
    if (out.length >= limit) break
  }
  return out
}

function clampConfidence(value: unknown): number {
  const num = Number(value)
  if (!Number.isFinite(num)) return 0
  if (num < 0) return 0
  if (num > 1) return 1
  return num
}

function buildParseFallback(deterministicFallback: unknown, parseError: unknown): ReadinessResult {
  const base = isRecord(deterministicFallback)
    ? deterministicFallback
    : { label: 'no_evidence', confidence: 0, missingAspects: [], followUpQueries: [] }
  return {
    label: isReadinessLabel(base.label) ? base.label : 'no_evidence',
    confidence: clampConfidence(base.confidence),
    reason: 'readiness judge parse failed',
    missingAspects: normalizeStringArray(base.missingAspects),
    followUpQueries: normalizeStringArray(base.followUpQueries, { limit: 3 }),
    parseError: String(parseError || 'parse failed'),
  }
}

export function parseEvidenceReadiness(text: unknown, deterministicFallback?: unknown): ReadinessResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(String(text))
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return buildParseFallback(deterministicFallback, `invalid JSON: ${detail}`)
  }
  if (!isRecord(parsed)) {
    return buildParseFallback(deterministicFallback, 'readiness payload is not an object')
  }
  if (!isReadinessLabel(parsed.label)) {
    return buildParseFallback(deterministicFallback, `unknown label: ${String(parsed.label)}`)
  }
  return {
    label: parsed.label,
    confidence: clampConfidence(parsed.confidence),
    reason: typeof parsed.reason === 'string' ? parsed.reason : '',
    missingAspects: normalizeStringArray(parsed.missingAspects),
    followUpQueries: normalizeStringArray(parsed.followUpQueries, { limit: 3 }),
  }
}

function extractStrongQueryTerms(query: unknown): string[] {
  const text = String(query || '')
  const terms = new Set<string>()

  // Exact quoted/code-ish terms inside quotes or backticks.
  for (const match of text.matchAll(/[`"'“”「」『』]([^`"'“”「」『』]{2,40})[`"'“”「」『』]/g)) {
    const inner = match[1].trim()
    if (inner) terms.add(inner)
  }
  // File names with extension and field=value forms.
  for (const match of text.matchAll(/\b[A-Za-z0-9_-]+\.[A-Za-z0-9]+\b/g)) {
    terms.add(match[0])
  }
  for (const match of text.matchAll(/\b[A-Za-z][A-Za-z0-9_-]*\s*=\s*[A-Za-z0-9_.-]+\b/g)) {
    terms.add(match[0].replace(/\s+/g, ''))
  }
  // camelCase identifiers and known suffixes.
  for (const match of text.matchAll(/\b(?:[a-z]+[A-Z][A-Za-z0-9]*|[A-Za-z]+(?:Id|ID|Dim|Model|Hash|Path|Tokens|Chunks))\b/g)) {
    terms.add(match[0])
  }
  // ASCII words / identifiers (length >= 3) including snake/kebab.
  for (const match of text.matchAll(/\b[A-Za-z][A-Za-z0-9_-]{2,}\b/g)) {
    terms.add(match[0])
  }
  // Chinese alphanumeric technical runs (length >= 3) as candidate strong terms.
  // Pure Chinese natural-language paraphrases are too broad for verbatim coverage
  // checks; quoted Chinese phrases are already handled above as exact terms.
  for (const match of text.matchAll(/[一-鿿][一-鿿0-9A-Za-z]{2,}/g)) {
    if (/[A-Za-z0-9]/.test(match[0])) terms.add(match[0])
  }

  return [...terms]
}

function evidenceText(item: EvidenceLike): string {
  return [
    item?.content,
    item?.preview,
    item?.text,
    item?.pageContent,
  ].filter(Boolean).join('\n')
}

function computeTopEvidenceCoverage({ terms, evidence }: { terms: string[]; evidence: unknown }): number {
  if (!terms.length) return 1
  const top = (Array.isArray(evidence) ? evidence : []).slice(0, 3) as EvidenceLike[]
  const haystack = top.map(evidenceText).join('\n').toLowerCase()
  let covered = 0
  for (const term of terms) {
    if (haystack.includes(String(term).toLowerCase())) covered += 1
  }
  return covered / terms.length
}

function combinedTermSignal(candidate: TraceCandidate | null | undefined): number {
  const signals = candidate?.rerankSignals || {}
  // Heuristic rerank emits lexical features; cross-encoder only emits crossEncoderScore.
  const lexical = Number(signals.tokenOverlap || 0)
    + Number(signals.headingOverlap || 0)
    + Number(signals.exactPhrase || 0)
  if (lexical > 0) return lexical
  if (Number.isFinite(signals.crossEncoderScore)) {
    // Positive CE logits contribute a soft term-like signal for diagnostics only;
    // CE confident gate uses CONFIDENT_TERM_SIGNAL_THRESHOLD=0 (see readinessThresholds).
    return Math.max(0, Number(signals.crossEncoderScore))
  }
  return 0
}

export function countDistinctNotes(evidence: unknown): number {
  const ids = new Set()
  for (const item of (Array.isArray(evidence) ? evidence : []).slice(0, 3)) {
    const id = item?.noteId
    if (id != null && String(id).trim()) ids.add(String(id))
  }
  return ids.size
}

export function hasConfidentEnoughEvidence({
  rewrittenQuery,
  evidence,
  trace = null,
  strategy = null,
  thresholds = null,
}: EvidenceReadinessInput = {}): boolean {
  const t = thresholds || resolveReadinessThresholds({ strategy, trace })
  const fingerprint = buildReadinessConfigFingerprint({ strategy: t.strategy, thresholds: t })
  const calibration = checkReadinessCalibration({ strategy: t.strategy, fingerprint })
  if (calibration.tracked && !calibration.valid) return false
  if (!Array.isArray(evidence) || evidence.length < t.MIN_EVIDENCE_COUNT) return false
  const candidates = trace && Array.isArray(trace.candidates) ? trace.candidates : null
  if (!candidates || candidates.length === 0) return false
  const top = candidates[0]
  if (!top || !Number.isFinite(top.rerankScore)) return false
  const topScore = Number(top.rerankScore)
  const secondScore = Number.isFinite(candidates[1]?.rerankScore)
    ? Number(candidates[1].rerankScore)
    : topScore
  const margin = topScore - secondScore

  const terms = extractStrongQueryTerms(rewrittenQuery)
  const coverage = computeTopEvidenceCoverage({ terms, evidence })
  const termSignal = combinedTermSignal(top)

  // Multi-note evidence with a narrow rerank margin is a ranking problem, not a
  // confident answer: several notes look comparably relevant and need cross-rerank
  // confirmation. Don't let the enough fast-path swallow these — they were the bulk
  // of the ranking_uncertain/query_mismatch -> enough misses in the adaptive eval.
  const distinctNotes = countDistinctNotes(evidence)
  if (distinctNotes >= 2 && margin <= t.UNCERTAIN_MARGIN_THRESHOLD) return false

  return topScore >= t.CONFIDENT_SCORE_THRESHOLD
    && margin >= t.CONFIDENT_MARGIN_THRESHOLD
    && coverage >= t.MIN_QUERY_TERM_COVERAGE
    && termSignal >= t.CONFIDENT_TERM_SIGNAL_THRESHOLD
}

export function classifyEvidenceDeterministically(input: EvidenceReadinessInput = {}): DeterministicReadiness {
  const { rewrittenQuery, question, evidence, trace, strategy = null } = input
  const t = resolveReadinessThresholds({ strategy, trace })

  if (!Array.isArray(evidence) || evidence.length === 0) {
    return { label: 'no_evidence', final: true, confidence: 1, reason: 'empty evidence' }
  }

  if (hasConfidentEnoughEvidence({ rewrittenQuery, evidence, trace, strategy, thresholds: t })) {
    return {
      label: 'enough',
      final: true,
      confidence: 0.9,
      reason: 'confident evidence',
      strategy: t.strategy,
    }
  }

  const query = rewrittenQuery || question
  const terms = extractStrongQueryTerms(query)
  const coverage = computeTopEvidenceCoverage({ terms, evidence })

  if (terms.length > 0 && coverage < t.MIN_QUERY_TERM_COVERAGE) {
    return {
      label: 'query_mismatch',
      final: false,
      confidence: 0,
      reason: 'strong query terms absent from evidence',
      strategy: t.strategy,
    }
  }

  const candidates = trace && Array.isArray(trace.candidates) ? trace.candidates : []
  const top = candidates[0]
  if (top && Number.isFinite(top.rerankScore)) {
    const topScore = Number(top.rerankScore)
    const secondScore = Number.isFinite(candidates[1]?.rerankScore)
      ? Number(candidates[1].rerankScore)
      : topScore
    const margin = topScore - secondScore
    if (margin <= t.UNCERTAIN_MARGIN_THRESHOLD || topScore <= t.LOW_SCORE_THRESHOLD) {
      return {
        label: 'ranking_uncertain',
        final: false,
        confidence: 0,
        reason: 'close or low rerank scores',
        strategy: t.strategy,
      }
    }
  }

  return {
    label: null,
    final: false,
    confidence: 0,
    reason: 'ambiguous evidence',
    strategy: t.strategy,
  }
}

export function buildEvidenceReadinessPrompt(input: {
  question?: unknown
  rewrittenQuery?: unknown
  expandedQueries?: unknown
  evidence?: unknown
  traceSummary?: unknown
  deterministicCandidate?: unknown
} = {}): string {
  const {
    question,
    rewrittenQuery,
    expandedQueries = [],
    evidence = [],
    traceSummary = {},
    deterministicCandidate = {},
  } = input

  const evidenceLines = (Array.isArray(evidence) ? evidence : []).map((item: EvidenceLike) => {
    const preview = item?.preview || item?.content || ''
    return `- [${item?.citationId ?? '?'}] note=${item?.noteId ?? '?'} chunk=${item?.chunkId ?? '?'}: ${preview}`
  }).join('\n')

  return [
    '你是检索证据充分性裁判。只输出 JSON，不要任何额外文字。',
    `允许的 label 只有四个：${READINESS_LABELS.join(', ')}。`,
    '- enough: 证据足以直接回答问题。',
    '- query_mismatch: 笔记里确实有这个主题，只是检索词没打中（实体/术语写法不同），换 query 再检索很可能找到。',
    '- ranking_uncertain: 多条证据都与问题相关，但谁更准不确定，需要更强的重排来确认排序。',
    '- no_evidence: 笔记里根本没有这个主题。即使证据非空，只要核心实体/主题完全缺席、只是字面沾边，也判 no_evidence，而不是 query_mismatch。',
    '',
    '判定准则：先问"这个主题到底在不在笔记里"。在、但没搜准 -> query_mismatch；不在 -> no_evidence。不要因为"也许再搜一次能找到"就默认 query_mismatch。',
    '',
    `问题: ${question}`,
    `改写后的查询: ${rewrittenQuery}`,
    `扩展查询: ${JSON.stringify(expandedQueries)}`,
    `检索 trace 摘要: ${JSON.stringify(traceSummary)}`,
    `确定性预判: ${JSON.stringify(deterministicCandidate)}`,
    '',
    '证据 previews:',
    evidenceLines || '(无)',
    '',
    'JSON only. 输出严格符合下面的 schema：',
    '{"label":"enough|query_mismatch|ranking_uncertain|no_evidence","confidence":0..1,"reason":"string","missingAspects":["string"],"followUpQueries":["string"]}',
  ].join('\n')
}

export async function evaluateEvidenceReadiness(input: EvidenceReadinessInput & {
  expandedQueries?: unknown
  generate?: EvidenceGenerate | null
  signal?: AbortSignal | null
} = {}) {
  const {
    question,
    rewrittenQuery,
    expandedQueries = [],
    evidence = [],
    trace = null,
    generate = null,
    strategy = null,
    signal = null,
  } = input

  const resolvedStrategy = strategy || inferStrategyFromTrace(trace)
  const thresholds = resolveReadinessThresholds({ strategy: resolvedStrategy, trace })
  const configFingerprint = buildReadinessConfigFingerprint({
    strategy: thresholds.strategy,
    thresholds,
  })
  const calibration = checkReadinessCalibration({
    strategy: thresholds.strategy,
    fingerprint: configFingerprint,
  })

  const deterministic = classifyEvidenceDeterministically({
    question,
    rewrittenQuery,
    evidence,
    trace,
    strategy: resolvedStrategy,
  })

  if (deterministic.final) {
    return {
      label: deterministic.label,
      confidence: deterministic.confidence,
      reason: deterministic.reason,
      missingAspects: [],
      followUpQueries: [],
      judgeUsed: false,
      fastPathReason: deterministic.reason,
      strategy: thresholds.strategy,
      thresholds,
      configFingerprint,
      calibration,
    }
  }

  const deterministicFallback = {
    label: deterministic.label || 'ranking_uncertain',
    confidence: 0,
    reason: deterministic.reason,
    missingAspects: [],
    followUpQueries: [],
  }

  if (typeof generate !== 'function') {
    return {
      ...deterministicFallback,
      judgeUsed: false,
      fastPathReason: deterministic.reason,
      strategy: thresholds.strategy,
      thresholds,
      configFingerprint,
      calibration,
    }
  }

  const prompt = buildEvidenceReadinessPrompt({
    question,
    rewrittenQuery,
    expandedQueries,
    evidence,
    traceSummary: {
      retriever: trace?.retriever ?? null,
      strategy: thresholds.strategy,
      candidates: Array.isArray(trace?.candidates) ? trace.candidates.length : 0,
    },
    deterministicCandidate: { label: deterministic.label, reason: deterministic.reason },
  })

  try {
    const result = await generate({ messages: [{ role: 'user', content: prompt }], signal })
    const parsed = parseEvidenceReadiness(result?.text, deterministicFallback)
    return {
      ...parsed,
      judgeUsed: true,
      fastPathReason: null,
      strategy: thresholds.strategy,
      thresholds,
      configFingerprint,
      calibration,
    }
  } catch (error) {
    return {
      ...deterministicFallback,
      judgeUsed: false,
      judgeError: error instanceof Error ? error.message : String(error),
      fastPathReason: null,
      strategy: thresholds.strategy,
      thresholds,
      configFingerprint,
      calibration,
    }
  }
}
