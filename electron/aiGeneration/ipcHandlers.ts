const { z } = require('zod')
const path = require('node:path')
const { isCompiledElectronDirectory } = require('../runtimePaths')

const { generateChatCompletion, streamChatCompletion } = require('./generationClient')
const { buildSearchKnowledgeTool } = require('./tools/searchKnowledge')
const { buildKeywordSearchNotesTool } = require('./tools/keywordSearchNotes')
const { buildAssessEvidenceTool } = require('./tools/assessEvidence')
const { buildGetContextTool } = require('./tools/getContext')
const { buildSearchExactTool } = require('./tools/searchExact')
const { buildListDocumentsTool } = require('./tools/listDocuments')
const { normalizeCatalog } = require('./tools/knowledgeCatalog')
const { createCorpusAccessSession } = require('./tools/corpusAccessSession')
const { resolveAgenticTaskBudgetProfile } = require('./tools/taskBudgetProfile')
const { dedupeRequestTools } = require('./tools/requestToolDeduper')
const {
  buildAgentFinalGuard,
  deriveAgentAnswerPolicy,
  deriveAgentCitationPolicy,
  requiresPrivateKnowledge,
} = require('./agentFinalGuard')
const { runGroundedRetrieval } = require('./groundedRetrieval')
const { buildProposeCreateNoteTool } = require('./tools/proposeCreateNote')
const { buildProposeAppendToNoteTool } = require('./tools/proposeAppendToNote')
const { buildProposeEditNoteTool } = require('./tools/proposeEditNote')
const { buildAgenticSystemPrompt } = require('./agenticPrompt')
const { resolvePersonalKnowledgeRoutingContractVersion } = require('./personalKnowledgeRoutingPrompt')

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
  agenticContractVersion?: 'v2' | 'v3'
  routingContractVersion?: 'legacy' | 'v1'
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
  title: string
  sourceRevision?: string | null
  indexRevision?: string | null
  freshnessStatus?: 'fresh' | 'stale' | 'syncing' | 'unknown'
}

interface KnowledgeCatalog {
  documents: KnowledgeCatalogDocument[]
  corpusRevision?: string
}

interface IpcRegistrationDependencies {
  getRagVector?: () => RagVectorLike | null | undefined
  getNoteTitle?: (noteId: unknown) => string
  resolveGenerationProfile?: (profile: unknown) => unknown | Promise<unknown>
}

interface LoadedDependencies {
  tool: unknown
  stepCountIs?: (count: number) => unknown
  standaloneQuery: unknown
  expandQuery: unknown
  toEvidenceList: unknown
}

interface AgenticRuntimeSession {
  getRuntimeState(): {
    deadlineExceeded: boolean
    authorizedNoteIds: string[]
  }
}

function asRecord(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as RecordValue
    : {}
}

function stepCreatedProposal(steps: unknown): boolean {
  return (Array.isArray(steps) ? steps : []).some((step) => (
    (Array.isArray(asRecord(step).toolResults) ? asRecord(step).toolResults as unknown[] : [])
      .some((result) => {
        const record = asRecord(result)
        const output = asRecord(record.output ?? record.result)
        return output.status === 'proposed'
      })
  ))
}

export function resolveAgenticContractVersion(value: unknown): 'v2' | 'v3' {
  if (value === 'v2' || value === 'v3') return value
  return process.env.AIDOC_AGENTIC_RAG_CONTRACT === 'v2' ? 'v2' : 'v3'
}

/**
 * prepareStep 只处理真正的安全边界，不替模型规划调查路径。
 *
 * 保留的两类硬约束：
 * 1. 已产出提案 / 到达墙钟截止时间 —— 关闭全部工具，结束调查；
 * 2. 没有授权笔记 —— 不开放改写既有笔记的提案工具。
 *
 * 曾经还有第四条「穷举证明已完成就关闭知识工具」，已删。它只对纯枚举题成立：
 * 证明覆盖的是一个子目标，不是整个问题。「列出所有标题，再读正文总结」这类
 * 复合任务里，枚举一证完就把 getContext 一起关掉，后半截直接做不了——实测
 * activeTools 只剩 proposeCreateNote。而且读正文并不会失败，它不是硬约束。
 * 证明状态照样通过 evidenceState 回给模型，由模型自己判断还要不要继续。
 *
 * 「有证据了就只留提案」「没进展就替模型挑下一个工具」「限制某类工具次数」
 * 这类策略同样已删：它们是替模型做规划。模型可在 maxSteps 调查轮次内自由
 * 选择 search / context / exact 的组合；最终回答由流式客户端单独保证。
 *
 * 删干净之后 prepareStep 不再读用户问题的任何一个字。
 *
 * toolChoice 恒为 'auto'，不下发 'required'。DeepSeek V4（v4-flash / v4-pro）
 * 默认常驻思考模式，会以 HTTP 400 拒收 tool_choice="required"，整个请求直接
 * 失败。见 deepseek-ai/DeepSeek-V3#1376。先检索的要求写在系统提示里，真正兜底
 * 的是 finalAnswerGuard —— 没有证据时 answerPolicy 会判 abstain_no_evidence。
 */
