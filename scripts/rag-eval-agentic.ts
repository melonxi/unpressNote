#!/usr/bin/env node

import type { EvalObjective, EvalSplit, EvaluationQuestion } from './rag-eval-types'
import type { ChatMessage } from '../src/types/ipc'
import type {
  EvidenceItem as GroundedEvidenceItem,
  GroundedMessagesOptions,
} from '../src/rag/citation/grounding'

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

export {}
const { z } = require('zod')

const { configureQuietNativeLogging } = require('./rag-eval-native-logging')
configureQuietNativeLogging(process.env)

const lancedb = require('@lancedb/lancedb')

const { createShutdownGuard } = require('./eval-shutdown-guard')
const { setupEvalInferenceClient } = require('./eval-inference-helper')
const { RAG_TABLE_NAME } = require('../electron/embedding/ragVectorIndex')
const { buildKeywordIndex } = require('../electron/rag/retrieval/keywordRetriever')
const { retrieveKeywordCandidates } = require('../electron/rag/retrieval/keywordRetriever')
const { retrieveHybridCandidates } = require('../electron/rag/retrieval/hybridRetriever')
const { retrieveMultiQuery } = require('../electron/rag/retrieval/multiQueryRetriever')
const { createHeuristicStrategy } = require('../electron/rag/retrieval/rerankStrategy')
const { createCrossEncoderStrategy } = require('../electron/rag/retrieval/crossEncoderReranker')
const { createCrossEncoderScoreFn } = require('../electron/rag/retrieval/crossEncoderModel')
const { expandCandidates, normalizeRows } = require('../electron/rag/retrieval/contextExpander')
const { readRowsForNoteFiltered } = require('../electron/rag/chunkCache')

const { generateChatCompletion, streamChatCompletion } = require('../electron/aiGeneration/generationClient')
const { buildSearchNotesTool } = require('../electron/aiGeneration/tools/searchNotes')
const { buildKeywordSearchNotesTool } = require('../electron/aiGeneration/tools/keywordSearchNotes')
const { buildReadNoteTool } = require('../electron/aiGeneration/tools/readNote')
const { createCorpusAccessSession } = require('../electron/aiGeneration/tools/corpusAccessSession')
const { buildAgenticSystemPrompt } = require('../electron/aiGeneration/agenticPrompt')

const {
  validateQuestions,
  assertEvalProfileMatchesIndex,
  getCategory,
} = require('./rag-eval-retrieval-lib.ts')
const {
  evaluateQuestionErrorResult,
  evaluateQuestionResult,
  aggregateAgenticGates,
  filterQuestionsForAgenticEval,
  makeForcedRagToolCalls,
  normalizeAgenticQuestionFixture,
  parseObjectiveFilter,
  parseSplitFilter,
  renderAgenticSummaryMd,
} = require('./rag-eval-agentic-lib.ts')

const shutdownGuard = createShutdownGuard()

type UnknownRecord = Record<string, unknown>
type JudgeMode = 'deterministic' | 'llm' | 'both'

interface ProviderSettings extends UnknownRecord {
  model?: string
  baseURL?: string
  apiKey?: string
}

interface ChatProfile extends UnknownRecord {
  interfaceType: string
  provider: string
  openaiCompatible?: ProviderSettings
  openai?: ProviderSettings
  anthropic?: ProviderSettings
  modelOptions: { temperature: number }
}

interface EmbeddingProfile {
  interfaceType: string
  model: string
  dtype: string
  revision?: string
}

interface AgenticConfig {
  vectorStoreDirectory: string
  questionsPath: string
  questionOverridesPath: string | null
  splitManifestPath: string | null
  reportPath: string
  summaryPath: string
  embedding: EmbeddingProfile
  chatProfile: ChatProfile
  judgeMode: JudgeMode
  evalSplit: EvalSplit | 'all'
  evalObjectives: EvalObjective[]
  judgeProfile: ChatProfile | null
  k: number
  maxSteps: number
  limit: number | null
  ids: string[]
  skipModes: string[]
  adaptiveDisable: boolean
}

interface TokenUsage extends UnknownRecord {
  promptTokens?: unknown
  completionTokens?: unknown
  totalTokens?: unknown
}

interface UsageSnapshot {
  calls: number
  reportedCalls: number
  promptTokens: number
  completionTokens: number
  totalTokens: number
  complete: boolean
}

