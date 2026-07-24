import type { ChatMessage } from '@/types/ipc'
import { getErrorMessage, getGeneratedText, type QueryGenerate } from './types'

const SYSTEM_PROMPT = [
  '你是 query 重写助手。把用户的最新问题改写成一个独立的、能脱离上下文检索的完整问题。',
  '- 只输出改写后的问题，不要解释，不要加引号、序号、Markdown 标记。',
  '- 把指代（"它/那个/这种"）替换为它实际指向的事物。',
  '- 把省略补全（"再举一个例子" → "再举一个 X 的例子"）。',
  '- 若最新问题已经独立（无指代、无省略），原样输出。',
].join('\n')

const DIALOG_ROLES = new Set<ChatMessage['role']>(['user', 'assistant'])

export interface StandaloneQueryOptions {
  question?: unknown
  history?: unknown
  generate?: QueryGenerate
  maxHistoryTurns?: number
  maxHistoryChars?: number
  now?: () => number
}

export interface StandaloneQueryResult {
  rewritten: string
  original: string
  ms: number
  skipped: boolean
  error: string | null
}

function isDialogMessage(message: unknown): message is ChatMessage {
  if (!message || typeof message !== 'object') return false

  const value = message as Record<string, unknown>
  return (
    typeof value.role === 'string'
    && DIALOG_ROLES.has(value.role as ChatMessage['role'])
    && typeof value.content === 'string'
  )
}

function renderHistoryMessage(message: ChatMessage): string {
  const speaker = message.role === 'user' ? '用户' : '助手'
  return `${speaker}：${message.content}`
}

function takeRecentTurns(history: readonly unknown[], maxHistoryTurns: number): ChatMessage[] {
  const dialog = history.filter(isDialogMessage)
  const max = Math.max(0, maxHistoryTurns * 2)
  return dialog.slice(-max)
}

function capByChars(rendered: readonly string[], maxHistoryChars: number): string[] {
  if (rendered.length === 0) return []

  const lines = [...rendered]
  let total = lines.reduce((sum, line) => sum + line.length + 1, -1)
  while (lines.length > 0 && total > maxHistoryChars) {
    const dropped = lines.shift()
    total -= (dropped?.length ?? 0) + 1
  }
  return lines
}

function buildUserPrompt(historyLines: readonly string[], question: string): string | null {
  if (historyLines.length === 0) return null
  return [
    '对话历史：',
    historyLines.join('\n'),
    '',
    `最新问题：${question}`,
    '',
    '独立问题：',
  ].join('\n')
}

function buildResult({
  original,
  rewritten,
  ms,
  skipped,
  error = null,
}: Omit<StandaloneQueryResult, 'error'> & { error?: string | null }): StandaloneQueryResult {
  return { rewritten, original, ms, skipped, error }
}

export function standaloneQuery(options: StandaloneQueryOptions = {}): Promise<StandaloneQueryResult> {
  if (typeof options.generate !== 'function') {
    throw new Error('standaloneQuery requires a generate({ messages }) => { text } function')
  }
  return runStandaloneQuery({ ...options, generate: options.generate })
}

async function runStandaloneQuery({
  question,
  history = [],
  generate,
  maxHistoryTurns = 4,
  maxHistoryChars = 1500,
  now = Date.now,
}: Required<Pick<StandaloneQueryOptions, 'generate'>> & StandaloneQueryOptions): Promise<StandaloneQueryResult> {
  const original = typeof question === 'string' ? question : ''
  const trimmedQuestion = original.trim()

  if (!trimmedQuestion) {
    return buildResult({ original, rewritten: original, ms: 0, skipped: true, error: 'empty question' })
  }

  const recent = takeRecentTurns(Array.isArray(history) ? history : [], maxHistoryTurns)
  if (recent.length === 0) {
    return buildResult({ original, rewritten: original, ms: 0, skipped: true })
  }

  const userPrompt = buildUserPrompt(capByChars(recent.map(renderHistoryMessage), maxHistoryChars), original)
  if (!userPrompt) {
    return buildResult({ original, rewritten: original, ms: 0, skipped: true })
  }

  const startedAt = now()
  const messages: ChatMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: userPrompt },
  ]

  try {
    const result = await generate({ messages })
    const text = getGeneratedText(result).trim()
    return buildResult({
      original,
      rewritten: text || original,
      ms: now() - startedAt,
      skipped: false,
      error: text ? null : 'empty rewrite',
    })
  } catch (error) {
    return buildResult({
      original,
      rewritten: original,
      ms: now() - startedAt,
      skipped: false,
      error: getErrorMessage(error),
    })
  }
}
