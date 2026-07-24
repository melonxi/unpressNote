const { z } = require('zod')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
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

function serializeError(error) {
  return {
    message: error?.message || 'AI generation failed',
    name: error?.name || 'Error',
    stack: error?.stack,
  }
}

let cachedDeps = null

function loadSharedRagModule(relativePath) {
  const extension = isCompiledElectronDirectory(path.dirname(__dirname)) ? 'js' : 'ts'
  const modulePath = path.join(__dirname, '../../src/rag', `${relativePath}.${extension}`)
  return import(pathToFileURL(modulePath).href)
}

async function loadDeps() {
  if (cachedDeps) return cachedDeps
  const aiModule = await import('ai')
  const standaloneMod = await loadSharedRagModule('query/standalone')
  const expandMod = await loadSharedRagModule('query/expand')
  const groundingMod = await loadSharedRagModule('citation/grounding')
  cachedDeps = {
    tool: aiModule.tool,
    stepCountIs: aiModule.stepCountIs,
    standaloneQuery: standaloneMod.standaloneQuery,
    expandQuery: expandMod.expandQuery,
    toEvidenceList: groundingMod.toEvidenceList,
  }
  return cachedDeps
}

function makeToolGenerate(profile, requestSignal = null) {
  return async ({ messages, signal = requestSignal }) => {
    const result = await generateChatCompletion({ profile, messages, signal })
    return { text: result.text || '' }
  }
}

function serializeToolCall(call) {
  return {
    toolCallId: call?.toolCallId ?? call?.id ?? null,
    toolName: call?.toolName ?? call?.name ?? null,
    args: call?.args ?? call?.input ?? null,
  }
}

function serializeToolResult(result) {
  return {
    toolCallId: result?.toolCallId ?? result?.id ?? null,
    toolName: result?.toolName ?? result?.name ?? null,
    result: result?.output ?? result?.result ?? null,
  }
}

function registerAiGenerationIpc(ipcMain, { getRagVector, getNoteTitle } = {}) {
  const activeRequests = new Map()

  ipcMain.handle('aiGeneration:generate', async (event, payload) => {
    return generateChatCompletion(payload)
  })

  ipcMain.handle('knowledgeRetrieval:grounded', async (event, payload = {}) => {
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
        ? payload.history.filter((message) => (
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
        onProgress: (progress) => {
          event.sender.send('knowledgeRetrieval:progress', { requestId, ...progress })
        },
      })
    } finally {
      activeRequests.delete(requestId)
    }
  })

  ipcMain.handle('aiGeneration:stream', async (event, payload) => {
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
          ? payload.messages.filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
          : []
        const noteIdHint = typeof payload?.options?.noteId === 'string' ? payload.options.noteId : null
        const currentQuestion = [...history].reverse().find((message) => message.role === 'user')?.content || ''
        const catalog = normalizeCatalog(payload?.options?.knowledgeCatalog)
        const catalogScope = catalog.documents.length
          ? {
              kind: 'document_set',
              documentIds: catalog.documents.map((document) => document.id),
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
          const snapshot = corpusSession.getSnapshot()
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
              .map((item) => Number(item?.citationId))
              .filter(Number.isInteger),
          }
        }
        const stepCount = Number.isInteger(payload?.options?.maxSteps) && payload.options.maxSteps > 0
          ? payload.options.maxSteps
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
            catalogToolsAvailable: Boolean(payload?.options?.knowledgeCatalog?.length)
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
      onToken: (token) => {
        event.sender.send('aiGeneration:chunk', { requestId, token })
      },
      onToolCall: (call) => {
        event.sender.send('aiGeneration:tool-call', { requestId, ...serializeToolCall(call) })
      },
      onToolResult: (result) => {
        event.sender.send('aiGeneration:tool-result', { requestId, ...serializeToolResult(result) })
      },
    })
      .then((result) => {
        event.sender.send('aiGeneration:done', { requestId, result })
      })
      .catch((error) => {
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

  ipcMain.handle('aiGeneration:abort', async (event, requestId) => {
    const controller = activeRequests.get(requestId)
    if (controller) {
      controller.abort()
      activeRequests.delete(requestId)
    }

    return true
  })
}

module.exports = {
  registerAiGenerationIpc,
  serializeError,
}
