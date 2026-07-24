#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import type { RagCandidate, RerankStrategy } from '../electron/rag/retrieval/types'
import type {
  EvalCategory,
  EvaluationQuestion,
  PerQuestionRetrievalResult,
  PerRetrieverResult,
} from './rag-eval-types'
import {
  aggregateByCategory,
  assertEvalProfileMatchesIndex,
  buildExpectations,
  buildReport,
  buildTopPerQuestionDeltas,
  computeDeltas,
  computeWinner,
  formatTerminalSummary,
  getCategory,
  resolveConfigFromEnv,
  validateQuestions,
  type RetrievalSummary,
  type RetrieverSummary,
} from './rag-eval-retrieval-lib'

type UnknownRecord = Record<string, unknown>
type RetrievalTrace = UnknownRecord & {
  timings?: { totalMs?: number; [key: string]: number | undefined }
  candidates?: unknown[]
}
type RetrievalResult = { candidates: RagCandidate[]; trace: RetrievalTrace }
type PerQuestionResult = PerQuestionRetrievalResult & { category: EvalCategory }

const { configureQuietNativeLogging } = require('./rag-eval-native-logging')
configureQuietNativeLogging(process.env)

const lancedb = require('@lancedb/lancedb')

const { createShutdownGuard } = require('./eval-shutdown-guard')
const { setupEvalInferenceClient } = require('./eval-inference-helper')
const { RAG_TABLE_NAME } = require('../electron/embedding/ragVectorIndex')
const { retrieveVectorCandidates } = require('../electron/rag/retrieval/vectorRetriever')
const {
  buildKeywordIndex,
  retrieveKeywordCandidates,
} = require('../electron/rag/retrieval/keywordRetriever')
const { readRowsForNoteFiltered } = require('../electron/rag/chunkCache')
const {
  expandCandidates,
  normalizeRows,
} = require('../electron/rag/retrieval/contextExpander')
const {
  HYBRID_OVERFETCH,
  HYBRID_RRF_C,
  rrfFuse,
  composeHybridTrace,
} = require('../electron/rag/retrieval/hybridRetriever')
const {
  rerankCandidates,
  composeRerankTrace,
} = require('../electron/rag/retrieval/reranker')
const {
  retrieveMultiQuery,
} = require('../electron/rag/retrieval/multiQueryRetriever')
const {
  createHeuristicStrategy,
} = require('../electron/rag/retrieval/rerankStrategy')
const {
  computeQuestionMetrics,
  aggregateMetrics,
} = require('../electron/rag/retrieval/retrievalMetrics')
const {
  computeAnswerReadiness,
  aggregateAnswerReadiness,
} = require('../electron/rag/retrieval/answerReadiness')
const { renderMarkdownSummary } = require('./rag-eval-summary-md')

const shutdownGuard = createShutdownGuard()

function readQuestions(questionsPath: string): unknown {
  const absolute = path.isAbsolute(questionsPath) ? questionsPath : path.join(process.cwd(), questionsPath)
  return JSON.parse(fs.readFileSync(absolute, 'utf8'))
}

function ensureReportDir(reportPath: string): string {
  const absolute = path.isAbsolute(reportPath) ? reportPath : path.join(process.cwd(), reportPath)
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  return absolute
}

function writeReport(reportPath: string, report: unknown): string {
  const absolute = ensureReportDir(reportPath)
  try {
    fs.writeFileSync(absolute, `${JSON.stringify(report, null, 2)}\n`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`Failed to write RAG eval report at ${reportPath}: ${message}`)
  }
  return absolute
}

