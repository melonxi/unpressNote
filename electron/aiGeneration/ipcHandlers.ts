const { z } = require('zod')
const path = require('node:path')
const { isCompiledElectronDirectory } = require('../runtimePaths')

const { generateChatCompletion, streamChatCompletion } = require('./generationClient')
const { buildSearchKnowledgeTool } = require('./tools/searchKnowledge')
const { buildKeywordSearchNotesTool } = require('./tools/keywordSearchNotes')
const { buildReadNoteTool } = require('./tools/readNote')
const { buildAssessEvidenceTool } = require('./tools/assessEvidence')
const { buildGetContextTool } = require('./tools/getContext')
const { buildSearchExactTool } = require('./tools/searchExact')
const { normalizeCatalog } = require('./tools/knowledgeCatalog')
const { createCorpusAccessSession } = require('./tools/corpusAccessSession')
const { deriveCompleteness } = require('./tools/assessmentEngine')
const { runGroundedRetrieval } = require('./groundedRetrieval')
const { buildProposeCreateNoteTool } = require('./tools/proposeCreateNote')
const { buildProposeAppendToNoteTool } = require('./tools/proposeAppendToNote')
const { buildProposeEditNoteTool } = require('./tools/proposeEditNote')
const { buildAgenticSystemPrompt } = require('./agenticPrompt')

type RecordValue = Record<string, unknown>

interface IpcSender {
  send(channel: string, payload: unknown): void
}

interface IpcHandlerEvent {
  sender: IpcSender
}

interface IpcMainLike {
  handle(channel: string, listener: (event: IpcHandlerEvent, payload?: unknown) => unknown): void
}

interface ChatMessagePayload {
  role?: unknown
  content?: unknown
  [field: string]: unknown
}

interface AiStreamOptions extends RecordValue {
  tools?: string[]
  noteId?: string
  maxSteps?: number
  knowledgeCatalog?: unknown
}

interface AiStreamPayload extends RecordValue {
  requestId: string
  profile?: unknown
  messages?: ChatMessagePayload[]
  options?: AiStreamOptions
}

interface GroundedPayload extends RecordValue {
  requestId?: string
  profile?: unknown
  question?: unknown
  history?: ChatMessagePayload[]
  scope?: unknown
  policy?: unknown
  limits?: RecordValue
}

interface RagVectorLike {
  lastRetrievalTrace?: unknown
  performRAG(...args: unknown[]): Promise<unknown>
}

interface KnowledgeCatalogDocument {
  id: string
}

interface KnowledgeCatalog {
  documents: KnowledgeCatalogDocument[]
  corpusRevision?: string
}

interface IpcRegistrationDependencies {
  getRagVector?: () => RagVectorLike | null | undefined
  getNoteTitle?: (noteId: unknown) => string
}

interface LoadedDependencies {
  tool: unknown
  stepCountIs?: (count: number) => unknown
  standaloneQuery: unknown
  expandQuery: unknown
  toEvidenceList: unknown
}

interface CorpusSnapshot {
  question?: unknown
  attempts?: unknown
  scope?: unknown
  latestAssessment?: RecordValue | null
  evidence: Array<{ citationId?: unknown }>
}

function field(value: unknown, key: string): unknown {
  return value && typeof value === 'object' ? (value as RecordValue)[key] : undefined
}

function serializeError(error: unknown): { message: string; name: string; stack?: string } {
  return {
    message: typeof field(error, 'message') === 'string' ? field(error, 'message') as string : 'AI generation failed',
    name: typeof field(error, 'name') === 'string' ? field(error, 'name') as string : 'Error',
    stack: typeof field(error, 'stack') === 'string' ? field(error, 'stack') as string : undefined,
  }
}

let cachedDeps: LoadedDependencies | null = null

// tsc 会把 CommonJS 目标下的动态 import() 降级成 require()，file:// URL 因此无法解析。
// 编译产物中 dist_electron/src/rag/*.js 本身就是 CommonJS，直接按路径 require 即可。
function loadSharedRagModule(relativePath: string): RecordValue {
  const extension = isCompiledElectronDirectory(path.dirname(__dirname)) ? 'js' : 'ts'
  const modulePath = path.join(__dirname, '../../src/rag', `${relativePath}.${extension}`)
  return require(modulePath) as RecordValue
}

