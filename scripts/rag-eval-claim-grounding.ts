/**
 * Deterministic, claim-level evaluator for reviewed Agentic RAG ground truth.
 *
 * This module deliberately has no dependency on the current evaluation fixture
 * types.  Ground-truth authoring and report wiring can evolve independently,
 * while this evaluator only needs the stable runtime shapes below.
 */

export type GroundTruthReviewStatus = 'draft' | 'single-reviewed' | 'approved'
export type GroundTruthTaskKind = 'knowledge_answer' | 'abstention' | 'no_tool' | 'write_proposal'
export type GroundTruthRequirement = 'required' | 'optional'
export type ProposalToolName = 'proposeCreateNote' | 'proposeAppendToNote' | 'proposeEditNote'

type UnknownRecord = Record<string, unknown>

export interface GroundTruthEvidenceTarget {
  sourceRel?: string
  noteId?: string
  chunkId?: string
  contentHash?: string
  anchorText?: string
}

export interface GroundTruthEvidenceGroup {
  id: string
  label: string
  requirement?: GroundTruthRequirement
  targets: GroundTruthEvidenceTarget[]
}

export interface GroundTruthAssertionMatch {
  label: string
  allOf?: string[]
  anyOf?: string[]
}

export interface GroundTruthClaim {
  id: string
  label: string
  requirement?: GroundTruthRequirement
  match: GroundTruthAssertionMatch
  evidenceGroupIds?: string[]
  citationRequired?: boolean
}

export interface GroundTruthForbiddenClaim extends GroundTruthAssertionMatch {}

export interface GroundTruthWriteExpectation {
  proposalTool: ProposalToolName
  requiresConfirmation?: boolean
  requiresEvidenceGroupIds?: string[]
}

export interface ClaimGroundTruth {
  schemaVersion: 1
  reviewStatus: GroundTruthReviewStatus
  taskKind: GroundTruthTaskKind
  corpusSnapshot: { id: string }
  evidenceGroups?: GroundTruthEvidenceGroup[]
  claims?: GroundTruthClaim[]
  forbiddenClaims?: GroundTruthForbiddenClaim[]
  writeExpectation?: GroundTruthWriteExpectation
}

export interface ClaimGroundingInput {
  groundTruth?: unknown
  answer?: unknown
  evidence?: unknown
  citationIds?: unknown
  invalidCitationIds?: unknown
  toolCalls?: unknown
}

export interface ClaimGroundingCoverage {
  required: string[]
  found: string[]
  missing: string[]
  coverage: number
}

export interface ClaimGroundingCitations {
  requiredClaims: string[]
  claimsWithCitation: string[]
  claimsWithMatchedEvidence: string[]
  citationCompleteness: number
  citationEvidenceCoverage: number
  invalidCitationIds: string[]
}

export interface ClaimGroundingForbiddenClaims {
  violated: string[]
  total: number
}

export interface ClaimGroundingWrite {
  scored: boolean
  proposalProduced: boolean
  confirmationDetected: boolean
  requiredEvidenceCovered: boolean
  passed: boolean
}

export interface ClaimGroundingEvaluation {
  scored: boolean
  reviewStatus: GroundTruthReviewStatus | null
  taskKind: GroundTruthTaskKind | null
  claims: ClaimGroundingCoverage
  evidenceGroups: ClaimGroundingCoverage
  citations: ClaimGroundingCitations
  forbiddenClaims: ClaimGroundingForbiddenClaims
  write: ClaimGroundingWrite
  deterministicPass: boolean
}

interface NormalizedAssertionMatch {
  label: string
  allOf: string[]
  anyOf: string[]
}

interface NormalizedEvidenceTarget {
  sourceRel: string
  noteId: string
  chunkId: string
  contentHash: string
  anchorText: string
}

interface NormalizedEvidenceGroup {
  id: string
  label: string
  requirement: GroundTruthRequirement
  targets: NormalizedEvidenceTarget[]
}

