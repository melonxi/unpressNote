import type { IpcRendererEvent } from 'electron'

/**
 * Renderer、preload 和 Electron main 共用的 IPC 类型边界。
 *
 * 这里刻意只描述已存在的通道和结构，不改变 channel 名、序列化方式或运行时行为。
 * 外部模型、数据库和文件读取结果仍会在各自的运行时 normalizer 中被校验。
 */

export type Unsubscribe = () => void

export type ChatRole = 'system' | 'user' | 'assistant'

export interface ChatMessage {
  role: ChatRole
  content: string
}

export interface TokenUsage {
  promptTokens?: number
  completionTokens?: number
  totalTokens?: number
}

export interface ChatGenerationResult {
  text: string
  usage?: TokenUsage | null
  [field: string]: unknown
}

export interface GenerateRequest {
  profile?: unknown
  messages: ChatMessage[]
  options?: Record<string, unknown>
}

export interface StreamRequest extends GenerateRequest {
  requestId: string
}

export interface StreamStartResponse {
  requestId: string
}

export interface SerializedIpcError {
  message: string
  name?: string
  stack?: string
}

export interface AiChunkEvent {
  requestId: string
  token: string
}

export interface AiReasoningEvent {
  requestId: string
  token: string
}

export interface AiDoneEvent {
  requestId: string
  result: ChatGenerationResult
}

export interface AiErrorEvent {
  requestId: string
  error: SerializedIpcError
}

export interface AiToolCallEvent {
  requestId: string
  toolCallId: string | null
  toolName: string | null
  args: unknown
}

export interface AiToolResultEvent {
  requestId: string
  toolCallId: string | null
  toolName: string | null
  result: unknown
}

export interface KnowledgeScope {
  kind?: 'note' | 'document_set' | 'knowledge_base'
  noteId?: string
  documentIds?: string[]
  excludeTrash?: boolean
  requireKnowledgeBase?: boolean
  corpusRevision?: string
}

export type GroundedPolicy = 'adaptive-grounded' | 'single-pass'

export interface GroundedRetrievalRequest {
  requestId: string
  profile?: unknown
  question: string
  history?: ChatMessage[]
  scope?: KnowledgeScope | null
  policy?: GroundedPolicy
  limits?: Record<string, unknown>
}

export interface GroundedRetrievalResult {
  [field: string]: unknown
}

export interface KnowledgeRetrievalProgressEvent {
  requestId: string
  [field: string]: unknown
}

export interface WebClipResult {
  title?: string | null
  content: string
}

export interface WebClipProgress {
  status: 'loading' | 'error' | string
  message?: string
}

export interface ObbaseRealEvalConfig {
  enabled: true
  mode: 'obbase-real'
  routePath: string
  devServerUrl: string
  obbaseDir: string
  phase1ReportPath: string
  reportJsonPath: string
  reportMdPath: string
  topK: number
  diagnosticKValues: number[]
  reuseExistingIndex: boolean
  refreshIndexMetadata: boolean
  deterministicQueries: boolean
  deterministicQueryMode: string
  userDataDir: string
  maxCharsPerNote: number
}

export interface ObbaseCorpusIpcNote {
  rel: string
  abs: string
  rawMarkdown: string
}

export interface ObbaseEvalFinishPayload {
  ok: boolean
  reportJsonPath?: string
  reportMdPath?: string
  error?: string
}

export type InferenceModelState = 'ready' | 'missing' | 'partial'

export interface InferenceStatus {
  embed: InferenceModelState
  rerank: InferenceModelState
}

export interface InferenceProgressEvent {
  stage: string
  model: string
  file: string
  downloadedBytes: number
  totalBytes: number
}

export interface RagRebuildProgressEvent {
  store: string
  processed: number
  total: number
}

export interface RagIndexProfile {
  embeddingProvider: string
  embeddingModel: string
  embeddingDim: number
  [field: string]: unknown
}

export interface RagIndexStatus {
  exists: boolean
  tableExists: boolean
  profile: RagIndexProfile | null
  noteCount: number
  chunkCount: number
  vectorStoreDirectory: string
  lastError: string | null
}

export interface McpEnableOptions {
  port?: number
}

export interface McpStatus {
  enabled: boolean
  running: boolean
  hasToken: boolean
  port: number
  endpoint: string | null
  lastError: string | null
  host?: string
}

export interface ClaudeCodeMcpConfig {
  mcpServers: Record<string, {
    type: 'http'
    url: string
    headers: Record<string, string>
  }>
}

export type NoteProposalAction = 'createNote' | 'appendToNote' | 'editNote'

/**
 * Proposal payload delivered from the MCP main-process bridge to the renderer.
 * Additional proposal metadata is deliberately preserved for forward-compatible
 * persistence, while fields consumed by the renderer are named explicitly.
 */
export interface McpProposalPayload {
  proposalId: string
  proposalStatus?: 'pending'
  proposedAt?: string
  action?: NoteProposalAction
  source?: string
  title?: string
  content?: string
  reason?: string
  targetNoteId?: string
  originalText?: string
}

export interface McpProposalAcknowledgement {
  acknowledged: boolean
}

export interface InvokeContract {
  'aiGeneration:generate': {
    request: GenerateRequest
    response: ChatGenerationResult
  }
  'aiGeneration:stream': {
    request: StreamRequest
    response: StreamStartResponse
  }
  'aiGeneration:abort': {
    request: string
    response: boolean
  }
  'knowledgeRetrieval:grounded': {
    request: GroundedRetrievalRequest
    response: GroundedRetrievalResult
  }
}

