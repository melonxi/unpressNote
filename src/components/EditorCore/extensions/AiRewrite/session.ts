// AiRewrite 会话状态的纯逻辑层。
// 不依赖 ProseMirror 运行时，便于单测。状态机：idle -> streaming -> reviewing -> (idle)
//
// - idle：无进行中的改写会话。
// - streaming：已锁定选区，正在向 LLM 流式取改写文本。
// - reviewing：改写文本已就绪，编辑器内展示 diff，等待用户 Accept/Reject。

export const AI_REWRITE_IDLE = 'idle'
export const AI_REWRITE_STREAMING = 'streaming'
export const AI_REWRITE_REVIEWING = 'reviewing'

export type AiRewriteStatus =
  | typeof AI_REWRITE_IDLE
  | typeof AI_REWRITE_STREAMING
  | typeof AI_REWRITE_REVIEWING

export interface AiRewriteSession {
  status: AiRewriteStatus
  from: number | null
  to: number | null
  originalText: string
  generatedText: string
  error: string | null
}

export function emptySession(): AiRewriteSession {
  return {
    status: AI_REWRITE_IDLE,
    // 改写作用的原始选区（文档坐标）。会随文档变化被 mapping 重映射。
    from: null,
    to: null,
    originalText: '',
    // 流式累积 / 最终的改写文本。
    generatedText: '',
    // 出错信息（供 UI 展示），成功时为 null。
    error: null,
  }
}

// 开始一次会话：锁定选区与原文，进入 streaming。
export function startSession(from: number, to: number, originalText: string): AiRewriteSession {
  return {
    status: AI_REWRITE_STREAMING,
    from,
    to,
    originalText,
    generatedText: '',
    error: null,
  }
}

// 流式追加/更新生成文本（仍在 streaming）。
export function appendGenerated(session: AiRewriteSession, text: string): AiRewriteSession {
  if (session.status !== AI_REWRITE_STREAMING) return session
  return { ...session, generatedText: text }
}

// 流式结束、文本就绪，进入 reviewing。
// 若生成文本为空或与原文相同，直接回到 idle（无可审阅的改动）。
export function finishStreaming(session: AiRewriteSession, finalText: unknown): AiRewriteSession {
  if (session.status !== AI_REWRITE_STREAMING) return session
  const text = String(finalText ?? '').trim()
  if (!text || text === session.originalText.trim()) {
    return emptySession()
  }
  return { ...session, status: AI_REWRITE_REVIEWING, generatedText: text }
}

// 记录错误并回到 idle。
export function failSession(_session: AiRewriteSession, message: unknown): AiRewriteSession {
  return { ...emptySession(), error: String(message || '改写失败') }
}

// 结束会话（Accept 或 Reject 后），回到 idle。
export function resetSession(): AiRewriteSession {
  return emptySession()
}

// 会话是否处于需要渲染 diff 的可审阅态。
export function isReviewing(session: AiRewriteSession): boolean {
  return session.status === AI_REWRITE_REVIEWING
}

// 会话是否活跃（占用选区，阻止再次发起）。
export function isActive(session: AiRewriteSession): boolean {
  return session.status === AI_REWRITE_STREAMING || session.status === AI_REWRITE_REVIEWING
}