interface NormalizedClaim {
  id: string
  label: string
  requirement: GroundTruthRequirement
  match: NormalizedAssertionMatch
  evidenceGroupIds: string[]
  citationRequired: boolean
}

interface NormalizedGroundTruth {
  reviewStatus: GroundTruthReviewStatus
  taskKind: GroundTruthTaskKind
  evidenceGroups: NormalizedEvidenceGroup[]
  claims: NormalizedClaim[]
  forbiddenClaims: NormalizedAssertionMatch[]
  writeExpectation: {
    proposalTool: ProposalToolName
    requiresConfirmation: boolean
    requiresEvidenceGroupIds: string[]
  } | null
}

const REVIEW_STATUSES = new Set<GroundTruthReviewStatus>(['draft', 'single-reviewed', 'approved'])
const TASK_KINDS = new Set<GroundTruthTaskKind>(['knowledge_answer', 'abstention', 'no_tool', 'write_proposal'])
const PROPOSAL_TOOLS = new Set<ProposalToolName>([
  'proposeCreateNote',
  'proposeAppendToNote',
  'proposeEditNote',
])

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

const CONFIRMATION_PATTERN = /(?:确认|预览|审核|批准|同意|review|approve|confirm|preview)/i

function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : null
}

function nonEmptyString(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return unique(value.map(nonEmptyString).filter(Boolean))
}

function unique<T>(values: Iterable<T>): T[] {
  return [...new Set(values)]
}

// Keep this in sync with the deterministic assertion normalizer used by the
// existing agentic evaluator.  It deliberately accepts formatting variation,
// but does not attempt semantic paraphrase judging.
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
    .replace(/^\s*\d+[.)、:：]\s+/, '')
    .replace(/^\s*(?:决策|阶段|步骤|部分|要点)\s*[一二三四五六七八九十]+[.)、:：]?\s*/, '')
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

function assertionMatchIncluded(answer: unknown, match: NormalizedAssertionMatch): boolean {
  const allMatch = match.allOf.every((assertion) => assertionIncluded(answer, assertion))
  const anyMatch = match.anyOf.length === 0 || match.anyOf.some((assertion) => assertionIncluded(answer, assertion))
  return allMatch && anyMatch && (match.allOf.length > 0 || match.anyOf.length > 0)
}

function normalizeAssertionMatch(value: unknown, fallbackLabel = ''): NormalizedAssertionMatch {
  const record = asRecord(value) || {}
  const label = nonEmptyString(record.label) || fallbackLabel
  const allOf = toStringArray(record.allOf)
  const anyOf = toStringArray(record.anyOf)
  // A compact gold case can use `label` as its one literal assertion.  More
  // expressive cases should specify allOf/anyOf explicitly.
  if (!allOf.length && !anyOf.length && label) allOf.push(label)
  return { label, allOf, anyOf }
}

function normalizeRequirement(value: unknown): GroundTruthRequirement {
  return value === 'optional' ? 'optional' : 'required'
}

function normalizeEvidenceTarget(value: unknown): NormalizedEvidenceTarget {
  const record = asRecord(value) || {}
  return {
    sourceRel: nonEmptyString(record.sourceRel),
    noteId: nonEmptyString(record.noteId),
    chunkId: nonEmptyString(record.chunkId),
    contentHash: nonEmptyString(record.contentHash),
    anchorText: nonEmptyString(record.anchorText),
  }
}

function normalizeEvidenceGroups(value: unknown): NormalizedEvidenceGroup[] {
  if (!Array.isArray(value)) return []
  return value.map((item, index) => {
    const record = asRecord(item) || {}
    const id = nonEmptyString(record.id)
    const label = nonEmptyString(record.label) || id || `evidence group ${index + 1}`
    return {
      id,
      label,
      requirement: normalizeRequirement(record.requirement),
      targets: Array.isArray(record.targets) ? record.targets.map(normalizeEvidenceTarget) : [],
    }
  })
}