async function main(): Promise<void> {
  const config = resolveConfigFromEnv(process.env)
  const questions = readQuestions(config.questionsPath)
  validateQuestions(questions)

  const { embeddings, shutdown, manifest } = await setupEvalInferenceClient()
  shutdownGuard.setShutdown(shutdown)
  config.embedding = {
    interfaceType: 'transformers',
    model: 'bge-m3',
    dtype: manifest.embed.dtype,
    revision: manifest.embed.revision,
  }

  const probeVector = await embeddings.embedQuery('rag eval probe')
  const embeddingDim = probeVector.length

  assertEvalProfileMatchesIndex({
    vectorStoreDirectory: config.vectorStoreDirectory,
    embedding: config.embedding,
    embeddingDim,
  })

  const db = await lancedb.connect(config.vectorStoreDirectory)
  const tableNames = await db.tableNames()
  if (!tableNames.includes(RAG_TABLE_NAME)) {
    throw new Error(
      `RAG vector table ${RAG_TABLE_NAME} was not found in ${config.vectorStoreDirectory}.\n` +
      'Index notes in the app before running retrieval evaluation.'
    )
  }
  const table = await db.openTable(RAG_TABLE_NAME)

  const hasRetriever = (name: string): boolean => config.retrievers.includes(name)
  const wantHybrid = hasRetriever('hybrid')
  const wantHybridRerank = hasRetriever('hybrid-rerank')
  const wantHybridRerankExpand = hasRetriever('hybrid-rerank+expand')
  const wantHybridCrossRerank = hasRetriever('hybrid-cross-rerank')
  const wantHybridCrossRerankExpand = hasRetriever('hybrid-cross-rerank+expand')
  const wantMultiQuery = hasRetriever('multi-query')
  const wantMultiQueryExpand = hasRetriever('multi-query+expand')
  const wantMultiQueryCrossRerank = hasRetriever('multi-query-cross-rerank')
  const wantMultiQueryCrossRerankExpand = hasRetriever('multi-query-cross-rerank+expand')
  const wantVector = hasRetriever('vector')

  const needsKeywordIndex = (
    wantHybrid || wantHybridRerank || wantHybridRerankExpand
    || wantHybridCrossRerank || wantHybridCrossRerankExpand
    || wantMultiQuery || wantMultiQueryExpand
    || wantMultiQueryCrossRerank || wantMultiQueryCrossRerankExpand
  )
  const keywordIndex = needsKeywordIndex ? await buildKeywordIndex({ table }) : null

  let crossEncoderStrategy: RerankStrategy | null = null
  if (
    wantHybridCrossRerank || wantHybridCrossRerankExpand
    || wantMultiQueryCrossRerank || wantMultiQueryCrossRerankExpand
  ) {
    const { createCrossEncoderStrategy } = require('../electron/rag/retrieval/crossEncoderReranker')
    const { createCrossEncoderScoreFn } = require('../electron/rag/retrieval/crossEncoderModel')
    const scoreFn = createCrossEncoderScoreFn({ app: null })
    crossEncoderStrategy = createCrossEncoderStrategy({ scoreFn })
  }

  const perQuestion: PerQuestionResult[] = []
  const latenciesByRetriever: Record<string, number[]> = {}
  for (const name of config.retrievers) latenciesByRetriever[name] = []

  function cloneCandidate(candidate: RagCandidate): RagCandidate {
    return {
      ...candidate,
      metadata: {
        ...(candidate.metadata || {}),
      },
    }
  }

  async function expandForEval({
    candidates,
    trace,
    retrieverName,
    query,
  }: {
    candidates: RagCandidate[]
    trace: RetrievalTrace
    retrieverName: string
    query: string
  }): Promise<RetrievalResult> {
    const clonedCandidates = candidates.map(cloneCandidate)
    const expansionStart = Date.now()
    const expanded = await expandCandidates({
      candidates: clonedCandidates,
      loadNoteChunks: async (noteId: string) => normalizeRows(await readRowsForNoteFiltered(table, noteId)),
      options: { query },
      env: process.env,
    })
    const expansionMs = Date.now() - expansionStart
    const baseTotalMs = trace.timings?.totalMs ?? 0
    return {
      candidates: expanded.candidates,
      trace: {
        ...trace,
        retriever: retrieverName,
        timings: {
          ...trace.timings,
          expansionMs,
          totalMs: baseTotalMs + expansionMs,
        },
        expansion: expanded.expansionTrace,
      },
    }
  }

  function recordRetriever({
    byRetriever,
    name,
    question,
    candidates,
    trace,
  }: {
    byRetriever: Record<string, PerRetrieverResult>
    name: string
    question: EvaluationQuestion
    candidates: RagCandidate[]
    trace: RetrievalTrace
  }): void {
    byRetriever[name] = {
      metrics: computeQuestionMetrics({ question, candidates, k: config.k }),
      answerReadiness: computeAnswerReadiness({ question, candidates, k: config.k }),
      trace,
    }
    latenciesByRetriever[name].push(trace.timings?.totalMs ?? 0)
  }

  async function runRetrieversForQuery(
    effectiveQuery: string,
    question: EvaluationQuestion,
  ): Promise<Record<string, PerRetrieverResult>> {
    const queryVector = await embeddings.embedQuery(effectiveQuery)

    let vectorOverfetch: RetrievalResult | null = null
    let keywordOverfetch: RetrievalResult | null = null

    try {
      vectorOverfetch = await retrieveVectorCandidates({
        query: effectiveQuery, queryVector,
        k: HYBRID_OVERFETCH, noteId: null,
        table, embeddings, questionId: question.id,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`RAG retrieval eval could not run vector path for ${question.id}: ${message}`)
    }

    if (
      wantHybrid || wantHybridRerank || wantHybridRerankExpand
      || wantHybridCrossRerank || wantHybridCrossRerankExpand
    ) {
      try {
        keywordOverfetch = await retrieveKeywordCandidates({
          query: effectiveQuery, k: HYBRID_OVERFETCH,
          keywordIndex, questionId: question.id,
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new Error(`RAG keyword retrieval failed for query ${question.id}: ${message}`)
      }
    }

    if (!vectorOverfetch) throw new Error(`RAG retrieval eval did not produce vector candidates for ${question.id}`)
    if (needsKeywordIndex && !keywordOverfetch) throw new Error(`RAG retrieval eval did not produce keyword candidates for ${question.id}`)
    const requireKeywordOverfetch = (): RetrievalResult => {
      if (!keywordOverfetch) throw new Error(`RAG retrieval eval requires keyword candidates for ${question.id}`)
      return keywordOverfetch
    }
    const byRetriever: Record<string, PerRetrieverResult> = {}

    if (wantVector) {
      const topK = vectorOverfetch.candidates.slice(0, config.k)
      const traceTopK = {
        ...vectorOverfetch.trace,
        candidates: (vectorOverfetch.trace.candidates ?? []).slice(0, config.k),
      }
      recordRetriever({
        byRetriever,
        name: 'vector',
        question,
        candidates: topK,
        trace: traceTopK,
      })
    }

    if (wantHybrid) {
      const fuseStart = Date.now()
      const fused = rrfFuse(
        [vectorOverfetch.candidates, requireKeywordOverfetch().candidates],
        { c: HYBRID_RRF_C, k: config.k },
      )
      const fuseMs = Date.now() - fuseStart
      const trace = composeHybridTrace({
        query: effectiveQuery, k: config.k, noteId: null,
        questionId: question.id,
        vectorTrace: vectorOverfetch.trace,
        keywordTrace: requireKeywordOverfetch().trace,
        fusedCandidates: fused,
        fuseMs,
      })
      recordRetriever({
        byRetriever,
        name: 'hybrid',
        question,
        candidates: fused,
        trace,
      })
    }

    if (wantHybridRerank || wantHybridRerankExpand) {
      const fuseStart = Date.now()
      const fusedInput = rrfFuse(
        [vectorOverfetch.candidates, requireKeywordOverfetch().candidates],
        { c: HYBRID_RRF_C, k: HYBRID_OVERFETCH },
      )
      const fuseMs = Date.now() - fuseStart
      const hybridTrace = composeHybridTrace({
        query: effectiveQuery, k: HYBRID_OVERFETCH, noteId: null,
        questionId: question.id,
        vectorTrace: vectorOverfetch.trace,
        keywordTrace: requireKeywordOverfetch().trace,
        fusedCandidates: fusedInput,
        fuseMs,
      })
      const rerankStart = Date.now()
      const reranked = rerankCandidates({
        query: effectiveQuery,
        candidates: fusedInput,
        k: config.k,
      })
      const rerankMs = Date.now() - rerankStart
      const rerankTrace = composeRerankTrace({
        query: effectiveQuery,
        k: config.k,
        inputCount: fusedInput.length,
        rerankedCandidates: reranked,
        rerankMs,
      })
      const trace = {
        ...rerankTrace,
        traceId: hybridTrace.traceId,
        embedding: hybridTrace.embedding,
        timings: {
          ...hybridTrace.timings,
          rerankMs,
          totalMs: hybridTrace.timings.totalMs + rerankMs,
        },
        hybrid: hybridTrace,
      }
      if (wantHybridRerank) {
        recordRetriever({
          byRetriever,
          name: 'hybrid-rerank',
          question,
          candidates: reranked,
          trace,
        })
      }
      if (wantHybridRerankExpand) {
        const expanded = await expandForEval({
          candidates: reranked,
          trace,
          retrieverName: 'hybrid-rerank+expand',
          query: effectiveQuery,
        })
        recordRetriever({
          byRetriever,
          name: 'hybrid-rerank+expand',
          question,
          candidates: expanded.candidates,
          trace: expanded.trace,
        })
      }
    }

    if (wantHybridCrossRerank || wantHybridCrossRerankExpand) {
      if (!crossEncoderStrategy) throw new Error('Cross-encoder rerank strategy was not initialized')
      const fuseStart = Date.now()
      const fusedInput = rrfFuse(
        [vectorOverfetch.candidates, requireKeywordOverfetch().candidates],
        { c: HYBRID_RRF_C, k: HYBRID_OVERFETCH },
      )
      const fuseMs = Date.now() - fuseStart
      const hybridTrace = composeHybridTrace({
        query: effectiveQuery, k: HYBRID_OVERFETCH, noteId: null,
        questionId: question.id,
        vectorTrace: vectorOverfetch.trace,
        keywordTrace: requireKeywordOverfetch().trace,
        fusedCandidates: fusedInput,
        fuseMs,
      })
      const rerankStart = Date.now()
      const reranked = await crossEncoderStrategy.rerank({
        query: effectiveQuery,
        candidates: fusedInput,
        k: config.k,
      })
      const rerankMs = Date.now() - rerankStart
      const rerankTrace = composeRerankTrace({
        query: effectiveQuery,
        k: config.k,
        inputCount: fusedInput.length,
        rerankedCandidates: reranked,
        rerankMs,
      })
      const trace = {
        ...rerankTrace,
        retriever: 'hybrid-cross-rerank',
        traceId: hybridTrace.traceId,
        embedding: hybridTrace.embedding,
        timings: {
          ...hybridTrace.timings,
          rerankMs,
          totalMs: hybridTrace.timings.totalMs + rerankMs,
        },
        hybrid: hybridTrace,
      }
      if (wantHybridCrossRerank) {
        recordRetriever({
          byRetriever,
          name: 'hybrid-cross-rerank',
          question,
          candidates: reranked,
          trace,
        })
      }
      if (wantHybridCrossRerankExpand) {
        const expanded = await expandForEval({
          candidates: reranked,
          trace,
          retrieverName: 'hybrid-cross-rerank+expand',
          query: effectiveQuery,
        })
        recordRetriever({
          byRetriever,
          name: 'hybrid-cross-rerank+expand',
          question,
          candidates: expanded.candidates,
          trace: expanded.trace,
        })
      }
    }

    if (wantMultiQuery || wantMultiQueryExpand) {
      const queries = (Array.isArray(question.expandedQueries) && question.expandedQueries.length > 0)
        ? [effectiveQuery, ...question.expandedQueries]
        : [effectiveQuery]
      const result = await retrieveMultiQuery({
        queries, k: config.k, noteId: null,
        table, embeddings, keywordIndex,
        questionId: question.id,
        rerankStrategy: createHeuristicStrategy(),
      })
      if (wantMultiQuery) {
        recordRetriever({
          byRetriever,
          name: 'multi-query',
          question,
          candidates: result.candidates,
          trace: result.trace,
        })
      }
      if (wantMultiQueryExpand) {
        const expanded = await expandForEval({
          candidates: result.candidates,
          trace: result.trace,
          retrieverName: 'multi-query+expand',
          query: queries.join(' '),
        })
        recordRetriever({
          byRetriever,
          name: 'multi-query+expand',
          question,
          candidates: expanded.candidates,
          trace: expanded.trace,
        })
      }
    }

    if (wantMultiQueryCrossRerank || wantMultiQueryCrossRerankExpand) {
      const queries = (Array.isArray(question.expandedQueries) && question.expandedQueries.length > 0)
        ? [effectiveQuery, ...question.expandedQueries]
        : [effectiveQuery]
      const result = await retrieveMultiQuery({
        queries, k: config.k, noteId: null,
        table, embeddings, keywordIndex,
        questionId: question.id,
        rerankStrategy: crossEncoderStrategy,
      })
      if (wantMultiQueryCrossRerank) {
        recordRetriever({
          byRetriever,
          name: 'multi-query-cross-rerank',
          question,
          candidates: result.candidates,
          trace: result.trace,
        })
      }
      if (wantMultiQueryCrossRerankExpand) {
        const expanded = await expandForEval({
          candidates: result.candidates,
          trace: result.trace,
          retrieverName: 'multi-query-cross-rerank+expand',
          query: queries.join(' '),
        })
        recordRetriever({
          byRetriever,
          name: 'multi-query-cross-rerank+expand',
          question,
          candidates: expanded.candidates,
          trace: expanded.trace,
        })
      }
    }

    return byRetriever
  }

  for (const question of questions) {
    const byRetriever = await runRetrieversForQuery(question.question, question)
    const entry: PerQuestionResult = {
      id: question.id,
      question: question.question,
      category: getCategory(question),
      byRetriever,
    }
    if (typeof question.rewrittenQuery === 'string' && question.rewrittenQuery.length > 0) {
      entry.byRetrieverRewritten = await runRetrieversForQuery(question.rewrittenQuery, question)
    }
    perQuestion.push(entry)
  }

  const summaryByRetriever: Record<string, RetrieverSummary> = {}
  for (const name of config.retrievers) {
    const metrics = perQuestion
      .map((q) => q.byRetriever[name]?.metrics)
      .filter(Boolean)
    const summaryMetrics: RetrieverSummary = aggregateMetrics({
      perQuestion: metrics,
      latencies: latenciesByRetriever[name],
    })
    summaryMetrics.answerReadiness = aggregateAnswerReadiness(perQuestion
      .map((q) => q.byRetriever[name]?.answerReadiness)
      .filter(Boolean))
    summaryByRetriever[name] = summaryMetrics
  }

  const wins: RetrievalSummary['wins'] = wantVector && wantHybrid
    ? perQuestion.reduce((acc, q) => {
        const w = computeWinner({
          vector: q.byRetriever.vector?.metrics,
          hybrid: q.byRetriever.hybrid?.metrics,
        })
        if (w === 'unscored') return acc
        if (w === 'tie') acc.tie += 1
        else if (w === 'bothMiss') acc.bothMiss += 1
        else if (w === 'vector') acc.vector += 1
        else if (w === 'hybrid') acc.hybrid += 1
        return acc
      }, { vector: 0, hybrid: 0, tie: 0, bothMiss: 0 })
    : undefined

  const byCategory = aggregateByCategory(perQuestion, config.retrievers)
  const expectations = buildExpectations(byCategory)

  const firstRetrieverSummary = summaryByRetriever[config.retrievers[0]]
  if (!firstRetrieverSummary) throw new Error('No retrieval summary was produced')
  const summary: RetrievalSummary & UnknownRecord = {
    questions: questions.length,
    scoredQuestions: firstRetrieverSummary.scoredQuestions,
    unscoredQuestions: firstRetrieverSummary.unscoredQuestions,
    byRetriever: summaryByRetriever,
    byCategory,
    expectations,
    deltas: computeDeltas(summaryByRetriever),
    topPerQuestionDeltas: buildTopPerQuestionDeltas({
      results: perQuestion,
      retrievers: config.retrievers,
      limit: 12,
    }),
    wins,
  }

  const generatedAt = new Date().toISOString()
  const report = buildReport({ generatedAt, config, perQuestion, summary })

  writeReport(config.reportPath, report)
  const summaryMdPath = process.env.AIDOC_RAG_EVAL_SUMMARY_MD || 'docs/rag/eval/latest-summary.md'
  const summaryMdAbsolute = ensureReportDir(summaryMdPath)
  fs.writeFileSync(summaryMdAbsolute, renderMarkdownSummary({
    generatedAt,
    summary,
  }))
  console.log(`Markdown summary: ${summaryMdPath}`)
  console.log(formatTerminalSummary(summary, config.reportPath))
  await shutdownGuard.shutdownOnce()
}

main().catch(async (error: unknown) => {
  await shutdownGuard.shutdownOnce()
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