export function createAgenticPrepareStep({
  session,
  initialTools,
}: {
  session: AgenticRuntimeSession
  initialTools: string[]
}) {
  const stableInitialTools = [...new Set(initialTools)]
  return ({ steps = [] }: { steps?: unknown[] } = {}) => {
    const state = session.getRuntimeState()
    if (
      stepCreatedProposal(steps)
      || state.deadlineExceeded
    ) {
      return { activeTools: [], toolChoice: 'auto' as const }
    }

    const activeTools = stableInitialTools.filter((toolName) => {
      if (
        ['proposeAppendToNote', 'proposeEditNote'].includes(toolName)
        && state.authorizedNoteIds.length === 0
      ) return false
      return true
    })
    return { activeTools, toolChoice: 'auto' as const }
  }
}

// Agent 守卫的策略推导已收敛到 agentFinalGuard.ts（线上与评测共用一份）。
// 这里 re-export 维持既有调用方（评测脚本、测试）的导入路径。
export { deriveAgentAnswerPolicy, deriveAgentCitationPolicy, requiresPrivateKnowledge }

/**
 * `maxSteps` is the one execution budget for an Agent investigation. A task
 * profile may provide its default when the caller did not choose one, but it
 * must not silently turn into a second, more restrictive per-task ceiling.
 */
