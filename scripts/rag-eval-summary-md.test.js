const test = require('node:test')
const assert = require('node:assert/strict')

const { renderMarkdownSummary } = require('./rag-eval-summary-md')

function makeSummary(overrides = {}) {
  return {
    questions: 22,
    scoredQuestions: 21,
    unscoredQuestions: 1,
    byRetriever: {
      vector: { hitRateAtK: 0.85, recallAtK: 0.82, mrr: 0.71, answerReadiness: { answerReadyRate: 0.66, pointCoverage: 0.74 }, latency: { p50Ms: 38, p95Ms: 52 } },
      hybrid: { hitRateAtK: 0.92, recallAtK: 0.88, mrr: 0.79, answerReadiness: { answerReadyRate: 0.71, pointCoverage: 0.80 }, latency: { p50Ms: 47, p95Ms: 64 } },
      'hybrid-rerank': { hitRateAtK: 0.95, recallAtK: 0.91, mrr: 0.84, answerReadiness: { answerReadyRate: 0.78, pointCoverage: 0.86 }, latency: { p50Ms: 51, p95Ms: 70 } },
      'hybrid-cross-rerank': { hitRateAtK: 0.95, recallAtK: 0.91, mrr: 0.86, answerReadiness: { answerReadyRate: 0.79, pointCoverage: 0.87 }, latency: { p50Ms: 660, p95Ms: 1480 } },
      'multi-query': { hitRateAtK: 0.93, recallAtK: 0.90, mrr: 0.82, answerReadiness: { answerReadyRate: 0.74, pointCoverage: 0.83 }, latency: { p50Ms: 58, p95Ms: 89 } },
      'multi-query-cross-rerank': { hitRateAtK: 0.95, recallAtK: 0.92, mrr: 0.88, answerReadiness: { answerReadyRate: 0.80, pointCoverage: 0.88 }, latency: { p50Ms: 690, p95Ms: 1520 } },
    },
    byCategory: {
      A: { questionCount: 3, byRetriever: { vector: { mrr: 1.00 }, hybrid: { mrr: 1.00 }, 'hybrid-rerank': { mrr: 1.00 }, 'hybrid-cross-rerank': { mrr: 1.00 }, 'multi-query': { mrr: 1.00 }, 'multi-query-cross-rerank': { mrr: 1.00 } } },
      F: {
        questionCount: 3,
        byRetriever: {
          vector: { mrr: 0.33 }, hybrid: { mrr: 0.45 },
          'hybrid-rerank': { mrr: 0.50 }, 'hybrid-cross-rerank': { mrr: 0.68 },
          'multi-query': { mrr: 0.62 }, 'multi-query-cross-rerank': { mrr: 0.79 },
        },
      },
      G: {
        questionCount: 3,
        byRetriever: { 'hybrid-rerank': { mrr: 0.22 } },
        byRetrieverRewritten: { 'hybrid-rerank': { mrr: 0.85 } },
      },
    },
    expectations: [
      {
        name: 'A1 cross-encoder lift on F class', category: 'F', metric: 'MRR',
        left: { retriever: 'hybrid-rerank', value: 0.50 },
        right: { retriever: 'hybrid-cross-rerank', value: 0.68 },
        delta: 0.18, winner: 'right', expectation: 'right', met: true,
      },
      {
        name: 'A2 rewrite recovery on G class', category: 'G', metric: 'MRR',
        left: { retriever: 'hybrid-rerank', value: 0.22, variant: 'original' },
        right: { retriever: 'hybrid-rerank', value: 0.85, variant: 'rewritten' },
        delta: 0.63, winner: 'right', expectation: 'right', met: true,
      },
      {
        name: 'A3 multi-query lift on E ∪ F class', categories: ['E', 'F'], metric: 'MRR',
        left: { retriever: 'hybrid', value: 0.50 },
        right: { retriever: 'multi-query', value: 0.70 },
        delta: 0.20, winner: 'right', expectation: 'right', met: true,
      },
    ],
    deltas: [],
    wins: null,
    ...overrides,
  }
}

test('renderMarkdownSummary: produces 4 top-level sections', () => {
  const md = renderMarkdownSummary({ generatedAt: '2026-05-08T00:00:00.000Z', summary: makeSummary() })
  assert.match(md, /^# RAG Eval Summary/m)
  assert.match(md, /^## Overall/m)
  assert.match(md, /^## By category/m)
  assert.match(md, /^## A1 \/ A2 \/ A3 \/ A4 expectations/m)
  assert.match(md, /^## Top per-question/m)
})

test('renderMarkdownSummary: overall table includes all 6 retriever rows', () => {
  const md = renderMarkdownSummary({ generatedAt: '2026-05-08T00:00:00.000Z', summary: makeSummary() })
  assert.match(md, /\| vector\s+\|/)
  assert.match(md, /\| hybrid\s+\|/)
  assert.match(md, /\| hybrid-rerank\s+\|/)
  assert.match(md, /\| hybrid-cross-rerank\s+\|/)
  assert.match(md, /\| multi-query\s+\|/)
  assert.match(md, /\| multi-query-cross-rerank\s+\|/)
})

test('renderMarkdownSummary: category MRR matrix lists categories present in summary', () => {
  const md = renderMarkdownSummary({ generatedAt: '2026-05-08T00:00:00.000Z', summary: makeSummary() })
  assert.match(md, /A \(3\)/)
  assert.match(md, /F \(3\)/)
})

test('renderMarkdownSummary: G class row references original vs rewritten', () => {
  const md = renderMarkdownSummary({ generatedAt: '2026-05-08T00:00:00.000Z', summary: makeSummary() })
  assert.match(md, /G.*original.*rewritten|original.*rewritten.*G/s)
})

test('renderMarkdownSummary: each expectation row marks met or counter-example', () => {
  const md = renderMarkdownSummary({ generatedAt: '2026-05-08T00:00:00.000Z', summary: makeSummary() })
  assert.match(md, /A1.*met.*✅/s)
  assert.match(md, /A2.*met.*✅/s)
  assert.match(md, /A3.*met.*✅/s)
})

test('renderMarkdownSummary: counter-example expectation shows ❌', () => {
  const summary = makeSummary({
    expectations: [
      {
        name: 'A1 cross-encoder lift on F class', category: 'F', metric: 'MRR',
        left: { retriever: 'hybrid-rerank', value: 0.70 },
        right: { retriever: 'hybrid-cross-rerank', value: 0.60 },
        delta: -0.10, winner: 'left', expectation: 'right', met: false,
      },
    ],
  })
  const md = renderMarkdownSummary({ generatedAt: '2026-05-08T00:00:00.000Z', summary })
  assert.match(md, /A1.*❌/s)
})

test('renderMarkdownSummary: handles n/a cells when retriever metrics missing', () => {
  const summary = makeSummary()
  delete summary.byRetriever.vector
  const md = renderMarkdownSummary({ generatedAt: '2026-05-08T00:00:00.000Z', summary })
  assert.doesNotMatch(md, /\| vector\s+\|/)
})
