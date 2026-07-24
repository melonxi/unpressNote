const { z } = require('zod')

const { generateChatCompletion, streamChatCompletion } = require('./generationClient')
const { buildSearchNotesTool } = require('./tools/searchNotes')
const { buildKeywordSearchNotesTool } = require('./tools/keywordSearchNotes')
const { buildReadNoteTool } = require('./tools/readNote')
const { createCorpusAccessSession } = require('./tools/corpusAccessSession')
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
async function loadDeps() {
  if (cachedDeps) return cachedDeps
  const aiModule = await import('ai')
  const standaloneMod = await import('../../src/rag/query/standalone.js')
  const expandMod = await import('../../src/rag/query/expand.js')
  const groundingMod = await import('../../src/rag/citation/grounding.js')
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

  ipcMain.handle('aiGeneration:stream', async (event, payload) => {
    const requestId = payload.requestId
    const controller = new AbortController()
    activeRequests.set(requestId, controller)

    const useAgentic = Array.isArray(payload?.options?.tools)
      && payload.options.tools.includes('searchNotes')

    let toolsParam
    let stopWhenParam
    let hardFallbackParam = false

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
        const readNoteAvailable = process.env.AIDOC_READNOTE_ENABLE === '1'
          && process.env.AIDOC_READNOTE_DISABLE !== '1'
        const keywordSearchAvailable = process.env.AIDOC_KEYWORD_SEARCH_ENABLE === '1'
          && process.env.AIDOC_KEYWORD_SEARCH_DISABLE !== '1'
        const hardFallbackEnabled = readNoteAvailable
          && process.env.AIDOC_READNOTE_HARD_FALLBACK_ENABLE === '1'
          && process.env.AIDOC_READNOTE_HARD_FALLBACK_DISABLE !== '1'
        const corpusSession = createCorpusAccessSession({ maxFollowUps: 2, noteIdHint })

        const searchNotes = buildSearchNotesTool({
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

        // 提案式写工具（里程碑 3 + 里程碑 6 切片 A）：只产出提案，不执行写入，由渲染侧确认后执行。
        const proposeCreateNote = buildProposeCreateNoteTool({ tool: deps.tool, z })
        const proposeAppendToNote = buildProposeAppendToNoteTool({ tool: deps.tool, z })
        const proposeEditNote = buildProposeEditNoteTool({ tool: deps.tool, z })

        toolsParam = {
          searchNotes,
          ...(readNote ? { readNote } : {}),
          ...(keywordSearchNotes ? { keywordSearchNotes } : {}),
          proposeCreateNote,
          proposeAppendToNote,
          proposeEditNote,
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
          }),
        }, ...(payload.messages || [])]
      : payload.messages

    streamChatCompletion({
      ...payload,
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