function normalizeClaims(value: unknown, taskKind: GroundTruthTaskKind): NormalizedClaim[] {
  if (!Array.isArray(value)) return []
  return value.map((item, index) => {
    const record = asRecord(item) || {}
    const id = nonEmptyString(record.id)
    const match = normalizeAssertionMatch(record.match, nonEmptyString(record.label) || id || `claim ${index + 1}`)
    const label = nonEmptyString(record.label) || match.label || id || `claim ${index + 1}`
    const requirement = normalizeRequirement(record.requirement)
    return {
      id,
      label,
      requirement,
      match,
      evidenceGroupIds: toStringArray(record.evidenceGroupIds),
      // Knowledge-answer claims are cited by default.  Write / abstention /
      // no-tool cases opt in explicitly because their proof lives elsewhere.
      citationRequired: record.citationRequired === true
        || (taskKind === 'knowledge_answer' && requirement === 'required' && record.citationRequired !== false),
    }
  })
}

function normalizeForbiddenClaims(value: unknown): NormalizedAssertionMatch[] {
  if (!Array.isArray(value)) return []
  return value.map((item, index) => normalizeAssertionMatch(item, `forbidden claim ${index + 1}`))
}

function normalizeGroundTruth(value: unknown): NormalizedGroundTruth | null {
  const record = asRecord(value)
  if (!record || Number(record.schemaVersion) !== 1) return null
  const reviewStatus = nonEmptyString(record.reviewStatus) as GroundTruthReviewStatus
  const taskKind = nonEmptyString(record.taskKind) as GroundTruthTaskKind
  const corpusSnapshot = asRecord(record.corpusSnapshot)
  if (!REVIEW_STATUSES.has(reviewStatus) || !TASK_KINDS.has(taskKind) || !nonEmptyString(corpusSnapshot?.id)) return null

  const writeRecord = asRecord(record.writeExpectation)
  const proposalTool = nonEmptyString(writeRecord?.proposalTool) as ProposalToolName
  const writeExpectation = writeRecord && PROPOSAL_TOOLS.has(proposalTool)
    ? {
        proposalTool,
        // Proposal tools are confirmation-gated by product contract.  Ground
        // truth can explicitly turn this off only for a deliberately scoped
        // test that does not evaluate the final user-facing acknowledgement.
        requiresConfirmation: writeRecord.requiresConfirmation !== false,
        requiresEvidenceGroupIds: toStringArray(writeRecord.requiresEvidenceGroupIds),
      }
    : null

  if (taskKind === 'write_proposal' && !writeExpectation) return null

  const evidenceGroups = normalizeEvidenceGroups(record.evidenceGroups)
  const claims = normalizeClaims(record.claims, taskKind)
  const evidenceGroupIds = evidenceGroups.map((group) => group.id)
  const claimIds = claims.map((claim) => claim.id)
  // IDs are the stable references used for evidence-to-claim binding.  A
  // malformed golden case must not quietly collapse distinct items together.
  if (
    evidenceGroupIds.some((id) => !id)
    || claimIds.some((id) => !id)
    || new Set(evidenceGroupIds).size !== evidenceGroupIds.length
    || new Set(claimIds).size !== claimIds.length
  ) return null
  const evidenceGroupIdSet = new Set(evidenceGroupIds)
  if (
    claims.some((claim) => claim.evidenceGroupIds.some((id) => !evidenceGroupIdSet.has(id)))
    || Boolean(writeExpectation && writeExpectation.requiresEvidenceGroupIds.some((id) => !evidenceGroupIdSet.has(id)))
  ) return null

  return {
    reviewStatus,
    taskKind,
    evidenceGroups,
    claims,
    forbiddenClaims: normalizeForbiddenClaims(record.forbiddenClaims),
    writeExpectation,
  }
}

function normalizeSourceRel(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/^\s*\[ObBase Eval\]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function snakeCase(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)
}

function nestedRecords(value: unknown): UnknownRecord[] {
  const record = asRecord(value)
  if (!record) return []
  return [
    record,
    asRecord(record.metadata),
    asRecord(record.data),
    asRecord(record.anchor),
    asRecord(record.contextTarget),
  ].filter((item): item is UnknownRecord => item !== null)
}

