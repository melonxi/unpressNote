#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import {
  buildBaselineQuestion,
  classifyFallback,
  computePointCoverage,
  renderCapabilityReport,
  resolveFallbackConfig,
  rowsToNoteIdMap,
  validateAnswerPointsExist,
  validateFallbackCandidates,
  type FallbackCandidate,
  type FallbackConfig,
  type FallbackDiagnosis,
} from './rag-diagnose-fallback-lib'

const { configureQuietNativeLogging } = require('./rag-eval-native-logging')
configureQuietNativeLogging(process.env)

const lancedb = require('@lancedb/lancedb')

const { createShutdownGuard } = require('./eval-shutdown-guard')
const { setupEvalInferenceClient } = require('./eval-inference-helper')
const { RAG_TABLE_NAME } = require('../electron/embedding/ragVectorIndex')
const { assertEvalProfileMatchesIndex } = require('./rag-eval-retrieval-lib.ts')
const { buildKeywordIndex } = require('../electron/rag/retrieval/keywordRetriever')
const { retrieveHybridCandidates, HYBRID_OVERFETCH } = require('../electron/rag/retrieval/hybridRetriever')
const { retrieveMultiQuery } = require('../electron/rag/retrieval/multiQueryRetriever')
const { rerankCandidates } = require('../electron/rag/retrieval/reranker')
const { createHeuristicStrategy } = require('../electron/rag/retrieval/rerankStrategy')
const { createCrossEncoderStrategy } = require('../electron/rag/retrieval/crossEncoderReranker')
const { createCrossEncoderScoreFn } = require('../electron/rag/retrieval/crossEncoderModel')
const { generateChatCompletion } = require('../electron/aiGeneration/generationClient')
const { buildChatProfile } = require('./rag-eval-agentic.ts')

const shutdownGuard = createShutdownGuard()

interface TextCandidate {
  pageContent?: string
  rrfScore?: number
  rerank?: { score?: number }
  distance?: number
  metadata?: {
    noteId?: string
    noteid?: string
    chunkId?: string
    chunkid?: string
  }
}

interface QueryDeps {
  standaloneQuery(input: { question: string; history: Array<{ role: 'user' | 'assistant'; content: string }>; generate: (input: { messages: unknown[] }) => Promise<{ text: string }> }): Promise<{ rewritten?: string; error?: string | null } | null>
  expandQuery(input: { question: string; generate: (input: { messages: unknown[] }) => Promise<{ text: string }> }): Promise<{ queries?: string[]; error?: string | null } | null>
}

interface TableLike {
  countRows(): Promise<number>
  query(): { limit(count: number): { toArray(): Promise<unknown[]> } }
}

interface FallbackRunnerDeps {
  config: FallbackConfig
  table: TableLike
  embeddings: unknown
  keywordIndex: unknown
  crossEncoderStrategy: { rerank(input: { query: string; candidates: TextCandidate[]; k: number }): Promise<TextCandidate[]> }
  queryDeps: QueryDeps
  chatProfile: unknown
}

interface FallbackCandidateWithHistory extends FallbackCandidate {
  dialogHistory?: Array<{ role: 'user' | 'assistant'; content: string }>
}

interface FallbackDiagnostic extends FallbackDiagnosis {
  id: string
  question: string
  intendedKind?: string
  expectedNoteIds: string[]
  expectedAnswerPoints: string[]
  oracleExpandedQueries: string[]
  systemQueries: string[]
  rewrittenQuery: string
  rewriteError: string | null
  expandError: string | null
  found_initial: string[]
  found_initial_pool: string[]
  found_second_oracle: string[]
  found_second_system: string[]
  found_cross_system: string[]
  missing_initial: string[]
  missing_initial_pool: string[]
  missing_second_oracle: string[]
  missing_second_system: string[]
  missing_cross_system: string[]
  [field: string]: unknown
}

function resolvePath(filePath: string): string {
  return path.isAbsolute(filePath) ? filePath : path.join(process.cwd(), filePath)
}