interface UsageAccumulator {
  add(usage: unknown): void
  snapshot(): UsageSnapshot
}

interface LanceTable {
  query(): { limit(limit: number): { toArray(): Promise<unknown[]> } }
  countRows(): Promise<number>
}

interface EmbeddingClient {
  embedQuery(query: string): Promise<number[]>
}

interface InferenceSetup {
  embeddings: EmbeddingClient
  shutdown: () => Promise<void> | void
  manifest: { embed: { dtype: string; revision?: string } }
}

interface KeywordIndex {
  idToRow: Map<unknown, UnknownRecord>
}

interface RagRow extends UnknownRecord {
  noteId?: string
}

interface RagCandidate extends UnknownRecord {
  pageContent: string
  metadata: UnknownRecord
  keywordScore?: number
  distance?: number
}

interface RagOptions extends UnknownRecord {
  pathPrefix?: string | null
  maxPerNote?: number | null
  rerankStrategyName?: string
  expandContext?: boolean
}

type RagResult = [{ pageContent: string; metadata: UnknownRecord }, number | undefined]

interface RagVectorAdapter {
  lastRetrievalTrace: unknown
  noteTitleById?: Map<string, string>
  readNoteRows(noteId: string): Promise<unknown>
  performKeywordRAG(query: string, k?: number, noteId?: string | null, options?: RagOptions): Promise<RagResult[]>
  performRAG(queryOrQueries: string | string[], k: number, noteId?: string | null, options?: RagOptions): Promise<RagResult[]>
}

type EvidenceItem = GroundedEvidenceItem

interface CitationValidation {
  citationIds: number[]
  usedCitations: EvidenceItem[]
  invalidCitationIds: number[]
}

interface CompletionResponse {
  text: string
  usage?: TokenUsage
}

interface StreamResponse extends CompletionResponse {}

interface AgentToolCall extends UnknownRecord {
  toolCallId: string | null
  toolName: string | null
  args: UnknownRecord | null
  startedAt: number
  endedAt?: number
  evidenceCount?: number
  citationIds?: unknown[]
  readHint?: unknown
  readiness?: unknown
  adaptiveTrace?: unknown
}

interface AgenticModeResult extends UnknownRecord {
  mode: string
  latencyMs: number
  toolCalls: AgentToolCall[]
  evidence: EvidenceItem[]
  answer: string
  usage: UsageSnapshot
  citationValidation: CitationValidation
  readiness?: unknown
  adaptiveTrace?: unknown
}

interface ForcedRagModeResult extends UnknownRecord {
  mode: 'forced-rag'
  latencyMs: number
  rewrittenQuery: string
  expandedQueries: string[]
  evidence: EvidenceItem[]
  answer: string
  usage: UsageSnapshot
  toolCalls: UnknownRecord[]
  citationValidation: CitationValidation
}

interface EsmDependencies {
  tool: unknown
  stepCountIs: (maxSteps: number) => unknown
  standaloneQuery(args: { question: string; history: unknown[]; generate: (args: { messages: unknown }) => Promise<{ text: string }> }): Promise<{ rewritten?: string } | null>
  expandQuery(args: { question: string; generate: (args: { messages: unknown }) => Promise<{ text: string }> }): Promise<{ queries?: string[] } | null>
  toEvidenceList(results: unknown, options?: { getNoteTitle?: (noteId: string) => string }): EvidenceItem[]
  buildGroundedMessages(args: GroundedMessagesOptions): ChatMessage[]
  validateCitations(answer: unknown, evidence: readonly EvidenceItem[]): CitationValidation
}

