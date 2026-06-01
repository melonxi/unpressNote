#!/usr/bin/env node

/* eslint-disable no-console */

const fs = require('node:fs')
const path = require('node:path')
const { z } = require('zod')

const { configureQuietNativeLogging } = require('./rag-eval-native-logging')
configureQuietNativeLogging(process.env)

const lancedb = require('@lancedb/lancedb')

const { createShutdownGuard } = require('./eval-shutdown-guard')
const { setupEvalInferenceClient } = require('./eval-inference-helper')
const { RAG_TABLE_NAME } = require('../electron/embedding/ragVectorIndex')
const { buildKeywordIndex } = require('../electron/rag/retrieval/keywordRetriever')
const { retrieveHybridCandidates } = require('../electron/rag/retrieval/hybridRetriever')
const { retrieveMultiQuery } = require('../electron/rag/retrieval/multiQueryRetriever')
const { createHeuristicStrategy } = require('../electron/rag/retrieval/rerankStrategy')

const { generateChatCompletion, streamChatCompletion } = require('../electron/aiGeneration/generationClient')
const { buildSearchNotesTool } = require('../electron/aiGeneration/tools/searchNotes')
const { AGENTIC_SYSTEM_PROMPT } = require('../electron/aiGeneration/agenticPrompt')

const {
  validateQuestions,
  assertEvalProfileMatchesIndex,
  getCategory,
} = require('./rag-eval-retrieval-lib')

const shutdownGuard = createShutdownGuard()

function readQuestions(questionsPath) {
  const absolute = path.isAbsolute(questionsPath) ? questionsPath : path.join(process.cwd(), questionsPath)
  return JSON.parse(fs.readFileSync(absolute, 'utf8'))
}

function ensureReportDir(reportPath) {
  const absolute = path.isAbsolute(reportPath) ? reportPath : path.join(process.cwd(), reportPath)
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  return absolute
}

function writeFile(targetPath, content) {
  const absolute = ensureReportDir(targetPath)
  fs.writeFileSync(absolute, content)
  return absolute
}

function resolveAgenticConfig(env = process.env) {
  const vectorStoreDirectory = env.AIDOC_RAG_VECTOR_STORE
  if (!vectorStoreDirectory) {
    throw new Error(
      'AIDOC_RAG_VECTOR_STORE is required.\n' +
      'Example: AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore"',
    )
  }

  const profileType = env.AIDOC_AGENTIC_PROFILE_TYPE || 'openaiCompatible'
  const baseUrl = env.AIDOC_AGENTIC_BASE_URL
  const apiKey = env.AIDOC_AGENTIC_API_KEY
  const model = env.AIDOC_AGENTIC_MODEL
  if (!model) {
    throw new Error(
      'AIDOC_AGENTIC_MODEL is required.\n' +
      'Example (DeepSeek):\n' +
      '  AIDOC_AGENTIC_PROFILE_TYPE=openaiCompatible \\\n' +
      '  AIDOC_AGENTIC_BASE_URL=https://api.deepseek.com \\\n' +
      '  AIDOC_AGENTIC_API_KEY=sk-... \\\n' +
      '  AIDOC_AGENTIC_MODEL=deepseek-chat\n' +
      'Example (Ollama tool-capable model):\n' +
      '  AIDOC_AGENTIC_PROFILE_TYPE=openaiCompatible \\\n' +
      '  AIDOC_AGENTIC_BASE_URL=http://localhost:11434/v1 \\\n' +
      '  AIDOC_AGENTIC_API_KEY=ollama \\\n' +
      '  AIDOC_AGENTIC_MODEL=qwen2.5:14b',
    )
  }

  return {
    vectorStoreDirectory,
    questionsPath: env.AIDOC_RAG_EVAL_QUESTIONS || 'docs/rag/eval/baseline-questions.json',
    reportPath: env.AIDOC_AGENTIC_REPORT || 'docs/rag/eval/latest-agentic-report.json',
    summaryPath: env.AIDOC_AGENTIC_SUMMARY || 'docs/rag/eval/latest-agentic-summary.md',
    embedding: {
      interfaceType: 'transformers',
      model: 'bge-m3',
      dtype: 'q8',
    },
    chatProfile: buildChatProfile(profileType, { baseUrl, apiKey, model }),
    k: 5,
    maxSteps: Number.isFinite(Number(env.AIDOC_AGENTIC_MAX_STEPS))
      ? Number(env.AIDOC_AGENTIC_MAX_STEPS) : 4,
    limit: Number.isFinite(Number(env.AIDOC_AGENTIC_LIMIT))
      ? Number(env.AIDOC_AGENTIC_LIMIT) : null,
    skipModes: (env.AIDOC_AGENTIC_SKIP_MODES || '').split(',').map((s) => s.trim()).filter(Boolean),
  }
}

