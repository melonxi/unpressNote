#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')

const { configureQuietNativeLogging } = require('./rag-eval-native-logging')
configureQuietNativeLogging(process.env)

const lancedb = require('@lancedb/lancedb')

const { createShutdownGuard } = require('./eval-shutdown-guard')
const { setupEvalInferenceClient } = require('./eval-inference-helper')
const { RAG_TABLE_NAME } = require('../electron/embedding/ragVectorIndex')
const { assertEvalProfileMatchesIndex } = require('./rag-eval-retrieval-lib')
const { buildKeywordIndex } = require('../electron/rag/retrieval/keywordRetriever')
const { retrieveHybridCandidates, HYBRID_OVERFETCH } = require('../electron/rag/retrieval/hybridRetriever')
const { retrieveMultiQuery } = require('../electron/rag/retrieval/multiQueryRetriever')
const { rerankCandidates } = require('../electron/rag/retrieval/reranker')
const { createHeuristicStrategy } = require('../electron/rag/retrieval/rerankStrategy')
const { createCrossEncoderStrategy } = require('../electron/rag/retrieval/crossEncoderReranker')
const { createCrossEncoderScoreFn } = require('../electron/rag/retrieval/crossEncoderModel')
const { generateChatCompletion } = require('../electron/aiGeneration/generationClient')
const { buildChatProfile } = require('./rag-eval-agentic')

const {
  classifyFallback,
  computePointCoverage,
  validateFallbackCandidates,
  validateAnswerPointsExist,
  resolveFallbackConfig,
  buildBaselineQuestion,
  renderCapabilityReport,
  rowsToNoteIdMap,
} = require('./rag-diagnose-fallback-lib')

const shutdownGuard = createShutdownGuard()

function resolvePath(filePath) {
  return path.isAbsolute(filePath) ? filePath : path.join(process.cwd(), filePath)
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(resolvePath(filePath), 'utf8'))
}

function ensureParent(filePath) {
  const absolute = resolvePath(filePath)
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  return absolute
}

function writeJson(filePath, value) {
  const absolute = ensureParent(filePath)
  fs.writeFileSync(absolute, `${JSON.stringify(value, null, 2)}\n`)
  return absolute
}

function writeText(filePath, value) {
  const absolute = ensureParent(filePath)
  fs.writeFileSync(absolute, value)
  return absolute
}

function candidateText(candidates) {
  return candidates.map((candidate) => candidate?.pageContent || '').join('\n')
}

function coverageFor(candidate, candidates) {
  return computePointCoverage(candidate.expectedAnswerPoints, candidateText(candidates))
}

function summarizeCandidates(candidates, limit) {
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

async function buildRowsByNoteId(table) {
  const count = await table.countRows()
  const rows = count > 0 ? await table.query().limit(count).toArray() : []
  return rowsToNoteIdMap(rows)
}

async function systemQueriesFor(candidate, { deps, chatProfile }) {
  const generate = async ({ messages }) => {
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

async function initialPoolFor(candidate, { config, table, embeddings, keywordIndex }) {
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

async function runHeuristicQuerySet(candidate, queries, { config, table, embeddings, keywordIndex }) {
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

async function diagnoseCandidate(candidate, deps) {
  const initial = await initialPoolFor(candidate, deps)
  const system = await systemQueriesFor(candidate, {
    deps: deps.queryDeps,
    chatProfile: deps.chatProfile,
  })
  const oracleCandidates = await runHeuristicQuerySet(
    candidate,
    [candidate.question, ...candidate.oracleExpandedQueries],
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
    oracleExpandedQueries: candidate.oracleExpandedQueries,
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

function countByClassification(diagnostics, classification) {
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
