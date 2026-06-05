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
const { createCrossEncoderStrategy } = require('../electron/rag/retrieval/crossEncoderReranker')
const { createCrossEncoderScoreFn } = require('../electron/rag/retrieval/crossEncoderModel')
const { expandCandidates, normalizeRows } = require('../electron/rag/retrieval/contextExpander')

const { generateChatCompletion, streamChatCompletion } = require('../electron/aiGeneration/generationClient')
const { buildSearchNotesTool } = require('../electron/aiGeneration/tools/searchNotes')
const { AGENTIC_SYSTEM_PROMPT } = require('../electron/aiGeneration/agenticPrompt')

const {
  validateQuestions,
  assertEvalProfileMatchesIndex,
  getCategory,
} = require('./rag-eval-retrieval-lib')
const {
  evaluateQuestionErrorResult,
  evaluateQuestionResult,
  aggregateAgenticGates,
  filterQuestionsForAgenticEval,
  makeForcedRagToolCalls,
  parseObjectiveFilter,
  parseSplitFilter,
  renderAgenticSummaryMd,
} = require('./rag-eval-agentic-lib')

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
  const judgeMode = env.AIDOC_AGENTIC_JUDGE_MODE || 'deterministic'
  if (!['deterministic', 'llm', 'both'].includes(judgeMode)) {
    throw new Error(`Unsupported AIDOC_AGENTIC_JUDGE_MODE: ${judgeMode}`)
  }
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
    judgeMode,
    evalSplit: parseSplitFilter(env.AIDOC_AGENTIC_EVAL_SPLIT),
    evalObjectives: parseObjectiveFilter(env.AIDOC_AGENTIC_EVAL_OBJECTIVES),
    judgeProfile: buildJudgeProfile(env),
    k: 5,
    maxSteps: Number.isFinite(Number(env.AIDOC_AGENTIC_MAX_STEPS))
      ? Number(env.AIDOC_AGENTIC_MAX_STEPS) : 4,
    limit: parseAgenticLimit(env.AIDOC_AGENTIC_LIMIT),
    skipModes: (env.AIDOC_AGENTIC_SKIP_MODES || '').split(',').map((s) => s.trim()).filter(Boolean),
    adaptiveDisable: env.AIDOC_RAG_ADAPTIVE_DISABLE === '1',
  }
}

function parseAgenticLimit(value) {
  if (value === undefined || value === null || value === '') return null
  const limit = Number(value)
  if (!Number.isFinite(limit) || limit <= 0) {
    throw new Error(`AIDOC_AGENTIC_LIMIT must be a positive finite number, got ${String(value)}`)
  }
  return limit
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

function buildJudgeProfile(env = process.env) {
  const hasJudgeEnv = [
    'AIDOC_AGENTIC_JUDGE_PROFILE_TYPE',
    'AIDOC_AGENTIC_JUDGE_MODEL',
    'AIDOC_AGENTIC_JUDGE_BASE_URL',
    'AIDOC_AGENTIC_JUDGE_API_KEY',
  ].some((key) => env[key])
  if (!hasJudgeEnv) return null

  return buildChatProfile(env.AIDOC_AGENTIC_JUDGE_PROFILE_TYPE || env.AIDOC_AGENTIC_PROFILE_TYPE || 'openaiCompatible', {
    baseUrl: env.AIDOC_AGENTIC_JUDGE_BASE_URL || env.AIDOC_AGENTIC_BASE_URL,
    apiKey: env.AIDOC_AGENTIC_JUDGE_API_KEY || env.AIDOC_AGENTIC_API_KEY,
    model: env.AIDOC_AGENTIC_JUDGE_MODEL || env.AIDOC_AGENTIC_MODEL,
  })
}

function makeRagVectorAdapter({ table, embeddings, keywordIndex }) {
  const heuristicStrategy = createHeuristicStrategy()
  let crossEncoderStrategy = null
  const getCrossEncoderStrategy = () => {
    if (!crossEncoderStrategy) {
      const scoreFn = createCrossEncoderScoreFn({ inferenceClient: null })
      crossEncoderStrategy = createCrossEncoderStrategy({ scoreFn })
    }
    return crossEncoderStrategy
  }

  const adapter = {
    lastRetrievalTrace: null,
    async performRAG(queryOrQueries, k, noteId = null, options = {}) {
      const queries = Array.isArray(queryOrQueries) ? queryOrQueries : [queryOrQueries]
      const rerankStrategy = options.rerankStrategyName === 'cross-encoder'
        ? getCrossEncoderStrategy()
        : heuristicStrategy

      let candidates
      let trace
      if (queries.length <= 1) {
        ;({ candidates, trace } = await retrieveHybridCandidates({
          query: queries[0],
          k,
          noteId,
          table,
          embeddings,
          keywordIndex,
          rerank: true,
          rerankStrategy,
        }))
      } else {
        ;({ candidates, trace } = await retrieveMultiQuery({
          queries,
          k,
          noteId,
          table,
          embeddings,
          keywordIndex,
          rerankStrategy,
        }))
      }

      // Production RagVector applies context expansion by default; mirror it so the
      // adaptive controller's fast-path/fallback behaviour matches the real app.
      if (options.expandContext !== false) {
        const { candidates: expanded, expansionTrace } = await expandCandidates({
          candidates,
          loadNoteChunks: async (candidateNoteId) => {
            const rows = await table.query().limit(await table.countRows()).toArray()
            return normalizeRows(rows).filter((row) => row.noteId === candidateNoteId)
          },
          options: { ...options, query: queries.join(' ') },
        })
        candidates = expanded
        trace = { ...trace, expansion: expansionTrace }
      }

      adapter.lastRetrievalTrace = trace
      return candidates.map((c) => [
        { pageContent: c.pageContent, metadata: c.metadata },
        c.distance,
      ])
    },
  }
  return adapter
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
    toolCalls: makeForcedRagToolCalls({
      queries,
      evidence,
      startedAt: t0,
      endedAt: t1,
    }),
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
    getLastTrace: () => ragVectorAdapter.lastRetrievalTrace ?? null,
    env: process.env,
  })

  const toolCalls = []
  const accumulatedEvidence = []
  let answer = ''
  let latestReadiness = null
  let latestAdaptiveTrace = null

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
        slot.readiness = out?.readiness || null
        slot.adaptiveTrace = out?.adaptiveTrace || null
      }
      if (out?.readiness) latestReadiness = out.readiness
      if (out?.adaptiveTrace) latestAdaptiveTrace = out.adaptiveTrace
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
    readiness: latestReadiness,
    adaptiveTrace: latestAdaptiveTrace,
  }
}

