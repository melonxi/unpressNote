const {
  readProfile,
  compareProfile,
} = require('../electron/embedding/indexProfile')

function validateQuestion(question, index) {
  const prefix = `Question at index ${index}`

  if (!question || typeof question !== 'object' || Array.isArray(question)) {
    throw new Error(`${prefix} must be an object`)
  }
  if (!question.id || typeof question.id !== 'string') {
    throw new Error(`${prefix} must have string id`)
  }
  if (!question.question || typeof question.question !== 'string') {
    throw new Error(`${prefix} must have string question`)
  }
  if (!Array.isArray(question.expectedNoteIds)) {
    throw new Error(`${prefix} must have expectedNoteIds array`)
  }
  if (!Array.isArray(question.expectedChunkIds)) {
    throw new Error(`${prefix} must have expectedChunkIds array`)
  }
  if (typeof question.mustCite !== 'boolean') {
    throw new Error(`${prefix} must have boolean mustCite`)
  }
  if (question.expectedAnswerPoints !== undefined) {
    const ok = Array.isArray(question.expectedAnswerPoints)
      && question.expectedAnswerPoints.every((p) => typeof p === 'string')
    if (!ok) {
      throw new Error(`${prefix} expectedAnswerPoints must be an array of strings`)
    }
  }
}

function validateQuestions(questions) {
  if (!Array.isArray(questions)) {
    throw new Error('questions fixture must be an array')
  }
  questions.forEach(validateQuestion)
}

function resolveConfigFromEnv(env = process.env) {
  const vectorStoreDirectory = env.AIDOC_RAG_VECTOR_STORE
  if (!vectorStoreDirectory) {
    throw new Error(
      'AIDOC_RAG_VECTOR_STORE is required for real retrieval eval.\n' +
      'Example:\n' +
      '  AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" npm run eval:rag:retrieval'
    )
  }
  return {
    vectorStoreDirectory,
    questionsPath: env.AIDOC_RAG_EVAL_QUESTIONS || 'docs/rag/eval/baseline-questions.json',
    reportPath: env.AIDOC_RAG_EVAL_REPORT || 'docs/rag/eval/latest-report.json',
    embedding: {
      interfaceType: 'ollama',
      model: env.OLLAMA_EMBEDDING_MODEL || 'bge-m3',
      baseUrl: env.OLLAMA_BASE_URL || 'http://localhost:11434',
    },
    k: 5,
  }
}

function buildProfileMismatchMessage(reasons, vectorStoreDirectory) {
  return (
    'Existing LanceDB rag_vectors index profile does not match the current embedding configuration:\n' +
    `${reasons.map((r) => `  - ${r}`).join('\n')}\n` +
    'Delete the directory below and restart the app to rebuild:\n' +
    `  ${vectorStoreDirectory}`
  )
}

function assertEvalProfileMatchesIndex({ vectorStoreDirectory, embedding, embeddingDim }) {
  const stored = readProfile(vectorStoreDirectory)
  if (!stored) {
    throw new Error(
      `RAG index profile was not found at ${vectorStoreDirectory}/index-profile.json.\n` +
      'Open the app and rebuild/reindex notes before running retrieval evaluation.'
    )
  }
  const current = {
    schemaVersion: stored.schemaVersion,
    embeddingProvider: embedding.interfaceType,
    embeddingModel: embedding.model,
    embeddingDim,
  }
  const cmp = compareProfile(stored, current)
  if (!cmp.match) {
    throw new Error(buildProfileMismatchMessage(cmp.reasons, vectorStoreDirectory))
  }
  return stored
}

function buildReport({ generatedAt, config, perQuestion, traces, summary }) {
  return {
    generatedAt,
    config: {
      k: config.k,
      vectorStoreDirectory: config.vectorStoreDirectory,
      embedding: {
        provider: config.embedding.interfaceType,
        model: config.embedding.model,
        baseUrl: config.embedding.baseUrl,
      },
    },
    summary,
    results: perQuestion.map((m, index) => {
      const trace = traces[index]
      return {
        id: m.id,
        question: trace ? trace.query : null,
        metrics: {
          scored: m.scored,
          relevanceType: m.relevanceType,
          hit: m.hit,
          recallAtK: m.recallAtK,
          mrr: m.mrr,
          firstRelevantRank: m.firstRelevantRank,
          expectedCount: m.expectedCount,
          retrievedRelevantCount: m.retrievedRelevantCount,
          missingExpectedChunkIds: m.missingExpectedChunkIds,
          missingExpectedNoteIds: m.missingExpectedNoteIds,
        },
        trace: trace ? {
          traceId: trace.traceId,
          timings: trace.timings,
          candidates: trace.candidates,
        } : null,
      }
    }),
  }
}

function formatNumber(value) {
  if (value == null) return 'n/a'
  return Number(value).toFixed(2)
}

function formatLatency(value) {
  if (value == null) return 'n/a'
  return `${value}ms`
}

function formatTerminalSummary(summary, reportPath) {
  return [
    'RAG Retrieval Eval',
    `Questions: ${summary.questions}`,
    `Scored: ${summary.scoredQuestions}`,
    `Unscored: ${summary.unscoredQuestions}`,
    `Hit@5: ${formatNumber(summary.hitRateAtK)}`,
    `Recall@5: ${formatNumber(summary.recallAtK)}`,
    `MRR: ${formatNumber(summary.mrr)}`,
    `Latency p50/p95: ${formatLatency(summary.latency.p50Ms)} / ${formatLatency(summary.latency.p95Ms)}`,
    `Report: ${reportPath}`,
  ].join('\n')
}

function computeWinner(byRetriever) {
  const v = byRetriever.vector
  const h = byRetriever.hybrid
  if (!v || !h) return null
  if (!v.scored && !h.scored) return 'unscored'
  if (!v.hit && !h.hit) return 'bothMiss'
  if (v.hit && !h.hit) return 'vector'
  if (!v.hit && h.hit) return 'hybrid'
  if (v.mrr === h.mrr) return 'tie'
  return v.mrr > h.mrr ? 'vector' : 'hybrid'
}

function computeDeltas(byRetrieverSummary) {
  const v = byRetrieverSummary.vector
  const h = byRetrieverSummary.hybrid
  if (!v || !h) return []
  if (
    v.hitRateAtK == null || v.recallAtK == null || v.mrr == null ||
    h.hitRateAtK == null || h.recallAtK == null || h.mrr == null
  ) {
    return [null]
  }
  return [{
    from: 'vector',
    to: 'hybrid',
    hitRateAtK: h.hitRateAtK - v.hitRateAtK,
    recallAtK: h.recallAtK - v.recallAtK,
    mrr: h.mrr - v.mrr,
  }]
}

module.exports = {
  validateQuestion,
  validateQuestions,
  resolveConfigFromEnv,
  assertEvalProfileMatchesIndex,
  buildReport,
  formatTerminalSummary,
  computeWinner,
  computeDeltas,
}