async function loadDeps(): Promise<LoadedDependencies> {
  if (cachedDeps) return cachedDeps
  const aiModule = await import('ai')
  const standaloneMod = loadSharedRagModule('query/standalone')
  const expandMod = loadSharedRagModule('query/expand')
  const groundingMod = loadSharedRagModule('citation/grounding')
  cachedDeps = {
    tool: aiModule.tool,
    stepCountIs: aiModule.stepCountIs,
    standaloneQuery: standaloneMod.standaloneQuery,
    expandQuery: expandMod.expandQuery,
    toEvidenceList: groundingMod.toEvidenceList,
  }
  return cachedDeps
}

function makeToolGenerate(profile: unknown, requestSignal: AbortSignal | null = null) {
  return async ({ messages, signal = requestSignal }: { messages: unknown; signal?: AbortSignal | null }) => {
    const result = await generateChatCompletion({ profile, messages, signal })
    return { text: result.text || '' }
  }
}

function serializeToolCall(call: unknown): { toolCallId: string | null; toolName: string | null; args: unknown } {
  return {
    toolCallId: (field(call, 'toolCallId') ?? field(call, 'id') ?? null) as string | null,
    toolName: (field(call, 'toolName') ?? field(call, 'name') ?? null) as string | null,
    args: field(call, 'args') ?? field(call, 'input') ?? null,
  }
}

function serializeToolResult(result: unknown): { toolCallId: string | null; toolName: string | null; result: unknown } {
  return {
    toolCallId: (field(result, 'toolCallId') ?? field(result, 'id') ?? null) as string | null,
    toolName: (field(result, 'toolName') ?? field(result, 'name') ?? null) as string | null,
    result: field(result, 'output') ?? field(result, 'result') ?? null,
  }
}