function readJson(filePath: string): unknown {
  return JSON.parse(fs.readFileSync(resolvePath(filePath), 'utf8'))
}

function ensureParent(filePath: string): string {
  const absolute = resolvePath(filePath)
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  return absolute
}

function writeJson(filePath: string, value: unknown): string {
  const absolute = ensureParent(filePath)
  fs.writeFileSync(absolute, `${JSON.stringify(value, null, 2)}\n`)
  return absolute
}

function writeText(filePath: string, value: string): string {
  const absolute = ensureParent(filePath)
  fs.writeFileSync(absolute, value)
  return absolute
}

function candidateText(candidates: TextCandidate[]): string {
  return candidates.map((candidate) => candidate?.pageContent || '').join('\n')
}

function coverageFor(candidate: FallbackCandidate, candidates: TextCandidate[]): ReturnType<typeof computePointCoverage> & { score: number } {
  const coverage = computePointCoverage(candidate.expectedAnswerPoints, candidateText(candidates))
  if (coverage.score === null) throw new Error(`Fallback candidate ${candidate.id} has no answer points`)
  return { ...coverage, score: coverage.score }
}

function summarizeCandidates(candidates: TextCandidate[], limit: number) {
  return candidates.slice(0, limit).map((candidate, index) => ({
    rank: index + 1,
    noteId: candidate.metadata?.noteId || candidate.metadata?.noteid || null,
    chunkId: candidate.metadata?.chunkId || candidate.metadata?.chunkid || null,
    rerankScore: candidate.rerank?.score ?? null,
    rrfScore: candidate.rrfScore ?? null,
    preview: String(candidate.pageContent || '').replace(/\s+/g, ' ').trim().slice(0, 180),
  }))
}

async function loadQueryDeps() {
  const standaloneMod = await import('../src/rag/query/standalone.js')
  const expandMod = await import('../src/rag/query/expand.js')
  return {
    standaloneQuery: standaloneMod.standaloneQuery,
    expandQuery: expandMod.expandQuery,
  }
}

async function buildRowsByNoteId(table: TableLike): Promise<Map<string, string[]>> {
  const count = await table.countRows()
  const rows = count > 0 ? await table.query().limit(count).toArray() : []
  return rowsToNoteIdMap(rows)
}

async function systemQueriesFor(candidate: FallbackCandidateWithHistory, { deps, chatProfile }: { deps: QueryDeps; chatProfile: unknown }) {
  const generate = async ({ messages }: { messages: unknown[] }) => {
    const result = await generateChatCompletion({ profile: chatProfile, messages })
    return { text: result.text || '' }
  }

  let rewritten = candidate.question
  const standalone = await deps.standaloneQuery({
    question: candidate.question,
    history: candidate.dialogHistory || [],
    generate,
  })
  if (standalone?.rewritten) rewritten = standalone.rewritten.trim() || rewritten

  const expansion = await deps.expandQuery({ question: rewritten, generate })
  const queries = Array.isArray(expansion?.queries) && expansion.queries.length > 0
    ? expansion.queries
    : [rewritten]

  return {
    rewrittenQuery: rewritten,
    queries,
    rewriteError: standalone?.error || null,
    expandError: expansion?.error || null,
  }
}

async function initialPoolFor(candidate: FallbackCandidate, { config, table, embeddings, keywordIndex }: Pick<FallbackRunnerDeps, 'config' | 'table' | 'embeddings' | 'keywordIndex'>) {
  const result = await retrieveHybridCandidates({
    query: candidate.question,
    k: config.poolN,
    noteId: null,
    table,
    embeddings,
    keywordIndex,
    questionId: candidate.id,
    rerank: false,
  })
  const heuristicTopK = rerankCandidates({
    query: candidate.question,
    candidates: result.candidates,
    k: config.k,
  })
  return {
    pool: result.candidates,
    heuristicTopK,
    trace: result.trace,
  }
}

