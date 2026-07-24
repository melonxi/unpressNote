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
  displaySimilarity?: number
  rrfScore?: number
  sourceRanks?: Record<string, number>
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