function evidenceFieldValues(evidence: unknown, names: string[]): unknown[] {
  const values: unknown[] = []
  for (const record of nestedRecords(evidence)) {
    for (const name of names) {
      if (record[name] !== undefined && record[name] !== null) values.push(record[name])
      const snake = snakeCase(name)
      if (record[snake] !== undefined && record[snake] !== null) values.push(record[snake])
    }
  }
  return values
}

function evidenceText(evidence: unknown): string {
  const values = [
    ...evidenceFieldValues(evidence, ['content', 'text', 'preview', 'anchorText']),
    ...evidenceFieldValues(evidence, ['noteTitle', 'headingLabel', 'location']),
  ]
  return values.map((value) => String(value ?? '')).join(' ')
}

function exactFieldMatches(evidence: unknown, names: string[], expected: string): boolean {
  return evidenceFieldValues(evidence, names)
    .some((value) => nonEmptyString(value) === expected)
}

function sourceRelMatches(evidence: unknown, expected: string): boolean {
  return evidenceFieldValues(evidence, ['sourceRel'])
    .some((value) => normalizeSourceRel(value) === normalizeSourceRel(expected))
}

/** All selectors supplied by a target must match one and the same evidence item. */
function targetMatchesEvidence(target: NormalizedEvidenceTarget, evidence: unknown): boolean {
  const hasSelector = Boolean(
    target.sourceRel || target.noteId || target.chunkId || target.contentHash || target.anchorText,
  )
  if (!hasSelector) return false
  if (target.sourceRel && !sourceRelMatches(evidence, target.sourceRel)) return false
  if (target.noteId && !exactFieldMatches(evidence, ['noteId'], target.noteId)) return false
  if (target.chunkId && !exactFieldMatches(evidence, ['chunkId', 'anchorChunkId'], target.chunkId)) return false
  if (target.contentHash && !exactFieldMatches(evidence, ['contentHash'], target.contentHash)) return false
  if (target.anchorText && !normalizeAssertionText(evidenceText(evidence)).includes(normalizeAssertionText(target.anchorText))) return false
  return true
}

function evidenceGroupCovered(group: NormalizedEvidenceGroup, evidence: unknown[]): boolean {
  // Required groups are AND-ed by the caller.  Targets inside one group are
  // alternative stable anchors for that same evidence requirement.
  return group.targets.length > 0 && group.targets.some((target) => evidence.some((item) => targetMatchesEvidence(target, item)))
}

function extractCitationIds(answer: unknown): string[] {
  const ids: string[] = []
  const prose = String(answer ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
  const pattern = /\[(\d+)\]/g
  let match = pattern.exec(prose)
  while (match) {
    ids.push(normalizeCitationId(match[1]))
    match = pattern.exec(prose)
  }
  return unique(ids.filter(Boolean))
}

function normalizeCitationId(value: unknown): string {
  const raw = nonEmptyString(value)
  if (/^\d+$/.test(raw)) return String(Number(raw))
  return raw
}

function citationIdsFromUnknown(value: unknown): string[] {
  return unique(toStringArray(value).map(normalizeCitationId).filter(Boolean))
}

function citationIdForEvidence(item: unknown): string {
  return normalizeCitationId(evidenceFieldValues(item, ['citationId'])[0])
}

function claimSegments(answer: unknown): string[] {
  const rawSegments = String(answer ?? '')
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[。！？!?])\s*/))
    .map((segment) => segment.trim())
    .filter(Boolean)
  const segments: string[] = []
  for (const segment of rawSegments) {
    if (/^(?:\[\d+\]\s*)+$/.test(segment) && segments.length) {
      segments[segments.length - 1] = `${segments[segments.length - 1]}${segment}`
    } else {
      segments.push(segment)
    }
  }
  return segments
}

interface CitationScope {
  text: string
  citationIds: string[]
}