async function runHeuristicQuerySet(candidate: FallbackCandidate, queries: string[], { config, table, embeddings, keywordIndex }: Pick<FallbackRunnerDeps, 'config' | 'table' | 'embeddings' | 'keywordIndex'>): Promise<TextCandidate[]> {
  const result = await retrieveMultiQuery({
    queries,
    k: config.k,
    noteId: null,
    table,
    embeddings,
    keywordIndex,
    questionId: candidate.id,
    rerankStrategy: createHeuristicStrategy(),
  })
  return result.candidates
}

async function diagnoseCandidate(candidate: FallbackCandidateWithHistory, deps: FallbackRunnerDeps): Promise<FallbackDiagnostic> {
  const initial = await initialPoolFor(candidate, deps)
  const system = await systemQueriesFor(candidate, {
    deps: deps.queryDeps,
    chatProfile: deps.chatProfile,
  })
  const oracleCandidates = await runHeuristicQuerySet(
    candidate,
    [candidate.question, ...(candidate.oracleExpandedQueries || [])],
    deps,
  )
  const systemCandidates = await runHeuristicQuerySet(candidate, system.queries, deps)
  const crossCandidates = await deps.crossEncoderStrategy.rerank({
    query: candidate.question,
    candidates: initial.pool,
    k: deps.config.k,
  })

  const covInitial = coverageFor(candidate, initial.heuristicTopK)
  const covInitialPool = coverageFor(candidate, initial.pool)
  const covSecondOracle = coverageFor(candidate, oracleCandidates)
  const covSecondSystem = coverageFor(candidate, systemCandidates)
  const covCrossSystem = coverageFor(candidate, crossCandidates)

  const covs = {
    cov_initial: covInitial.score,
    cov_initial_pool: covInitialPool.score,
    cov_second_oracle: covSecondOracle.score,
    cov_second_system: covSecondSystem.score,
    cov_cross_system: covCrossSystem.score,
  }
  const classification = classifyFallback(covs, { threshold: deps.config.threshold })

  return {
    id: candidate.id,
    intendedKind: candidate.intendedKind,
    question: candidate.question,
    expectedNoteIds: candidate.expectedNoteIds,
    expectedAnswerPoints: candidate.expectedAnswerPoints,
    oracleExpandedQueries: candidate.oracleExpandedQueries || [],
    systemQueries: system.queries,
    rewrittenQuery: system.rewrittenQuery,
    rewriteError: system.rewriteError,
    expandError: system.expandError,
    classification,
    ...covs,
    found_initial: covInitial.found,
    found_initial_pool: covInitialPool.found,
    found_second_oracle: covSecondOracle.found,
    found_second_system: covSecondSystem.found,
    found_cross_system: covCrossSystem.found,
    missing_initial: covInitial.missing,
    missing_initial_pool: covInitialPool.missing,
    missing_second_oracle: covSecondOracle.missing,
    missing_second_system: covSecondSystem.missing,
    missing_cross_system: covCrossSystem.missing,
    top_initial: summarizeCandidates(initial.heuristicTopK, deps.config.k),
    top_initial_pool: summarizeCandidates(initial.pool, deps.config.poolN),
    top_second_oracle: summarizeCandidates(oracleCandidates, deps.config.k),
    top_second_system: summarizeCandidates(systemCandidates, deps.config.k),
    top_cross_system: summarizeCandidates(crossCandidates, deps.config.k),
  }
}

function countByClassification(diagnostics: FallbackDiagnostic[], classification: string): number {
  return diagnostics.filter((item) => item.classification === classification).length
}

