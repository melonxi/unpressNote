export const REQUEST_TYPES = new Set(['init', 'embed', 'rerank', 'warmup', 'shutdown'] as const)
export const RESPONSE_TYPES = new Set(['result', 'error', 'progress'] as const)

export type InferenceRequestType = typeof REQUEST_TYPES extends Set<infer Type> ? Type : never
export type InferenceResponseType = typeof RESPONSE_TYPES extends Set<infer Type> ? Type : never

export interface InferenceModelEntry {
  repo: string
  revision: string
  dtype?: string
}

export interface InferenceInitPayload {
  modelDir: string
  embedManifest: unknown
  rerankManifest: unknown
  devicePreference?: 'cpu'
  rerankMaxLength?: number
}

export interface InferenceEmbedPayload {
  texts: string[]
}

export interface InferenceRerankPayload {
  query: string
  passages: string[]
}

export interface InferenceWarmupPayload {
  kind: 'embed' | 'rerank'
}

interface InferenceRequestBase {
  requestId: string
}

export type InferenceRequest =
  | (InferenceRequestBase & { type: 'init'; payload: InferenceInitPayload })
  | (InferenceRequestBase & { type: 'embed'; payload: InferenceEmbedPayload })
  | (InferenceRequestBase & { type: 'rerank'; payload: InferenceRerankPayload })
  | (InferenceRequestBase & { type: 'warmup'; payload: InferenceWarmupPayload })
  | (InferenceRequestBase & { type: 'shutdown'; payload: Record<string, unknown> })

export interface InferenceResponse {
  requestId: string
  type: InferenceResponseType
  payload?: Record<string, unknown>
}

function assertString(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${label} must be a non-empty string`)
}

function assertArrayOfStrings(value: unknown, label: string): asserts value is string[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${label} must be a non-empty array`)
  for (const item of value) {
    if (typeof item !== 'string') throw new Error(`${label} must be strings`)
  }
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`)
  return value as Record<string, unknown>
}

export function parseInferenceRequest(message: unknown): InferenceRequest {
  const record = asRecord(message, 'request')
  assertString(record.requestId, 'requestId')
  if (typeof record.type !== 'string' || !REQUEST_TYPES.has(record.type as InferenceRequestType)) {
    throw new Error(`unknown type: ${record.type}`)
  }
  const payload = record.payload ?? {}
  const typedPayload = asRecord(payload, 'request.payload')
  switch (record.type) {
    case 'init':
      assertString(typedPayload.modelDir, 'init.payload.modelDir')
      if (!typedPayload.embedManifest || !typedPayload.rerankManifest) {
        throw new Error('init.payload.embedManifest / rerankManifest required')
      }
      if (typedPayload.devicePreference !== undefined && typedPayload.devicePreference !== 'cpu') {
        throw new Error(`init.payload.devicePreference must be 'cpu'; CoreML reranking is disabled, got: ${typedPayload.devicePreference}`)
      }
      if (typedPayload.rerankMaxLength !== undefined &&
        (!Number.isInteger(typedPayload.rerankMaxLength) || (typedPayload.rerankMaxLength as number) <= 0)) {
        throw new Error(`init.payload.rerankMaxLength must be a positive integer, got: ${typedPayload.rerankMaxLength}`)
      }
      return {
        requestId: record.requestId,
        type: 'init',
        payload: {
          modelDir: typedPayload.modelDir,
          embedManifest: typedPayload.embedManifest,
          rerankManifest: typedPayload.rerankManifest,
          devicePreference: typedPayload.devicePreference === 'cpu' ? 'cpu' : undefined,
          rerankMaxLength: typeof typedPayload.rerankMaxLength === 'number' ? typedPayload.rerankMaxLength : undefined,
        },
      }
    case 'embed':
      assertArrayOfStrings(typedPayload.texts, 'embed.payload.texts')
      return { requestId: record.requestId, type: 'embed', payload: { texts: typedPayload.texts } }
    case 'rerank':
      assertString(typedPayload.query, 'rerank.payload.query')
      assertArrayOfStrings(typedPayload.passages, 'rerank.payload.passages')
      return {
        requestId: record.requestId,
        type: 'rerank',
        payload: { query: typedPayload.query, passages: typedPayload.passages },
      }
    case 'warmup':
      if (typedPayload.kind !== 'embed' && typedPayload.kind !== 'rerank') {
        throw new Error('warmup.payload.kind must be embed|rerank')
      }
      return { requestId: record.requestId, type: 'warmup', payload: { kind: typedPayload.kind } }
    case 'shutdown':
      return { requestId: record.requestId, type: 'shutdown', payload: typedPayload }
  }
  throw new Error(`unknown type: ${record.type}`)
}

function validateRequest(message: unknown): void {
  void parseInferenceRequest(message)
}

function validateResponse(message: unknown): asserts message is InferenceResponse {
  const record = asRecord(message, 'response')
  assertString(record.requestId, 'requestId')
  if (typeof record.type !== 'string' || !RESPONSE_TYPES.has(record.type as InferenceResponseType)) {
    throw new Error(`unknown response type: ${record.type}`)
  }
  if (record.type === 'error') {
    const payload = asRecord(record.payload, 'error response payload')
    if (typeof payload.message !== 'string') throw new Error('error response must include payload.message')
  }
}

export { validateRequest, validateResponse }