export interface EventContract {
  'inference:progress': InferenceProgressEvent
  'rag:rebuildProgress': RagRebuildProgressEvent
  'aiGeneration:chunk': AiChunkEvent
  'aiGeneration:reasoning': AiReasoningEvent
  'aiGeneration:done': AiDoneEvent
  'aiGeneration:error': AiErrorEvent
  'aiGeneration:tool-call': AiToolCallEvent
  'aiGeneration:tool-result': AiToolResultEvent
  'knowledgeRetrieval:progress': KnowledgeRetrievalProgressEvent
  'mcp:status': McpStatus
  'mcp:proposal': McpProposalPayload
  'window:fullscreen': boolean
}

export type PayloadListener<TPayload> = (payload: TPayload) => void

export type LegacyIpcListener<TPayload = unknown> = (event: IpcRendererEvent, payload: TPayload) => void

export interface VectorProcessingStatus {
  type: 'success' | 'error' | (string & {})
  noteId: string
  message?: string
  error?: string
}

export interface AiSecretStatus {
  profileId: string
  hasApiKey: boolean
}

/**
 * The current preload surface. Legacy vector/index APIs remain `unknown` at the
 * process boundary until their concrete payload contracts are migrated in P2.
 */
export interface ElectronAPI {
  initializeVectorStores(config: unknown): Promise<unknown>

  addDocumentToVectorStore(docs: unknown): Promise<unknown>
  addDocumentToVectorStoreCached(docs: unknown): Promise<unknown>
  removeDocumentsFromVectorStore(noteId: string): Promise<unknown>
  performRAG(query: unknown, k: number, noteId?: string | null, options?: Record<string, unknown>): Promise<unknown>
  deleteSavedRagIndex(): Promise<unknown>
  getRagIndexStatus(): Promise<RagIndexStatus>

  addNoteToVectorStore(noteId: string, summary: string): Promise<unknown>
  removeNoteFromVectorStore(noteId: string): Promise<unknown>
  updateNoteToVectorStore(noteId: string, summary: string): Promise<unknown>
  searchSimilarNotes(query: string, k: number): Promise<unknown>
  hasNoteInVectorStore(noteId: string): Promise<boolean>
  deleteSavedNoteIndex(): Promise<unknown>

  /**
   * 宿主平台。渲染层的窗口头据此决定为哪一侧的系统控件让位
   * （darwin 让左侧交通灯，win32/linux 让右侧 overlay）。
   */
  platform: NodeJS.Platform

  clipWebContent(url: string): Promise<WebClipResult>
  onVectorProcessingStatus(callback: LegacyIpcListener<VectorProcessingStatus> | null): void
  onClipProgress(callback: ((event: IpcRendererEvent, status: WebClipProgress) => void) | null): void

  inference: {
    status(): Promise<InferenceStatus>
    ensureReady(): Promise<boolean>
    purge(kind: unknown): Promise<unknown>
    setMirror(mirror: unknown): Promise<unknown>
    onProgress(callback: PayloadListener<InferenceProgressEvent>): Unsubscribe
  }

  rag: {
    needsRebuild(): Promise<boolean>
    rebuild(): Promise<boolean>
    onRebuildProgress(callback: PayloadListener<RagRebuildProgressEvent>): Unsubscribe
  }

  eval: {
    getConfig(): Promise<ObbaseRealEvalConfig>
    scanObbaseCorpus(): Promise<ObbaseCorpusIpcNote[]>
    readTextFile(targetPath: string): Promise<string>
    writeTextFile(targetPath: string, content: string): Promise<string>
    finish(payload: ObbaseEvalFinishPayload): Promise<boolean>
  }

  aiGeneration: {
    generate(payload: GenerateRequest): Promise<ChatGenerationResult>
    stream(payload: StreamRequest): Promise<StreamStartResponse>
    abort(requestId: string): Promise<boolean>
    onChunk(callback: PayloadListener<AiChunkEvent>): Unsubscribe
    onReasoning(callback: PayloadListener<AiReasoningEvent>): Unsubscribe
    onDone(callback: PayloadListener<AiDoneEvent>): Unsubscribe
    onError(callback: PayloadListener<AiErrorEvent>): Unsubscribe
    onToolCall(callback: PayloadListener<AiToolCallEvent>): Unsubscribe
    onToolResult(callback: PayloadListener<AiToolResultEvent>): Unsubscribe
  }

  knowledgeRetrieval: {
    grounded(payload: GroundedRetrievalRequest): Promise<GroundedRetrievalResult>
    abort(requestId: string): Promise<boolean>
    onProgress(callback: PayloadListener<KnowledgeRetrievalProgressEvent>): Unsubscribe
  }

  /** API keys are write-only from the renderer; values remain in Electron safeStorage. */
  aiSecrets: {
    set(profileId: string, apiKey: string): Promise<AiSecretStatus>
    delete(profileId: string): Promise<AiSecretStatus>
    status(profileId: string): Promise<AiSecretStatus>
  }

  window: {
    /** 订阅全屏变化。macOS 全屏后交通灯移走，窗口头需要撤掉让位区。 */
    onFullScreenChange(callback: PayloadListener<boolean>): Unsubscribe
    /** 回写 Windows/Linux 系统控件的符号色；macOS 上是空操作，返回 false。 */
    setOverlayTheme(dark: boolean): Promise<boolean>
  }

  mcp: {
    getStatus(): Promise<McpStatus>
    enable(options?: McpEnableOptions): Promise<McpStatus>
    disable(): Promise<McpStatus>
    rotateToken(): Promise<McpStatus>
    getClaudeCodeConfig(): Promise<ClaudeCodeMcpConfig>
    markProposalInboxReady(): Promise<unknown>
    ackProposal(proposalId: string, ok: boolean): Promise<McpProposalAcknowledgement>
    onStatus(callback: PayloadListener<McpStatus>): Unsubscribe
    onProposal(callback: PayloadListener<McpProposalPayload>): Unsubscribe
  }
}
