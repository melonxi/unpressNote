#!/usr/bin/env node
/**
 * 权重回归实验：对 59 题 dev set 的真实 bge-m3 索引，在同一份融合候选池上
 * 用不同的 rerank 权重方案重排，对比 fullRate 变化与逐题回归。
 * 纯离线复用已建好的索引，不改任何生产权重，只做只读实验。
 */
const fs = require('node:fs')
const path = require('node:path')
const lancedb = require('@lancedb/lancedb')

const { configureQuietNativeLogging } = require('./rag-eval-native-logging')
configureQuietNativeLogging(process.env)

const { setupEvalInferenceClient } = require('./eval-inference-helper')
const { RAG_TABLE_NAME } = require('../electron/embedding/ragVectorIndex')
const { buildKeywordIndex } = require('../electron/rag/retrieval/keywordRetriever')
const { retrieveHybridCandidates } = require('../electron/rag/retrieval/hybridRetriever')
const { rerankCandidates, DEFAULT_RERANK_WEIGHTS } = require('../electron/rag/retrieval/reranker')

const VECTOR_STORE = '/tmp/unpressnote-obbase-bgem3/LanceDB/ragVectorStore'
const QUESTIONS_PATH = path.join(__dirname, '..', 'docs/rag/eval/obbase-recall-report.json')
const IMPORTED_PREFIX = '[ObBase Eval] '

interface RerankedCandidate {
  pageContent?: unknown
  metadata?: { noteId?: unknown }
}

interface WeightResult {
  query: string
  sourceRel: string | null
  cov: number
  sourceHit: boolean
}

interface WeightSummary {
  full: number
  partial: number
  miss: number
  fullRate: number
  sourceHitRate: number
}

interface RegressionChange {
  query: string
  sourceRel: string | null
  baselineCov: number
  newCov: number
  delta: number
}

function stripPrefix(source: unknown): string {
  const s = String(source || '')
  return s.startsWith(IMPORTED_PREFIX) ? s.slice(IMPORTED_PREFIX.length) : s
}

const WEIGHT_CANDIDATES = {
  baseline: DEFAULT_RERANK_WEIGHTS,
  vecBoost10: { ...DEFAULT_RERANK_WEIGHTS, vectorSimilarity: 10 },
  vecBoost20: { ...DEFAULT_RERANK_WEIGHTS, vectorSimilarity: 20 },
  lexTrim: { ...DEFAULT_RERANK_WEIGHTS, vectorSimilarity: 10, tokenOverlap: 2, headingOverlap: 1.5 },
}

async function main() {
  const { embeddings, shutdown } = await setupEvalInferenceClient()
  const db = await lancedb.connect(VECTOR_STORE)
  const table = await db.openTable(RAG_TABLE_NAME)
  const rowCount = await table.countRows()
  const rows = await table.query().limit(rowCount).toArray()

  const relByNoteId = new Map()
  for (const row of rows) {
    const noteId = String(row.noteid ?? '')
    if (noteId && !relByNoteId.has(noteId)) {
      relByNoteId.set(noteId, stripPrefix(row.source))
    }
  }

  const keywordIndex = await buildKeywordIndex({ table })
  const { computeCoverageFromResults } = require('../src/eval/obbase-real-pipeline-lib')

  const questions = JSON.parse(fs.readFileSync(QUESTIONS_PATH, 'utf8')).records

  const perWeightResults: Record<string, WeightResult[]> = Object.fromEntries(
    Object.keys(WEIGHT_CANDIDATES).map((name) => [name, []]),
  )

  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i]
    console.log(`[${i + 1}/${questions.length}] ${q.query}`)
    const { candidates: fusedPool } = await retrieveHybridCandidates({
      query: q.query,
      k: 20,
      noteId: null,
      table,
      embeddings,
      keywordIndex,
      rerank: false,
    })

    for (const [name, weights] of Object.entries(WEIGHT_CANDIDATES)) {
      const reranked = rerankCandidates({ query: q.query, candidates: fusedPool, k: 5, weights })
      const top5 = reranked.map((c: RerankedCandidate) => ({ pageContent: c.pageContent, metadata: c.metadata }))
      const cov = computeCoverageFromResults(q.answerPoints, top5)
      const topRels = reranked.map((c: RerankedCandidate) => relByNoteId.get(String(c.metadata?.noteId || '')) || null)
      const sourceHit = q.sourceRel ? topRels.includes(q.sourceRel) : false
      perWeightResults[name].push({
        query: q.query,
        sourceRel: q.sourceRel,
        cov: cov.score,
        sourceHit,
      })
    }
  }

  console.log('\n=== 汇总 ===')
  const summary: Record<string, WeightSummary> = {}
  for (const [name, results] of Object.entries(perWeightResults)) {
    const full = results.filter((r) => r.cov >= 1).length
    const partial = results.filter((r) => r.cov > 0 && r.cov < 1).length
    const miss = results.filter((r) => r.cov === 0).length
    const sourceHitCount = results.filter((r) => r.sourceHit).length
    summary[name] = {
      full, partial, miss,
      fullRate: full / results.length,
      sourceHitRate: sourceHitCount / results.length,
    }
    console.log(`${name.padEnd(12)} full=${full} partial=${partial} miss=${miss} fullRate=${(full / results.length * 100).toFixed(1)}% sourceHitRate=${(sourceHitCount / results.length * 100).toFixed(1)}%`)
  }

  console.log('\n=== 相对 baseline 的逐题变化（其他权重方案）===')
  const baseline = perWeightResults.baseline
  const regressions: Record<string, RegressionChange[]> = {}
  for (const [name, results] of Object.entries(perWeightResults)) {
    if (name === 'baseline') continue
    const changes = []
    for (let i = 0; i < results.length; i += 1) {
      const b = baseline[i].cov
      const n = results[i].cov
      if (b !== n) {
        changes.push({ query: results[i].query, sourceRel: results[i].sourceRel, baselineCov: b, newCov: n, delta: n - b })
      }
    }
    regressions[name] = changes
    console.log(`\n--- ${name}: ${changes.length} 题发生变化 ---`)
    for (const c of changes) {
      const arrow = c.delta > 0 ? '↑改善' : '↓回归'
      console.log(`  ${arrow} cov ${c.baselineCov.toFixed(2)}→${c.newCov.toFixed(2)}  ${c.query.slice(0, 40)}`)
    }
  }

  const outPath = path.join(__dirname, '..', 'docs/rag/eval/2026-07-23-rerank-weight-regression.json')
  fs.writeFileSync(outPath, JSON.stringify({
    generatedAt: new Date().toISOString(),
    vectorStore: VECTOR_STORE,
    weightCandidates: WEIGHT_CANDIDATES,
    summary,
    regressions,
    perWeightResults,
  }, null, 2))
  console.log(`\n完整结果写入: ${outPath}`)

  await shutdown()
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.stack || err.message : String(err)
  console.error('FAILED:', message)
  process.exit(1)
})

export {}
