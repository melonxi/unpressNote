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
const { createRemoteEmbeddings } = require('../electron/embedding/remoteEmbeddings')
const localEmbeddingManifest = require('../electron/inference/modelManifest')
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
const { buildSearchKnowledgeTool } = require('../electron/aiGeneration/tools/searchKnowledge')
const { buildKeywordSearchNotesTool } = require('../electron/aiGeneration/tools/keywordSearchNotes')
const { buildGetContextTool } = require('../electron/aiGeneration/tools/getContext')
const { buildSearchExactTool } = require('../electron/aiGeneration/tools/searchExact')
const { buildListDocumentsTool } = require('../electron/aiGeneration/tools/listDocuments')
const { normalizeCatalog } = require('../electron/aiGeneration/tools/knowledgeCatalog')
const { createCorpusAccessSession } = require('../electron/aiGeneration/tools/corpusAccessSession')
const { resolveAgenticTaskBudgetProfile } = require('../electron/aiGeneration/tools/taskBudgetProfile')
const { buildProposeCreateNoteTool } = require('../electron/aiGeneration/tools/proposeCreateNote')
const { buildProposeAppendToNoteTool } = require('../electron/aiGeneration/tools/proposeAppendToNote')
const { buildProposeEditNoteTool } = require('../electron/aiGeneration/tools/proposeEditNote')
const { buildAgenticSystemPrompt } = require('../electron/aiGeneration/agenticPrompt')
const {
  resolvePersonalKnowledgeRoutingContractVersion,
} = require('../electron/aiGeneration/personalKnowledgeRoutingPrompt')
const {
  createAgenticPrepareStep,
  resolveAgenticContractVersion,
  resolveAgenticStepCount,
} = require('../electron/aiGeneration/ipcHandlers')
const { buildAgentFinalGuard } = require('../electron/aiGeneration/agentFinalGuard')
const {
  appendCheckpoint,
  initializeRunState,
  writeRunProgress,
} = require('./rag-eval-run-state.ts')
const {
  aggregateAgentTrace,
  evaluateAgentTrace,
  renderAgentTraceSummaryMd,
} = require('./rag-eval-agentic-trace.ts')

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
  runDirectory: string
  resume: boolean
  questionTimeoutMs: number
  shardCount: number
  shardIndex: number
  routingContractVersion: 'legacy' | 'v1'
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
  /** `modelRequestCount` preserves multi-request finalization cost. */
  add(usage: unknown, modelRequestCount?: unknown): void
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

async function setupAgenticEvalInference(): Promise<InferenceSetup> {
  if (process.env.AIDOC_EVAL_REMOTE_EMBEDDING === '1') {
    const remote = createRemoteEmbeddings({
      baseURL: process.env.AIDOC_EVAL_REMOTE_EMBEDDING_BASE_URL,
      apiKey: process.env.AIDOC_EVAL_REMOTE_EMBEDDING_API_KEY,
      model: process.env.AIDOC_EVAL_REMOTE_EMBEDDING_MODEL,
    })
    // Remote embeddings do not provide the local cross-encoder used by the
    // current retrieval chain. Boot the local inference runtime as the
    // reranker backend and bridge its singleton just like the normal eval
    // path; only query embeddings are remote in this mode.
    const resources = await setupEvalInferenceClient()
    const sourceInference = require('../electron/inference/inferenceClient')
    sourceInference.setInferenceClientSingleton(resources.client)
    return {
      embeddings: remote,
      manifest: resources.manifest,
      async shutdown(): Promise<void> {
        try {
          await resources.shutdown()
        } finally {
          sourceInference.resetInferenceClientForTests()
        }
      },
    }
  }
  const resources = await setupEvalInferenceClient()

  // The eval helper boots the compiled Electron inference runtime, while the
  // TS retrieval tools imported by this runner resolve the source-module
  // singleton.  Cross-encoder retrieval now goes through that source module;
  // bridge the same client into it so real agentic evals exercise the same
  // reranker instead of returning RETRIEVAL_FAILED for every search.
  const sourceInference = require('../electron/inference/inferenceClient')
  sourceInference.setInferenceClientSingleton(resources.client)

  return {
    embeddings: resources.embeddings,
    manifest: resources.manifest,
    async shutdown(): Promise<void> {
      try {
        await resources.shutdown()
      } finally {
        sourceInference.resetInferenceClientForTests()
      }
    },
  }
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
  returnTrace?: boolean
}

type RagResult = [{ pageContent: string; metadata: UnknownRecord }, number | undefined]

