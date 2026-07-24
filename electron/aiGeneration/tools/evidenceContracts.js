const crypto = require('node:crypto')

const EVIDENCE_STATE_SCHEMA_VERSION = 1
const KNOWLEDGE_TOOL_RESULT_SCHEMA_VERSION = 1

const ANSWER_POLICIES = new Set([
  'answer_from_evidence',
  'answer_supported_parts_only',
  'abstain_no_evidence',
])

const EVIDENCE_STATUSES = new Set(['sufficient', 'partial', 'no_evidence'])

function normalizeString(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]))
}

function hashStable(value) {
  return crypto.createHash('sha256')
    .update(JSON.stringify(stableValue(value)))
    .digest('hex')
    .slice(0, 24)
}

function normalizeScope({ noteIdHint = null, scope = null } = {}) {
  const input = scope && typeof scope === 'object' ? scope : {}
  const documentIds = Array.isArray(input.documentIds)
    ? [...new Set(input.documentIds.map(normalizeString).filter(Boolean))].sort()
    : []
  const noteId = normalizeString(input.noteId || noteIdHint) || null
  const kind = input.kind === 'document_set'
    ? 'document_set'
    : noteId
      ? 'note'
      : 'knowledge_base'
  const normalized = {
    schemaVersion: 1,
    kind,
    ...(noteId ? { noteId } : {}),
    ...(documentIds.length ? { documentIds } : {}),
    excludeTrash: input.excludeTrash !== false,
    requireKnowledgeBase: input.requireKnowledgeBase !== false,
    ...(normalizeString(input.corpusRevision) ? { corpusRevision: normalizeString(input.corpusRevision) } : {}),
  }
  return { ...normalized, scopeHash: hashStable(normalized) }
}

function scopeAllowsNote(scope, noteId) {
  const normalizedNoteId = normalizeString(noteId)
  if (!normalizedNoteId) return false
  if (scope?.kind === 'note') return normalizedNoteId === scope.noteId
  if (scope?.kind === 'document_set') return Array.isArray(scope.documentIds) && scope.documentIds.includes(normalizedNoteId)
  return true
}

function evidenceKey(item = {}) {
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

function normalizeEvidenceItem(item = {}, { citationId, sourceTool = null, attemptId = null, scopeHash = null } = {}) {
  const normalized = {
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

function normalizeAnswerPolicy(policy, fallback = 'answer_supported_parts_only') {
  return ANSWER_POLICIES.has(policy) ? policy : fallback
}

function normalizeEvidenceStatus(status, fallback = 'partial') {
  return EVIDENCE_STATUSES.has(status) ? status : fallback
}

module.exports = {
  ANSWER_POLICIES,
  EVIDENCE_STATE_SCHEMA_VERSION,
  EVIDENCE_STATUSES,
  KNOWLEDGE_TOOL_RESULT_SCHEMA_VERSION,
  evidenceKey,
  hashStable,
  normalizeAnswerPolicy,
  normalizeEvidenceItem,
  normalizeEvidenceStatus,
  normalizeScope,
  normalizeString,
  scopeAllowsNote,
}
