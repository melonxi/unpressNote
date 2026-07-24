export interface RagCandidate {
  pageContent: string
  rank?: number
  metadata?: Record<string, unknown>
  rerank?: Record<string, unknown>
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