function buildChatProfile(profileType, { baseUrl, apiKey, model }) {
  if (profileType === 'openaiCompatible') {
    return {
      interfaceType: 'openaiCompatible',
      provider: 'AgenticEval',
      openaiCompatible: { model, baseURL: baseUrl, apiKey: apiKey || 'unused' },
      modelOptions: { temperature: 0.0 },
    }
  }
  if (profileType === 'openai') {
    return {
      interfaceType: 'openai',
      provider: 'OpenAI',
      openai: { model, apiKey, baseURL: baseUrl },
      modelOptions: { temperature: 0.0 },
    }
  }
  if (profileType === 'anthropic') {
    return {
      interfaceType: 'anthropic',
      provider: 'Anthropic',
      anthropic: { model, apiKey, baseURL: baseUrl },
      modelOptions: { temperature: 0.0 },
    }
  }
  throw new Error(`Unsupported AIDOC_AGENTIC_PROFILE_TYPE: ${profileType}`)
}

function makeRagVectorAdapter({ table, embeddings, keywordIndex }) {
  const heuristicStrategy = createHeuristicStrategy()
  return {
    async performRAG(queryOrQueries, k, noteId = null) {
      const queries = Array.isArray(queryOrQueries) ? queryOrQueries : [queryOrQueries]
      let candidates
      if (queries.length <= 1) {
        ;({ candidates } = await retrieveHybridCandidates({
          query: queries[0],
          k,
          noteId,
          table,
          embeddings,
          keywordIndex,
          rerank: true,
          rerankStrategy: heuristicStrategy,
        }))
      } else {
        ;({ candidates } = await retrieveMultiQuery({
          queries,
          k,
          noteId,
          table,
          embeddings,
          keywordIndex,
          rerankStrategy: heuristicStrategy,
        }))
      }
      return candidates.map((c) => [
        { pageContent: c.pageContent, metadata: c.metadata },
        c.distance,
      ])
    },
  }
}

async function loadEsmDeps() {
  const aiModule = await import('ai')
  const standaloneMod = await import('../src/rag/query/standalone.js')
  const expandMod = await import('../src/rag/query/expand.js')
  const groundingMod = await import('../src/rag/citation/grounding.js')
  return {
    tool: aiModule.tool,
    stepCountIs: aiModule.stepCountIs,
    standaloneQuery: standaloneMod.standaloneQuery,
    expandQuery: expandMod.expandQuery,
    toEvidenceList: groundingMod.toEvidenceList,
    buildGroundedMessages: groundingMod.buildGroundedMessages,
    validateCitations: groundingMod.validateCitations,
  }
}

