#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')

const lancedb = require('@lancedb/lancedb')

const { createOllamaEmbeddings } = require('../electron/embedding/ollamaEmbeddings')
const { RAG_TABLE_NAME } = require('../electron/embedding/ragVectorIndex')
const { retrieveVectorCandidates } = require('../electron/rag/retrieval/vectorRetriever')
const {
  computeQuestionMetrics,
  aggregateMetrics,
} = require('../electron/rag/retrieval/retrievalMetrics')
const {
  validateQuestions,
  resolveConfigFromEnv,
  assertEvalProfileMatchesIndex,
  buildReport,
  formatTerminalSummary,
} = require('./rag-eval-retrieval-lib')

function readQuestions(questionsPath) {
  const absolute = path.isAbsolute(questionsPath)
    ? questionsPath
    : path.join(process.cwd(), questionsPath)
  const raw = fs.readFileSync(absolute, 'utf8')
  return JSON.parse(raw)
}

function ensureReportDir(reportPath) {
  const absolute = path.isAbsolute(reportPath)
    ? reportPath
    : path.join(process.cwd(), reportPath)
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  return absolute
}

function writeReport(reportPath, report) {
  const absolute = ensureReportDir(reportPath)
  try {
    fs.writeFileSync(absolute, `${JSON.stringify(report, null, 2)}\n`)
  } catch (error) {
    throw new Error(`Failed to write RAG eval report at ${reportPath}: ${error.message}`)
  }
  return absolute
}

async function main() {
  const config = resolveConfigFromEnv(process.env)

  const questions = readQuestions(config.questionsPath)
  validateQuestions(questions)

  const embeddings = createOllamaEmbeddings({
    interfaceType: config.embedding.interfaceType,
    model: config.embedding.model,
    baseUrl: config.embedding.baseUrl,
  })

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

  const perQuestion = []
  const traces = []
  const latencies = []

  for (const question of questions) {
    let trace
    let candidates
    try {
      const result = await retrieveVectorCandidates({
        query: question.question,
        k: config.k,
        noteId: null,
        table,
        embeddings,
        questionId: question.id,
      })
      candidates = result.candidates
      trace = result.trace
    } catch (error) {
      throw new Error(`RAG retrieval eval could not embed query ${question.id}: ${error.message}`)
    }

    const metrics = computeQuestionMetrics({ question, candidates, k: config.k })
    perQuestion.push(metrics)
    traces.push(trace)
    latencies.push(trace.timings.totalMs)
  }

  const summary = aggregateMetrics({ perQuestion, latencies })
  const generatedAt = new Date().toISOString()
  const report = buildReport({ generatedAt, config, perQuestion, traces, summary })

  writeReport(config.reportPath, report)
  console.log(formatTerminalSummary(summary, config.reportPath))
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
