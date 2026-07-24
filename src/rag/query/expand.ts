import type { ChatMessage } from '@/types/ipc'
import { getErrorMessage, getGeneratedText, type QueryGenerate } from './types'

export interface ExpandQueryOptions {
  question?: unknown
  generate?: QueryGenerate
  count?: number
  minLength?: number
  now?: () => number
}

export interface ExpandQueryResult {
  queries: string[]
  rewrites: string[]
  original: string
  ms: number
  skipped: boolean
  error: string | null
}

function buildSystemPrompt(count: number): string {
  return [
    `你是 query 改写助手。给定一个检索问题，请生成 ${count} 个表述不同但语义相同的改写问题，每行一个。`,
    '- 用同义词或近义词替换关键词。',
    '- 调整语序或问法（陈述 ↔ 疑问 ↔ "如何"/"怎样"）。',
    '- 保持核心实体和限定条件不变。',
    '- 不要解释，不要列点编号，每行一个改写，不加引号或 Markdown 标记。',
    '- 不要输出原问题。',
  ].join('\n')
}

function buildUserPrompt(question: string): string {
  return [`原问题：${question}`, '', '改写：'].join('\n')
}

function parseRewrites(text: unknown, { count, original }: { count: number; original: string }): string[] {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .map((line) => line.replace(/^[-*•·]\s*/, ''))
    .map((line) => line.replace(/^\d+[.)、]\s*/, ''))
    .map((line) => line.replace(/^["「『]|["」』]$/g, '').trim())
    .filter(Boolean)

  const seen = new Set([original.trim().toLowerCase()])
  const rewrites: string[] = []
  for (const line of lines) {
    const key = line.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    rewrites.push(line)
    if (rewrites.length >= count) break
  }
  return rewrites
}

function buildResult({
  original,
  rewrites,
  ms,
  skipped,
  error = null,
}: Omit<ExpandQueryResult, 'queries' | 'error'> & { error?: string | null }): ExpandQueryResult {
  return { queries: [original, ...rewrites], rewrites, original, ms, skipped, error }
}

export function expandQuery(options: ExpandQueryOptions = {}): Promise<ExpandQueryResult> {
  if (typeof options.generate !== 'function') {
    throw new Error('expandQuery requires a generate({ messages }) => { text } function')
  }
  return runExpandQuery({ ...options, generate: options.generate })
}

async function runExpandQuery({
  question,
  generate,
  count = 2,
  minLength = 12,
  now = Date.now,
}: Required<Pick<ExpandQueryOptions, 'generate'>> & ExpandQueryOptions): Promise<ExpandQueryResult> {
  const original = typeof question === 'string' ? question : ''
  const trimmedQuestion = original.trim()

  if (!trimmedQuestion) {
    return buildResult({ original, rewrites: [], ms: 0, skipped: true, error: 'empty question' })
  }
  if (original.length < minLength) {
    return buildResult({ original, rewrites: [], ms: 0, skipped: true })
  }

  const messages: ChatMessage[] = [
    { role: 'system', content: buildSystemPrompt(count) },
    { role: 'user', content: buildUserPrompt(original) },
  ]
  const startedAt = now()

  try {
    const result = await generate({ messages })
    const text = getGeneratedText(result)
    const rewrites = parseRewrites(text, { count, original })
    return buildResult({
      original,
      rewrites,
      ms: now() - startedAt,
      skipped: false,
      error: rewrites.length === 0 && !text.trim() ? 'no valid rewrites' : null,
    })
  } catch (error) {
    return buildResult({
      original,
      rewrites: [],
      ms: now() - startedAt,
      skipped: false,
      error: getErrorMessage(error),
    })
  }
}
