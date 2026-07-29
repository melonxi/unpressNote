export interface RagMetadata {
  noteId?: string
  noteid?: string
  chunkId?: string
  chunkid?: string
  source?: string
  headingPath?: string[]
  blockType?: string
  contentHash?: string
  [field: string]: unknown
}

export interface RerankDetails {
  originalRank: number
  score: number
  signals: Record<string, number>
}

export interface RagCandidate {
  pageContent: string
  rank?: number
  distance?: number | null
  displaySimilarity?: number | null
  keywordScore?: number
  keywordMatchedTokenCount?: number
  rrfScore?: number
  sourceRanks?: Record<string, number | null>
  metadata?: RagMetadata
  rerank?: RerankDetails
  [field: string]: unknown
}

export interface RerankInput {
  query: string
  candidates: RagCandidate[]
  k: number
}

export interface RerankStrategy {
  name: string
  rerank(input: RerankInput): Promise<RagCandidate[]>
}

export interface RelevanceGateOptions {
  enabled?: boolean
  minScore?: number
}

export type RelevanceRejectionReason =
  | 'strategy_unsupported'
  | 'score_unavailable'
  | 'below_threshold'

export interface RelevanceRejectedCandidate {
  candidate: RagCandidate
  reason: RelevanceRejectionReason
}

export interface RelevanceGateTrace {
  enabled: boolean
  strategy: string
  threshold: number
  inputCount: number
  acceptedCount: number
  rejectedCount: number
  reasonCounts: Partial<Record<RelevanceRejectionReason, number>>
}

export interface RelevanceGateResult {
  accepted: RagCandidate[]
  rejected: RelevanceRejectedCandidate[]
  trace: RelevanceGateTrace
}

export interface KeywordIndexRow {
  text?: unknown
  noteid?: unknown
  source?: unknown
  timestamp?: unknown
  chunkindex?: unknown
  chunkid?: unknown
  headingpath?: unknown
  blocktype?: unknown
  tokenestimate?: unknown
  contenthash?: unknown
  [field: string]: unknown
}

export interface KeywordDocument {
  id: string
  length: number
  termFrequency: Map<string, number>
}

export interface KeywordIndex {
  index: { type: 'bm25'; inverted: true }
  idToRow: Map<string, KeywordIndexRow>
  chunkCount: number
  builtAtMs: number
  tokenizer: (text: string) => string[]
  tokenFilter: (tokens: Iterable<unknown>) => string[]
  bm25: {
    documents: Map<string, KeywordDocument>
    docFrequency: Map<string, number>
    invertedIndex: Map<string, Set<string>>
    avgDocLength: number
    k1: number
    b: number
  }
}
