import { defineStore } from 'pinia'
import { ref, computed,toRaw, nextTick } from 'vue'
import Dexie, { type Table } from 'dexie'
import { toast } from '@/services/feedback'
import type { AiToolCallEvent, AiToolResultEvent, ChatMessage } from '@/types/ipc'
import { useSettingsStore } from './settingsStore'
import { useNoteStore, type NoteContent } from './noteStore'
import { useRagStore } from './ragStore'
import { useGlobalStore } from './globalStore'  // 新增这行
import { generateChatCompletion, streamChatCompletion } from '../services/aiGeneration/ipcClient'
import { runGroundedRetrieval } from '../services/knowledgeRetrieval/ipcClient'
import type { UsageInfo } from '../services/aiGeneration/ipcClient'
import {
  buildGroundedMessages,
  toEvidenceList,
  validateCitations,
  type EvidenceItem,
} from '@/rag/citation/grounding'
import { evidenceFromToolResult, mergeEvidenceByCitationId } from '@/rag/citation/toolObservation'
import { normalizeTitle, truncateForTitle, TITLE_MAX_CHARS } from './chatTitle'
import { standaloneQuery } from '@/rag/query/standalone'
import { expandQuery } from '@/rag/query/expand'
import {
  executeNoteProposal,
  type MarkdownToTipTapJson,
  type ProposalNoteStore,
} from '@/services/noteProposals/executeNoteProposal'

import { v4 as uuidv4 } from 'uuid';  // 确保已经导入 uuid

export type DocChatId = string
export type NoteId = string
export type ChatMode = 'agentic' | 'forced-rag' | 'no-rag'
type TimerHandle = ReturnType<typeof setTimeout>

export interface EvidenceState {
  answerPolicy?: string
  completeness?: { required?: boolean; [field: string]: unknown } | null
  [field: string]: unknown
}

export type Citation = EvidenceItem

export interface Proposal {
  toolCallId: string
  proposalStatus: 'pending' | 'accepted' | 'rejected'
  action?: string
  title?: string
  content?: string
  reason?: string
  targetNoteId?: string
  originalText?: string
  createdNoteId: string | null
  proposedAt: string
  resolvedAt?: string
  source: string
  acceptAttempts: number
  lastErrorCode: string | null
  [field: string]: unknown
}

export interface ToolCallArgs {
  noteId?: string
  query?: string
  [field: string]: unknown
}

export interface RetrievalCandidate {
  rank?: number
  noteId?: string
  chunkId?: string
  headingPath?: string[]
  preview?: string
  displaySimilarity?: number
  rerankScore?: number
  rrfScore?: number
  sourceRanks?: Record<string, number | string | undefined>
  [field: string]: unknown
}

export interface RetrievalTrace {
  retriever?: string
  timings?: {
    embedMs?: number
    vectorSearchMs?: number
    keywordSearchMs?: number
    fuseMs?: number
    rerankMs?: number
    totalMs?: number
  }
  fusion?: {
    vectorCount?: number
    keywordCount?: number
    fusedUniqueCount?: number
    finalK?: number
  }
  k?: number
  perQueryTraces?: Array<{
    query?: string
    totalMs?: number
    candidates?: RetrievalCandidate[]
  }>
  candidates?: RetrievalCandidate[]
  [field: string]: unknown
}

export interface ToolCallTrace {
  toolCallId: string | null
  toolName: string | null
  args: ToolCallArgs
  /** 界面用的状态。error 表示这次调用没拿到结果，不该显示成完成。 */
  status: 'running' | 'done' | 'error'
  /** 工具自报的结果状态，partial 表示预算或截断导致只拿到一部分。 */
  resultStatus?: 'success' | 'partial' | 'error'
  errorMessage?: string
  startedAt: number
  endedAt?: number
  evidenceCount?: number
  evidence?: Citation[]
  noteTitle?: string | null
  rewrittenQuery?: string
  expandedQueries?: string[]
  trace?: RetrievalTrace | null
  evidenceState?: EvidenceState | null
}

export interface CitationValidation {
  invalidCitationIds?: Array<string | number>
  [field: string]: unknown
}

export interface DocChatMessage extends ChatMessage {
  id?: string
  isRag?: boolean
  chatMode?: ChatMode
  streaming?: boolean
  standaloneQuery?: { rewritten?: string }
  queryExpansion?: { queries: string[] }
  evidenceState?: EvidenceState | null
  retrievalAttempts?: unknown[]
  retrievalTrace?: unknown
  ragInfo?: Citation[]
  citations?: Citation[]
  toolCalls?: ToolCallTrace[]
  reasoning?: string
  reasoningMs?: number
  proposals?: Proposal[]
  completedAt?: string
  usageInfo?: UsageInfo | null
  guardOutcome?: unknown
  provider?: string | null
  model?: string | null
  citationValidation?: CitationValidation | null
}

export interface DocChatRecord {
  id: DocChatId
  title: string
  messages: DocChatMessage[]
  created_at: string
  updated_at: string
  summary: string
  lastSummarizedMessageCount?: number
  /** 标题已定型：自动生成过一次，或用户手动改过。定型后永不自动覆盖。 */
  titleLocked?: boolean
}

interface DocChatDatabase extends Dexie {
  docChats: Table<DocChatRecord, DocChatId>
}

