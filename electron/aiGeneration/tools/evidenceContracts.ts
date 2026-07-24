import crypto from 'node:crypto'

import type {
  AnswerPolicy,
  EvidenceItem,
  EvidenceItemInput,
  EvidenceItemNormalizationOptions,
  EvidenceKeyInput,
  EvidenceStatus,
  KnowledgeScopeInput,
  KnowledgeScopeKind,
  NormalizeScopeOptions,
  NormalizedKnowledgeScope,
} from '../../../src/types/evidence'

export const EVIDENCE_STATE_SCHEMA_VERSION = 1
export const KNOWLEDGE_TOOL_RESULT_SCHEMA_VERSION = 1

export const ANSWER_POLICIES = new Set<AnswerPolicy>([
  'answer_from_evidence',
  'answer_supported_parts_only',
  'abstain_no_evidence',
])

export const EVIDENCE_STATUSES = new Set<EvidenceStatus>(['sufficient', 'partial', 'no_evidence'])

export function normalizeString(value: unknown): string {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue)
  if (!value || typeof value !== 'object') return value
  const record = value as Record<string, unknown>
  return Object.fromEntries(Object.keys(record).sort().map((key) => [key, stableValue(record[key])]))
}

export function hashStable(value: unknown): string {
  return crypto.createHash('sha256')
    .update(JSON.stringify(stableValue(value)) as string)
    .digest('hex')
    .slice(0, 24)
}

export function normalizeScope({ noteIdHint = null, scope = null }: NormalizeScopeOptions = {}): NormalizedKnowledgeScope {
  const input: KnowledgeScopeInput = scope && typeof scope === 'object' ? scope : {}
  const documentIds = Array.isArray(input.documentIds)
    ? [...new Set(input.documentIds.map(normalizeString).filter(Boolean))].sort()
    : []
  const noteId = normalizeString(input.noteId || noteIdHint) || null
  const kind: KnowledgeScopeKind = input.kind === 'document_set'
    ? 'document_set'
    : noteId
      ? 'note'
      : 'knowledge_base'
  const normalized: Omit<NormalizedKnowledgeScope, 'scopeHash'> = {
    schemaVersion: 1 as const,
    kind,
    ...(noteId ? { noteId } : {}),
    ...(documentIds.length ? { documentIds } : {}),
    excludeTrash: input.excludeTrash !== false,
    requireKnowledgeBase: input.requireKnowledgeBase !== false,
    ...(normalizeString(input.corpusRevision) ? { corpusRevision: normalizeString(input.corpusRevision) } : {}),
  }
  return { ...normalized, scopeHash: hashStable(normalized) }
}

export function scopeAllowsNote(scope: NormalizedKnowledgeScope | null | undefined, noteId: unknown): boolean {
  const normalizedNoteId = normalizeString(noteId)
  if (!normalizedNoteId) return false
  if (scope?.kind === 'note') return normalizedNoteId === scope.noteId
  if (scope?.kind === 'document_set') return Array.isArray(scope.documentIds) && scope.documentIds.includes(normalizedNoteId)
  return true
}

export function evidenceKey(item: EvidenceKeyInput = {}): string {
  return hashStable({
    noteId: normalizeString(item.noteId),
    chunkId: normalizeString(item.chunkId),
    contentHash: normalizeString(item.contentHash),
    sectionId: normalizeString(item.sectionId),
    excerptStart: Number.isFinite(Number(item.excerptStart)) ? Number(item.excerptStart) : null,
    excerptEnd: Number.isFinite(Number(item.excerptEnd)) ? Number(item.excerptEnd) : null,
    content: normalizeString(item.content || item.preview),
  })
}

export function normalizeEvidenceItem(
  item: EvidenceItemInput = {},
  { citationId, sourceTool = null, attemptId = null, scopeHash = null }: EvidenceItemNormalizationOptions = {},
): EvidenceItem {
  const normalized: EvidenceItem = {
    ...item,
    citationId: Number(citationId),
    noteId: normalizeString(item.noteId),
    chunkId: normalizeString(item.chunkId),
    headingPath: Array.isArray(item.headingPath) ? item.headingPath.map(normalizeString).filter(Boolean) : [],
    content: String(item.content ?? item.preview ?? ''),
    ...(sourceTool ? { sourceTool } : {}),
    ...(attemptId ? { attemptId } : {}),
    ...(scopeHash ? { scopeHash } : {}),
  }
  return normalized
}

export function isAnswerPolicy(value: unknown): value is AnswerPolicy {
  return typeof value === 'string' && ANSWER_POLICIES.has(value as AnswerPolicy)
}

export function isEvidenceStatus(value: unknown): value is EvidenceStatus {
  return typeof value === 'string' && EVIDENCE_STATUSES.has(value as EvidenceStatus)
}

export function normalizeAnswerPolicy(
  policy: unknown,
  fallback: AnswerPolicy = 'answer_supported_parts_only',
): AnswerPolicy {
  return isAnswerPolicy(policy) ? policy : fallback
}

export function normalizeEvidenceStatus(
  status: unknown,
  fallback: EvidenceStatus = 'partial',
): EvidenceStatus {
  return isEvidenceStatus(status) ? status : fallback
}