interface RagVectorAdapter {
  lastRetrievalTrace: unknown
  noteTitleById?: Map<string, string>
  readIndexedNoteRows(noteId: string): Promise<unknown>
  performKeywordRAG(query: string, k?: number, noteId?: string | null, options?: RagOptions): Promise<RagResult[]>
  performRAG(
    queryOrQueries: string | string[],
    k: number,
    noteId?: string | null,
    options?: RagOptions,
  ): Promise<RagResult[] | { results: RagResult[]; trace: unknown; stages: UnknownRecord }>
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
  modelRequestCount?: number
}

interface StreamResponse extends CompletionResponse {
  finishReason?: unknown
  initialFinishReason?: unknown
  finalAnswerSource?: unknown
  guardOutcome?: unknown
  forcedFinalText?: boolean
}

interface AgentExecutionTelemetry extends UnknownRecord {
  /** Configured cap for the tool-investigation loop, not a per-tool quota. */
  maxSteps: number
  /** Number of completed SDK investigation steps observed through onStepFinish. */
  actualStepCount: number
  /** Investigation steps that contained one or more tool calls. */
  toolRoundCount: number
  /** The provider ended the initial loop because the tool-round cap was reached. */
  stepCapHit: boolean
  /** All model/provider requests, including the optional no-tools final answer. */
  modelRequestCount: number
  /** Initial loop finish reason, before an optional no-tools finalization request. */
  initialFinishReason: unknown
  /** Stage that supplied the final returned answer after guard processing. */
  finalAnswerSource: unknown
  forcedFinalText: boolean
}

