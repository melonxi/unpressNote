const { rerankCandidates } = require('./reranker')

function createHeuristicStrategy() {
  return {
    name: 'heuristic',
    async rerank({ query, candidates, k }) {
      return rerankCandidates({ query, candidates, k })
    },
  }
}

async function applyRerankStrategy({ strategy, query, candidates, k }) {
  if (!strategy || typeof strategy.rerank !== 'function') {
    throw new Error('rerankStrategy is missing a rerank() function')
  }
  return strategy.rerank({ query, candidates, k })
}

module.exports = { createHeuristicStrategy, applyRerankStrategy }