async function runForcedRag({ question, chatProfile, ragVectorAdapter, deps }) {
  const t0 = Date.now()
  const generate = async ({ messages }) => {
    const r = await generateChatCompletion({ profile: chatProfile, messages })
    return { text: r.text || '' }
  }

  let rewritten = question.question
  try {
    const standalone = await deps.standaloneQuery({
      question: question.question,
      history: [],
      generate,
    })
    if (standalone?.rewritten) rewritten = standalone.rewritten.trim() || rewritten
  } catch (e) {
    /* silent */
  }

  let queries = [rewritten]
  try {
    const expansion = await deps.expandQuery({ question: rewritten, generate })
    if (Array.isArray(expansion?.queries) && expansion.queries.length) queries = expansion.queries
  } catch (e) {
    /* silent */
  }

  const results = await ragVectorAdapter.performRAG(queries, 5, null)
  const evidence = deps.toEvidenceList(results, { getNoteTitle: (id) => id })

  const messages = deps.buildGroundedMessages({
    history: [],
    question: question.question,
    evidence,
  })

  let answer = ''
  const stream = await streamChatCompletion({
    profile: chatProfile,
    messages,
    onToken: (token) => { answer += token },
  })

  const t1 = Date.now()
  const citationValidation = deps.validateCitations(stream.text || answer, evidence)

  return {
    mode: 'forced-rag',
    latencyMs: t1 - t0,
    rewrittenQuery: rewritten,
    expandedQueries: queries,
    evidence,
    answer: stream.text || answer,
    toolCalls: [],
    citationValidation,
  }
}

async function runAgentic({ question, chatProfile, ragVectorAdapter, deps, maxSteps }) {
  const t0 = Date.now()
  const generate = async ({ messages }) => {
    const r = await generateChatCompletion({ profile: chatProfile, messages })
    return { text: r.text || '' }
  }

  const searchNotes = buildSearchNotesTool({
    tool: deps.tool,
    z,
    ragVector: ragVectorAdapter,
    getHistory: () => [],
    generate,
    standaloneQuery: deps.standaloneQuery,
    expandQuery: deps.expandQuery,
    toEvidenceList: deps.toEvidenceList,
    noteIdHint: null,
    getNoteTitle: (id) => id,
  })

  const toolCalls = []
  const accumulatedEvidence = []
  let answer = ''

  const stream = await streamChatCompletion({
    profile: chatProfile,
    messages: [
      { role: 'system', content: AGENTIC_SYSTEM_PROMPT },
      { role: 'user', content: question.question },
    ],
    tools: { searchNotes },
    stopWhen: deps.stepCountIs(maxSteps),
    onToken: (token) => { answer += token },
    onToolCall: (call) => {
      toolCalls.push({
        toolCallId: call.toolCallId ?? call.id ?? null,
        toolName: call.toolName ?? call.name ?? null,
        args: call.args ?? call.input ?? null,
        startedAt: Date.now(),
      })
    },
    onToolResult: (result) => {
      const slot = toolCalls.find((c) => c.toolCallId === (result.toolCallId ?? result.id))
      const out = result.output ?? result.result ?? null
      if (slot) {
        slot.endedAt = Date.now()
        slot.evidenceCount = Array.isArray(out?.evidence) ? out.evidence.length : 0
      }
      if (Array.isArray(out?.evidence)) {
        accumulatedEvidence.push(...out.evidence)
      }
    },
  })

  const t1 = Date.now()
  const citationValidation = deps.validateCitations(stream.text || answer, accumulatedEvidence)

  return {
    mode: 'agentic',
    latencyMs: t1 - t0,
    toolCalls,
    evidence: accumulatedEvidence,
    answer: stream.text || answer,
    citationValidation,
  }
}

function evaluateQuestionResult({ question, modeResult }) {
  const expectedNoteIds = new Set((question.expectedNoteIds || []).map(String))
  const expectedChunkIds = new Set((question.expectedChunkIds || []).map(String))
  const isPositive = expectedNoteIds.size > 0 || expectedChunkIds.size > 0

  const evidence = Array.isArray(modeResult.evidence) ? modeResult.evidence : []
  const evidenceNoteIds = new Set(evidence.map((e) => String(e.noteId || '')).filter(Boolean))
  const evidenceChunkIds = new Set(evidence.map((e) => String(e.chunkId || '')).filter(Boolean))

  let evidenceHit = null
  if (isPositive) {
    evidenceHit = false
    for (const id of expectedNoteIds) {
      if (evidenceNoteIds.has(id)) { evidenceHit = true; break }
    }
    if (!evidenceHit) {
      for (const id of expectedChunkIds) {
        if (evidenceChunkIds.has(id)) { evidenceHit = true; break }
      }
    }
  }

  const toolCalls = Array.isArray(modeResult.toolCalls) ? modeResult.toolCalls : []
  const toolCalled = toolCalls.length > 0

  return {
    isPositive,
    evidenceHit,
    toolCalled,
    toolCallCount: toolCalls.length,
    latencyMs: modeResult.latencyMs,
    evidenceCount: evidence.length,
    answerPreview: (modeResult.answer || '').slice(0, 200),
    invalidCitationIds: modeResult.citationValidation?.invalidCitationIds || [],
  }
}

