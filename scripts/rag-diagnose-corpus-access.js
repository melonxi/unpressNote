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
const {
  buildKeywordIndex,
  retrieveKeywordCandidates,
} = require('../electron/rag/retrieval/keywordRetriever')
const { retrieveHybridCandidates } = require('../electron/rag/retrieval/hybridRetriever')
const { retrieveMultiQuery } = require('../electron/rag/retrieval/multiQueryRetriever')
const { createHeuristicStrategy } = require('../electron/rag/retrieval/rerankStrategy')
const { createCrossEncoderStrategy } = require('../electron/rag/retrieval/crossEncoderReranker')
const { createCrossEncoderScoreFn } = require('../electron/rag/retrieval/crossEncoderModel')
const { expandCandidates } = require('../electron/rag/retrieval/contextExpander')
const { runEvidenceGatedSearch } = require('../electron/aiGeneration/tools/adaptiveRagController')
const { generateChatCompletion } = require('../electron/aiGeneration/generationClient')
const { buildChatProfile } = require('./rag-eval-agentic')

const {
  buildB1bPrompt,
  corpusPreflight,
  extractMechanicalKeywordQueries,
  groupRowsBySource,
  hashPrompt,
  keywordDecisionEligibility,
  normalizeIndexRows,
  parseB1bResponse,
  prepareReadNoteModel,
  renderCorpusAccessReport,
  resolveCorpusAccessConfig,
  retrieveKeywordWithPolicy,
  selectNonFullRecords,
  simulateReadNoteOracle,
  sourceRank,
  stripObbaseSourcePrefix,
} = require('./rag-diagnose-corpus-access-lib')

const shutdownGuard = createShutdownGuard()

function resolvePath(filePath) {
  return path.isAbsolute(filePath) ? filePath : path.join(process.cwd(), filePath)
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(resolvePath(filePath), 'utf8'))
}

function writeJson(filePath, value) {
  const absolute = resolvePath(filePath)
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  fs.writeFileSync(absolute, `${JSON.stringify(value, null, 2)}\n`)
  return absolute
}

function writeText(filePath, value) {
  const absolute = resolvePath(filePath)
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  fs.writeFileSync(absolute, value)
  return absolute
}

function resolveVectorStoreDirectory(config, baseline) {
  const configured = config.vectorStoreDirectory
  if (configured) return resolvePath(configured)
  const userDataDir = baseline?.config?.userDataDir
  if (!userDataDir) {
    throw new Error('AIDOC_RAG_VECTOR_STORE is required because the baseline report has no config.userDataDir')
  }
  return path.join(userDataDir, 'LanceDB', 'ragVectorStore')
}

async function loadTableAndRows(vectorStoreDirectory) {
  if (!fs.existsSync(vectorStoreDirectory)) {
    throw new Error(
      `Corpus-access diagnosis requires the original isolated ObBase index, but it does not exist:\n  ${vectorStoreDirectory}\n` +
      'Rebuild it with AIDOC_OBBASE_DIR and AIDOC_OBBASE_PHASE1_REPORT set, then rerun npm run eval:rag:corpus-access.',
    )
  }
  const db = await lancedb.connect(vectorStoreDirectory)
  const tableNames = await db.tableNames()
  if (!tableNames.includes(RAG_TABLE_NAME)) {
    throw new Error(`RAG vector table ${RAG_TABLE_NAME} was not found in ${vectorStoreDirectory}`)
  }
  const table = await db.openTable(RAG_TABLE_NAME)
  const rowCount = await table.countRows()
  const rows = rowCount > 0 ? await table.query().limit(rowCount).toArray() : []
  return { table, rows }
}

function rowsByNoteId(rawRows) {
  const map = new Map()
  for (const row of rawRows) {
    const noteId = String(row?.noteid ?? row?.noteId ?? '')
    if (!noteId) continue
    const list = map.get(noteId) || []
    list.push(row)
    map.set(noteId, list)
  }
  return map
}

