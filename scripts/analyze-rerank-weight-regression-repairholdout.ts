#!/usr/bin/env node
/**
 * 权重回归实验（repair-holdout 16 题版）：用可信 bge-m3 索引重新核实
 * obbase-001/007/009（先前用不可靠标题匹配 ground truth 挖出的"排序问题"候选）
 * 在真实索引 + 真实 noteId 映射下，权重调整是否真的能修复它们。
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
const QUESTIONS_PATH = path.join(__dirname, '..', 'docs/rag/eval/obbase-agentic-repair-holdout-source.json')
const IMPORTED_PREFIX = '[ObBase Eval] '

interface RerankedCandidate {
  pageContent?: unknown
  metadata?: { noteId?: unknown }
}

interface WeightResult {
  id: string
  query: string
  sourceRel: string | null
  cov: number
  sourceHit: boolean
  topRels: Array<string | null>
  dominantNoteCounts: Record<string, number>
}

interface WeightSummary {
  full: number
  partial: number
  miss: number
  fullRate: number
  sourceHitRate: number
}

interface RegressionChange {
  id: string
  query: string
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
  const FOCUS_INDEXES = new Set([0, 6, 8]) // obbase-001 / 007 / 009 (0-indexed)

  const perWeightResults: Record<string, WeightResult[]> = Object.fromEntries(
    Object.keys(WEIGHT_CANDIDATES).map((name) => [name, []]),
  )

  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i]
    const id = `obbase-${String(i + 1).padStart(3, '0')}`
    console.log(`[${id}] ${q.query}`)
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
      const dominantNoteCounts: Record<string, number> = {}
      for (const c of reranked as RerankedCandidate[]) {
        const rel = relByNoteId.get(String(c.metadata?.noteId || '')) || 'unknown'
        dominantNoteCounts[rel] = (dominantNoteCounts[rel] || 0) + 1
      }
      perWeightResults[name].push({
        id, query: q.query, sourceRel: q.sourceRel, cov: cov.score, sourceHit, topRels, dominantNoteCounts,
      })
    }
  }

  console.log('\n=== 汇总（16 题）===')
  const summary: Record<string, WeightSummary> = {}
  for (const [name, results] of Object.entries(perWeightResults)) {
    const full = results.filter((r) => r.cov >= 1).length
    const partial = results.filter((r) => r.cov > 0 && r.cov < 1).length
    const miss = results.filter((r) => r.cov === 0).length
    const sourceHitCount = results.filter((r) => r.sourceHit).length
    summary[name] = { full, partial, miss, fullRate: full / results.length, sourceHitRate: sourceHitCount / results.length }
    console.log(`${name.padEnd(12)} full=${full} partial=${partial} miss=${miss} fullRate=${(full / results.length * 100).toFixed(1)}% sourceHitRate=${(sourceHitCount / results.length * 100).toFixed(1)}%`)
  }

  console.log('\n=== 重点核实：obbase-001 / 007 / 009 ===')
  for (const idx of FOCUS_INDEXES) {
    console.log(`\n--- ${perWeightResults.baseline[idx].id}: ${perWeightResults.baseline[idx].query} ---`)
    console.log(`sourceRel(正确来源): ${perWeightResults.baseline[idx].sourceRel}`)
    for (const name of Object.keys(WEIGHT_CANDIDATES)) {
      const r = perWeightResults[name][idx]
      console.log(`  [${name}] cov=${r.cov.toFixed(2)} sourceHit=${r.sourceHit} topRels=${JSON.stringify(r.topRels)}`)
    }
  }

  console.log('\n=== 相对 baseline 的逐题变化（16 题全量，检查回归）===')
  const baseline = perWeightResults.baseline
  const regressions: Record<string, RegressionChange[]> = {}
  for (const [name, results] of Object.entries(perWeightResults)) {
    if (name === 'baseline') continue
    const changes = []
    for (let i = 0; i < results.length; i += 1) {
      const b = baseline[i].cov
      const n = results[i].cov
      if (b !== n) changes.push({ id: results[i].id, query: results[i].query, baselineCov: b, newCov: n, delta: n - b })
    }
    regressions[name] = changes
    console.log(`\n--- ${name}: ${changes.length} 题发生变化 ---`)
    for (const c of changes) {
      console.log(`  ${c.delta > 0 ? '↑改善' : '↓回归'} [${c.id}] cov ${c.baselineCov.toFixed(2)}→${c.newCov.toFixed(2)}  ${c.query.slice(0, 40)}`)
    }
  }

  const outPath = path.join(__dirname, '..', 'docs/rag/eval/2026-07-23-rerank-weight-regression-repairholdout.json')
  fs.writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), vectorStore: VECTOR_STORE, weightCandidates: WEIGHT_CANDIDATES, summary, regressions, perWeightResults }, null, 2))
  console.log(`\n完整结果写入: ${outPath}`)

  await shutdown()
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.stack || err.message : String(err)
  console.error('FAILED:', message)
  process.exit(1)
})

export {}