function aggregate(perQuestion) {
  const byMode = { 'forced-rag': {}, agentic: {} }
  const buckets = {
    positive: { count: 0, hit: 0, toolCalled: 0, latencies: [] },
    negative: { count: 0, hit: 0, toolCalled: 0, latencies: [] },
  }
  const initBucket = () => ({
    positive: { count: 0, hit: 0, toolCalled: 0, latencies: [] },
    negative: { count: 0, hit: 0, toolCalled: 0, latencies: [] },
  })
  byMode['forced-rag'] = initBucket()
  byMode['agentic'] = initBucket()

  for (const entry of perQuestion) {
    for (const [mode, modeEval] of Object.entries(entry.modes)) {
      const bucket = byMode[mode]?.[modeEval.isPositive ? 'positive' : 'negative']
      if (!bucket) continue
      bucket.count += 1
      bucket.latencies.push(modeEval.latencyMs)
      if (modeEval.toolCalled) bucket.toolCalled += 1
      if (modeEval.evidenceHit === true) bucket.hit += 1
    }
  }

  function pct(n, d) { return d === 0 ? null : n / d }
  function pctStr(n, d) {
    const v = pct(n, d)
    return v === null ? 'n/a' : `${(v * 100).toFixed(1)}%`
  }
  function pctile(arr, p) {
    if (!arr.length) return null
    const sorted = [...arr].sort((a, b) => a - b)
    const idx = Math.max(0, Math.floor(sorted.length * p) - 1)
    return sorted[Math.min(idx, sorted.length - 1)]
  }

  function summarizeBucket(bucket) {
    return {
      count: bucket.count,
      toolCallRate: pct(bucket.toolCalled, bucket.count),
      hitRate: pct(bucket.hit, bucket.count),
      latencyP50: pctile(bucket.latencies, 0.5),
      latencyP95: pctile(bucket.latencies, 0.95),
    }
  }

  return {
    byMode: {
      'forced-rag': {
        positive: summarizeBucket(byMode['forced-rag'].positive),
        negative: summarizeBucket(byMode['forced-rag'].negative),
      },
      agentic: {
        positive: summarizeBucket(byMode['agentic'].positive),
        negative: summarizeBucket(byMode['agentic'].negative),
      },
    },
    helpers: { pctStr, pctile },
  }
}