export function resolveAgenticStepCount(requested: unknown, profileDefault: unknown): number {
  const fallback = Number.isInteger(Number(profileDefault)) && Number(profileDefault) > 0
    ? Number(profileDefault)
    : 6
  const normalizedRequested = Number.isInteger(Number(requested)) && Number(requested) > 0
    ? Number(requested)
    : fallback
  return normalizedRequested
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

function registerAiGenerationIpc(ipcMain: IpcMainLike, { getRagVector, getNoteTitle, resolveGenerationProfile }: IpcRegistrationDependencies = {}): void {
  const activeRequests = new Map<string, AbortController>()
  const resolveProfile = async (profile: unknown): Promise<unknown> => (
    typeof resolveGenerationProfile === 'function' ? await resolveGenerationProfile(profile) : profile
  )
  /*
   * 笔记树只存在于渲染进程，主进程没有注入 getNoteTitle 时返回空串，让
   * toEvidenceList 退回索引里记的标题；返回 'Unknown Note' 会挡住那层兜底。
   */
  const resolveNoteTitle = (noteId: unknown): string => (
    typeof getNoteTitle === 'function' ? getNoteTitle(noteId) || '' : ''
  )

  ipcMain.handle('aiGeneration:generate', async (_event, payload) => {
    const request = asRecord(payload)
    return generateChatCompletion({ ...request, profile: await resolveProfile(request.profile) })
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
      const profile = await resolveProfile(payload.profile)
      return await runGroundedRetrieval({
        question: payload.question,
        history,
        scope: payload.scope || null,
        policy: payload.policy,
        limits: payload.limits || {},
        ragVector,
        generate: makeToolGenerate(profile, controller.signal),
        standaloneQuery: deps.standaloneQuery,
        expandQuery: deps.expandQuery,
        toEvidenceList: deps.toEvidenceList,
        getNoteTitle: resolveNoteTitle,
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
    const raw = rawPayload as AiStreamPayload
    const payload = { ...raw, profile: await resolveProfile(raw.profile) }
    const requestId = payload.requestId
    const controller = new AbortController()
    activeRequests.set(requestId, controller)

    const useAgentic = Array.isArray(payload?.options?.tools)
      && (payload.options.tools.includes('searchNotes') || payload.options.tools.includes('searchKnowledge'))

    let toolsParam
    let stopWhenParam
    let prepareStepParam
    let activeToolsParam: string[] | undefined
    let agentFinalGuard = null
    let agentMutationProposed = false
    let getContextAvailableForPrompt = false
    let catalogToolsAvailableForPrompt = false
    let listDocumentsAvailableForPrompt = false
    let currentQuestionForPrompt = ''
    let knowledgeCatalogForPrompt: KnowledgeCatalogDocument[] = []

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
        const contractVersion = resolveAgenticContractVersion(payload?.options?.agenticContractVersion)
        const currentQuestion = [...history].reverse().find((message) => message.role === 'user')?.content || ''
        const catalog = normalizeCatalog(payload?.options?.knowledgeCatalog) as KnowledgeCatalog
        // 目录快照是渲染进程送来的笔记树，主进程唯一一份「当前标题」。
        // normalizeCatalog 在标题为空时填的是 id，这种条目不算标题。
        const catalogTitles = new Map(
          catalog.documents
            .filter((document: KnowledgeCatalogDocument) => document.title !== document.id)
            .map((document: KnowledgeCatalogDocument) => [document.id, document.title]),
        )
        const resolveEvidenceNoteTitle = (noteId: unknown): string => (
          catalogTitles.get(String(noteId ?? '')) || resolveNoteTitle(noteId)
        )
        currentQuestionForPrompt = String(currentQuestion || '')
        knowledgeCatalogForPrompt = catalog.documents
        const catalogSnapshotAvailable = Array.isArray(payload?.options?.knowledgeCatalog)
        const catalogScope = catalogSnapshotAvailable
          ? {
              kind: 'document_set',
              documentIds: catalog.documents.map((document: KnowledgeCatalogDocument) => document.id),
              corpusRevision: catalog.corpusRevision,
            }
          : null
        const keywordSearchEnabled = process.env.AIDOC_KEYWORD_SEARCH_ENABLE === '1'
          && process.env.AIDOC_KEYWORD_SEARCH_DISABLE !== '1'
        const assessEvidenceEnabled = process.env.AIDOC_ASSESS_EVIDENCE_ENABLE === '1'
          && process.env.AIDOC_ASSESS_EVIDENCE_DISABLE !== '1'
        const catalogToolsAvailable = catalog.documents.length > 0
          && process.env.AIDOC_AGENT_CATALOG_TOOLS_DISABLE !== '1'
        const listDocumentsAvailable = catalogSnapshotAvailable
          && process.env.AIDOC_AGENT_CATALOG_TOOLS_DISABLE !== '1'
          && process.env.AIDOC_LIST_DOCUMENTS_DISABLE !== '1'
        const getContextAvailable = catalogToolsAvailable
          && process.env.AIDOC_GET_CONTEXT_DISABLE !== '1'
        const keywordSearchAvailable = contractVersion === 'v2'
          && keywordSearchEnabled
          && !catalogToolsAvailable
        const assessEvidenceAvailable = contractVersion === 'v2' && assessEvidenceEnabled
        getContextAvailableForPrompt = getContextAvailable
        catalogToolsAvailableForPrompt = catalogToolsAvailable
        listDocumentsAvailableForPrompt = listDocumentsAvailable
        const taskBudgetProfile = resolveAgenticTaskBudgetProfile(currentQuestion)
        const corpusSession = createCorpusAccessSession({
          noteIdHint,
          scope: catalogScope,
          question: typeof currentQuestion === 'string' ? currentQuestion : '',
          catalog: catalog.documents,
          budgetProfile: {
            id: taskBudgetProfile.id,
            reason: taskBudgetProfile.reason,
          },
          budgets: { deadlineMs: taskBudgetProfile.deadlineMs },
          budgetEnforcement: 'deadline_only',
        })

        const searchKnowledge = buildSearchKnowledgeTool({
          tool: deps.tool,
          z,
          ragVector,
          toEvidenceList: deps.toEvidenceList,
          getNoteTitle: resolveEvidenceNoteTitle,
          session: corpusSession,
          signal: controller.signal,
          contractVersion,
        })

        const getContext = getContextAvailable
          ? buildGetContextTool({
            tool: deps.tool,
            z,
            ragVector,
            session: corpusSession,
            contractVersion,
          })
          : null

        const keywordSearchNotes = keywordSearchAvailable
          ? buildKeywordSearchNotesTool({
              tool: deps.tool,
              z,
              ragVector,
              toEvidenceList: deps.toEvidenceList,
              getNoteTitle: resolveEvidenceNoteTitle,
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
              contractVersion,
            })
          : null
        const listDocuments = listDocumentsAvailable
          ? buildListDocumentsTool({
              tool: deps.tool,
              z,
              session: corpusSession,
              catalog: catalog.documents,
              contractVersion,
            })
          : null
        // 提案式写工具（里程碑 3 + 里程碑 6 切片 A）：只产出提案，不执行写入，由渲染侧确认后执行。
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

        toolsParam = dedupeRequestTools({
          searchKnowledge,
          ...(getContext ? { getContext } : {}),
          ...(keywordSearchNotes ? { keywordSearchNotes } : {}),
          ...(assessEvidence ? { assessEvidence } : {}),
          ...(searchExact ? { searchExact } : {}),
          ...(listDocuments ? { listDocuments } : {}),
          // queryNodes is intentionally retained but remains outside the
          // Agent tool surface until its node snapshot is wired and validated.
          proposeCreateNote,
          proposeAppendToNote,
          proposeEditNote,
        }, [
          'searchKnowledge',
          'getContext',
          'keywordSearchNotes',
          'searchExact',
          'listDocuments',
          'queryNodes',
        ])
        activeToolsParam = Object.keys(toolsParam)
        const maxSteps = payload.options?.maxSteps
        const stepCount = resolveAgenticStepCount(maxSteps, taskBudgetProfile.maxAgentSteps)
        prepareStepParam = createAgenticPrepareStep({
          session: corpusSession,
          initialTools: activeToolsParam,
        })
        agentFinalGuard = () => buildAgentFinalGuard({
          session: corpusSession,
          noteIdHint,
          mutationProposed: agentMutationProposed,
        })
        stopWhenParam = typeof deps.stepCountIs === 'function' ? deps.stepCountIs(stepCount) : undefined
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
            contractVersion: resolveAgenticContractVersion(payload?.options?.agenticContractVersion),
            routingContractVersion: resolvePersonalKnowledgeRoutingContractVersion(
              payload?.options?.routingContractVersion,
            ),
            currentQuestion: currentQuestionForPrompt,
            knowledgeCatalog: knowledgeCatalogForPrompt,
            activeToolNames: activeToolsParam || [],
            contextToolAvailable: getContextAvailableForPrompt,
            keywordSearchAvailable: process.env.AIDOC_KEYWORD_SEARCH_ENABLE === '1'
              && process.env.AIDOC_KEYWORD_SEARCH_DISABLE !== '1',
            knowledgeToolName: 'searchKnowledge',
            assessEvidenceAvailable: process.env.AIDOC_ASSESS_EVIDENCE_ENABLE === '1'
              && process.env.AIDOC_ASSESS_EVIDENCE_DISABLE !== '1',
            catalogToolsAvailable: catalogToolsAvailableForPrompt,
            listDocumentsAvailable: listDocumentsAvailableForPrompt,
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
      prepareStep: prepareStepParam,
      activeTools: activeToolsParam,
      forceFinalTextAfterToolCalls: useAgentic,
      signal: controller.signal,
      onToken: (token: unknown) => {
        event.sender.send('aiGeneration:chunk', { requestId, token })
      },
      onReasoningToken: (token: unknown) => {
        event.sender.send('aiGeneration:reasoning', { requestId, token })
      },
      onToolCall: (call: unknown) => {
        event.sender.send('aiGeneration:tool-call', { requestId, ...serializeToolCall(call) })
      },
      onToolResult: (result: unknown) => {
        const record = asRecord(result)
        const output = asRecord(record.output ?? record.result)
        if (output.status === 'proposed') agentMutationProposed = true
        event.sender.send('aiGeneration:tool-result', { requestId, ...serializeToolResult(result) })
      },
      onStepFinish: (step: unknown) => {
        const record = asRecord(step)
        event.sender.send('aiGeneration:step-finish', {
          requestId,
          toolCallCount: Array.isArray(record.toolCalls) ? record.toolCalls.length : 0,
          toolResultCount: Array.isArray(record.toolResults) ? record.toolResults.length : 0,
        })
      },
    })
      .then((result: unknown) => {
        event.sender.send('aiGeneration:done', {
          requestId,
          result: useAgentic
            ? {
                ...asRecord(result),
                agenticContractVersion: resolveAgenticContractVersion(payload?.options?.agenticContractVersion),
                routingContractVersion: resolvePersonalKnowledgeRoutingContractVersion(
                  payload?.options?.routingContractVersion,
                ),
                agenticPromptVersion: 4,
              }
            : result,
        })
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