function candidatesToEvidence(candidates) {
  return (candidates || []).map((candidate, index) => {
    const metadata = candidate.metadata || {}
    const headingPath = Array.isArray(metadata.headingPath) ? metadata.headingPath.map(String) : []
    return {
      citationId: index + 1,
      noteId: String(metadata.noteId || ''),
      chunkId: String(metadata.chunkId || ''),
      chunkIndex: Number(metadata.chunkIndex),
      headingPath,
      headingLabel: headingPath.join(' / '),
      blockType: metadata.blockType || '',
      contentHash: metadata.contentHash || '',
      noteTitle: stripObbaseSourcePrefix(metadata.source) || 'Unknown Note',
      score: candidate.rerank?.score ?? candidate.rrfScore ?? candidate.keywordScore ?? null,
      preview: String(candidate.pageContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
      content: String(candidate.pageContent || ''),
    }
  })
}

function resultPairsToEvidence(results) {
  return candidatesToEvidence((results || []).map(([document, score]) => ({
    pageContent: document?.pageContent || '',
    metadata: document?.metadata || {},
    distance: score,
  })))
}

function loadCache(cachePath) {
  const absolute = resolvePath(cachePath)
  if (!fs.existsSync(absolute)) return { version: 1, entries: {} }
  const parsed = JSON.parse(fs.readFileSync(absolute, 'utf8'))
  return parsed && parsed.version === 1 && parsed.entries
    ? parsed
    : { version: 1, entries: {} }
}

function createCachedGenerate({ chatProfile, model, cache, stats }) {
  return async ({ messages }, namespace = 'generation') => {
    const prompt = JSON.stringify(messages)
    const key = hashPrompt({ model, prompt: `${namespace}\n${prompt}` })
    const cached = cache.entries[key]
    if (cached) {
      stats.hits += 1
      return { text: cached.text, usage: cached.usage || null }
    }
    stats.misses += 1
    const result = await generateChatCompletion({ profile: chatProfile, messages })
    cache.entries[key] = {
      namespace,
      model,
      text: result.text || '',
      usage: result.usage || null,
      createdAt: new Date().toISOString(),
    }
    return result
  }
}

function instructionForReadiness(readiness) {
  if (readiness?.answerPolicy === 'abstain_no_evidence') {
    return '没有在用户笔记里找到相关证据；不要用通用知识补答。'
  }
  if (readiness?.answerPolicy === 'answer_supported_parts_only') {
    return '当前证据未被判定为完全充分；只回答证据直接支持的部分并说明缺口。'
  }
  return '只基于返回证据回答，并使用有效 citationId 的方括号格式引用。'
}

function createRagVectorAdapter({ table, embeddings, keywordIndex, rawRowsByNoteId }) {
  const heuristicStrategy = createHeuristicStrategy()
  let crossEncoderStrategy = null
  const adapter = {
    lastRetrievalTrace: null,
    async performRAG(queryOrQueries, k, noteId = null, options = {}) {
      const queries = Array.isArray(queryOrQueries) ? queryOrQueries : [queryOrQueries]
      if (options.rerankStrategyName === 'cross-encoder' && !crossEncoderStrategy) {
        crossEncoderStrategy = createCrossEncoderStrategy({
          scoreFn: createCrossEncoderScoreFn({ inferenceClient: null }),
        })
      }
      const rerankStrategy = options.rerankStrategyName === 'cross-encoder'
        ? crossEncoderStrategy
        : heuristicStrategy
      const retrieval = queries.length === 1
        ? await retrieveHybridCandidates({
            query: queries[0],
            k,
            noteId,
            table,
            embeddings,
            keywordIndex,
            rerank: true,
            rerankStrategy,
          })
        : await retrieveMultiQuery({
            queries,
            k,
            noteId,
            table,
            embeddings,
            keywordIndex,
            rerankStrategy,
          })
      let candidates = retrieval.candidates
      let trace = retrieval.trace
      if (options.expandContext !== false) {
        const expanded = await expandCandidates({
          candidates,
          loadNoteChunks: async (candidateNoteId) => rawRowsByNoteId.get(String(candidateNoteId)) || [],
          options: { ...options, query: queries.join(' ') },
        })
        candidates = expanded.candidates
        trace = { ...trace, expansion: expanded.expansionTrace }
      }
      adapter.lastRetrievalTrace = trace
      return candidates.map((candidate) => [
        { pageContent: candidate.pageContent, metadata: candidate.metadata },
        candidate.distance,
      ])
    },
  }
  return adapter
}

async function runAdaptiveSearch(record, deps) {
  const baselineQueries = Array.isArray(record.retrievalQueries) && record.retrievalQueries.length > 0
    ? record.retrievalQueries
    : [record.query]
  const result = await runEvidenceGatedSearch({
    question: record.query,
    k: 5,
    ragVector: deps.ragVectorAdapter,
    generate: deps.cachedGenerate
      ? ({ messages }) => deps.cachedGenerate({ messages }, 'readiness')
      : null,
    standaloneQuery: async () => ({ rewritten: baselineQueries[0] }),
    expandQuery: async () => ({ queries: baselineQueries }),
    toEvidenceList: resultPairsToEvidence,
    getNoteTitle: (noteId) => noteId,
    getLastTrace: () => deps.ragVectorAdapter.lastRetrievalTrace,
  })
  return {
    queries: result.expandedQueries,
    evidence: result.evidence,
    readiness: { ...result.readiness, label: result.readiness.finalLabel },
    instruction: instructionForReadiness(result.readiness),
    trace: result.trace,
    adaptiveTrace: result.adaptiveTrace,
  }
}

async function runKeywordQueries(queries, sourceRel, deps) {
  const probes = []
  for (const query of queries) {
    const result = await retrieveKeywordWithPolicy({
      query,
      k: 8,
      maxPerNote: 2,
      keywordIndex: deps.keywordIndex,
      retrieveKeywordCandidates,
    })
    probes.push({
      query,
      sourceRank: sourceRank(result.candidates, sourceRel),
      topSources: result.candidates.map((candidate) => stripObbaseSourcePrefix(candidate.metadata?.source)),
    })
  }
  const ranks = probes.map((probe) => probe.sourceRank).filter(Number.isFinite)
  return { probes, bestSourceRank: ranks.length > 0 ? Math.min(...ranks) : null }
}

async function runB1b(record, initial, deps) {
  if (!deps.cachedGenerate) {
    return { status: 'skipped_no_llm', probes: [], bestSourceRank: null }
  }
  const searchResult = {
    status: initial.evidence.length > 0 ? 'evidence_found' : 'no_evidence',
    count: initial.evidence.length,
    rewrittenQuery: initial.queries[0],
    expandedQueries: initial.queries,
    evidence: initial.evidence.map((item) => ({
      citationId: item.citationId,
      noteId: item.noteId,
      chunkId: item.chunkId,
      headingPath: item.headingPath,
      preview: item.preview,
      content: item.content,
    })),
    readiness: initial.readiness,
    instruction: initial.instruction,
  }
  const prompt = buildB1bPrompt({ question: record.query, searchResult })
  try {
    const response = await deps.cachedGenerate({ messages: [{ role: 'user', content: prompt }] }, 'b1b')
    const queries = parseB1bResponse(response.text)
    const result = await runKeywordQueries(queries, record.sourceRel, deps)
    return { status: 'ok', ...result }
  } catch (error) {
    return { status: 'error', error: error.message, probes: [], bestSourceRank: null }
  }
}

function summarize(results) {
  const oracleA1EligibleResults = results.filter((item) => item.sourceHitAt5)
  const oracleA1EligiblePasses = oracleA1EligibleResults.filter((item) => item.oracleA1.score === 1).length
  const keywordReachablePasses = results.filter((item) => {
    if (!item.keywordDecision.eligible) return false
    const ranks = [item.keywordB1a.bestSourceRank, item.keywordB1b.bestSourceRank].filter(Number.isFinite)
    return ranks.length > 0 && Math.min(...ranks) <= 3
  }).length
  return {
    nonFullQuestions: results.length,
    oracleA0Full: results.filter((item) => item.oracleA0.score === 1).length,
    oracleA1Full: results.filter((item) => item.oracleA1.score === 1).length,
    oracleA1Eligible: oracleA1EligibleResults.length,
    oracleA1EligiblePasses,
    keywordDecisionEligible: results.filter((item) => item.keywordDecision.eligible).length,
    keywordReachablePasses,
    keywordAnswerPointTop3: results.filter((item) => Number(item.keywordB2.sourceRank) <= 3).length,
  }
}

async function main() {
  const config = resolveCorpusAccessConfig(process.env)
  const baseline = readJson(config.reportPath)
  const records = selectNonFullRecords(baseline)
  if (records.length === 0) throw new Error('Baseline report has no non-full questions to diagnose')

  const vectorStoreDirectory = resolveVectorStoreDirectory(config, baseline)
  const { table, rows: rawRows } = await loadTableAndRows(vectorStoreDirectory)
  const preflight = corpusPreflight({ rows: rawRows, report: baseline })
  if (!preflight.complete) {
    throw new Error(
      'Corpus-access diagnosis refused to write a Gate report because the vector index is incomplete.\n' +
      `${JSON.stringify(preflight, null, 2)}\n` +
      'Rebuild the isolated corpus with AIDOC_OBBASE_DIR and AIDOC_OBBASE_PHASE1_REPORT set.',
    )
  }

  const { embeddings, shutdown, manifest } = await setupEvalInferenceClient()
  shutdownGuard.setShutdown(shutdown)
  const probeVector = await embeddings.embedQuery('corpus access diagnostic profile probe')
  assertEvalProfileMatchesIndex({
    vectorStoreDirectory,
    embedding: {
      interfaceType: 'transformers',
      model: 'bge-m3',
      dtype: manifest.embed.dtype,
      revision: manifest.embed.revision,
    },
    embeddingDim: probeVector.length,
  })

  const keywordIndex = await buildKeywordIndex({ table })
  const normalizedRows = normalizeIndexRows(rawRows)
  const sourceRows = groupRowsBySource(normalizedRows)
  const rawRowsByNoteId = rowsByNoteId(rawRows)
  const ragVectorAdapter = createRagVectorAdapter({ table, embeddings, keywordIndex, rawRowsByNoteId })
  const cache = loadCache(config.b1bCachePath)
  const cacheStats = { hits: 0, misses: 0 }
  const chatProfile = config.chat
    ? buildChatProfile(config.chat.profileType, config.chat)
    : null
  const cachedGenerate = chatProfile
    ? createCachedGenerate({ chatProfile, model: config.chat.model, cache, stats: cacheStats })
    : null
  let persistedCacheMisses = 0

  const noteModels = [...sourceRows.values()].map((noteRows) => prepareReadNoteModel(noteRows))
  const lengthDistribution = {
    noteCount: noteModels.length,
    notesOverLimit: noteModels.filter((model) => model.totalChars > config.maxChars).length,
    sectionsOverLimit: noteModels.reduce(
      (sum, model) => sum + model.sections.filter((section) => section.charCount > config.maxChars).length,
      0,
    ),
    tocsOverLimit: noteModels.filter((model) => model.tocChars > config.tocMaxChars).length,
  }

  const results = []
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]
    console.log(`[corpus-access] ${index + 1}/${records.length} ${record.query}`)
    const oracle = simulateReadNoteOracle(record.answerPoints, sourceRows.get(record.sourceRel) || [], {
      maxChars: config.maxChars,
      tocMaxChars: config.tocMaxChars,
      maxFollowUps: config.maxFollowUps,
    })
    const deps = {
      index,
      table,
      embeddings,
      keywordIndex,
      rawRowsByNoteId,
      ragVectorAdapter,
      cachedGenerate,
    }
    const initial = await runAdaptiveSearch(record, deps)
    const keywordDecision = keywordDecisionEligibility({
      readinessLabel: initial.readiness.label,
      question: record.query,
      evidence: initial.evidence,
    })
    const keywordB1a = await runKeywordQueries(
      extractMechanicalKeywordQueries(record.query),
      record.sourceRel,
      deps,
    )
    const keywordB1b = await runB1b(record, initial, deps)
    if (config.chat && cacheStats.misses > persistedCacheMisses) {
      writeJson(config.b1bCachePath, cache)
      persistedCacheMisses = cacheStats.misses
    }
    const keywordB2Result = await runKeywordQueries([record.answerPoints.join(' ')], record.sourceRel, deps)
    results.push({
      question: record.query,
      sourceRel: record.sourceRel,
      answerPoints: record.answerPoints,
      baselineCoverage: record.cov,
      sourceHitAt5: record.diagnostics?.sourceHitByK?.['5'] === true,
      oracleA0: oracle.oracleA0,
      oracleA1: oracle.oracleA1,
      readActions: oracle.actions,
      noteShape: {
        totalChunks: oracle.model.totalChunks,
        totalChars: oracle.model.totalChars,
        sectionCount: oracle.model.sections.length,
        tocChars: oracle.model.tocChars,
      },
      readiness: initial.readiness,
      instruction: initial.instruction,
      adaptiveTrace: initial.adaptiveTrace,
      initialSearch: {
        queries: initial.queries,
        sources: initial.evidence.map((item) => stripObbaseSourcePrefix(item.noteTitle)),
      },
      keywordDecision,
      keywordB1a,
      keywordB1b,
      keywordB2: {
        queryType: 'oracle_answer_points_ceiling',
        sourceRank: keywordB2Result.bestSourceRank,
        probes: keywordB2Result.probes,
      },
    })
  }

  const summary = summarize(results)
  const report = {
    generatedAt: new Date().toISOString(),
    config: {
      baselinePath: resolvePath(config.reportPath),
      vectorStoreDirectory,
      maxChars: config.maxChars,
      tocMaxChars: config.tocMaxChars,
      maxFollowUps: config.maxFollowUps,
      llmProbesEnabled: Boolean(config.chat),
      model: config.chat?.model || null,
      cache: cacheStats,
    },
    preflight,
    lengthDistribution,
    results,
    summary,
    gates: {
      slice1: summary.oracleA1EligiblePasses >= 4,
      slice2: summary.keywordReachablePasses >= 2,
    },
  }
  const jsonPath = writeJson(config.outputJsonPath, report)
  const mdPath = writeText(config.outputMdPath, renderCorpusAccessReport(report))
  console.log(`[corpus-access] JSON: ${jsonPath}`)
  console.log(`[corpus-access] Markdown: ${mdPath}`)
  console.log(`[corpus-access] Slice 1 gate: ${report.gates.slice1 ? 'PASS' : 'FAIL'}`)
  console.log(`[corpus-access] Slice 2 gate: ${report.gates.slice2 ? 'PASS' : 'FAIL'}`)
  await shutdownGuard.shutdownOnce()
}

if (require.main === module) {
  main().catch(async (error) => {
    await shutdownGuard.shutdownOnce()
    console.error(`Corpus-access diagnosis failed: ${error.stack || error.message || error}`)
    process.exit(1)
  })
}

module.exports = {
  candidatesToEvidence,
  createRagVectorAdapter,
  resultPairsToEvidence,
  resolveVectorStoreDirectory,
  rowsByNoteId,
  summarize,
}