function renderSummaryMd({ generatedAt, config, perQuestion, summary }) {
  const lines = []
  lines.push('# RAG Agentic Eval — agentic vs forced-rag')
  lines.push('')
  lines.push(`> Generated by \`scripts/rag-eval-agentic.js\` on ${generatedAt}.`)
  lines.push(`> Fixture: ${perQuestion.length} questions`
    + ` (${perQuestion.filter((q) => q.modes.agentic?.isPositive).length} positive,`
    + ` ${perQuestion.filter((q) => !q.modes.agentic?.isPositive).length} negative).`)
  lines.push(`> Chat model: \`${config.chatProfile?.openaiCompatible?.model
    ?? config.chatProfile?.openai?.model
    ?? config.chatProfile?.anthropic?.model
    ?? 'unknown'}\``)
  lines.push('')
  lines.push('## Headline')
  lines.push('')
  lines.push('| metric | forced-rag | agentic |')
  lines.push('| --- | --- | --- |')
  const agg = summary
  function row(label, getter) {
    return `| ${label} | ${getter(agg.byMode['forced-rag'])} | ${getter(agg.byMode.agentic)} |`
  }
  function fmtPct(v) { return v === null ? 'n/a' : `${(v * 100).toFixed(1)}%` }
  function fmtMs(v) { return v === null ? 'n/a' : `${v}ms` }
  lines.push(row('positive · tool-call rate', (m) => fmtPct(m.positive.toolCallRate)))
  lines.push(row('positive · evidence hit',  (m) => fmtPct(m.positive.hitRate)))
  lines.push(row('positive · latency p50',   (m) => fmtMs(m.positive.latencyP50)))
  lines.push(row('positive · latency p95',   (m) => fmtMs(m.positive.latencyP95)))
  lines.push(row('negative · tool-call rate (lower=better)', (m) => fmtPct(m.negative.toolCallRate)))
  lines.push(row('negative · latency p50',   (m) => fmtMs(m.negative.latencyP50)))
  lines.push(row('negative · latency p95',   (m) => fmtMs(m.negative.latencyP95)))
  lines.push('')
  lines.push('## Per-question detail')
  lines.push('')
  lines.push('| id | category | class | forced-rag tool | forced-rag hit | agentic tool | agentic hit | agentic toolCalls |')
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const q of perQuestion) {
    const f = q.modes['forced-rag'] || {}
    const a = q.modes.agentic || {}
    const cls = (f.isPositive ?? a.isPositive) ? 'pos' : 'neg'
    function hitStr(h) {
      if (h === true) return '✅'
      if (h === false) return '❌'
      return '—'
    }
    function callStr(c) { return c ? '🔍' : '·' }
    lines.push(`| ${q.id} | ${q.category || '?'} | ${cls} | `
      + `${callStr(f.toolCalled)} | ${hitStr(f.evidenceHit)} | `
      + `${callStr(a.toolCalled)} | ${hitStr(a.evidenceHit)} | ${a.toolCallCount ?? '—'} |`)
  }
  lines.push('')
  return lines.join('\n')
}

