import { defineStore } from 'pinia'
import { ref, computed,toRaw, nextTick } from 'vue'
import Dexie, { type Table } from 'dexie'
import { ElMessage } from 'element-plus'

import type { AiToolCallEvent, AiToolResultEvent, ChatMessage } from '@/types/ipc'
import { useSettingsStore } from './settingsStore'
import { useNoteStore, type NoteTreeItem } from './noteStore'
import { useRagStore } from './ragStore'
import { useGlobalStore } from './globalStore'  // 新增这行
import { generateChatCompletion, streamChatCompletion } from '../services/aiGeneration/ipcClient'
import { runGroundedRetrieval } from '../services/knowledgeRetrieval/ipcClient'
import type { UsageInfo } from '../services/aiGeneration/ipcClient'
import { buildGroundedMessages, toEvidenceList, validateCitations } from '@/rag/citation/grounding'
import { standaloneQuery } from '@/rag/query/standalone'
import { expandQuery } from '@/rag/query/expand'
import { executeNoteProposal } from '@/services/noteProposals/executeNoteProposal'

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

export interface Citation {
  citationId: string | number
  score?: number
  preview?: string
  content?: string
  noteId?: string
  noteTitle?: string
  chunkId?: string
  chunkIndex?: number
  headingLabel?: string
  headingPath?: string[]
  [field: string]: unknown
}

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
  status: 'running' | 'done'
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
  standaloneQuery?: { rewritten?: string; [field: string]: unknown }
  queryExpansion?: { queries: string[]; [field: string]: unknown }
  evidenceState?: EvidenceState | null
  retrievalAttempts?: unknown[]
  retrievalTrace?: unknown
  ragInfo?: Citation[]
  citations?: Citation[]
  toolCalls?: ToolCallTrace[]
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
  isInVectorStore?: boolean
}

interface ChatNoteAssociation {
  id?: number
  chatId: DocChatId
  noteId: NoteId
}

interface DocChatDatabase extends Dexie {
  docChats: Table<DocChatRecord, DocChatId>
  chatNoteAssociations: Table<ChatNoteAssociation, number>
}

interface StreamChunk {
  choices: Array<{ delta: { content?: string } }>
}

interface ToolResultPayload {
  toolCallId: string | null
  result: {
    evidence?: Citation[]
    noteTitle?: string
    rewrittenQuery?: string
    expandedQueries?: string[]
    trace?: unknown
    evidenceState?: EvidenceState | null
    status?: string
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
  onToolCall?: (call: AiToolCallEvent) => Promise<void> | void
  onToolResult?: (payload: AiToolResultEvent) => Promise<void> | void
}

interface SendChatResult {
  fullContent: string
  usageInfo: UsageInfo | null
  guardOutcome: unknown
}

interface ProposalNoteStore {
  noteTreeMap: Record<string, unknown>
  createNote(parentId?: string | null, title?: string): Promise<string>
  getNoteContent(noteId: string): Promise<Record<string, unknown>>
  updateNoteInEditor(noteId: string, field: 'content', content: Record<string, unknown>): Promise<void>
}

interface SimilarNoteMatch {
  pageContent?: unknown
  metadata?: { noteId?: unknown }
}

export interface SimilarNoteResult {
  id: string
  score: number
  title: string
  content: string
}

export interface FollowUpQuestion {
  question: string
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const toEvidenceListWithTitles = toEvidenceList as unknown as (
  results: unknown,
  options: { getNoteTitle: (noteId: string) => string },
) => Citation[]
const buildGroundedChatMessages = buildGroundedMessages as (options: {
  history: ChatMessage[]
  question: string
  evidence: Citation[]
}) => ChatMessage[]
const validateChatCitations = validateCitations as (
  answer: string,
  evidence: Citation[],
) => CitationValidation
const executeStoredNoteProposal = executeNoteProposal as unknown as (options: {
  proposal: Proposal
  noteStore: ProposalNoteStore
  markdownToTipTapJson: (markdown: string) => Promise<Record<string, unknown>>
}) => Promise<string>

const db = new Dexie('DocChatDB') as DocChatDatabase
db.version(3).stores({
  docChats: '++id, title, messages, timestamp, lastSummarizedMessageCount, summary, isInVectorStore',
  chatNoteAssociations: '++id, chatId, noteId'
})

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

  // 在 store 中添加暂停状态
  const isPaused = ref(false)

  // 添加向量库状态的响应式引用
  const vectorStoreStatus = ref(new Set<DocChatId>())

  // 检查聊天是否在向量库中的计算属性
  const isInVectorStore = computed(() => (chatId: DocChatId): boolean => {
    return vectorStoreStatus.value.has(chatId)
  })