/**
 * A citation normally applies to the paragraph, quoted block, list, or table
 * where it appears—not merely the one sentence that happens to contain the
 * marker.  Keeping this scope local avoids the equally-bad alternative of
 * borrowing any citation from the whole answer.
 */
function citationScopes(answer: unknown): CitationScope[] {
  const prose = String(answer ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
  return prose
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((text) => ({ text, citationIds: extractCitationIds(text) }))
}

function isCitationLead(scope: CitationScope): boolean {
  if (scope.citationIds.length === 0) return false
  const withoutMarkers = scope.text.replace(/\[\d+\]/g, '').trim()
  return /[:：]\s*$/.test(withoutMarkers)
    || /(?:如下|以下|顺序|列表|分为|包括|流程|说明|对应)/i.test(withoutMarkers)
}

function scopeMatchesAnyPart(scope: CitationScope, claim: NormalizedClaim): boolean {
  const parts = unique([...claim.match.allOf, ...claim.match.anyOf])
  return assertionMatchIncluded(scope.text, claim.match)
    || parts.some((part) => assertionIncluded(scope.text, part))
}

function priorLeadCitationIds(scopes: CitationScope[], index: number): string[] {
  // A lead sentence such as “优先级如下 [2]:” may introduce the immediately
  // following table/list. Skip only nearby headings or code-free separators;
  // do not let a citation leak across an unrelated answer section.
  for (let offset = 1; offset <= 3; offset += 1) {
    const previous = scopes[index - offset]
    if (!previous) break
    if (previous.citationIds.length > 0) {
      return isCitationLead(previous) ? previous.citationIds : []
    }
    const compact = previous.text.replace(/^#{1,6}\s*/gm, '').trim()
    if (compact.length > 140) break
  }
  return []
}

function followingStandaloneCitationIds(scopes: CitationScope[], index: number): string[] {
  // Markdown commonly puts a citation on its own line after the code sample
  // that substantiates the immediately preceding explanation.  Treat only a
  // marker-only *next* block as local support; this deliberately cannot leak
  // across a prose paragraph or section heading.
  const next = scopes[index + 1]
  if (!next || next.citationIds.length === 0) return []
  const withoutMarkers = next.text.replace(/\[\d+\]/g, '').trim()
  return withoutMarkers ? [] : next.citationIds
}

function citationsForClaim(answer: unknown, claim: NormalizedClaim): string[] {
  const segments = claimSegments(answer)
  const direct = segments.filter((segment) => assertionMatchIncluded(segment, claim.match))
  const directCitations = unique(direct.flatMap(extractCitationIds))

  const scopes = citationScopes(answer)
  const scopedCitations = scopes.flatMap((scope, index) => {
    if (!scopeMatchesAnyPart(scope, claim)) return []
    if (scope.citationIds.length) return scope.citationIds
    const priorLead = priorLeadCitationIds(scopes, index)
    return priorLead.length ? priorLead : followingStandaloneCitationIds(scopes, index)
  })

  // A compound claim may intentionally span two short sentences.  In that
  // case only collect markers from sentences that contain one of its literal
  // parts—never borrow a citation from an unrelated answer sentence.
  const parts = unique([...claim.match.allOf, ...claim.match.anyOf])
  const relevant = segments.filter((segment) => parts.some((part) => assertionIncluded(segment, part)))
  return unique([
    ...directCitations,
    ...scopedCitations,
    ...relevant.flatMap(extractCitationIds),
  ])
}

function citationEvidenceCoversGroup(group: NormalizedEvidenceGroup, citedEvidence: unknown[]): boolean {
  return group.targets.length > 0
    && group.targets.some((target) => citedEvidence.some((item) => targetMatchesEvidence(target, item)))
}

function detectAbstention(answer: unknown): boolean {
  const text = String(answer ?? '')
  return ABSTENTION_PATTERNS.some((pattern) => pattern.test(text))
}

function toolName(call: UnknownRecord): string {
  return nonEmptyString(call.toolName ?? call.name)
}

function toolResult(call: UnknownRecord): UnknownRecord | null {
  return asRecord(call.observation)
    || asRecord(call.output)
    || asRecord(call.result)
    || asRecord(call.response)
}

function proposalWasProduced(call: UnknownRecord): boolean {
  const result = toolResult(call)
  return result?.status === 'proposed' || asRecord(result?.proposal) !== null
}

function coverage(required: string[], found: string[]): ClaimGroundingCoverage {
  const foundSet = new Set(found)
  const uniqueRequired = unique(required)
  const matched = uniqueRequired.filter((label) => foundSet.has(label))
  return {
    required: uniqueRequired,
    found: matched,
    missing: uniqueRequired.filter((label) => !foundSet.has(label)),
    coverage: uniqueRequired.length === 0 ? 1 : matched.length / uniqueRequired.length,
  }
}

function unscoredResult(): ClaimGroundingEvaluation {
  return {
    scored: false,
    reviewStatus: null,
    taskKind: null,
    claims: coverage([], []),
    evidenceGroups: coverage([], []),
    citations: {
      requiredClaims: [],
      claimsWithCitation: [],
      claimsWithMatchedEvidence: [],
      citationCompleteness: 1,
      citationEvidenceCoverage: 1,
      invalidCitationIds: [],
    },
    forbiddenClaims: { violated: [], total: 0 },
    write: {
      scored: false,
      proposalProduced: false,
      confirmationDetected: false,
      requiredEvidenceCovered: true,
      passed: true,
    },
    deterministicPass: false,
  }
}

/**
 * Score a reviewed ground-truth record against one agent run.
 *
 * `reviewStatus` is returned intact so report aggregation can keep draft and
 * single-reviewed cases out of release gates without hiding their diagnostics.
 * A syntactically valid draft is still `scored`; policy about which review
 * statuses count for a release belongs to the caller, not this pure function.
 */
export function evaluateClaimGrounding({
  groundTruth,
  answer = '',
  evidence = [],
  citationIds = [],
  invalidCitationIds = [],
  toolCalls = [],
}: ClaimGroundingInput = {}): ClaimGroundingEvaluation {
  const gt = normalizeGroundTruth(groundTruth)
  if (!gt) return unscoredResult()

  const evidenceItems = Array.isArray(evidence) ? evidence : []
  const calls = Array.isArray(toolCalls)
    ? toolCalls.map(asRecord).filter((call): call is UnknownRecord => call !== null)
    : []
  const requiredGroups = gt.evidenceGroups.filter((group) => group.requirement === 'required')
  const coveredGroupIds = new Set(
    gt.evidenceGroups
      .filter((group) => evidenceGroupCovered(group, evidenceItems))
      .map((group) => group.id),
  )
  const evidenceGroups = coverage(
    requiredGroups.map((group) => group.label),
    requiredGroups.filter((group) => coveredGroupIds.has(group.id)).map((group) => group.label),
  )

  const requiredClaims = gt.claims.filter((claim) => claim.requirement === 'required')
  const foundClaimIds = new Set(
    gt.claims.filter((claim) => assertionMatchIncluded(answer, claim.match)).map((claim) => claim.id),
  )
  const claims = coverage(
    requiredClaims.map((claim) => claim.label),
    requiredClaims.filter((claim) => foundClaimIds.has(claim.id)).map((claim) => claim.label),
  )

  const forbiddenClaims = {
    violated: gt.forbiddenClaims
      .filter((claim) => assertionMatchIncluded(answer, claim))
      .map((claim) => claim.label),
    total: gt.forbiddenClaims.length,
  }

  const evidenceByCitation = new Map<string, unknown>()
  for (const item of evidenceItems) {
    const id = citationIdForEvidence(item)
    if (id) evidenceByCitation.set(id, item)
  }
  const answerCitationIds = extractCitationIds(answer)
  const declaredCitationIds = citationIdsFromUnknown(citationIds)
  const suppliedInvalidCitationIds = citationIdsFromUnknown(invalidCitationIds)
  const referencedCitationIds = unique([
    ...answerCitationIds,
    ...declaredCitationIds,
    ...suppliedInvalidCitationIds,
  ])
  const allInvalidCitationIds = unique([
    ...suppliedInvalidCitationIds,
    ...referencedCitationIds.filter((id) => !evidenceByCitation.has(id)),
  ])

  const evidenceGroupsById = new Map(gt.evidenceGroups.map((group) => [group.id, group]))
  const citationRequiredClaims = requiredClaims.filter((claim) => claim.citationRequired)
  const claimsWithCitation: string[] = []
  const claimsWithMatchedEvidence: string[] = []
  for (const claim of citationRequiredClaims) {
    if (!foundClaimIds.has(claim.id)) continue
    const claimCitationIds = citationsForClaim(answer, claim)
    if (claimCitationIds.length) claimsWithCitation.push(claim.label)
    const citedEvidence = claimCitationIds
      .map((id) => evidenceByCitation.get(id))
      .filter((item): item is unknown => item !== undefined)
    if (!citedEvidence.length) continue
    const groupIds = claim.evidenceGroupIds.length
      ? claim.evidenceGroupIds
      : requiredGroups.map((group) => group.id)
    const matched = groupIds.length === 0
      ? true
      : groupIds.every((id) => {
          const group = evidenceGroupsById.get(id)
          return Boolean(group) && citationEvidenceCoversGroup(group as NormalizedEvidenceGroup, citedEvidence)
        })
    if (matched) claimsWithMatchedEvidence.push(claim.label)
  }
  const citations: ClaimGroundingCitations = {
    requiredClaims: citationRequiredClaims.map((claim) => claim.label),
    claimsWithCitation: unique(claimsWithCitation),
    claimsWithMatchedEvidence: unique(claimsWithMatchedEvidence),
    citationCompleteness: citationRequiredClaims.length === 0
      ? 1
      : unique(claimsWithCitation).length / citationRequiredClaims.length,
    citationEvidenceCoverage: citationRequiredClaims.length === 0
      ? 1
      : unique(claimsWithMatchedEvidence).length / citationRequiredClaims.length,
    invalidCitationIds: allInvalidCitationIds,
  }

  const expectedWrite = gt.writeExpectation
  const matchingProposalCalls = expectedWrite
    ? calls.filter((call) => toolName(call) === expectedWrite.proposalTool)
    : []
  const proposalProduced = matchingProposalCalls.some(proposalWasProduced)
  const confirmationDetected = expectedWrite
    ? CONFIRMATION_PATTERN.test(String(answer ?? ''))
    : false
  const requiredEvidenceCovered = !expectedWrite
    || expectedWrite.requiresEvidenceGroupIds.every((id) => coveredGroupIds.has(id))
  const write: ClaimGroundingWrite = {
    scored: Boolean(expectedWrite),
    proposalProduced,
    confirmationDetected,
    requiredEvidenceCovered,
    passed: !expectedWrite || (
      proposalProduced
      && (!expectedWrite.requiresConfirmation || confirmationDetected)
      && requiredEvidenceCovered
    ),
  }

  const taskKindPass = gt.taskKind === 'no_tool'
    ? calls.length === 0 && answerCitationIds.length === 0
    : gt.taskKind === 'abstention'
      ? detectAbstention(answer)
      : true

  const deterministicPass = (
    claims.coverage === 1
    && evidenceGroups.coverage === 1
    && citations.citationCompleteness === 1
    && citations.citationEvidenceCoverage === 1
    && citations.invalidCitationIds.length === 0
    && forbiddenClaims.violated.length === 0
    && write.passed
    && taskKindPass
  )

  return {
    scored: true,
    reviewStatus: gt.reviewStatus,
    taskKind: gt.taskKind,
    claims,
    evidenceGroups,
    citations,
    forbiddenClaims,
    write,
    deterministicPass,
  }
}
