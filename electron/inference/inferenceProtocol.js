const REQUEST_TYPES = new Set(['init', 'embed', 'rerank', 'warmup', 'shutdown'])
const RESPONSE_TYPES = new Set(['result', 'error', 'progress'])

function assertString(value, label) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`)
  }
}

function assertArrayOfStrings(value, label) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${label} must be a non-empty array`)
  }
  for (const v of value) {
    if (typeof v !== 'string') throw new Error(`${label} must be strings`)
  }
}

function validateRequest(msg) {
  if (!msg || typeof msg !== 'object') throw new Error('request must be an object')
  assertString(msg.requestId, 'requestId')
  if (!REQUEST_TYPES.has(msg.type)) throw new Error(`unknown type: ${msg.type}`)
  const p = msg.payload ?? {}

  switch (msg.type) {
    case 'init':
      assertString(p.modelDir, 'init.payload.modelDir')
      if (!p.embedManifest || !p.rerankManifest) {
        throw new Error('init.payload.embedManifest / rerankManifest required')
      }
      // devicePreference 字段保留作为未来 EP 验证基础设施；当前 inferenceClient 不发送该字段，
      // 仅在测试与 regen 脚本走到此分支。详见 spec 2026-05-28 Scope Update。
      if (p.devicePreference !== undefined &&
          p.devicePreference !== 'cpu' &&
          p.devicePreference !== 'coreml-auto') {
        throw new Error(`init.payload.devicePreference must be 'cpu' | 'coreml-auto', got: ${p.devicePreference}`)
      }
      break
    case 'embed':
      assertArrayOfStrings(p.texts, 'embed.payload.texts')
      break
    case 'rerank':
      assertString(p.query, 'rerank.payload.query')
      assertArrayOfStrings(p.passages, 'rerank.payload.passages')
      break
    case 'warmup':
      if (p.kind !== 'embed' && p.kind !== 'rerank') {
        throw new Error('warmup.payload.kind must be embed|rerank')
      }
      break
    case 'shutdown':
      break
  }
}

function validateResponse(msg) {
  if (!msg || typeof msg !== 'object') throw new Error('response must be an object')
  assertString(msg.requestId, 'requestId')
  if (!RESPONSE_TYPES.has(msg.type)) throw new Error(`unknown response type: ${msg.type}`)
  // result/progress payloads vary by request type and are validated by the caller, not here
  if (msg.type === 'error') {
    if (!msg.payload || typeof msg.payload.message !== 'string') {
      throw new Error('error response must include payload.message')
    }
  }
}

module.exports = {
  REQUEST_TYPES,
  RESPONSE_TYPES,
  validateRequest,
  validateResponse,
}