function registerAiGenerationIpc(ipcMain: IpcMainLike, { getRagVector, getNoteTitle }: IpcRegistrationDependencies = {}): void {
  const activeRequests = new Map<string, AbortController>()

  ipcMain.handle('aiGeneration:generate', async (_event, payload) => {
    return generateChatCompletion(payload)
  })

  ipcMain.handle('knowledgeRetrieval:grounded', async (event, rawPayload = {}) => {
    const payload = rawPayload as GroundedPayload
    const requestId = typeof payload.requestId === 'string' && payload.requestId
      ? payload.requestId
      : `grounded-${Date.now()}`
    if (activeRequests.has(requestId)) {
      throw new Error(`A retrieval request is already active for ${requestId}`)
    }
    const controller = new AbortController()
    activeRequests.set(requestId, controller)
    try {
      const ragVector = typeof getRagVector === 'function' ? getRagVector() : null
      if (!ragVector) throw new Error('Grounded RAG requires an initialized RAG vector store')
      const deps = await loadDeps()
      const history = Array.isArray(payload.history)
        ? payload.history.filter((message: ChatMessagePayload) => (
          message
          && (message.role === 'user' || message.role === 'assistant')
          && typeof message.content === 'string'
        ))
        : []
      return await runGroundedRetrieval({
        question: payload.question,
        history,
        scope: payload.scope || null,
        policy: payload.policy,
        limits: payload.limits || {},
        ragVector,
        generate: makeToolGenerate(payload.profile, controller.signal),
        standaloneQuery: deps.standaloneQuery,
        expandQuery: deps.expandQuery,
        toEvidenceList: deps.toEvidenceList,
        getNoteTitle: typeof getNoteTitle === 'function' ? getNoteTitle : () => 'Unknown Note',
        getLastTrace: () => ragVector?.lastRetrievalTrace ?? null,
        signal: controller.signal,
        onProgress: (progress: RecordValue) => {
          event.sender.send('knowledgeRetrieval:progress', { requestId, ...progress })
        },
      })
    } finally {
      activeRequests.delete(requestId)
    }
  })

  ipcMain.handle('aiGeneration:stream', async (event, rawPayload) => {
    const payload = rawPayload as AiStreamPayload
    const requestId = payload.requestId
    const controller = new AbortController()
    activeRequests.set(requestId, controller)

    const useAgentic = Array.isArray(payload?.options?.tools)
      && (payload.options.tools.includes('searchNotes') || payload.options.tools.includes('searchKnowledge'))

    let toolsParam
    let stopWhenParam
    let hardFallbackParam = false
    let agentFinalGuard = null

    if (useAgentic) {
      const ragVector = typeof getRagVector === 'function' ? getRagVector() : null
      if (!ragVector) {
        const error = new Error('Agentic chat requires an initialized RAG vector store')
        event.sender.send('aiGeneration:error', { requestId, error: serializeError(error) })
        activeRequests.delete(requestId)
        return { requestId }
      }

      try {
        const deps = await loadDeps()
        const history = Array.isArray(payload.messages)
          ? payload.messages.filter((message: ChatMessagePayload) => message && (message.role === 'user' || message.role === 'assistant'))
          : []
        const noteIdHint = typeof payload?.options?.noteId === 'string' ? payload.options.noteId : null
        const currentQuestion = [...history].reverse().find((message) => message.role === 'user')?.content || ''
        const catalog = normalizeCatalog(payload?.options?.knowledgeCatalog) as KnowledgeCatalog
        const catalogScope = catalog.documents.length
          ? {
              kind: 'document_set',
              documentIds: catalog.documents.map((document: KnowledgeCatalogDocument) => document.id),
              corpusRevision: catalog.corpusRevision,
            }
          : null
        const readNoteAvailable = process.env.AIDOC_READNOTE_ENABLE === '1'
          && process.env.AIDOC_READNOTE_DISABLE !== '1'
        const keywordSearchAvailable = process.env.AIDOC_KEYWORD_SEARCH_ENABLE === '1'
          && process.env.AIDOC_KEYWORD_SEARCH_DISABLE !== '1'
        const hardFallbackEnabled = readNoteAvailable
          && process.env.AIDOC_READNOTE_HARD_FALLBACK_ENABLE === '1'
          && process.env.AIDOC_READNOTE_HARD_FALLBACK_DISABLE !== '1'
        const assessEvidenceAvailable = process.env.AIDOC_ASSESS_EVIDENCE_ENABLE === '1'
          && process.env.AIDOC_ASSESS_EVIDENCE_DISABLE !== '1'
        const catalogToolsAvailable = catalog.documents.length > 0
          && process.env.AIDOC_AGENT_CATALOG_TOOLS_DISABLE !== '1'
        const getContextAvailable = catalogToolsAvailable
          && process.env.AIDOC_GET_CONTEXT_DISABLE !== '1'
        const corpusSession = createCorpusAccessSession({
          maxFollowUps: 2,
          noteIdHint,
          scope: catalogScope,
          question: typeof currentQuestion === 'string' ? currentQuestion : '',
        })

        const searchKnowledge = buildSearchKnowledgeTool({
          tool: deps.tool,
          z,
          ragVector,
          getHistory: () => history,
          generate: makeToolGenerate(payload.profile, controller.signal),
          standaloneQuery: deps.standaloneQuery,
          expandQuery: deps.expandQuery,
          toEvidenceList: deps.toEvidenceList,
          noteIdHint,
          getNoteTitle: typeof getNoteTitle === 'function' ? getNoteTitle : () => 'Unknown Note',
          getLastTrace: () => ragVector?.lastRetrievalTrace ?? null,
          session: corpusSession,
          readNoteAvailable,
          signal: controller.signal,
        })

        const readNote = readNoteAvailable
          ? buildReadNoteTool({
              tool: deps.tool,
              z,
              ragVector,
              session: corpusSession,
              keywordToolAvailable: keywordSearchAvailable,
            })
          : null

        const getContext = getContextAvailable
          ? buildGetContextTool({
              tool: deps.tool,
              z,
              ragVector,
              session: corpusSession,
              keywordToolAvailable: keywordSearchAvailable,
            })
          : null

        const keywordSearchNotes = keywordSearchAvailable
          ? buildKeywordSearchNotesTool({
              tool: deps.tool,
              z,
              ragVector,
              toEvidenceList: deps.toEvidenceList,
              getNoteTitle: typeof getNoteTitle === 'function' ? getNoteTitle : () => 'Unknown Note',
              getLastTrace: () => ragVector?.lastRetrievalTrace ?? null,
              session: corpusSession,
            })
          : null

        const assessEvidence = assessEvidenceAvailable
          ? buildAssessEvidenceTool({
              tool: deps.tool,
              z,
              session: corpusSession,
              generate: makeToolGenerate(payload.profile, controller.signal),
              signal: controller.signal,
            })
          : null

        const searchExact = catalogToolsAvailable
          ? buildSearchExactTool({
              tool: deps.tool,
              z,
              session: corpusSession,
              ragVector,
              catalog: catalog.documents,
            })
          : null
        // 提案式写工具（里程碑 3 + 里程碑 6 切片 A）：只产出提案，不执行写入，由渲染侧确认后执行。
        const proposeCreateNote = buildProposeCreateNoteTool({ tool: deps.tool, z })
        const proposeAppendToNote = buildProposeAppendToNoteTool({ tool: deps.tool, z })
        const proposeEditNote = buildProposeEditNoteTool({ tool: deps.tool, z })

        toolsParam = {
          searchKnowledge,
          ...(readNote ? { readNote } : {}),
          ...(getContext ? { getContext } : {}),
          ...(keywordSearchNotes ? { keywordSearchNotes } : {}),
          ...(assessEvidence ? { assessEvidence } : {}),
          ...(searchExact ? { searchExact } : {}),
          // listDocuments/queryNodes implementations are intentionally retained,
          // but they are not part of the default Agent tool surface yet.
          proposeCreateNote,
          proposeAppendToNote,
          proposeEditNote,
        }
        agentFinalGuard = () => {
          const snapshot = corpusSession.getSnapshot() as CorpusSnapshot
          const completeness = deriveCompleteness({
            question: snapshot.question,
            attempts: snapshot.attempts,
            scope: snapshot.scope,
          })
          return {
            enforce: true,
            evidenceState: snapshot.latestAssessment
              ? { ...snapshot.latestAssessment, completeness }
              : { answerPolicy: null, completeness },
            citationIds: snapshot.evidence
              .map((item: { citationId?: unknown }) => Number(item?.citationId))
              .filter(Number.isInteger),
          }
        }
        const maxSteps = payload.options?.maxSteps
        const stepCount = typeof maxSteps === 'number' && Number.isInteger(maxSteps) && maxSteps > 0
          ? maxSteps
          : 6
        stopWhenParam = typeof deps.stepCountIs === 'function' ? deps.stepCountIs(stepCount) : undefined
        hardFallbackParam = hardFallbackEnabled
      } catch (error) {
        event.sender.send('aiGeneration:error', { requestId, error: serializeError(error) })
        activeRequests.delete(requestId)
        return { requestId }
      }
    }

    const messagesForStream = useAgentic
      ? [{
          role: 'system',
          content: buildAgenticSystemPrompt({
            readNoteAvailable: process.env.AIDOC_READNOTE_ENABLE === '1'
              && process.env.AIDOC_READNOTE_DISABLE !== '1',
            keywordSearchAvailable: process.env.AIDOC_KEYWORD_SEARCH_ENABLE === '1'
              && process.env.AIDOC_KEYWORD_SEARCH_DISABLE !== '1',
            knowledgeToolName: 'searchKnowledge',
            assessEvidenceAvailable: process.env.AIDOC_ASSESS_EVIDENCE_ENABLE === '1'
              && process.env.AIDOC_ASSESS_EVIDENCE_DISABLE !== '1',
            catalogToolsAvailable: Array.isArray(payload?.options?.knowledgeCatalog)
              && payload.options.knowledgeCatalog.length > 0
              && process.env.AIDOC_AGENT_CATALOG_TOOLS_DISABLE !== '1',
            listDocumentsAvailable: false,
            queryNodesAvailable: false,
          }),
        }, ...(payload.messages || [])]
      : payload.messages

    streamChatCompletion({
      ...payload,
      options: {
        ...(payload.options || {}),
        ...(agentFinalGuard ? { finalGuard: agentFinalGuard } : {}),
      },
      messages: messagesForStream,
      tools: toolsParam,
      stopWhen: stopWhenParam,
      hardFallbackEnabled: hardFallbackParam,
      signal: controller.signal,
      onToken: (token: unknown) => {
        event.sender.send('aiGeneration:chunk', { requestId, token })
      },
      onToolCall: (call: unknown) => {
        event.sender.send('aiGeneration:tool-call', { requestId, ...serializeToolCall(call) })
      },
      onToolResult: (result: unknown) => {
        event.sender.send('aiGeneration:tool-result', { requestId, ...serializeToolResult(result) })
      },
    })
      .then((result: unknown) => {
        event.sender.send('aiGeneration:done', { requestId, result })
      })
      .catch((error: unknown) => {
        event.sender.send('aiGeneration:error', {
          requestId,
          error: serializeError(error),
        })
      })
      .finally(() => {
        activeRequests.delete(requestId)
      })

    return { requestId }
  })

  ipcMain.handle('aiGeneration:abort', async (_event, rawRequestId) => {
    const requestId = String(rawRequestId)
    const controller = activeRequests.get(requestId)
    if (controller) {
      controller.abort()
      activeRequests.delete(requestId)
    }

    return true
  })
}

export {
  registerAiGenerationIpc,
  serializeError,
}