interface StreamChunk {
  choices: Array<{ delta: { content?: string } }>
}

interface ToolResultPayload {
  toolCallId: string | null
  result: {
    status?: string
    error?: { code?: string; message?: string }
    proposal?: Omit<Proposal, 'toolCallId' | 'proposalStatus' | 'createdNoteId' | 'proposedAt' | 'source' | 'acceptAttempts' | 'lastErrorCode'>
  }
}

interface GroundedRetrievalPayload {
  evidence?: Citation[]
  rewrittenQuery?: string
  expandedQueries?: string[]
  evidenceState?: EvidenceState | null
  attempts?: unknown[]
  retrievalTrace?: unknown
}

interface SendChatHooks {
  onReasoningToken?: (token: string) => Promise<void> | void
  onToolCall?: (call: AiToolCallEvent) => Promise<void> | void
  onToolResult?: (payload: AiToolResultEvent) => Promise<void> | void
}

interface SendChatResult {
  fullContent: string
  usageInfo: UsageInfo | null
  guardOutcome: unknown
}

export interface FollowUpQuestion {
  question: string
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const toEvidenceListWithTitles = toEvidenceList
const buildGroundedChatMessages = buildGroundedMessages
const validateChatCitations = validateCitations
const db = new Dexie('DocChatDB') as DocChatDatabase
db.version(3).stores({
  docChats: '++id, title, messages, timestamp, lastSummarizedMessageCount, summary, isInVectorStore',
  chatNoteAssociations: '++id, chatId, noteId'
})
db.version(4).stores({
  docChats: '++id, title, messages, timestamp, lastSummarizedMessageCount, summary',
  chatNoteAssociations: null,
}).upgrade(transaction => (
  transaction.table('docChats').toCollection().modify((chat: { isInVectorStore?: boolean }) => {
    delete chat.isInVectorStore
  })
))

export const useDocChatStore = defineStore('docChat', () => {
  const noteStore = useNoteStore()
  const settingsStore = useSettingsStore()
  const ragStore = useRagStore()
  const globalStore = useGlobalStore()  // 新增这行

  const docChats = ref<DocChatRecord[]>([])
  const currentDocChatId = ref<DocChatId | null>(null)
  const currentDocChat = ref<DocChatRecord | null>(null)
  const isInitialized = ref(false)
  const isGenerating = ref(false)
  const isInterrupted = ref(false)
  const abortController = ref<AbortController | null>(null)

  const currentChatProfile = computed(() => settingsStore.currentChatProfile)

  const selectedDocChats = ref<DocChatId[]>([])
  const isSelectionMode = ref(false)

  // 新增 RAG 聊天相关的状态和方法
  //const isRagChatInitialized = ref(false)
  const ragChatMessages = ref<DocChatMessage[]>([])

  async function initializeDocChats(): Promise<void> {
    if (!isInitialized.value) {
      try {
        const storedDocChats = await db.docChats.toArray()
        docChats.value = storedDocChats
        isInitialized.value = true
        currentDocChat.value = null
        currentDocChatId.value = null

      } catch (error) {
        console.error('Failed to initialize doc chats:', error)
        toast.error('读取文档会话记录失败')
      }
    }
  }

  async function createNewDocChat(): Promise<DocChatRecord> {
    const now = new Date();
    const newDocChat: DocChatRecord = {
      id: uuidv4(),
      title: `新建聊天 ${now.toLocaleString()}`,
      messages: [],
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
      summary: '',
    }
    
    try {
      // 先保存到数据库
      await saveDocChat(newDocChat)
      
      // 更新内存中的状态
      docChats.value.unshift(newDocChat)
      
      // 设置为当前聊天
      currentDocChatId.value = newDocChat.id
      currentDocChat.value = newDocChat
      
      // 等待状态更新完成
      await nextTick()
      
      return newDocChat
    } catch (error) {
      console.error('Failed to create new chat:', error)
      throw error
    }
  }

  function setCurrentDocChat(docChatId: DocChatId | null): void {
    // 切走时不再重算标题。标题在第一轮问答之后生成一次就定型，
    // 否则同一个会话的名字会随着聊天反复变，用户刚认住又变了。
    currentDocChatId.value = docChatId
    currentDocChat.value = docChatId ? docChats.value.find(chat => chat.id === docChatId) || null : null
  }

  async function saveDocChat(docChat: DocChatRecord): Promise<void> {
    try {
      const clonedDocChat = JSON.parse(JSON.stringify(docChat)) as DocChatRecord
      if (clonedDocChat.lastSummarizedMessageCount === undefined) {
        clonedDocChat.lastSummarizedMessageCount = 0
      }
      await db.docChats.put(clonedDocChat)
    } catch (error) {
      console.error('Failed to save doc chat:', error)
      toast.error('保存文档会话失败')
    }
  }

  async function addMessageToCurrentDocChat(message: DocChatMessage): Promise<void> {
    if (currentDocChat.value) {
      const updatedDocChat = JSON.parse(JSON.stringify(currentDocChat.value)) as DocChatRecord
      updatedDocChat.messages.push(message)
      updatedDocChat.updated_at = new Date().toISOString()
      await saveDocChat(updatedDocChat)
      currentDocChat.value = updatedDocChat
      const index = docChats.value.findIndex(c => c.id === updatedDocChat.id)
      if (index !== -1) {
        docChats.value[index] = updatedDocChat
      }
    }
  }

  async function updateDocChatTitle(docChatId: DocChatId, newTitle: string): Promise<void> {
    const docChat = docChats.value.find(c => c.id === docChatId)
    if (docChat) {
      docChat.title = newTitle
      // 用户亲自定的名字优先级最高，自动生成从此不再插手。
      docChat.titleLocked = true
      await saveDocChat(docChat)
    }
  }

  async function deleteDocChat(docChatId: DocChatId): Promise<void> {
    try {
      docChats.value = docChats.value.filter(c => c.id !== docChatId)
      await db.docChats.delete(docChatId)
      
      // 如果是当前聊天，清除当前聊天
      if (currentDocChatId.value === docChatId) {
        setCurrentDocChat(null)
      }
    } catch (error) {
      console.error('Failed to delete chat:', error)
      throw error
    }
  }

  const sendChatRequest = async (
    messages: ChatMessage[],
    onChunk: (chunk: StreamChunk) => void | Promise<void>,
    signal: AbortSignal,
    options: Record<string, unknown> = {},
    hooks: SendChatHooks = {},
  ): Promise<SendChatResult> => {
    if (!currentChatProfile.value) {
      throw new Error('未选择 AI 配置文件。请在设置中选择一个配置文件。')
    }

    const result = await streamChatCompletion({
      profile: currentChatProfile.value,
      messages,
      options,
      signal,
      onToken: (content) => {
        onChunk?.({ choices: [{ delta: { content } }] })
      },
      onReasoningToken: hooks.onReasoningToken,
      onToolCall: hooks.onToolCall,
      onToolResult: hooks.onToolResult,
    })

    return {
      fullContent: result.fullContent ?? result.text,
      usageInfo: result.usageInfo,
      guardOutcome: result.guardOutcome || null,
    }
  }

  function resolveChatMode(modeOrUseRag: ChatMode | boolean): ChatMode {
    if (modeOrUseRag === 'agentic' || modeOrUseRag === 'forced-rag' || modeOrUseRag === 'no-rag') {
      return modeOrUseRag
    }
    if (modeOrUseRag === true) return 'forced-rag'
    return 'no-rag'
  }

  function shouldUseGroundedV2(): boolean {
    if (!window.electronAPI?.knowledgeRetrieval?.grounded) return false
    // A local emergency rollback is intentionally available before a settings
    // UI is added: localStorage.aidoc.groundedRagPath = 'legacy'.
    try {
      return window.localStorage?.getItem('aidoc.groundedRagPath') !== 'legacy'
    } catch {
      return true
    }
  }

  function buildKnowledgeCatalogSnapshot(): Array<{
    id: string
    title: string
    parentId: string | null
    updatedAt: string | null
    sourceRevision: string
    indexRevision: string | null
    freshnessStatus: 'fresh' | 'stale' | 'syncing' | 'unknown'
    syncStatus: string
  }> {
    return Object.values(noteStore.noteTreeMap || {})
      .filter((note) => !note?.is_trash && note?.is_in_knowledge_base)
      .map((note) => {
        const freshness = noteStore.getKnowledgeIndexFreshness(note.id)
        return {
          id: String(note.id),
          title: String(note.title || note.id),
          parentId: note.parent_id == null ? null : String(note.parent_id),
          updatedAt: note.updated_at || null,
          sourceRevision: String(note.knowledge_revision || 1),
          indexRevision: freshness.indexRevision,
          freshnessStatus: freshness.status,
          syncStatus: freshness.syncPhase,
        }
      })
  }

  const sendMessage = async (
    content: string,
    modeOrUseRag: ChatMode | boolean = false,
    isEdit = false,
    noteId: NoteId | null = null,
  ): Promise<DocChatMessage | null | undefined> => {
    if (!currentDocChat.value) return

    const mode = resolveChatMode(modeOrUseRag)
    const useRag = mode === 'forced-rag'
    const useAgentic = mode === 'agentic'
    const isRagMessage = useRag || useAgentic

    console.log(`Starting to send message (mode=${mode}):`, content)

    // 只有在非编辑模式下才添加用户消息
    if (!isEdit) {
      const userMessage: DocChatMessage = { role: 'user', content, isRag: isRagMessage, chatMode: mode }
      await addMessageToCurrentDocChat(userMessage)
    }

    try {
      isGenerating.value = true
      isInterrupted.value = false
      abortController.value = new AbortController()

      // 创建新的 assistant 消息
      const assistantMessage: DocChatMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        role: 'assistant',
        content: '',
        isRag: isRagMessage,
        chatMode: mode,
        streaming: true, // 添加streaming标记
      }

      // 准备RAG上下文
      let ragInfo: Citation[] | null = null
      let citations: Citation[] = []
      if (useRag) {
        if (shouldUseGroundedV2()) {
          const retrieval = await runGroundedRetrieval({
            profile: currentChatProfile.value,
            question: content,
            history: toRaw(currentDocChat.value.messages).slice(0, -1),
            scope: noteId ? { noteId } : null,
            limits: { k: 5 },
            signal: abortController.value.signal,
          })
          const groundedRetrieval = retrieval as GroundedRetrievalPayload
          citations = Array.isArray(groundedRetrieval.evidence) ? groundedRetrieval.evidence : []
          assistantMessage.standaloneQuery = { rewritten: groundedRetrieval.rewrittenQuery }
          assistantMessage.queryExpansion = { queries: groundedRetrieval.expandedQueries || [] }
          assistantMessage.evidenceState = groundedRetrieval.evidenceState || null
          assistantMessage.retrievalAttempts = groundedRetrieval.attempts || []
          assistantMessage.retrievalTrace = groundedRetrieval.retrievalTrace || null
        } else {
          const standalone = await standaloneQuery({
            question: content,
            history: toRaw(currentDocChat.value.messages).slice(0, -1),
            generate: async ({ messages }: { messages: ChatMessage[] }) => {
              const result = await generateChatCompletion({
                profile: currentChatProfile.value,
                messages,
              })
              return { text: result.fullContent ?? result.text ?? '' }
            },
          })
          assistantMessage.standaloneQuery = standalone

          const expansion = await expandQuery({
            question: standalone.rewritten,
            generate: async ({ messages }: { messages: ChatMessage[] }) => {
              const result = await generateChatCompletion({
                profile: currentChatProfile.value,
                messages,
              })
              return { text: result.fullContent ?? result.text ?? '' }
            },
          })
          assistantMessage.queryExpansion = expansion

          const queriesForRetrieval = expansion.queries
          const results = await ragStore.performRAG(queriesForRetrieval, 5, noteId)
          citations = toEvidenceListWithTitles(results, {
            getNoteTitle: (retrievedNoteId) => noteStore.noteTreeMap[retrievedNoteId]?.title || '',
          })
        }
        ragInfo = citations.map((item) => ({
          ...item,
          score: item.score,
          preview: item.preview,
          content: item.content,
          noteId: item.noteId,
          noteTitle: item.noteTitle,
        }))
        if (ragInfo.length) {
          assistantMessage.ragInfo = ragInfo
          assistantMessage.citations = citations
        }
      }

      // 准备发送给 AI 的消息
      const historyMessages = toRaw(currentDocChat.value.messages).slice(0, -1)
      let messagesForAI: ChatMessage[]
      if (useRag) {
        messagesForAI = buildGroundedChatMessages({
          history: historyMessages,
          question: content,
          evidence: citations,
        })
      } else {
        messagesForAI = [...historyMessages, { role: 'user', content }]
      }

      // agentic 模式下需要把工具调用过程挂到 assistant 消息上
      if (useAgentic) {
        assistantMessage.toolCalls = []
      }

      // 添加初始的空消息
      await addMessageToCurrentDocChat(assistantMessage)

      // 使用更高效的消息更新策略
      let buffer = ''
      let reasoningBuffer = ''
      const flushReasoning = () => {
        if (!reasoningBuffer) return
        assistantMessage.reasoning = (assistantMessage.reasoning || '') + reasoningBuffer
        reasoningBuffer = ''
      }
      const flushBuffer = async () => {
        if (buffer || reasoningBuffer) {
          assistantMessage.content += buffer
          buffer = ''
          flushReasoning()
          await updateLastMessage(assistantMessage)
        }
      }

      // 设置定期刷新计时器
      const flushInterval = setInterval(flushBuffer, 100) // 每100ms刷新一次

      const requestOptions = useAgentic
        ? {
            tools: ['searchKnowledge', 'getContext', 'searchExact', 'listDocuments'],
            noteId,
            knowledgeCatalog: buildKnowledgeCatalogSnapshot(),
          }
        : useRag
          ? {
              finalGuard: {
                enforce: Boolean(
                  assistantMessage.evidenceState?.answerPolicy === 'abstain_no_evidence'
                  || assistantMessage.evidenceState?.completeness?.required,
                ),
                evidenceState: assistantMessage.evidenceState || null,
                citationIds: citations.map((item) => item.citationId),
              },
            }
          : {}

      // 思考内容任何模式都可能有：只要模型是思考型的，它在正文之前就先出这一路。
      // 记的是「第一个思考字到最后一个思考字」的跨度，也就是用户干等的那段。
      let reasoningStartedAt = 0
      const reasoningHook: SendChatHooks = {
        onReasoningToken: (token: string) => {
          if (!reasoningStartedAt) reasoningStartedAt = Date.now()
          assistantMessage.reasoningMs = Date.now() - reasoningStartedAt
          reasoningBuffer += token
        },
      }

      const requestHooks: SendChatHooks = useAgentic
        ? {
            ...reasoningHook,
            onToolCall: async (call: AiToolCallEvent) => {
              const toolCalls = assistantMessage.toolCalls || (assistantMessage.toolCalls = [])
              toolCalls.push({
                toolCallId: call.toolCallId,
                toolName: call.toolName,
                args: call.args && typeof call.args === 'object'
                  ? call.args as ToolCallArgs
                  : {},
                status: 'running',
                startedAt: Date.now(),
              })
              await updateLastMessage(assistantMessage)
            },
            onToolResult: async (payload: AiToolResultEvent) => {
              const toolCalls = assistantMessage.toolCalls || (assistantMessage.toolCalls = [])
              const slot = toolCalls.find(
                (c) => c.toolCallId === payload.toolCallId,
              )
              const result = (payload.result && typeof payload.result === 'object'
                ? payload.result
                : {}) as ToolResultPayload['result']
              const evidence = evidenceFromToolResult(payload.result)

              if (slot) {
                // 工具自报的 success / partial / error 要如实带到界面上。
                // 以前一律标成完成，检索失败也顶着一个绿对号。
                const reported = result.status === 'partial' || result.status === 'error'
                  ? result.status
                  : 'success'
                slot.resultStatus = reported
                slot.status = reported === 'error' ? 'error' : 'done'
                slot.errorMessage = result.error?.message
                slot.endedAt = Date.now()
                slot.evidenceCount = evidence.length
                slot.evidence = evidence
                slot.noteTitle = evidence[0]?.noteTitle || null
              }

              // 提案式写工具（里程碑 3）：把提案挂到消息上，等用户在 UI 确认
              if (result.status === 'proposed' && result.proposal) {
                if (!Array.isArray(assistantMessage.proposals)) {
                  assistantMessage.proposals = []
                }
                assistantMessage.proposals.push({
                  toolCallId: payload.toolCallId || '',
                  ...result.proposal,
                  proposalStatus: 'pending', // pending | accepted | rejected
                  createdNoteId: null,
                  proposedAt: new Date().toISOString(),
                  source: 'chat',
                  acceptAttempts: 0,
                  lastErrorCode: null,
                })
              }

              if (evidence.length) {
                // 同一段证据会在后续工具调用里带着同一个 citationId 再次返回，
                // 直接拼接会让「回答依据」出现重复卡片。
                citations = mergeEvidenceByCitationId(citations, evidence)
                assistantMessage.citations = citations
                assistantMessage.ragInfo = citations.map((item) => ({ ...item }))
              }

              await updateLastMessage(assistantMessage)
            },
          }
        : reasoningHook

      const { fullContent, usageInfo, guardOutcome } = await sendChatRequest(
        messagesForAI,
        async (chunk) => {
          const newContent = chunk.choices[0]?.delta?.content || ''
          buffer += newContent
        },
        abortController.value.signal,
        requestOptions,
        requestHooks,
      )

      // 清理并执行最后一次更新
      clearInterval(flushInterval)
      flushReasoning()
      assistantMessage.content = fullContent
      assistantMessage.completedAt = new Date().toISOString()
      assistantMessage.usageInfo = usageInfo || null
      assistantMessage.guardOutcome = guardOutcome || null
      assistantMessage.provider = currentChatProfile.value?.interfaceType
        || currentChatProfile.value?.provider
        || null
      assistantMessage.model = currentChatProfile.value?.openaiCompatible?.model
        || currentChatProfile.value?.openai?.model
        || currentChatProfile.value?.anthropic?.model
        || null
      if (useRag || useAgentic) {
        assistantMessage.citationValidation = validateChatCitations(fullContent, citations)
      }
      assistantMessage.streaming = false // 移除streaming标记
      await updateLastMessage(assistantMessage)

      // 第一轮问答刚结束，这里生成标题；已定型的会话会被直接跳过。
      const chatId = currentDocChat.value?.id
      if (chatId) void maybeGenerateTitle(chatId)

      return assistantMessage
    } catch (error) {
      console.error('Error in sendMessage:', error)
      if (error instanceof Error && error.name === 'AbortError') {
        return null
      }
      throw error
    } finally {
      isGenerating.value = false
      abortController.value = null
    }
  }

  // 优化消息更新逻辑
  const updateLastMessage = async (message: DocChatMessage): Promise<void> => {
    if (!currentDocChat.value) return

    const docChatId = currentDocChat.value.id
    
    // 更新内存中的消息
    const docChat = docChats.value.find(c => c.id === docChatId)
    if (docChat) {
      // 创建消息的深拷贝
      const updatedMessage = JSON.parse(JSON.stringify(message)) as DocChatMessage
      
      // 更新最后一条消息
      docChat.messages = [
        ...docChat.messages.slice(0, -1),
        updatedMessage
      ]
      
      // 更新当前聊天引用
      if (currentDocChat.value?.id === docChatId) {
        currentDocChat.value = { ...docChat }
      }
      
      // 更新docChats数组
      const index = docChats.value.findIndex(c => c.id === docChatId)
      if (index !== -1) {
        docChats.value[index] = { ...docChat }
      }
      
      // 触发防抖保存
      pendingUpdates.value.add(docChatId)
      saveDocChatDebounced(docChatId)
    }
  }

  // 通用：更新某条历史消息（按 id 定位），用于提案接受/放弃后回写状态。
  const updateMessageById = async (
    messageId: string,
    mutate: (message: DocChatMessage) => void,
  ): Promise<void> => {
    if (!currentDocChat.value) return
    const docChatId = currentDocChat.value.id
    const docChat = docChats.value.find((c) => c.id === docChatId)
    if (!docChat) return
    const idx = docChat.messages.findIndex((m) => m.id === messageId)
    if (idx === -1) return

    const updated = JSON.parse(JSON.stringify(docChat.messages[idx])) as DocChatMessage
    mutate(updated)
    docChat.messages = [
      ...docChat.messages.slice(0, idx),
      updated,
      ...docChat.messages.slice(idx + 1),
    ]
    if (currentDocChat.value?.id === docChatId) {
      currentDocChat.value = { ...docChat }
    }
    const dcIndex = docChats.value.findIndex((c) => c.id === docChatId)
    if (dcIndex !== -1) {
      docChats.value[dcIndex] = { ...docChat }
    }
    pendingUpdates.value.add(docChatId)
    saveDocChatDebounced(docChatId)
  }

  // 里程碑 3：agent 写入提案的执行层。提案在主进程只生成、不写入；
  // 写入发生在这里，用户确认后。content 是 markdown，须转成 TipTap JSON 再落库。
  const markdownToTipTapJson: MarkdownToTipTapJson = async (markdown: string): Promise<NoteContent> => {
    const { markdownToHtml, htmlToJson } = await import('@/utils/editor')
    return htmlToJson(markdownToHtml(String(markdown ?? '')))
  }

  const proposalNoteStore: ProposalNoteStore = {
    noteTreeMap: noteStore.noteTreeMap,
    createNote: (parentId, title) => noteStore.createNote(parentId, title),
    getNoteContent: (noteId) => noteStore.getNoteContent(noteId),
    updateNoteInEditor: (noteId, field, content) => noteStore.updateNoteInEditor(noteId, field, content),
  }

  const acceptStoredProposal = async (messageId: string, toolCallId: string): Promise<string | null> => {
    const message = currentDocChat.value?.messages?.find((m) => m.id === messageId)
    const proposal = message?.proposals?.find((p) => p.toolCallId === toolCallId)
    if (!proposal || proposal.proposalStatus !== 'pending') return null

    try {
      await updateMessageById(messageId, (msg: DocChatMessage) => {
        const p = msg.proposals?.find((x) => x.toolCallId === toolCallId)
        if (p?.proposalStatus === 'pending') {
          p.acceptAttempts = Number(p.acceptAttempts || 0) + 1
          p.lastErrorCode = null
        }
      })
      const affectedNoteId = await executeNoteProposal({
        proposal,
        noteStore: proposalNoteStore,
        markdownToTipTapJson,
      })
      await updateMessageById(messageId, (msg: DocChatMessage) => {
        const p = msg.proposals?.find((x) => x.toolCallId === toolCallId)
        if (p) {
          p.proposalStatus = 'accepted'
          p.createdNoteId = affectedNoteId
          p.resolvedAt = new Date().toISOString()
        }
      })
      return affectedNoteId
    } catch (error) {
      const errorMessage = getErrorMessage(error)
      await updateMessageById(messageId, (msg: DocChatMessage) => {
        const p = msg.proposals?.find((x) => x.toolCallId === toolCallId)
        if (p?.proposalStatus === 'pending') {
          if (/不存在/.test(errorMessage)) p.lastErrorCode = 'target_not_found'
          else if (/出现 \d+ 处/.test(errorMessage)) p.lastErrorCode = 'ambiguous_match'
          else if (/定位/.test(errorMessage)) p.lastErrorCode = 'source_not_found'
          else p.lastErrorCode = 'execution_failed'
        }
      })
      console.error('接受笔记提案失败:', error)
      throw error
    }
  }

  const acceptCreateNoteProposal = acceptStoredProposal
  const acceptNoteProposal = acceptStoredProposal

  const rejectCreateNoteProposal = async (messageId: string, toolCallId: string): Promise<void> => {
    await updateMessageById(messageId, (msg: DocChatMessage) => {
      const p = msg.proposals?.find((x) => x.toolCallId === toolCallId)
      if (p && p.proposalStatus === 'pending') {
        p.proposalStatus = 'rejected'
        p.resolvedAt = new Date().toISOString()
      }
    })
  }

  /*
   * 标题只在第一轮问答结束后生成一次，输入就是那一轮问答本身。
   *
   * 原来的做法是「切走会话时把整段对话先总结、再从总结生成标题」：三个毛病 ——
   * 你正在用的会话永远顶着「新建聊天 时间戳」；只有一个会话时永远不更新；
   * 每次切走都重算，名字反复变，还会盖掉用户手动改的名字。
   */
  async function maybeGenerateTitle(docChatId: DocChatId): Promise<void> {
    const docChat = docChats.value.find(c => c.id === docChatId)
    if (!docChat || docChat.titleLocked) return

    const question = docChat.messages.find(message => message.role === 'user')
    const answer = docChat.messages.find(message => message.role === 'assistant')
    if (!question?.content?.trim() || !answer?.content?.trim()) return

    const titlePrompt: ChatMessage[] = [
      {
        role: 'system',
        content: [
          '为下面这轮对话起一个标题。',
          `只输出标题本身，不超过 ${TITLE_MAX_CHARS} 个字。`,
          '用名词短语概括用户想解决的问题，不要引号、不要标点结尾。',
          '不要出现「关于」「讨论」「问题」这类没有信息量的词。',
        ].join('\n'),
      },
      {
        role: 'user',
        content: `提问：${truncateForTitle(question.content)}\n回答：${truncateForTitle(answer.content)}`,
      },
    ]

    try {
      const { fullContent } = await sendChatRequest(
        titlePrompt,
        () => {},
        new AbortController().signal,
      )
      const title = normalizeTitle(fullContent)
      if (!title) return

      const target = docChats.value.find(c => c.id === docChatId)
      // 生成期间用户可能已经手动改名，那就以用户的为准。
      if (!target || target.titleLocked) return
      target.title = title
      target.titleLocked = true
      if (currentDocChat.value?.id === docChatId) currentDocChat.value = target
      await saveDocChat(target)
    } catch (error) {
      console.error('生成会话标题失败:', error)
    }
  }

  const stopGeneration = async (): Promise<void> => {
    if (abortController.value) {
      console.log('Triggering generation interruption')
      abortController.value.abort()
      isGenerating.value = false
      isInterrupted.value = true
      
      // 删除最后一条未完成的消息
      if (currentDocChat.value && currentDocChat.value.messages.length > 0) {
        const updatedDocChat = JSON.parse(JSON.stringify(currentDocChat.value)) as DocChatRecord
        updatedDocChat.messages.pop() // 移除最后一条消息
        await saveDocChat(updatedDocChat)
        currentDocChat.value = updatedDocChat
        
        // 更新 docChats 数组中的对应聊天
        const index = docChats.value.findIndex(c => c.id === updatedDocChat.id)
        if (index !== -1) {
          docChats.value[index] = updatedDocChat
        }
      }
      
      console.log('Generation state reset and incomplete message removed')
    } else {
      console.log('No ongoing generation to interrupt')
    }
  }

  function toggleSelectionMode() {
    isSelectionMode.value = !isSelectionMode.value
    if (!isSelectionMode.value) {
      selectedDocChats.value = []
    }
  }

  function setSelectedDocChats(chatIds: DocChatId[]): void {
    selectedDocChats.value = chatIds
  }

  async function batchDeleteDocChats(chatIds: DocChatId[]): Promise<void> {
    try {
      for (const chatId of chatIds) {
        await deleteDocChat(chatId)
      }
      selectedDocChats.value = []
    } catch (error) {
      console.error('Failed to batch delete chats:', error)
      toast.error('部分会话删除失败')
      throw error
    }
  }

  // 新增 RAG 聊天相关的方法
  //const initializeRagChat = async () => {
  //  if (!isRagChatInitialized.value) {
  //    await ragStore.initializeVectorStore()
  //    isRagChatInitialized.value = true
  //  }
  //}

  const sendRagChatMessage = async (message: string): Promise<DocChatMessage> => {
    // 使用 globalStore 检查向量存储是否已初始化
    if (!globalStore.isVectorStoreInitialized) {
      await globalStore.initializeVectorStores()
    }

    const userMessage: DocChatMessage = { role: 'user', content: message }
    ragChatMessages.value.push(userMessage)

    try {
      const currentChatProfile = settingsStore.currentChatProfile
      console.log("当前的模型是：", currentChatProfile)
      const contextResults = await ragStore.performRAG(message)
      const context = Array.isArray(contextResults)
        ? contextResults
          .map((result) => {
            const doc = Array.isArray(result) ? result[0] : null
            if (!doc || typeof doc !== 'object') return ''
            const pageContent = (doc as { pageContent?: unknown }).pageContent
            return typeof pageContent === 'string' ? pageContent : ''
          })
          .filter(Boolean)
          .join('\n\n')
        : String(contextResults || '')

      const result = await generateChatCompletion({
        profile: currentChatProfile,
        messages: [
          {
            role: 'system',
            content: '你是一个RAG输出专用的助手，你的目标是融合问题和检索到内容。请根据检索到的上下文回答问题。如果你不知道答案，直接说你不知道。'
          },
          {
            role: 'user',
            content: `Question: ${message}\n\nContext:\n${context}`
          }
        ],
      })
      const response = result.fullContent ?? result.text

      const assistantMessage: DocChatMessage = { role: 'assistant', content: response }
      ragChatMessages.value.push(assistantMessage)

      return assistantMessage
    } catch (error) {
      console.error('Error in RAG chat:', error)
      throw error
    }
  }

  // 添加更新聊天消息的方法
  async function updateChatMessages(chatId: DocChatId, messages: DocChatMessage[]): Promise<DocChatRecord> {
    try {
      const docChat = docChats.value.find(chat => chat.id === chatId)
      if (!docChat) {
        throw new Error('Chat not found')
      }

      // 更新消息数组
      docChat.messages = messages
      docChat.updated_at = new Date().toISOString()

      // 更新当前聊���
      if (currentDocChat.value && currentDocChat.value.id === chatId) {
        currentDocChat.value = docChat
      }

      // 保存到数据库
      await saveDocChat(docChat)

      return docChat
    } catch (error) {
      console.error('Failed to update chat messages:', error)
      throw error
    }
  }

  async function generateFollowUpQuestions(): Promise<FollowUpQuestion[]> {
    if (!currentDocChat.value || currentDocChat.value.messages.length === 0) {
      return []
    }

    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: '基于之前的对话内容生成3个可以继续深入讨论的问题。以JSON数组格式返回，每个问题对象包含question字段。格式示例：[{"question":"问题1"},{"question":"问题2"},{"question":"问题3"}]'
      },
      ...currentDocChat.value.messages,
    ]