async function main() {
  const config = resolveFallbackConfig(process.env, { maxPoolN: HYBRID_OVERFETCH })
  const candidates = readJson(config.candidatesPath)
  validateFallbackCandidates(candidates)

  const { embeddings, shutdown, manifest } = await setupEvalInferenceClient()
  shutdownGuard.setShutdown(shutdown)

  const embedding = {
    interfaceType: 'transformers',
    model: 'bge-m3',
    dtype: manifest.embed.dtype,
    revision: manifest.embed.revision,
  }
  const probeVector = await embeddings.embedQuery('rag fallback diagnosis probe')
  assertEvalProfileMatchesIndex({
    vectorStoreDirectory: config.vectorStoreDirectory,
    embedding,
    embeddingDim: probeVector.length,
  })

  const db = await lancedb.connect(config.vectorStoreDirectory)
  const tableNames = await db.tableNames()
  if (!tableNames.includes(RAG_TABLE_NAME)) {
    throw new Error(`RAG vector table ${RAG_TABLE_NAME} was not found in ${config.vectorStoreDirectory}`)
  }
  const table = await db.openTable(RAG_TABLE_NAME)
  const rowsByNoteId = await buildRowsByNoteId(table)
  const answerPointFailures = validateAnswerPointsExist(candidates, rowsByNoteId)
  if (answerPointFailures.length > 0) {
    throw new Error(`Fallback candidate answer point preflight failed:\n${JSON.stringify(answerPointFailures, null, 2)}`)
  }

  const keywordIndex = await buildKeywordIndex({ table })
  const scoreFn = createCrossEncoderScoreFn({ inferenceClient: null })
  const crossEncoderStrategy = createCrossEncoderStrategy({ scoreFn })
  const queryDeps = await loadQueryDeps()
  const chatProfile = buildChatProfile(config.chat.profileType, {
    baseUrl: config.chat.baseUrl,
    apiKey: config.chat.apiKey,
    model: config.chat.model,
  })

  const deps = { config, table, embeddings, keywordIndex, crossEncoderStrategy, queryDeps, chatProfile }
  const diagnostics = []
  for (const candidate of candidates) {
    const diagnosis = await diagnoseCandidate(candidate, deps)
    diagnostics.push(diagnosis)
    console.log(`${diagnosis.id} ${diagnosis.classification} initial=${diagnosis.cov_initial.toFixed(2)} pool=${diagnosis.cov_initial_pool.toFixed(2)} oracle=${diagnosis.cov_second_oracle.toFixed(2)} system=${diagnosis.cov_second_system.toFixed(2)} cross=${diagnosis.cov_cross_system.toFixed(2)}`)
  }

  const generatedAt = new Date().toISOString()
  const report = {
    generatedAt,
    config: {
      k: config.k,
      poolN: config.poolN,
      threshold: config.threshold,
      vectorStoreDirectory: config.vectorStoreDirectory,
      candidatesPath: config.candidatesPath,
    },
    summary: {
      candidates: diagnostics.length,
      system_recovered_query_mismatch: countByClassification(diagnostics, 'system_recovered_query_mismatch'),
      query_mismatch_capability_gap: countByClassification(diagnostics, 'query_mismatch_capability_gap'),
      system_recovered_ranking_uncertain: countByClassification(diagnostics, 'system_recovered_ranking_uncertain'),
      ranking_uncertain_capability_gap: countByClassification(diagnostics, 'ranking_uncertain_capability_gap'),
      retrieval_recall_gap: countByClassification(diagnostics, 'retrieval_recall_gap'),
      enough: countByClassification(diagnostics, 'enough'),
    },
    results: diagnostics,
  }

  const baselineAdditions = diagnostics
    .map((diagnosis) => {
      const candidate = candidates.find((item) => item.id === diagnosis.id)
      if (!candidate) throw new Error(`Fallback diagnosis candidate ${diagnosis.id} was not found`)
      return buildBaselineQuestion(candidate, diagnosis)
    })
    .filter(Boolean)

  writeJson(config.diagnosisJsonPath, report)
  writeJson(config.baselineAdditionsPath, baselineAdditions)
  writeText(config.capabilityReportPath, renderCapabilityReport({
    generatedAt,
    threshold: config.threshold,
    poolN: config.poolN,
    diagnostics,
  }))

  console.log(`Diagnosis JSON: ${config.diagnosisJsonPath}`)
  console.log(`Baseline additions: ${config.baselineAdditionsPath}`)
  console.log(`Capability report: ${config.capabilityReportPath}`)
  console.log(`Selected additions: ${baselineAdditions.length}`)

  await shutdownGuard.shutdownOnce()
}

main().catch(async (error) => {
  await shutdownGuard.shutdownOnce()
  console.error(error.message)
  process.exit(1)
})
