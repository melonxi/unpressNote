import type { RagCandidate, RerankInput, RerankStrategy } from './types'

type RerankCandidates = (input: RerankInput) => Promise<RagCandidate[]>

const { rerankCandidates } = require('./reranker') as { rerankCandidates: RerankCandidates }

function createHeuristicStrategy(): RerankStrategy {
  return {
    name: 'heuristic',
    rerank({ query, candidates, k }) {
      return rerankCandidates({ query, candidates, k })
    },
  }
}

async function applyRerankStrategy({ strategy, query, candidates, k }: { strategy?: RerankStrategy | null; query: string; candidates: RagCandidate[]; k: number }): Promise<RagCandidate[]> {
  if (!strategy || typeof strategy.rerank !== 'function') {
    throw new Error('rerankStrategy is missing a rerank() function')
  }
  return strategy.rerank({ query, candidates, k })
}

export { createHeuristicStrategy, applyRerankStrategy }