    try {
      const tempController = new AbortController()
      const { fullContent } = await sendChatRequest(
        messages,
        () => {}, // 不需要处理中间结果
        tempController.signal
      )

      // 解析返回的JSON字符串
      try {
        const questions = JSON.parse(fullContent.trim()) as unknown
        return Array.isArray(questions)
          ? questions.flatMap((item): FollowUpQuestion[] => {
              if (!item || typeof item !== 'object') return []
              const question = (item as { question?: unknown }).question
              return typeof question === 'string' && question.trim()
                ? [{ question: question.trim() }]
                : []
            })
          : []
      } catch (error) {
        console.error('Failed to parse follow-up questions:', error)
        return []
      }
    } catch (error) {
      console.error('Error generating follow-up questions:', error)
      return []
    }
  }

  // 添加防抖相关状态
  const pendingUpdates = ref(new Set<DocChatId>())
  const saveTimeouts = ref<Record<DocChatId, TimerHandle | undefined>>({})

  // 创防抖的保存函数
  const saveDocChatDebounced = (docChatId: DocChatId): void => {
    // 清除之前的超时
    if (saveTimeouts.value[docChatId]) {
      clearTimeout(saveTimeouts.value[docChatId])
    }

    // 设置新的超时
    saveTimeouts.value[docChatId] = setTimeout(async () => {
      try {
        const docChat = docChats.value.find(c => c.id === docChatId)
        if (docChat) {
          const clonedDocChat = JSON.parse(JSON.stringify(docChat)) as DocChatRecord
          await db.docChats.put(clonedDocChat)
          pendingUpdates.value.delete(docChatId)
        }
        delete saveTimeouts.value[docChatId]
      } catch (error) {
        console.error('Failed to save doc chat:', error)
        toast.error('保存会话变更失败')
      }
    }, 1000) // 1秒的防抖时间
  }

  // 确保退出前保存所有更改
  const saveAllPendingUpdates = async (): Promise<void> => {
    // 清除所有待处理的超时
    Object.values(saveTimeouts.value).forEach((timeoutId) => {
      if (timeoutId) clearTimeout(timeoutId)
    })
    saveTimeouts.value = {}

    // 保存所有待更新的聊天
    const promises = Array.from(pendingUpdates.value).map(async (docChatId) => {
      const docChat = docChats.value.find(c => c.id === docChatId)
      if (docChat) {
        const clonedDocChat = JSON.parse(JSON.stringify(docChat)) as DocChatRecord
        await db.docChats.put(clonedDocChat)
      }
    })
    await Promise.all(promises)
    pendingUpdates.value.clear()
  }

  // 在组件卸载或窗口关闭前保存
  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', (event) => {
      if (pendingUpdates.value.size > 0) {
        event.preventDefault()
        void saveAllPendingUpdates()
      }
    })
  }

  // 清空所有数据的方法
  async function clearAllDocChatsStore() {
    try {
      await db.docChats.clear()

      docChats.value = []
      currentDocChat.value = null
      currentDocChatId.value = null
      selectedDocChats.value = []
      ragChatMessages.value = []
      pendingUpdates.value.clear()
      
      // 4. 清除所有待处理的保存操作
      Object.values(saveTimeouts.value).forEach((timeoutId) => {
        if (timeoutId) clearTimeout(timeoutId)
      })
      saveTimeouts.value = {}

      // 5. 重置其他状态
      isInitialized.value = false
      isGenerating.value = false
      isInterrupted.value = false
      isSelectionMode.value = false

      console.log('All doc chat data cleared successfully')
      toast.success('所有聊天数据已清空')
    } catch (error) {
      console.error('Failed to clear doc chat data:', error)
      toast.error('清空数据失败')
      throw error
    }
  }

  // 清空指定时间范围内的数据
  async function clearDataInRange(startDate: Date, endDate: Date): Promise<void> {
    try {
      const chatsToDelete = docChats.value.filter(chat => {
        const chatDate = new Date(chat.created_at)
        return chatDate >= startDate && chatDate <= endDate
      })

      for (const chat of chatsToDelete) {
        await db.docChats.delete(chat.id)
      }

      // 更新内存中的聊天列表
      docChats.value = docChats.value.filter(chat => !chatsToDelete.includes(chat))

      // 如果当前聊天在删除范围内，重置当前聊天
      const activeChatId = currentDocChat.value?.id
      if (activeChatId && chatsToDelete.some(chat => chat.id === activeChatId)) {
        currentDocChat.value = null
        currentDocChatId.value = null
      }

      console.log(`Cleared ${chatsToDelete.length} chats in date range`)
      toast.success(`已清空 ${chatsToDelete.length} 条聊天记录`)
    } catch (error) {
      console.error('Failed to clear data in range:', error)
      toast.error('清空指定范围的数据失败')
      throw error
    }
  }

  return {
    docChats,
    currentDocChatId,
    currentDocChat,
    isInitialized,
    initializeDocChats,
    createNewDocChat,
    setCurrentDocChat,
    addMessageToCurrentDocChat,
    updateDocChatTitle,
    deleteDocChat,
    sendChatRequest,
    sendMessage,
    updateLastMessage,
    acceptNoteProposal,
    acceptCreateNoteProposal,
    rejectCreateNoteProposal,
    isGenerating,
    isInterrupted,
    stopGeneration,
    selectedDocChats,
    isSelectionMode,
    toggleSelectionMode,
    setSelectedDocChats,
    batchDeleteDocChats,
    //updateRagForNote,
    // isRagChatInitialized,
    ragChatMessages,
    //initializeRagChat,
    sendRagChatMessage,
    updateChatMessages,
    generateFollowUpQuestions,
    saveAllPendingUpdates,
    clearAllDocChatsStore,
    clearDataInRange,
  }
})
