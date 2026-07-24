import type { ChatMessage } from '@/types/ipc'

export interface QueryGenerationRequest {
  messages: ChatMessage[]
}

export interface QueryGenerationResponse {
  text?: unknown
}

export type QueryGenerate = (
  request: QueryGenerationRequest,
) => unknown | Promise<unknown>

export function getGeneratedText(value: unknown): string {
  if (!value || typeof value !== 'object') return ''
  const text = (value as QueryGenerationResponse).text
  return typeof text === 'string' ? text : ''
}

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