async function main() {
  const config = resolveAgenticConfig(process.env)
  let questions = readQuestions(config.questionsPath)
  validateQuestions(questions)
  if (config.limit) questions = questions.slice(0, config.limit)

  const { embeddings, shutdown, manifest } = await setupEvalInferenceClient()
  shutdownGuard.setShutdown(shutdown)
  config.embedding = {
    interfaceType: 'transformers',
    model: 'bge-m3',
    dtype: manifest.embed.dtype,
    revision: manifest.embed.revision,
  }

  const probeVector = await embeddings.embedQuery('agentic eval probe')
  assertEvalProfileMatchesIndex({
    vectorStoreDirectory: config.vectorStoreDirectory,
    embedding: config.embedding,
    embeddingDim: probeVector.length,
  })

  const db = await lancedb.connect(config.vectorStoreDirectory)
  const tableNames = await db.tableNames()
  if (!tableNames.includes(RAG_TABLE_NAME)) {
    throw new Error(`RAG vector table ${RAG_TABLE_NAME} not found in ${config.vectorStoreDirectory}.`)
  }
  const table = await db.openTable(RAG_TABLE_NAME)
  const keywordIndex = await buildKeywordIndex({ table })
  const ragVectorAdapter = makeRagVectorAdapter({ table, embeddings, keywordIndex })

  const deps = await loadEsmDeps()

  const runForced = !config.skipModes.includes('forced-rag')
  const runAgent = !config.skipModes.includes('agentic')

  const perQuestion = []
  let qi = 0
  for (const question of questions) {
    qi += 1
    process.stdout.write(`[${qi}/${questions.length}] ${question.id} ${question.question.slice(0, 50)}…\n`)
    const entry = { id: question.id, category: getCategory(question), question: question.question, modes: {} }

    if (runForced) {
      try {
        const result = await runForcedRag({ question, chatProfile: config.chatProfile, ragVectorAdapter, deps })
        entry.modes['forced-rag'] = evaluateQuestionResult({ question, modeResult: result })
        entry.modes['forced-rag'].rewrittenQuery = result.rewrittenQuery
      } catch (error) {
        console.error(`  forced-rag failed for ${question.id}:`, error.message)
        entry.modes['forced-rag'] = { error: error.message }
      }
    }

    if (runAgent) {
      try {
        const result = await runAgentic({
          question, chatProfile: config.chatProfile, ragVectorAdapter, deps, maxSteps: config.maxSteps,
        })
        entry.modes.agentic = evaluateQuestionResult({ question, modeResult: result })
        entry.modes.agentic.toolCalls = (result.toolCalls || []).map((c) => ({
          toolName: c.toolName,
          query: c.args?.query,
          evidenceCount: c.evidenceCount,
          latencyMs: c.endedAt && c.startedAt ? c.endedAt - c.startedAt : null,
        }))
      } catch (error) {
        console.error(`  agentic failed for ${question.id}:`, error.message)
        entry.modes.agentic = { error: error.message }
      }
    }

    perQuestion.push(entry)
  }

  const summary = aggregate(perQuestion)
  const generatedAt = new Date().toISOString()
  const report = { generatedAt, config: { ...config, chatProfile: { ...config.chatProfile, openaiCompatible: { ...(config.chatProfile.openaiCompatible || {}), apiKey: '[redacted]' } } }, perQuestion, summary: summary.byMode }
  const reportPath = writeFile(config.reportPath, `${JSON.stringify(report, null, 2)}\n`)
  const summaryMd = renderSummaryMd({ generatedAt, config, perQuestion, summary })
  const summaryPath = writeFile(config.summaryPath, `${summaryMd}\n`)

  console.log('\n=== Agentic Eval Headline ===')
  console.log(`forced-rag positive: tool=${summary.helpers.pctStr(perQuestion.filter((q) => q.modes['forced-rag']?.isPositive && q.modes['forced-rag']?.toolCalled).length, perQuestion.filter((q) => q.modes['forced-rag']?.isPositive).length)}, hit=${summary.helpers.pctStr(perQuestion.filter((q) => q.modes['forced-rag']?.isPositive && q.modes['forced-rag']?.evidenceHit === true).length, perQuestion.filter((q) => q.modes['forced-rag']?.isPositive).length)}`)
  console.log(`agentic    positive: tool=${summary.helpers.pctStr(perQuestion.filter((q) => q.modes.agentic?.isPositive && q.modes.agentic?.toolCalled).length, perQuestion.filter((q) => q.modes.agentic?.isPositive).length)}, hit=${summary.helpers.pctStr(perQuestion.filter((q) => q.modes.agentic?.isPositive && q.modes.agentic?.evidenceHit === true).length, perQuestion.filter((q) => q.modes.agentic?.isPositive).length)}`)
  console.log(`forced-rag negative: tool=${summary.helpers.pctStr(perQuestion.filter((q) => q.modes['forced-rag'] && q.modes['forced-rag'].isPositive === false && q.modes['forced-rag']?.toolCalled).length, perQuestion.filter((q) => q.modes['forced-rag'] && q.modes['forced-rag'].isPositive === false).length)}`)
  console.log(`agentic    negative: tool=${summary.helpers.pctStr(perQuestion.filter((q) => q.modes.agentic && q.modes.agentic.isPositive === false && q.modes.agentic?.toolCalled).length, perQuestion.filter((q) => q.modes.agentic && q.modes.agentic.isPositive === false).length)}  (lower = better)`)
  console.log('')
  console.log(`Report:  ${reportPath}`)
  console.log(`Summary: ${summaryPath}`)
  await shutdownGuard.shutdownOnce()
}

main().catch(async (err) => {
  await shutdownGuard.shutdownOnce()
  console.error('Agentic eval failed:', err.stack || err.message || err)
  process.exit(1)
})
