/**
 * Evidence/RAG contract shared between Electron tool implementations (typed
 * via JSDoc ahead of P6/P7) and renderer consumers (typed natively).
 *
 * These describe the normalized output of `electron/aiGeneration/tools/
 * evidenceContracts.js`; the normalizer remains the runtime source of truth.
 */

export type AnswerPolicy =
  | 'answer_from_evidence'
  | 'answer_supported_parts_only'
  | 'abstain_no_evidence'

export type EvidenceStatus = 'sufficient' | 'partial' | 'no_evidence'

export type KnowledgeScopeKind = 'note' | 'document_set' | 'knowledge_base'

export interface KnowledgeScopeInput {
  noteId?: string | null
  documentIds?: unknown[]
  kind?: string
  excludeTrash?: boolean
  requireKnowledgeBase?: boolean
  corpusRevision?: string | null
}

export interface NormalizeScopeOptions {
  noteIdHint?: string | null
  scope?: KnowledgeScopeInput | null
}

export interface NormalizedKnowledgeScope {
  schemaVersion: 1
  kind: KnowledgeScopeKind
  noteId?: string
  documentIds?: string[]
  excludeTrash: boolean
  requireKnowledgeBase: boolean
  corpusRevision?: string
  scopeHash: string
}

export interface EvidenceKeyInput {
  noteId?: unknown
  chunkId?: unknown
  contentHash?: unknown
  sectionId?: unknown
  excerptStart?: unknown
  excerptEnd?: unknown
  content?: unknown
  preview?: unknown
}

export interface EvidenceItemInput {
  noteId?: unknown
  chunkId?: unknown
  headingPath?: unknown
  content?: unknown
  preview?: unknown
  [field: string]: unknown
}

export interface EvidenceItemNormalizationOptions {
  citationId?: number | string
  sourceTool?: string | null
  attemptId?: string | null
  scopeHash?: string | null
}

export interface EvidenceItem {
  citationId: number
  noteId: string
  chunkId: string
  headingPath: string[]
  content: string
  sourceTool?: string
  attemptId?: string
  scopeHash?: string
  [field: string]: unknown
}