  // 更新向量库状态的方法
  //1. 更新内存中的状态
  //1.1 更新Set 
  //1.2 更新docChats数组
  //2. 保存到数据库
  async function updateVectorStoreStatus(chatId: DocChatId, status: boolean): Promise<void> {
    try {
      const newSet = new Set(vectorStoreStatus.value)
      if (status) {
        newSet.add(chatId)
      } else {
        newSet.delete(chatId)
      }
      vectorStoreStatus.value = newSet

      const docChat = docChats.value.find(chat => chat.id === chatId)
      if (docChat) {
        docChat.isInVectorStore = status
        await saveDocChat(docChat)
        
        const index = docChats.value.findIndex(c => c.id === chatId)
        if (index !== -1) {
          docChats.value[index] = docChat
        }
        
        //console.log(`Vector store status updated for chat ${chatId}: ${status}`)
      }
    } catch (error) {
      console.error('Failed to update vector store status:', error)
      throw error
    }
  }

  // 初始化时加载向量库状态
  // 1. 从数据库中获取所有聊天记录
  // 2. 检查每个聊天记录是否在向量库中
  // 3. 使用updateVectorStoreStatus将向量库状态更新到内存和数据库
  async function initializeVectorStoreStatus(): Promise<void> {
    try {
      const chats = await db.docChats.toArray()
      for (const chat of chats) {
        const isInVector = await window.electronAPI.hasChatInVectorStore(chat.id)
        await updateVectorStoreStatus(chat.id, Boolean(isInVector))
      }
    } catch (error) {
      console.error('Failed to initialize vector store status:', error)
    }
  }
  // 初始化聊天记录
  // 1. 从数据库中获取所有聊天记录
  // 2. 使用initializeVectorStoreStatus初始化向量库状态
  async function initializeDocChats(): Promise<void> {
    if (!isInitialized.value) {
      try {
        const storedDocChats = await db.docChats.toArray()
        docChats.value = storedDocChats
        await initializeVectorStoreStatus()  // 添加这行
        isInitialized.value = true
        currentDocChat.value = null
        currentDocChatId.value = null

      } catch (error) {
        console.error('Failed to initialize doc chats:', error)
        ElMessage.error('Failed to load doc chat history')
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
    if (currentDocChatId.value && currentDocChatId.value !== docChatId) {
      summarizeAndUpdateDocChat(currentDocChatId.value)
    }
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
      ElMessage.error('Failed to save doc chat')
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
      await saveDocChat(docChat)
    }
  }

  async function deleteDocChat(docChatId: DocChatId): Promise<void> {
    try {
      await window.electronAPI.removeChatFromVectorStore(docChatId)
      await updateVectorStoreStatus(docChatId, false)
      // 从本地数组和数据库中删除聊记录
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
      onToken: async (content) => {
        while (isPaused.value && !signal.aborted) {
          await new Promise(resolve => setTimeout(resolve, 100))
        }
        onChunk?.({ choices: [{ delta: { content } }] })
      },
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
  }> {
    return Object.values(noteStore.noteTreeMap || {})
      .filter((note) => !note?.is_trash && note?.is_in_knowledge_base)
      .map((note) => ({
        id: String(note.id),
        title: String(note.title || note.id),
        parentId: note.parent_id == null ? null : String(note.parent_id),
        updatedAt: note.updated_at || null,
      }))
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
            getNoteTitle: (retrievedNoteId) => noteStore.noteTreeMap[retrievedNoteId]?.title || 'Unknown Note',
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
      const flushBuffer = async () => {
        if (buffer) {
          assistantMessage.content += buffer
          await updateLastMessage(assistantMessage)
          buffer = ''
        }
      }

      // 设置定期刷新计时器
      const flushInterval = setInterval(flushBuffer, 100) // 每100ms刷新一次

      const requestOptions = useAgentic
        ? {
            tools: ['searchKnowledge', 'readNote'],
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

      const requestHooks: SendChatHooks = useAgentic
        ? {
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
              const evidence = Array.isArray(result.evidence) ? result.evidence : []

              if (slot) {
                slot.status = 'done'
                slot.endedAt = Date.now()
                slot.evidenceCount = evidence.length
                slot.evidence = evidence
                slot.noteTitle = result.noteTitle || evidence[0]?.noteTitle || null
                slot.rewrittenQuery = result.rewrittenQuery
                slot.expandedQueries = result.expandedQueries
                slot.trace = result.trace && typeof result.trace === 'object'
                  ? result.trace as RetrievalTrace
                  : null
                slot.evidenceState = result.evidenceState || null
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
                citations = [...citations, ...evidence]
                assistantMessage.citations = citations
                assistantMessage.ragInfo = citations.map((item) => ({
                  ...item,
                  score: item.score,
                  preview: item.preview,
                  content: item.content,
                  noteId: item.noteId,
                  noteTitle: item.noteTitle,
                }))
              }

              await updateLastMessage(assistantMessage)
            },
          }
        : {}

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
  const markdownToTipTapJson = async (markdown: string): Promise<Record<string, unknown>> => {
    const { markdownToHtml, htmlToJson } = await import('@/utils/editor')
    return htmlToJson(markdownToHtml(String(markdown ?? ''))) as Record<string, unknown>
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
      const affectedNoteId = await executeStoredNoteProposal({
        proposal,
        noteStore: noteStore as unknown as ProposalNoteStore,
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

  async function generateTitleFromSummary(summary: string): Promise<string> {
    const titlePrompt: ChatMessage[] = [
      {
        role: 'system',
        content: '你是一个标题生成专家。请为给定的聊天内容总结生成一个简短、具体且有信息量的标题。标题应该：\n1. 不超过20个字\n2. 突出对话的核心主题\n3. 避免使用"关于"、"讨论"等无意义的词'
      },
      {
        role: 'user',
        content: `请为以下聊天总结生成标题：\n${summary}`
      }
    ]

    try {
      const tempController = new AbortController()
      const { fullContent } = await sendChatRequest(
        titlePrompt,
        () => {}, // 不需要处理中间结果
        tempController.signal
      )
      return fullContent.trim()
    } catch (error) {
      console.error('Error generating title:', error)
      // 如果生成失败，返回截断的摘要作为后备方案
      return summary.slice(0, 20) + (summary.length > 20 ? '...' : '')
    }
  }


  // 总结并更新文档聊天
  // 1. 从内存中获取docChat
  // 2. 检查当前docChat是否需要总结，如果入参force为true，则强制总结，如果当前聊天消息总数大于lastSummarizedMessageCount，则需要总结
  // 3. 生成摘要
  // 4. 更新docChat的title和summary
  // 5. 更新docChat的lastSummarizedMessageCount
  // 6. 保存docChat到数据库
  // 7. 使用updateVectorStoreStatus更新向量库状态
  async function summarizeAndUpdateDocChat(docChatId: DocChatId, force = false): Promise<void> {
    const docChat = docChats.value.find(c => c.id === docChatId)
    if (!docChat || docChat.messages.length === 0) return

    // 检查是否有新消息需要总结，除非force为true
    if (!force && docChat.messages.length <= (docChat.lastSummarizedMessageCount ?? 0)) {
        console.log('No new messages to summarize')
        return
    }

    try {
        console.log('开始总结文档聊天')
        const summary = await generateDocChatSummary(docChat.messages)
        
        if (!summary || summary.trim() === '') {
            console.log('Generated summary is empty, skipping update')
            return
        }

        const newTitle = await generateTitleFromSummary(summary)

        // 创建更新后的聊天对象
        const updatedDocChat = {
            ...docChat,
            title: newTitle,
            summary: summary,
            lastSummarizedMessageCount: docChat.messages.length
        }

        // 更新内存中的状态
        const index = docChats.value.findIndex(c => c.id === docChatId)
        if (index !== -1) {
            docChats.value[index] = updatedDocChat
        }

        // 如果是当前聊天，更新currentDocChat
        if (currentDocChat.value?.id === docChatId) {
            currentDocChat.value = updatedDocChat
        }

        // 保存到数据库
        await saveDocChat(updatedDocChat)

        // 处理向量库更新
        const isInVector = Boolean(await window.electronAPI.hasChatInVectorStore(docChatId))
        try {
            if (isInVector) {
                await window.electronAPI.updateChatToVectorStore(docChatId, summary)
            } else {
                await window.electronAPI.addChatToVectorStore(docChatId, summary)
            }
            await updateVectorStoreStatus(docChatId, true)
        } catch (error) {
            await updateVectorStoreStatus(docChatId, false)
            console.error('Failed to sync with vector store:', error)
            ElMessage.error('同步向量库失败')
        }

        console.log('Doc chat summary and title generated and updated')
    } catch (error) {
        console.error('Failed to summarize doc chat:', error)
        throw error
    }
  }

  async function generateDocChatSummary(messages: DocChatMessage[]): Promise<string> {
    // 预处理消息
    const processedContent = preprocessMessagesForSummary(messages)
    console.log('预处理后的消息:', processedContent);

    // 设置最大输出字符数（约等于tokens的1/4）
    const MAX_SUMMARY_LENGTH = 50;

    const summaryMessages: ChatMessage[] = [
      {
        role: 'system',
        content: `你需要高度概括总结以下对话内容，你不需要回答具体的对话细节。你的回答必须控在${MAX_SUMMARY_LENGTH}个字符以内，如果超过会被截断。`
      },
      {
        role: 'user',
        content: processedContent
      }
    ];

    try {
      console.log('开始生成文档聊天摘要');
      const tempController = new AbortController();

      const { fullContent } = await sendChatRequest(
        summaryMessages,
        () => {}, // 我们不需要处理每个 chunk
        tempController.signal
      );
      console.log('生成的摘要:', fullContent);
      // 如果超过最大长度，进行截断
      const trimmedContent = fullContent.length > MAX_SUMMARY_LENGTH * 4
        ? fullContent.substring(0, MAX_SUMMARY_LENGTH * 4) + '...'
        : fullContent;

      console.log('文档聊天摘要生成完成:', trimmedContent);
      return trimmedContent.trim();
    } catch (error) {
      console.error('Error generating doc chat summary:', error);
      throw error;
    }
  }

  function preprocessMessagesForSummary(messages: DocChatMessage[]): string {
    let result = ''
    
    // 遍历消息，每次处理两条消息（一问一答）
    for (let i = 0; i < messages.length; i += 2) {
      const userMessage = messages[i]
      const assistantMessage = messages[i + 1]
      
      if (userMessage?.role === 'user') {
        result += `问：${userMessage.content}\n`
        
        if (assistantMessage?.role === 'assistant') {
          result += `答：${assistantMessage.content}\n\n`
        }
      }
    }
    
    return result.trim()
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
        // 从向量库中删除聊天记录
        await window.electronAPI.removeChatFromVectorStore(chatId)
        // 从本地数组和数据库中删除聊天记录
        await deleteDocChat(chatId)
      }
      selectedDocChats.value = []
    } catch (error) {
      console.error('Failed to batch delete chats:', error)
      ElMessage.error('Failed to delete some chats')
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

  // 增：获取与聊天关笔记
  async function getAssociatedNotes(chatId: DocChatId): Promise<NoteTreeItem[]> {
    const associations = await db.chatNoteAssociations.where('chatId').equals(chatId).toArray()
    return associations
      .map(assoc => noteStore.noteTreeMap[assoc.noteId])
      .filter((note): note is NoteTreeItem => Boolean(note))
  }

  // 新增：获取与笔记关联的聊天
  async function getAssociatedChats(noteId: NoteId): Promise<DocChatRecord[]> {
    const associations = await db.chatNoteAssociations.where('noteId').equals(noteId).toArray()
    return associations
      .map(assoc => docChats.value.find(chat => chat.id === assoc.chatId))
      .filter((chat): chat is DocChatRecord => Boolean(chat))
  }

  // 新增：关联聊天和笔记
  async function associateChatWithNote(chatId: DocChatId, noteId: NoteId): Promise<void> {
    const existing = await isChatLinkedToNote(chatId, noteId)
    if (!existing) {
      await db.chatNoteAssociations.add({ chatId, noteId })
      console.log(`Associated chat ${chatId} with note ${noteId}`)
    } else {
      console.log(`Chat ${chatId} is already associated with note ${noteId}`)
    }
  }

  // 新增：解除聊天和笔记的关联
  async function disassociateChatFromNote(chatId: DocChatId, noteId: NoteId): Promise<void> {
    try {
      // 从数据库中删除关联
      await db.chatNoteAssociations.where({ chatId, noteId }).delete()

      // 不需要更新本地 docChats 状态，因为关联信息不存储在 docChats 中
      // 相反，我们可以触发一个事件或者更新一个计算属性来反映这个变化

      console.log(`Disassociated chat ${chatId} from note ${noteId}`)
    } catch (error) {
      console.error('Error disassociating chat from note:', error)
      throw error
    }
  }

  // 新增方法：搜索相似笔记
  async function searchSimilarNotes(chatId: DocChatId): Promise<SimilarNoteResult[]> {
    const docChat = docChats.value.find(c => c.id === chatId)
    if (!docChat || !docChat.summary) {
      console.log('No summary available for this chat')
      return []
    }

    try {
      const result = await window.electronAPI.searchSimilarNotes(docChat.summary, 5)
      const similarNotes = Array.isArray(result) ? result as Array<[SimilarNoteMatch, number]> : []
      return similarNotes.flatMap(([note, score]) => {
        const noteId = typeof note.metadata?.noteId === 'string' ? note.metadata.noteId : null
        const content = typeof note.pageContent === 'string' ? note.pageContent : ''
        if (!noteId) return []
        return [{
          id: noteId,
          score: 1 - score, // 将距离转换为相似度分数
          title: noteStore.noteTreeMap[noteId]?.title || 'Unknown Note',
          content,
        }]
      })
    } catch (error) {
      console.error('Error searching similar notes:', error)
      return []
    }
  }

  async function isChatLinkedToNote(chatId: DocChatId, noteId: NoteId): Promise<boolean> {
    const association = await db.chatNoteAssociations.where({ chatId, noteId }).first()
    return !!association
  }

  // 获取与特定聊天关联的所有笔记ID
  async function getAssociatedNoteIds(chatId: DocChatId): Promise<NoteId[]> {
    const associations = await db.chatNoteAssociations.where('chatId').equals(chatId).toArray()
    return associations.map(assoc => assoc.noteId)
  }

  async function deleteAssociationsForNote(noteId: NoteId): Promise<void> {
    try {
      await db.chatNoteAssociations.where('noteId').equals(noteId).delete()
      console.log(`Deleted all chat associations for note ${noteId}`)
    } catch (error) {
      console.error('Error deleting chat associations for note:', error)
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

  // 添加暂停和继续方法
  const pauseGeneration = (): void => {
    isPaused.value = true
  }

  const resumeGeneration = (): void => {
    isPaused.value = false
  }

  async function toggleVectorStore(chatId: DocChatId): Promise<void> {
    let isInVector = false
    try {
      const chat = docChats.value.find(c => c.id === chatId)
      if (!chat) {
        throw new Error('Chat not found')
      }

      isInVector = vectorStoreStatus.value.has(chatId)
      
      if (!isInVector) {
        await summarizeAndUpdateDocChat(chatId, true)

      } else {
        // 从向量库移除
        await window.electronAPI.removeChatFromVectorStore(chatId)
        await updateVectorStoreStatus(chatId, false)
        ElMessage.success('聊天已从向量库中移除')
      }
    } catch (error) {
      console.error('Failed to toggle vector store status:', error)
      ElMessage.error(isInVector ? '从向量库移除失败' : '添加到向量库失败')
      throw error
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
        ElMessage.error('Failed to save chat updates')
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
      // 1. 清空向量存储中的聊天数据
      for (const chat of docChats.value) {
        try {
          await window.electronAPI.removeChatFromVectorStore(chat.id)
        } catch (error) {
          console.error(`Failed to remove chat ${chat.id} from vector store:`, error)
        }
      }

      // 2. 清空数据库表
      await db.docChats.clear()
      await db.chatNoteAssociations.clear()

      // 3. 重置内存中的状态
      docChats.value = []
      currentDocChat.value = null
      currentDocChatId.value = null
      selectedDocChats.value = []
      ragChatMessages.value = []
      vectorStoreStatus.value = new Set()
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
      isPaused.value = false
      isSelectionMode.value = false

      console.log('All doc chat data cleared successfully')
      ElMessage.success('所有聊天数据已清空')
    } catch (error) {
      console.error('Failed to clear doc chat data:', error)
      ElMessage.error('清空数据失败')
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
        // 从向量存储中移除
        try {
          await window.electronAPI.removeChatFromVectorStore(chat.id)
        } catch (error) {
          console.error(`Failed to remove chat ${chat.id} from vector store:`, error)
        }

        // 删除关联关系
        await db.chatNoteAssociations.where('chatId').equals(chat.id).delete()

        // 从数据库中删除聊天
        await db.docChats.delete(chat.id)

        // 更新内存中的状态
        vectorStoreStatus.value.delete(chat.id)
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
      ElMessage.success(`已清空 ${chatsToDelete.length} 条聊天记录`)
    } catch (error) {
      console.error('Failed to clear data in range:', error)
      ElMessage.error('清空指定范围的数据失败')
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
    summarizeAndUpdateDocChat,
    isGenerating,
    isInterrupted,
    stopGeneration,
    generateDocChatSummary,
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
    getAssociatedNotes,
    getAssociatedChats,
    associateChatWithNote,
    disassociateChatFromNote,
    searchSimilarNotes, // 添加新方法到返回对象
    isChatLinkedToNote,
    getAssociatedNoteIds,
    deleteAssociationsForNote,
    updateChatMessages,
    generateFollowUpQuestions,
    pauseGeneration,
    resumeGeneration,
    isPaused: computed(() => isPaused.value),
    isInVectorStore,
    updateVectorStoreStatus,
    toggleVectorStore,
    saveAllPendingUpdates,
    clearAllDocChatsStore,
    clearDataInRange,
  }
})
