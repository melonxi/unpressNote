const VALID_RERANK_DEVICES = new Set(['cpu'])

function normalizeRerankDevicePreference(value, { platform = process.platform, label = 'devicePreference' } = {}) {
  const raw = String(value || 'cpu').trim().toLowerCase()
  if (!VALID_RERANK_DEVICES.has(raw)) {
    throw new Error(`${label} must be cpu; CoreML reranking is disabled, got: ${value}`)
  }
  return raw
}

function resolveRerankDevicePreference({ env = process.env, platform = process.platform } = {}) {
  const value = env.AIDOC_RERANK_DEVICE || env.INFERENCE_DEVICE_PREFERENCE || 'cpu'
  return normalizeRerankDevicePreference(value, {
    platform,
    label: env.AIDOC_RERANK_DEVICE ? 'AIDOC_RERANK_DEVICE' : 'INFERENCE_DEVICE_PREFERENCE',
  })
}

function normalizeRerankMaxLength(value, { label = 'rerankMaxLength' } = {}) {
  if (value === undefined || value === null || value === '') return null
  const n = Number(value)
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`${label} must be a positive integer, got: ${value}`)
  }
  return n
}

function resolveRerankMaxLength({
  env = process.env,
  rerankDevice = resolveRerankDevicePreference({ env }),
} = {}) {
  const explicit = normalizeRerankMaxLength(env.AIDOC_RERANK_MAX_LENGTH, {
    label: 'AIDOC_RERANK_MAX_LENGTH',
  })
  if (explicit !== null) return explicit
  return 256
}

module.exports = {
  VALID_RERANK_DEVICES,
  normalizeRerankMaxLength,
  normalizeRerankDevicePreference,
  resolveRerankMaxLength,
  resolveRerankDevicePreference,
}