interface AgentToolCall extends UnknownRecord {
  toolCallId: string | null
  toolName: string | null
  args: UnknownRecord | null
  startedAt: number
  endedAt?: number
  evidenceCount?: number
  citationIds?: unknown[]
  execution?: unknown
  queryExecution?: unknown
  contextTargets?: unknown
  observation?: unknown
  observationSummary?: UnknownRecord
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
  steps: UnknownRecord[]
  finishReason: unknown
  timedOut: boolean
  forcedFinalText?: boolean
  execution: AgentExecutionTelemetry
  guardOutcome?: unknown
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
  tags: string[]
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

function contentHashFromChunkId(chunkId: string): string {
  const lastSegment = chunkId.slice(chunkId.lastIndexOf(':') + 1)
  return /^(?:[a-f0-9]{32}|[a-f0-9]{64})$/i.test(lastSegment)
    ? lastSegment.toLowerCase()
    : ''
}

/**
 * ObBase evaluation notes deliberately carry their fixture-relative path in
 * the title.  Preserve that provenance only in the evaluator-side evidence
 * record: the V3 model observation stays compact and does not expose paths as
 * an alternate opaque identifier.
 */
function sourceRelFromEvalNoteTitle(noteTitle: string): string {
  const match = noteTitle.match(/^\s*\[ObBase Eval\]\s*(.+?)\s*$/i)
  return match ? match[1] : ''
}

/**
 * The V3 tool contract intentionally exposes a compact model observation.
 * Convert that observation back to the evaluator's grounded evidence shape so
 * citation validation measures the same IDs the model saw, rather than
 * silently dropping all V3 evidence for missing retrieval-only metadata.
 *
 * `contentHash` stays evaluator-only: V3 deliberately leaves it out of the
 * model-facing observation, but the chunk ID ends with the 32/64-hex content
 * hash needed for a stable gold-evidence anchor across re-chunking.
 */
function v3ObservationItemToEvidence(
  value: unknown,
  { getSourceRel }: { getSourceRel?: (noteId: string) => string } = {},
): EvidenceItem | null {
  if (!isRecord(value)) return null
  const citationId = Number(value.citationId)
  const noteId = typeof value.noteId === 'string' ? value.noteId : ''
  const anchor = isRecord(value.anchor) ? value.anchor : {}
  const chunkId = typeof anchor.chunkId === 'string' ? anchor.chunkId : ''
  if (!Number.isInteger(citationId) || citationId <= 0 || !noteId || !chunkId) return null
  const content = typeof value.text === 'string' ? value.text : ''
  const noteTitle = typeof value.noteTitle === 'string' ? value.noteTitle : noteId
  const headingLabel = typeof value.location === 'string' ? value.location : ''
  // `getContext` renders the document's visible title, which may omit the
  // `[ObBase Eval]` prefix retained by search results. The adapter maps the
  // opaque note id back to the frozen fixture source so Gold matching remains
  // stable across both V3 investigation tools.
  const mappedSourceRel = getSourceRel?.(noteId) || ''
  const sourceRel = sourceRelFromEvalNoteTitle(mappedSourceRel)
    || mappedSourceRel.trim()
    || sourceRelFromEvalNoteTitle(noteTitle)
  return {
    citationId,
    noteId,
    chunkId,
    chunkIndex: 0,
    headingPath: [],
    headingLabel,
    blockType: '',
    contentHash: contentHashFromChunkId(chunkId),
    ...(sourceRel ? { sourceRel } : {}),
    noteTitle,
    score: 0,
    preview: content,
    content,
  }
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
    add(usage: unknown, modelRequestCount: unknown = 1) {
      const parsedRequestCount = Number(modelRequestCount)
      const requestCount = Number.isInteger(parsedRequestCount) && parsedRequestCount >= 1
        ? parsedRequestCount
        : 1
      totals.calls += requestCount
      const isReportedTokenCount = (value: unknown): boolean => (
        value !== null
        && value !== undefined
        && value !== ''
        && Number.isFinite(Number(value))
        && Number(value) >= 0
      )
      const hasReportedUsage = (value: unknown): boolean => {
        const record = isRecord(value) ? value as TokenUsage : {}
        return isReportedTokenCount(record.promptTokens)
          || isReportedTokenCount(record.completionTokens)
          || isReportedTokenCount(record.totalTokens)
          || isReportedTokenCount(record.inputTokens)
          || isReportedTokenCount(record.outputTokens)
      }
      const record = isRecord(usage) ? usage as TokenUsage : {}
      const promptTokens = Number(record.promptTokens)
      const completionTokens = Number(record.completionTokens)
      const explicitTotalTokens = Number(record.totalTokens)
      const hasPrompt = isReportedTokenCount(record.promptTokens)
      const hasCompletion = isReportedTokenCount(record.completionTokens)
      const hasTotal = isReportedTokenCount(record.totalTokens)
      if (!hasPrompt && !hasCompletion && !hasTotal) return
      const raw = isRecord(record.raw) ? record.raw : {}
      const hasSplitUsage = Object.hasOwn(raw, 'toolLoop') || Object.hasOwn(raw, 'finalText')
      const reportedRequestCount = hasSplitUsage
        ? [raw.toolLoop, raw.finalText].filter(hasReportedUsage).length
        : 1
      // A provider may give only one aggregate usage value for a multi-request
      // exchange. Do not mark the other requests as reported by assumption.
      totals.reportedCalls += Math.min(requestCount, reportedRequestCount)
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
    runDirectory: env.AIDOC_AGENTIC_RUN_DIR
      || `${env.AIDOC_AGENTIC_REPORT || 'docs/rag/eval/latest-agentic-report.json'}.run`,
    resume: env.AIDOC_AGENTIC_RESUME !== '0',
    questionTimeoutMs: parsePositiveNumber(
      'AIDOC_AGENTIC_QUESTION_TIMEOUT_MS',
      env.AIDOC_AGENTIC_QUESTION_TIMEOUT_MS,
      120000,
    ),
    shardCount: parsePositiveNumber(
      'AIDOC_AGENTIC_SHARD_COUNT',
      env.AIDOC_AGENTIC_SHARD_COUNT,
      1,
    ),
    shardIndex: parseNonNegativeInteger(
      'AIDOC_AGENTIC_SHARD_INDEX',
      env.AIDOC_AGENTIC_SHARD_INDEX,
      0,
    ),
    routingContractVersion: resolvePersonalKnowledgeRoutingContractVersion(
      env.AIDOC_AGENT_ROUTING_PROMPT_VERSION,
    ),
  }
}

function parsePositiveNumber(name: string, value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive finite number, got ${String(value)}`)
  }
  return Math.floor(parsed)
}

function parseNonNegativeInteger(name: string, value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative integer, got ${String(value)}`)
  }
  return parsed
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
    async readIndexedNoteRows(noteId: string) {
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
      let stages: UnknownRecord = {}
      if (queries.length <= 1) {
        ;({ candidates, trace, stages } = await retrieveHybridCandidates({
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
        ;({ candidates, trace, stages } = await retrieveMultiQuery({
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
      const results: RagResult[] = candidates.map((c): RagResult => [
        { pageContent: c.pageContent, metadata: c.metadata },
        c.distance,
      ])
      return options.returnTrace
        ? { results, trace, stages: { ...stages, final: candidates } }
        : results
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
  questionTimeoutMs,
}: {
  question: EvaluationQuestion
  chatProfile: ChatProfile
  ragVectorAdapter: RagVectorAdapter
  deps: EsmDependencies
  questionTimeoutMs: number
}): Promise<ForcedRagModeResult> {
  const t0 = Date.now()
  const usage = createUsageAccumulator()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), questionTimeoutMs)
  timeout.unref?.()
  const generate = async ({ messages }: { messages: unknown }) => {
    const result: CompletionResponse = await generateChatCompletion({
      profile: chatProfile,
      messages,
      signal: controller.signal,
    })
    usage.add(result.usage, result.modelRequestCount)
    return { text: result.text || '' }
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
    signal: controller.signal,
    onToken: (token: string) => { answer += token },
  })
  usage.add(stream.usage, stream.modelRequestCount)

  const t1 = Date.now()
  clearTimeout(timeout)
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

function summarizeToolObservation(value: unknown): UnknownRecord {
  const output = isRecord(value) ? value : {}
  const data = isRecord(output.data) ? output.data : {}
  const items = Array.isArray(data.items)
    ? data.items
    : Array.isArray(output.evidence)
      ? output.evidence
      : []
  return {
    status: data.status ?? output.status ?? null,
    coverage: data.coverage ?? output.coverage ?? null,
    count: data.count ?? output.count ?? items.length,
    complete: data.complete ?? output.complete ?? null,
    hasMore: data.hasMore ?? output.hasMore ?? null,
    hasCursor: Boolean(data.nextCursor ?? output.nextCursor),
    stopReason: data.limits && isRecord(data.limits)
      ? data.limits.stopReason ?? null
      : output.stopReason ?? null,
    warningCount: Array.isArray(data.warnings)
      ? data.warnings.length
      : Array.isArray(output.warnings)
        ? output.warnings.length
        : 0,
    noteIds: [...new Set(items.map((item) => {
      const record = isRecord(item) ? item : {}
      return String(record.noteId || '')
    }).filter(Boolean))],
    citationIds: items.map((item) => {
      const record = isRecord(item) ? item : {}
      return record.citationId
    }).filter((item) => item !== undefined && item !== null),
  }
}

function positiveInteger(value: unknown, fallback = 1): number {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : fallback
}

function isToolRoundCapFinishReason(value: unknown): boolean {
  const reason = String(value ?? '').trim().toLowerCase()
  return reason === 'tool-calls' || reason === 'tool_calls'
}

function countToolRounds(steps: UnknownRecord[]): number {
  return steps.filter((step) => {
    const toolCalls = (isRecord(step) ? step : {}).toolCalls
    return Array.isArray(toolCalls) && toolCalls.length > 0
  }).length
}

async function runAgentic({
  question,
  chatProfile,
  ragVectorAdapter,
  catalog,
  deps,
  maxSteps,
  questionTimeoutMs,
}: {
  question: EvaluationQuestion
  chatProfile: ChatProfile
  ragVectorAdapter: RagVectorAdapter
  catalog: unknown[]
  deps: EsmDependencies
  maxSteps: number
  questionTimeoutMs: number
}): Promise<AgenticModeResult> {
  const t0 = Date.now()
  const usage = createUsageAccumulator()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), questionTimeoutMs)

  const normalizedCatalog = normalizeCatalog(catalog)
  const taskBudgetProfile = resolveAgenticTaskBudgetProfile(question.question)
  const corpusSession = createCorpusAccessSession({
    noteIdHint: null,
    question: question.question,
    catalog: normalizedCatalog.documents,
    scope: {
      kind: 'document_set',
      documentIds: normalizedCatalog.documents.map((document: { id: string }) => document.id),
      corpusRevision: normalizedCatalog.corpusRevision,
    },
    budgetProfile: {
      id: taskBudgetProfile.id,
      reason: taskBudgetProfile.reason,
    },
    budgets: { deadlineMs: taskBudgetProfile.deadlineMs },
    budgetEnforcement: 'deadline_only',
  })
  const contractVersion = resolveAgenticContractVersion(process.env.AIDOC_AGENTIC_RAG_CONTRACT)
  const routingContractVersion = resolvePersonalKnowledgeRoutingContractVersion(
    process.env.AIDOC_AGENT_ROUTING_PROMPT_VERSION,
  )
  const contextToolAvailable = process.env.AIDOC_GET_CONTEXT_DISABLE !== '1'
  const keywordSearchAvailable = contractVersion === 'v2'
    && process.env.AIDOC_KEYWORD_SEARCH_ENABLE === '1'
    && process.env.AIDOC_KEYWORD_SEARCH_DISABLE !== '1'

  const searchKnowledge = buildSearchKnowledgeTool({
    tool: deps.tool,
    z,
    ragVector: ragVectorAdapter,
    toEvidenceList: deps.toEvidenceList,
    getNoteTitle: (id: string) => ragVectorAdapter.noteTitleById?.get(String(id)) || id,
    session: corpusSession,
    signal: controller.signal,
    contractVersion,
  })
  const getContext = contextToolAvailable
    ? buildGetContextTool({
        tool: deps.tool,
        z,
        ragVector: ragVectorAdapter,
        session: corpusSession,
        contractVersion,
      })
    : null
  const searchExact = buildSearchExactTool({
    tool: deps.tool,
    z,
    ragVector: ragVectorAdapter,
    catalog: normalizedCatalog.documents,
    session: corpusSession,
    contractVersion,
  })
  const listDocuments = buildListDocumentsTool({
    tool: deps.tool,
    z,
    catalog: normalizedCatalog.documents,
    session: corpusSession,
    contractVersion,
  })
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
  const proposeCreateNote = buildProposeCreateNoteTool({ tool: deps.tool, z })
  const proposeAppendToNote = buildProposeAppendToNoteTool({
    tool: deps.tool,
    z,
    isTargetAuthorized: (noteId: string) => corpusSession.isAuthorized(noteId),
  })
  const proposeEditNote = buildProposeEditNoteTool({
    tool: deps.tool,
    z,
    isTargetAuthorized: (noteId: string) => corpusSession.isAuthorized(noteId),
    isOriginalTextAuthorized: (noteId: string, originalText: string) => (
      corpusSession.getEvidence().some((item: { noteId?: unknown; content?: unknown }) => (
        item.noteId === noteId && String(item.content || '').includes(originalText)
      ))
    ),
  })

  const toolCalls: AgentToolCall[] = []
  const steps: UnknownRecord[] = []
  const accumulatedEvidence: EvidenceItem[] = []
  let answer = ''
  let mutationProposed = false
  const agentTools = {
    searchKnowledge,
    ...(getContext ? { getContext } : {}),
    searchExact,
    listDocuments,
    ...(keywordSearchNotes ? { keywordSearchNotes } : {}),
    proposeCreateNote,
    proposeAppendToNote,
    proposeEditNote,
  }
  const activeTools = Object.keys(agentTools)
  const prepareStepDecisions: UnknownRecord[] = []
  const effectiveMaxSteps = resolveAgenticStepCount(maxSteps, taskBudgetProfile.maxAgentSteps)
  const basePrepareStep = createAgenticPrepareStep({
    session: corpusSession,
    initialTools: activeTools,
  })
  const prepareStep = (input: { steps?: unknown[] } = {}) => {
    const decision = basePrepareStep(input)
    prepareStepDecisions.push({
      stepIndex: Array.isArray(input.steps) ? input.steps.length : 0,
      activeTools: Array.isArray(decision.activeTools) ? [...decision.activeTools] : [],
      budget: corpusSession.getBudgetSnapshot(),
    })
    return decision
  }
  // 与线上（ipcHandlers）共用同一份守卫装配，评测行为不允许和产品漂移。
  // 评测语料没有用户点名的笔记，noteIdHint 恒为 null，与 corpusSession 一致。
  const agentFinalGuard = () => buildAgentFinalGuard({
    session: corpusSession,
    noteIdHint: null,
    mutationProposed,
  })

  let stream: StreamResponse
  try {
    stream = await streamChatCompletion({
      profile: chatProfile,
      messages: [
        {
          role: 'system',
          content: buildAgenticSystemPrompt({
            contextToolAvailable,
            keywordSearchAvailable,
            knowledgeToolName: 'searchKnowledge',
            contractVersion,
            routingContractVersion,
            currentQuestion: question.question,
            knowledgeCatalog: normalizedCatalog.documents,
            activeToolNames: activeTools,
          }),
        },
        { role: 'user', content: question.question },
      ],
      options: { finalGuard: agentFinalGuard },
      tools: agentTools,
      activeTools,
      prepareStep,
      stopWhen: deps.stepCountIs(effectiveMaxSteps),
      forceFinalTextAfterToolCalls: true,
      signal: controller.signal,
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
        const slot = toolCalls.find((call) => call.toolCallId === (result.toolCallId ?? result.id))
        const rawOutput = result.output ?? result.result ?? null
        const out = isRecord(rawOutput) ? rawOutput : null
        if (out?.status === 'proposed') mutationProposed = true
        const outData = isRecord(out?.data) ? out.data : null
        const v3Items = Array.isArray(outData?.items) ? outData.items as unknown[] : []
        const resultEvidence = Array.isArray(out?.evidence)
          ? out.evidence
          : v3Items.map((item) => v3ObservationItemToEvidence(item, {
              getSourceRel: (noteId) => ragVectorAdapter.noteTitleById?.get(noteId) || '',
            }))
            .filter((item): item is EvidenceItem => item !== null)
        if (slot) {
          slot.endedAt = Date.now()
          slot.evidenceCount = resultEvidence.length
          slot.citationIds = resultEvidence
            .filter(isRecord)
            .map((item) => item.citationId)
            .filter((id) => id !== null && id !== undefined)
          slot.execution = out?.execution || null
          slot.queryExecution = out?.queryExecution || null
          slot.contextTargets = out?.contextTargets || null
          slot.observation = rawOutput
          slot.observationSummary = summarizeToolObservation(rawOutput)
        }
        if (resultEvidence.length) accumulatedEvidence.push(...resultEvidence.filter(isEvidenceItem))
      },
      onStepFinish: (event: UnknownRecord) => {
        const calls = Array.isArray(event.toolCalls) ? event.toolCalls : []
        const results = Array.isArray(event.toolResults) ? event.toolResults : []
        steps.push({
          index: steps.length,
          endedAt: Date.now(),
          toolCalls: calls.map((value) => {
            const call = isRecord(value) ? value : {}
            return {
              toolCallId: call.toolCallId ?? call.id ?? null,
              toolName: call.toolName ?? call.name ?? null,
              args: call.args ?? call.input ?? null,
            }
          }),
          toolResults: results.map((value) => {
            const result = isRecord(value) ? value : {}
            return {
              toolCallId: result.toolCallId ?? result.id ?? null,
              toolName: result.toolName ?? null,
              observation: summarizeToolObservation(result.output ?? result.result),
            }
          }),
        })
      },
    })
  } finally {
    clearTimeout(timeout)
  }
  usage.add(stream.usage, stream.modelRequestCount)

  const t1 = Date.now()
  const citationValidation = deps.validateCitations(stream.text || answer, accumulatedEvidence)
  const execution: AgentExecutionTelemetry = {
    maxSteps: effectiveMaxSteps,
    actualStepCount: steps.length,
    toolRoundCount: countToolRounds(steps),
    stepCapHit: isToolRoundCapFinishReason(stream.initialFinishReason),
    modelRequestCount: positiveInteger(stream.modelRequestCount),
    initialFinishReason: stream.initialFinishReason ?? stream.finishReason ?? null,
    finalAnswerSource: stream.finalAnswerSource ?? ((stream.text || answer).trim() ? 'initial_stream' : 'none'),
    forcedFinalText: stream.forcedFinalText === true,
  }
  return {
    mode: 'agentic',
    latencyMs: t1 - t0,
    toolCalls,
    evidence: accumulatedEvidence,
    answer: stream.text || answer,
    usage: usage.snapshot(),
    citationValidation,
    readiness: null,
    adaptiveTrace: null,
    contractVersion,
    routingContractVersion,
    steps,
    finishReason: stream.finishReason,
    timedOut: controller.signal.aborted,
    forcedFinalText: stream.forcedFinalText === true,
    execution,
    guardOutcome: stream.guardOutcome,
    prepareStepDecisions,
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
  if (config.shardIndex >= config.shardCount) {
    throw new Error(
      `AIDOC_AGENTIC_SHARD_INDEX (${config.shardIndex}) must be smaller than AIDOC_AGENTIC_SHARD_COUNT (${config.shardCount})`,
    )
  }
  let questions = readQuestions(
    config.questionsPath,
    config.questionOverridesPath,
    config.splitManifestPath,
  )
  validateQuestions(questions)
  questions = filterQuestionsForAgenticEval(questions, config)
  questions = questions.filter((_question, index) => index % config.shardCount === config.shardIndex)

  const runState = initializeRunState({
    runDirectory: config.runDirectory,
    identity: {
      questionsPath: path.resolve(config.questionsPath),
      questionsSha256: sha256(fs.readFileSync(config.questionsPath)),
      model: config.chatProfile.openaiCompatible?.model
        || config.chatProfile.openai?.model
        || config.chatProfile.anthropic?.model
        || null,
      provider: config.chatProfile.provider,
      contractVersion: resolveAgenticContractVersion(process.env.AIDOC_AGENTIC_RAG_CONTRACT),
      routingContractVersion: config.routingContractVersion,
      judgeMode: config.judgeMode,
      skipModes: config.skipModes,
      maxSteps: config.maxSteps,
      questionTimeoutMs: config.questionTimeoutMs,
      shardCount: config.shardCount,
      shardIndex: config.shardIndex,
    },
    questionIds: questions.map((question) => question.id),
    resume: config.resume,
  })
  writeRunProgress(runState.progressPath, {
    status: 'initializing',
    completed: runState.completedById.size,
    total: questions.length,
    currentQuestionId: null,
  })

  const { embeddings, shutdown, manifest }: InferenceSetup = await setupAgenticEvalInference()
  shutdownGuard.setShutdown(shutdown)
  const usingRemoteEmbeddings = process.env.AIDOC_EVAL_REMOTE_EMBEDDING === '1'
  config.embedding = {
    interfaceType: 'transformers',
    // The remote embedding mode is an explicit eval-only escape hatch.  It must
    // retain the exact model identity stored when the fixture index was built,
    // otherwise the profile guard correctly rejects a compatible 1024-d index.
    model: usingRemoteEmbeddings
      ? (process.env.AIDOC_EVAL_REMOTE_EMBEDDING_MODEL || 'bge-m3')
      : 'bge-m3',
    dtype: manifest.embed.dtype,
    revision: usingRemoteEmbeddings
      ? (process.env.AIDOC_EVAL_REMOTE_EMBEDDING_INDEX_REVISION || 'unknown')
      : manifest.embed.revision,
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
  const catalogRows: unknown[] = []
  for (const row of keywordIndex.idToRow.values()) {
    const noteId = String(row?.noteid ?? '')
    const source = String(row?.source ?? '')
    if (noteId && source) ragVectorAdapter.noteTitleById.set(noteId, source)
    if (noteId && source) {
      catalogRows.push({
        id: noteId,
        title: source,
        // The isolated fixture is built and queried as one immutable index;
        // matching revisions allow exhaustive tools to make freshness-safe
        // statements during the E2E run.
        sourceRevision: `agentic-eval:${noteId}`,
        indexRevision: `agentic-eval:${noteId}`,
        freshnessStatus: 'fresh',
      })
    }
  }

  const deps = await loadEsmDeps()

  const runForced = !config.skipModes.includes('forced-rag')
  const runAgent = !config.skipModes.includes('agentic')

  const perQuestion: PerQuestionEntry[] = []
  let qi = 0
  for (const question of questions) {
    qi += 1
    const resumedEntry = runState.completedById.get(question.id)
    if (resumedEntry) {
      process.stdout.write(`[${qi}/${questions.length}] ${question.id} (resume)\n`)
      perQuestion.push(resumedEntry as unknown as PerQuestionEntry)
      continue
    }
    process.stdout.write(`[${qi}/${questions.length}] ${question.id} ${question.question.slice(0, 50)}…\n`)
    writeRunProgress(runState.progressPath, {
      status: 'running',
      completed: perQuestion.length,
      total: questions.length,
      currentQuestionId: question.id,
    })
    const entry: PerQuestionEntry = {
      id: question.id,
      category: getCategory(question),
      evalSplit: question.evalSplit || 'dev',
      evalObjectives: question.evalObjectives || [],
      tags: question.tags || [],
      question: question.question,
      modes: {},
    }

    if (runForced) {
      try {
        const result = await runForcedRag({
          question,
          chatProfile: config.chatProfile,
          ragVectorAdapter,
          deps,
          questionTimeoutMs: config.questionTimeoutMs,
        })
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
        entry.modes['forced-rag'].expandedQueries = result.expandedQueries
        entry.modes['forced-rag'].trace = {
          answer: result.answer,
          evidence: result.evidence,
          toolCalls: result.toolCalls,
          rewrittenQuery: result.rewrittenQuery,
          expandedQueries: result.expandedQueries,
        }
      } catch (error) {
        console.error(`  forced-rag failed for ${question.id}:`, errorMessage(error))
        entry.modes['forced-rag'] = evaluateQuestionErrorResult({ question, error })
      }
    }

    if (runAgent) {
      const agenticModeKey = config.adaptiveDisable ? 'agentic-baseline' : 'agentic'
      try {
        const result = await runAgentic({
          question,
          chatProfile: config.chatProfile,
          ragVectorAdapter,
          catalog: catalogRows,
          deps,
          maxSteps: config.maxSteps,
          questionTimeoutMs: config.questionTimeoutMs,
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
          args: c.args,
          query: c.args?.query,
          queries: c.args?.queries,
          noteId: c.args?.noteId,
          sectionId: c.args?.sectionId,
          usedCursor: Boolean(c.args?.cursor),
          execution: c.execution || undefined,
          queryExecution: c.queryExecution || undefined,
          contextTargets: c.contextTargets || undefined,
          evidenceCount: c.evidenceCount,
          citationIds: c.citationIds,
          latencyMs: c.endedAt && c.startedAt ? c.endedAt - c.startedAt : null,
          observation: c.observationSummary,
        }))
        entry.modes[agenticModeKey].traceQuality = evaluateAgentTrace({
          expectation: question.traceExpectation,
          toolCalls: result.toolCalls,
          answer: result.answer,
          forcedFinalText: result.forcedFinalText,
          maxSteps: result.execution.maxSteps,
          actualStepCount: result.execution.actualStepCount,
          toolRoundCount: result.execution.toolRoundCount,
          stepCapHit: result.execution.stepCapHit,
          modelRequestCount: result.execution.modelRequestCount,
          initialFinishReason: result.execution.initialFinishReason,
          finalAnswerSource: result.execution.finalAnswerSource,
          timedOut: result.timedOut,
          finishReason: result.finishReason,
        })
        entry.modes[agenticModeKey].trace = {
          contractVersion: result.contractVersion,
          routingContractVersion: result.routingContractVersion,
          answer: result.answer,
          evidence: result.evidence,
          toolCalls: result.toolCalls,
          steps: result.steps,
          finishReason: result.finishReason,
          timedOut: result.timedOut,
          forcedFinalText: result.forcedFinalText,
          execution: result.execution,
          guardOutcome: result.guardOutcome,
          prepareStepDecisions: result.prepareStepDecisions,
        }
      } catch (error) {
        console.error(`  ${agenticModeKey} failed for ${question.id}:`, errorMessage(error))
        entry.modes[agenticModeKey] = evaluateQuestionErrorResult({ question, error })
      }
    }

    perQuestion.push(entry)
    appendCheckpoint(runState.entriesPath, entry)
    writeRunProgress(runState.progressPath, {
      status: 'running',
      completed: perQuestion.length,
      total: questions.length,
      currentQuestionId: null,
    })
  }

  const summary = aggregateAgenticGates(perQuestion)
  const traceSummary = aggregateAgentTrace(perQuestion)
  const generatedAt = new Date().toISOString()
  const report = {
    generatedAt,
    runManifest: runState.manifest,
    config: redactAgenticConfig(config),
    perQuestion,
    summary,
    traceSummary,
  }
  const reportPath = writeFile(config.reportPath, `${JSON.stringify(report, null, 2)}\n`)
  const summaryMd = [
    renderAgenticSummaryMd({ generatedAt, perQuestion, summary }),
    renderAgentTraceSummaryMd(traceSummary),
  ].join('\n')
  const summaryPath = writeFile(config.summaryPath, `${summaryMd}\n`)
  writeRunProgress(runState.progressPath, {
    status: 'done',
    completed: perQuestion.length,
    total: questions.length,
    currentQuestionId: null,
    reportPath,
    summaryPath,
  })

  console.log('\n=== Agentic Eval Headline ===')
  console.log(`forced-rag positive: tool=${pctStr(summary.byMode['forced-rag']?.positive.toolCallRate)}, hit=${pctStr(summary.byMode['forced-rag']?.positive.hitRate)}`)
  console.log(`agentic    positive: tool=${pctStr(summary.byMode.agentic?.positive.toolCallRate)}, hit=${pctStr(summary.byMode.agentic?.positive.hitRate)}`)
  console.log(`forced-rag negative: tool=${pctStr(summary.byMode['forced-rag']?.negative.toolCallRate)}`)
  console.log(`agentic non-positive: tool=${pctStr(summary.byMode.agentic?.negative.toolCallRate)}  (mixed no-search and abstain-after-search set)`)
  if (summary.gates.agentic) {
    console.log(`agentic router: search=${pctStr(summary.gates.agentic.router.searchDecisionAccuracy)}, note-answer=${pctStr(summary.gates.agentic.router.noteAnswerDecisionAccuracy)}, abstention=${pctStr(summary.gates.agentic.router.abstentionAccuracy)}`)
    console.log(`agentic answer: pass=${pctStr(summary.gates.agentic.answerQuality.deterministicPassRate)}, citations=${pctStr(summary.gates.agentic.answerQuality.citationSupportPassRate)}`)
  }
  console.log(`agentic trace: tools=${traceSummary.totalToolCalls}, forced-final=${traceSummary.forcedFinalTextCount}, duplicate=${pctStr(traceSummary.duplicateCallRate as number)}, timeouts=${traceSummary.timeoutCount}`)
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
  contentHashFromChunkId,
  sourceRelFromEvalNoteTitle,
  v3ObservationItemToEvidence,
  normalizeLlmJudgeResult,
  readQuestions,
  resolveAgenticConfig,
  redactAgenticConfig,
}