function redactProfile(profile) {
  if (!profile) return profile
  const redacted = { ...profile }
  for (const key of ['openaiCompatible', 'openai', 'anthropic']) {
    if (!redacted[key]) continue
    redacted[key] = { ...redacted[key] }
    if (Object.prototype.hasOwnProperty.call(redacted[key], 'apiKey')) {
      redacted[key].apiKey = '[redacted]'
    }
  }
  return redacted
}

function redactAgenticConfig(config) {
  const chatProfile = redactProfile(config.chatProfile)
  const judgeProfile = redactProfile(config.judgeProfile)
  return { ...config, chatProfile, judgeProfile }
}

function pctStr(value) {
  return value == null ? 'n/a' : `${(value * 100).toFixed(1)}%`
}

function buildJudgeEvidencePreview(evidence = []) {
  if (!Array.isArray(evidence)) return []
  return evidence.slice(0, 8).map((item) => {
    const previewSource = item?.preview !== undefined && item?.preview !== null
      ? item.preview
      : item?.content
    return {
      citationId: item?.citationId ?? null,
      noteId: item?.noteId ?? null,
      chunkId: item?.chunkId ?? null,
      preview: String(previewSource ?? '').slice(0, 240),
    }
  })
}

function readJudgeScore(parsed, key) {
  const value = parsed?.[key]
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${key} must be a finite number in [0, 1]`)
  }
  return value
}

function normalizeLlmJudgeResult(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('LLM judge response must be a JSON object')
  }
  const correctness = readJudgeScore(parsed, 'correctness')
  const faithfulness = readJudgeScore(parsed, 'faithfulness')
  const citationSupport = readJudgeScore(parsed, 'citationSupport')
  if (typeof parsed.passes !== 'boolean') {
    throw new Error('passes must be a boolean')
  }
  if (typeof parsed.reason !== 'string') {
    throw new Error('reason must be a string')
  }
  return {
    correctness,
    faithfulness,
    citationSupport,
    passes: parsed.passes,
    reason: parsed.reason,
  }
}

async function runLlmJudge({ question, modeResult, chatProfile }) {
  if (!question?.answerJudge) return null

  try {
    const judge = question.answerJudge
    const response = await generateChatCompletion({
      profile: chatProfile,
      messages: [
        {
          role: 'system',
          content: [
            'You are a strict RAG evaluation judge.',
            'Return JSON only, with no markdown, prose, or code fences.',
            'Score correctness, faithfulness, and citationSupport from 0 to 1.',
            'Set passes to true only when the answer satisfies all required assertions, avoids forbidden assertions, and uses citations as expected.',
            'The JSON schema is: {"correctness":number,"faithfulness":number,"citationSupport":number,"passes":boolean,"reason":string}.',
          ].join('\n'),
        },
        {
          role: 'user',
          content: JSON.stringify({
            question: question.question,
            referenceAnswer: judge.referenceAnswer,
            requiredAssertions: judge.requiredAssertions || [],
            forbiddenAssertions: judge.forbiddenAssertions || [],
            expectedCitationSupport: judge.citationSupport,
            evidence: buildJudgeEvidencePreview(modeResult?.evidence),
            answer: modeResult?.answer || '',
            citationValidation: modeResult?.citationValidation || null,
          }),
        },
      ],
    })
    const parsed = JSON.parse(response.text)
    return normalizeLlmJudgeResult(parsed)
  } catch (error) {
    return { judgeError: error?.message || String(error) }
  }
}

async function main() {
  const config = resolveAgenticConfig(process.env)
  let questions = readQuestions(config.questionsPath)
  validateQuestions(questions)
  questions = filterQuestionsForAgenticEval(questions, config)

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
    const entry = {
      id: question.id,
      category: getCategory(question),
      evalSplit: question.evalSplit || 'dev',
      evalObjectives: question.evalObjectives || [],
      question: question.question,
      modes: {},
    }

    if (runForced) {
      try {
        const result = await runForcedRag({ question, chatProfile: config.chatProfile, ragVectorAdapter, deps })
        const llmJudge = ['llm', 'both'].includes(config.judgeMode)
          ? await runLlmJudge({
            question,
            modeResult: result,
            chatProfile: config.judgeProfile || config.chatProfile,
          })
          : null
        entry.modes['forced-rag'] = evaluateQuestionResult({
          question,
          modeResult: result,
          ...(llmJudge ? { llmJudge } : {}),
        })
        entry.modes['forced-rag'].rewrittenQuery = result.rewrittenQuery
      } catch (error) {
        console.error(`  forced-rag failed for ${question.id}:`, error.message)
        entry.modes['forced-rag'] = evaluateQuestionErrorResult({ question, error })
      }
    }

    if (runAgent) {
      const agenticModeKey = config.adaptiveDisable ? 'agentic-baseline' : 'agentic'
      try {
        const result = await runAgentic({
          question, chatProfile: config.chatProfile, ragVectorAdapter, deps, maxSteps: config.maxSteps,
        })
        const llmJudge = ['llm', 'both'].includes(config.judgeMode)
          ? await runLlmJudge({
            question,
            modeResult: result,
            chatProfile: config.judgeProfile || config.chatProfile,
          })
          : null
        entry.modes[agenticModeKey] = evaluateQuestionResult({
          question,
          modeResult: result,
          ...(llmJudge ? { llmJudge } : {}),
        })
        entry.modes[agenticModeKey].toolCalls = (result.toolCalls || []).map((c) => ({
          toolName: c.toolName,
          query: c.args?.query,
          evidenceCount: c.evidenceCount,
          latencyMs: c.endedAt && c.startedAt ? c.endedAt - c.startedAt : null,
        }))
      } catch (error) {
        console.error(`  ${agenticModeKey} failed for ${question.id}:`, error.message)
        entry.modes[agenticModeKey] = evaluateQuestionErrorResult({ question, error })
      }
    }

    perQuestion.push(entry)
  }

  const summary = aggregateAgenticGates(perQuestion)
  const generatedAt = new Date().toISOString()
  const report = { generatedAt, config: redactAgenticConfig(config), perQuestion, summary }
  const reportPath = writeFile(config.reportPath, `${JSON.stringify(report, null, 2)}\n`)
  const summaryMd = renderAgenticSummaryMd({ generatedAt, perQuestion, summary })
  const summaryPath = writeFile(config.summaryPath, `${summaryMd}\n`)

  console.log('\n=== Agentic Eval Headline ===')
  console.log(`forced-rag positive: tool=${pctStr(summary.byMode['forced-rag']?.positive.toolCallRate)}, hit=${pctStr(summary.byMode['forced-rag']?.positive.hitRate)}`)
  console.log(`agentic    positive: tool=${pctStr(summary.byMode.agentic?.positive.toolCallRate)}, hit=${pctStr(summary.byMode.agentic?.positive.hitRate)}`)
  console.log(`forced-rag negative: tool=${pctStr(summary.byMode['forced-rag']?.negative.toolCallRate)}`)
  console.log(`agentic    negative: tool=${pctStr(summary.byMode.agentic?.negative.toolCallRate)}  (lower = better)`)
  if (summary.gates.agentic) {
    console.log(`agentic router: search=${pctStr(summary.gates.agentic.router.searchDecisionAccuracy)}, note-answer=${pctStr(summary.gates.agentic.router.noteAnswerDecisionAccuracy)}, abstention=${pctStr(summary.gates.agentic.router.abstentionAccuracy)}`)
    console.log(`agentic answer: pass=${pctStr(summary.gates.agentic.answerQuality.deterministicPassRate)}, citations=${pctStr(summary.gates.agentic.answerQuality.citationSupportPassRate)}`)
  }
  console.log('')
  console.log(`Report:  ${reportPath}`)
  console.log(`Summary: ${summaryPath}`)
  await shutdownGuard.shutdownOnce()
}

if (require.main === module) {
  main().catch(async (err) => {
    await shutdownGuard.shutdownOnce()
    console.error('Agentic eval failed:', err.stack || err.message || err)
    process.exit(1)
  })
}

module.exports = {
  buildChatProfile,
  buildJudgeEvidencePreview,
  buildJudgeProfile,
  normalizeLlmJudgeResult,
  resolveAgenticConfig,
  redactAgenticConfig,
}