interface PerQuestionEntry {
  id: string
  category: unknown
  evalSplit: EvalSplit
  evalObjectives: EvalObjective[]
  question: string
  modes: Record<string, UnknownRecord>
}

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function isEvidenceItem(value: unknown): value is EvidenceItem {
  if (!isRecord(value)) return false
  return typeof value.citationId === 'number'
    && typeof value.noteId === 'string'
    && typeof value.chunkId === 'string'
    && typeof value.chunkIndex === 'number'
    && Array.isArray(value.headingPath)
    && typeof value.headingLabel === 'string'
    && typeof value.blockType === 'string'
    && typeof value.contentHash === 'string'
    && typeof value.noteTitle === 'string'
    && typeof value.score === 'number'
    && typeof value.preview === 'string'
    && typeof value.content === 'string'
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function sha256(content: string | Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex')
}

function createUsageAccumulator(): UsageAccumulator {
  const totals = {
    calls: 0,
    reportedCalls: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
  }
  return {
    add(usage: unknown) {
      totals.calls += 1
      const isReportedTokenCount = (value: unknown): boolean => (
        value !== null
        && value !== undefined
        && value !== ''
        && Number.isFinite(Number(value))
        && Number(value) >= 0
      )
      const record = isRecord(usage) ? usage as TokenUsage : {}
      const promptTokens = Number(record.promptTokens)
      const completionTokens = Number(record.completionTokens)
      const explicitTotalTokens = Number(record.totalTokens)
      const hasPrompt = isReportedTokenCount(record.promptTokens)
      const hasCompletion = isReportedTokenCount(record.completionTokens)
      const hasTotal = isReportedTokenCount(record.totalTokens)
      if (!hasPrompt && !hasCompletion && !hasTotal) return
      totals.reportedCalls += 1
      if (hasPrompt) totals.promptTokens += promptTokens
      if (hasCompletion) totals.completionTokens += completionTokens
      totals.totalTokens += hasTotal
        ? explicitTotalTokens
        : (hasPrompt ? promptTokens : 0) + (hasCompletion ? completionTokens : 0)
    },
    snapshot() {
      return {
        ...totals,
        complete: totals.reportedCalls === totals.calls,
      }
    },
  }
}

function resolveOptionalPath(targetPath: string | null | undefined): string | null {
  if (!targetPath) return null
  return path.isAbsolute(targetPath) ? targetPath : path.join(process.cwd(), targetPath)
}

function readQuestions(
  questionsPath: string,
  overridesPath: string | null = null,
  splitManifestPath: string | null = null,
): EvaluationQuestion[] {
  const absolute = path.isAbsolute(questionsPath) ? questionsPath : path.join(process.cwd(), questionsPath)
  const fixtureBuffer = fs.readFileSync(absolute)
  const raw: unknown = JSON.parse(fixtureBuffer.toString('utf8'))
  let overrides: unknown = null
  let overridesBuffer: Buffer | null = null
  if (overridesPath) {
    const overridesAbsolute = resolveOptionalPath(overridesPath)
    if (fs.existsSync(overridesAbsolute)) {
      const loadedOverrides = fs.readFileSync(overridesAbsolute)
      overridesBuffer = loadedOverrides
      overrides = JSON.parse(loadedOverrides.toString('utf8'))
    }
  }
  let splitManifest: UnknownRecord | null = null
  const splitManifestAbsolute = resolveOptionalPath(splitManifestPath)
  if (splitManifestAbsolute && fs.existsSync(splitManifestAbsolute)) {
    const parsed: unknown = JSON.parse(fs.readFileSync(splitManifestAbsolute, 'utf8'))
    splitManifest = isRecord(parsed) ? parsed : null
  }

  if (isRecord(raw) && Array.isArray(raw.records) && splitManifest) {
    const sourceFixture = isRecord(splitManifest.sourceFixture) ? splitManifest.sourceFixture : {}
    const expectedFixtureSha = sourceFixture.sha256
    if (expectedFixtureSha && sha256(fixtureBuffer) !== expectedFixtureSha) {
      throw new Error('Frozen agentic source fixture hash mismatch; create a new split manifest instead of mutating the holdout')
    }
    const developmentOracle = isRecord(splitManifest.developmentOracle) ? splitManifest.developmentOracle : {}
    const expectedOracleSha = developmentOracle.sha256
    if (expectedOracleSha && (!overridesBuffer || sha256(overridesBuffer) !== expectedOracleSha)) {
      throw new Error('Frozen agentic development oracle hash mismatch; existing results are no longer comparable')
    }
  }

  return normalizeAgenticQuestionFixture(
    raw,
    { overrides, splitManifest },
  )
}

function ensureReportDir(reportPath: string): string {
  const absolute = path.isAbsolute(reportPath) ? reportPath : path.join(process.cwd(), reportPath)
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  return absolute
}

function writeFile(targetPath: string, content: string): string {
  const absolute = ensureReportDir(targetPath)
  fs.writeFileSync(absolute, content)
  return absolute
}

function resolveAgenticConfig(env: NodeJS.ProcessEnv = process.env): AgenticConfig {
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

  const splitManifestPath = env.AIDOC_AGENTIC_SPLIT_MANIFEST === 'none'
    ? null
    : env.AIDOC_AGENTIC_SPLIT_MANIFEST || 'docs/rag/eval/obbase-agentic-split-manifest.json'

  return {
    vectorStoreDirectory,
    questionsPath: env.AIDOC_RAG_EVAL_QUESTIONS || 'docs/rag/eval/baseline-questions.json',
    questionOverridesPath: env.AIDOC_AGENTIC_QUESTION_OVERRIDES
      || 'docs/rag/eval/obbase-agentic-overrides.json',
    splitManifestPath,
    reportPath: env.AIDOC_AGENTIC_REPORT || 'docs/rag/eval/latest-agentic-report.json',
    summaryPath: env.AIDOC_AGENTIC_SUMMARY || 'docs/rag/eval/latest-agentic-summary.md',
    embedding: {
      interfaceType: 'transformers',
      model: 'bge-m3',
      dtype: 'q8',
    },
    chatProfile: buildChatProfile(profileType, { baseUrl, apiKey, model }),
    judgeMode: judgeMode as JudgeMode,
    evalSplit: parseSplitFilter(env.AIDOC_AGENTIC_EVAL_SPLIT),
    evalObjectives: parseObjectiveFilter(env.AIDOC_AGENTIC_EVAL_OBJECTIVES),
    judgeProfile: buildJudgeProfile(env),
    k: 5,
    maxSteps: Number.isFinite(Number(env.AIDOC_AGENTIC_MAX_STEPS))
      ? Number(env.AIDOC_AGENTIC_MAX_STEPS) : 6,
    limit: parseAgenticLimit(env.AIDOC_AGENTIC_LIMIT),
    ids: (env.AIDOC_AGENTIC_IDS || '').split(',').map((value) => value.trim()).filter(Boolean),
    skipModes: (env.AIDOC_AGENTIC_SKIP_MODES || '').split(',').map((s) => s.trim()).filter(Boolean),
    adaptiveDisable: env.AIDOC_RAG_ADAPTIVE_DISABLE === '1',
  }
}

function parseAgenticLimit(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null
  const limit = Number(value)
  if (!Number.isFinite(limit) || limit <= 0) {
    throw new Error(`AIDOC_AGENTIC_LIMIT must be a positive finite number, got ${String(value)}`)
  }
  return limit
}

function buildChatProfile(
  profileType: string,
  { baseUrl, apiKey, model }: { baseUrl?: string; apiKey?: string; model?: string },
): ChatProfile {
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

function buildJudgeProfile(env: NodeJS.ProcessEnv = process.env): ChatProfile | null {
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

function makeRagVectorAdapter({
  table,
  embeddings,
  keywordIndex,
}: {
  table: LanceTable
  embeddings: EmbeddingClient
  keywordIndex: KeywordIndex
}): RagVectorAdapter {
  const heuristicStrategy = createHeuristicStrategy()
  let crossEncoderStrategy: unknown = null
  const getCrossEncoderStrategy = () => {
    if (!crossEncoderStrategy) {
      const scoreFn = createCrossEncoderScoreFn({ inferenceClient: null })
      crossEncoderStrategy = createCrossEncoderStrategy({ scoreFn })
    }
    return crossEncoderStrategy
  }

  const adapter: RagVectorAdapter = {
    lastRetrievalTrace: null,
    async readNoteRows(noteId: string) {
      return readRowsForNoteFiltered(table, noteId)
    },
    async performKeywordRAG(query: string, k = 8, noteId: string | null = null, options: RagOptions = {}) {
      const { candidates, trace } = await retrieveKeywordCandidates({
        query,
        k,
        noteId,
        pathPrefix: options.pathPrefix ?? null,
        maxPerNote: options.maxPerNote ?? null,
        keywordIndex,
      })
      adapter.lastRetrievalTrace = trace
      return (candidates as RagCandidate[]).map((candidate) => [
        { pageContent: candidate.pageContent, metadata: candidate.metadata },
        candidate.keywordScore,
      ])
    },
    async performRAG(queryOrQueries: string | string[], k: number, noteId: string | null = null, options: RagOptions = {}) {
      const queries = Array.isArray(queryOrQueries) ? queryOrQueries : [queryOrQueries]
      const rerankStrategy = options.rerankStrategyName === 'cross-encoder'
        ? getCrossEncoderStrategy()
        : heuristicStrategy

      let candidates: RagCandidate[]
      let trace: UnknownRecord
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
          loadNoteChunks: async (candidateNoteId: string) => {
            const rows = await table.query().limit(await table.countRows()).toArray()
            const normalizedRows = normalizeRows(rows) as RagRow[]
            return normalizedRows.filter((row) => row.noteId === candidateNoteId)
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

async function loadEsmDeps(): Promise<EsmDependencies> {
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

async function runForcedRag({
  question,
  chatProfile,
  ragVectorAdapter,
  deps,
}: {
  question: EvaluationQuestion
  chatProfile: ChatProfile
  ragVectorAdapter: RagVectorAdapter
  deps: EsmDependencies
}): Promise<ForcedRagModeResult> {
  const t0 = Date.now()
  const usage = createUsageAccumulator()
  const generate = async ({ messages }: { messages: unknown }) => {
    const r: CompletionResponse = await generateChatCompletion({ profile: chatProfile, messages })
    usage.add(r.usage)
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
  } catch {
    /* silent */
  }

  let queries = [rewritten]
  try {
    const expansion = await deps.expandQuery({ question: rewritten, generate })
    if (Array.isArray(expansion?.queries) && expansion.queries.length) queries = expansion.queries
  } catch {
    /* silent */
  }

  const results = await ragVectorAdapter.performRAG(queries, 5, null)
  const evidence = deps.toEvidenceList(results, {
    getNoteTitle: (id: string) => ragVectorAdapter.noteTitleById?.get(String(id)) || id,
  })

  const messages = deps.buildGroundedMessages({
    history: [],
    question: question.question,
    evidence,
  })

  let answer = ''
  const stream: StreamResponse = await streamChatCompletion({
    profile: chatProfile,
    messages,
    onToken: (token: string) => { answer += token },
  })
  usage.add(stream.usage)

  const t1 = Date.now()
  const citationValidation = deps.validateCitations(stream.text || answer, evidence)

  return {
    mode: 'forced-rag',
    latencyMs: t1 - t0,
    rewrittenQuery: rewritten,
    expandedQueries: queries,
    evidence,
    answer: stream.text || answer,
    usage: usage.snapshot(),
    toolCalls: makeForcedRagToolCalls({
      queries,
      evidence,
      startedAt: t0,
      endedAt: t1,
    }),
    citationValidation,
  }
}

async function runAgentic({
  question,
  chatProfile,
  ragVectorAdapter,
  deps,
  maxSteps,
}: {
  question: EvaluationQuestion
  chatProfile: ChatProfile
  ragVectorAdapter: RagVectorAdapter
  deps: EsmDependencies
  maxSteps: number
}): Promise<AgenticModeResult> {
  const t0 = Date.now()
  const usage = createUsageAccumulator()
  const generate = async ({ messages }: { messages: unknown }) => {
    const r: CompletionResponse = await generateChatCompletion({ profile: chatProfile, messages })
    usage.add(r.usage)
    return { text: r.text || '' }
  }

  const corpusSession = createCorpusAccessSession({ maxFollowUps: 2, noteIdHint: null })
  const readNoteAvailable = process.env.AIDOC_READNOTE_ENABLE === '1'
    && process.env.AIDOC_READNOTE_DISABLE !== '1'
  const keywordSearchAvailable = process.env.AIDOC_KEYWORD_SEARCH_ENABLE === '1'
    && process.env.AIDOC_KEYWORD_SEARCH_DISABLE !== '1'
  const hardFallbackEnabled = readNoteAvailable
    && process.env.AIDOC_READNOTE_HARD_FALLBACK_ENABLE === '1'
    && process.env.AIDOC_READNOTE_HARD_FALLBACK_DISABLE !== '1'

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
    getNoteTitle: (id: string) => ragVectorAdapter.noteTitleById?.get(String(id)) || id,
    getLastTrace: () => ragVectorAdapter.lastRetrievalTrace ?? null,
    env: process.env,
    session: corpusSession,
    readNoteAvailable,
  })

  const readNote = readNoteAvailable
    ? buildReadNoteTool({
        tool: deps.tool,
        z,
        ragVector: ragVectorAdapter,
        session: corpusSession,
        keywordToolAvailable: keywordSearchAvailable,
      })
    : null

  const keywordSearchNotes = keywordSearchAvailable
    ? buildKeywordSearchNotesTool({
        tool: deps.tool,
        z,
        ragVector: ragVectorAdapter,
        toEvidenceList: deps.toEvidenceList,
        getNoteTitle: (id: string) => ragVectorAdapter.noteTitleById?.get(String(id)) || id,
        getLastTrace: () => ragVectorAdapter.lastRetrievalTrace ?? null,
        session: corpusSession,
      })
    : null

  const toolCalls: AgentToolCall[] = []
  const accumulatedEvidence: EvidenceItem[] = []
  let answer = ''
  let latestReadiness = null
  let latestAdaptiveTrace = null

  const stream: StreamResponse = await streamChatCompletion({
    profile: chatProfile,
    messages: [
      { role: 'system', content: buildAgenticSystemPrompt({ readNoteAvailable, keywordSearchAvailable }) },
      { role: 'user', content: question.question },
    ],
    tools: { searchNotes, ...(readNote ? { readNote } : {}), ...(keywordSearchNotes ? { keywordSearchNotes } : {}) },
    stopWhen: deps.stepCountIs(maxSteps),
    hardFallbackEnabled,
    onToken: (token: string) => { answer += token },
    onToolCall: (call: UnknownRecord) => {
      toolCalls.push({
        toolCallId: call.toolCallId == null ? null : String(call.toolCallId ?? call.id),
        toolName: call.toolName == null ? null : String(call.toolName ?? call.name),
        args: isRecord(call.args) ? call.args : isRecord(call.input) ? call.input : null,
        startedAt: Date.now(),
      })
    },
    onToolResult: (result: UnknownRecord) => {
      const slot = toolCalls.find((c) => c.toolCallId === (result.toolCallId ?? result.id))
      const rawOutput = result.output ?? result.result ?? null
      const out = isRecord(rawOutput) ? rawOutput : null
      if (slot) {
        slot.endedAt = Date.now()
        slot.evidenceCount = Array.isArray(out?.evidence) ? out.evidence.length : 0
        slot.citationIds = Array.isArray(out?.evidence)
          ? out.evidence.filter(isRecord).map((item) => item.citationId).filter((id) => id !== null && id !== undefined)
          : []
        slot.readHint = out?.readHint || null
        slot.readiness = out?.readiness || null
        slot.adaptiveTrace = out?.adaptiveTrace || null
      }
      if (out?.readiness) latestReadiness = out.readiness
      if (out?.adaptiveTrace) latestAdaptiveTrace = out.adaptiveTrace
      if (Array.isArray(out?.evidence)) {
        accumulatedEvidence.push(...out.evidence.filter(isEvidenceItem))
      }
    },
  })
  usage.add(stream.usage)

  const t1 = Date.now()
  const citationValidation = deps.validateCitations(stream.text || answer, accumulatedEvidence)

  return {
    mode: 'agentic',
    latencyMs: t1 - t0,
    toolCalls,
    evidence: accumulatedEvidence,
    answer: stream.text || answer,
    usage: usage.snapshot(),
    citationValidation,
    readiness: latestReadiness,
    adaptiveTrace: latestAdaptiveTrace,
  }
}

function redactProfile(profile: ChatProfile): ChatProfile {
  const redacted = { ...profile }
  for (const key of ['openaiCompatible', 'openai', 'anthropic'] as const) {
    const provider = redacted[key]
    if (!provider) continue
    redacted[key] = { ...provider }
    if (Object.prototype.hasOwnProperty.call(provider, 'apiKey')) {
      redacted[key] = { ...redacted[key], apiKey: '[redacted]' }
    }
  }
  return redacted
}

function redactAgenticConfig(config: AgenticConfig): AgenticConfig {
  const chatProfile = redactProfile(config.chatProfile)
  const judgeProfile = config.judgeProfile ? redactProfile(config.judgeProfile) : null
  return { ...config, chatProfile, judgeProfile }
}

function pctStr(value: number | null | undefined): string {
  return value == null ? 'n/a' : `${(value * 100).toFixed(1)}%`
}

function buildJudgeEvidencePreview(evidence: unknown = []): Array<{
  citationId: unknown
  noteId: unknown
  chunkId: unknown
  preview: string
}> {
  if (!Array.isArray(evidence)) return []
  return evidence.slice(0, 8).filter(isRecord).map((item) => {
    const previewSource = item.preview !== undefined && item.preview !== null
      ? item.preview
      : item.content
    return {
      citationId: item?.citationId ?? null,
      noteId: item?.noteId ?? null,
      chunkId: item?.chunkId ?? null,
      preview: String(previewSource ?? '').slice(0, 240),
    }
  })
}

function readJudgeScore(parsed: UnknownRecord, key: string): number {
  const value = parsed[key]
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${key} must be a finite number in [0, 1]`)
  }
  return value
}

function normalizeLlmJudgeResult(parsed: unknown): {
  correctness: number
  faithfulness: number
  citationSupport: number
  passes: boolean
  reason: string
} {
  if (!isRecord(parsed)) {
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

async function runLlmJudge({
  question,
  modeResult,
  chatProfile,
}: {
  question: EvaluationQuestion
  modeResult: { evidence?: unknown; answer?: unknown; citationValidation?: unknown }
  chatProfile: ChatProfile
}): Promise<UnknownRecord | null> {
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
            requiredAssertionGroups: judge.requiredAssertionGroups || [],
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
    return { judgeError: errorMessage(error) }
  }
}

async function main() {
  const config = resolveAgenticConfig(process.env)
  let questions = readQuestions(
    config.questionsPath,
    config.questionOverridesPath,
    config.splitManifestPath,
  )
  validateQuestions(questions)
  questions = filterQuestionsForAgenticEval(questions, config)

  const { embeddings, shutdown, manifest }: InferenceSetup = await setupEvalInferenceClient()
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
  const table: LanceTable = await db.openTable(RAG_TABLE_NAME)
  const keywordIndex: KeywordIndex = await buildKeywordIndex({ table })
  const ragVectorAdapter = makeRagVectorAdapter({ table, embeddings, keywordIndex })
  ragVectorAdapter.noteTitleById = new Map()
  for (const row of keywordIndex.idToRow.values()) {
    const noteId = String(row?.noteid ?? '')
    const source = String(row?.source ?? '').replace(/^\[ObBase Eval\]\s*/, '')
    if (noteId && source) ragVectorAdapter.noteTitleById.set(noteId, source)
  }

  const deps = await loadEsmDeps()

  const runForced = !config.skipModes.includes('forced-rag')
  const runAgent = !config.skipModes.includes('agentic')

  const perQuestion: PerQuestionEntry[] = []
  let qi = 0
  for (const question of questions) {
    qi += 1
    process.stdout.write(`[${qi}/${questions.length}] ${question.id} ${question.question.slice(0, 50)}…\n`)
    const entry: PerQuestionEntry = {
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
        console.error(`  forced-rag failed for ${question.id}:`, errorMessage(error))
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
        entry.modes[agenticModeKey].toolCalls = (result.toolCalls || []).map((c: AgentToolCall) => ({
          toolName: c.toolName,
          query: c.args?.query,
          noteId: c.args?.noteId,
          sectionId: c.args?.sectionId,
          usedCursor: Boolean(c.args?.cursor),
          readHint: c.readHint || undefined,
          evidenceCount: c.evidenceCount,
          citationIds: c.citationIds,
          latencyMs: c.endedAt && c.startedAt ? c.endedAt - c.startedAt : null,
        }))
      } catch (error) {
        console.error(`  ${agenticModeKey} failed for ${question.id}:`, errorMessage(error))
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
  main().catch(async (err: unknown) => {
    await shutdownGuard.shutdownOnce()
    console.error('Agentic eval failed:', err instanceof Error ? (err.stack || err.message) : err)
    process.exit(1)
  })
}

module.exports = {
  buildChatProfile,
  buildJudgeEvidencePreview,
  buildJudgeProfile,
  createUsageAccumulator,
  normalizeLlmJudgeResult,
  readQuestions,
  resolveAgenticConfig,
  redactAgenticConfig,
}
