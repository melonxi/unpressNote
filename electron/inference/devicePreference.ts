export const VALID_RERANK_DEVICES = new Set(['cpu'])

type Environment = Record<string, string | undefined>

function normalizeRerankDevicePreference(
  value: unknown,
  { platform = process.platform, label = 'devicePreference' }: { platform?: string; label?: string } = {},
): string {
  void platform
  const raw = String(value || 'cpu').trim().toLowerCase()
  if (!VALID_RERANK_DEVICES.has(raw)) {
    throw new Error(`${label} must be cpu; CoreML reranking is disabled, got: ${value}`)
  }
  return raw
}

function resolveRerankDevicePreference({
  env = process.env,
  platform = process.platform,
}: { env?: Environment; platform?: string } = {}): string {
  const value = env.AIDOC_RERANK_DEVICE || env.INFERENCE_DEVICE_PREFERENCE || 'cpu'
  return normalizeRerankDevicePreference(value, {
    platform,
    label: env.AIDOC_RERANK_DEVICE ? 'AIDOC_RERANK_DEVICE' : 'INFERENCE_DEVICE_PREFERENCE',
  })
}

function normalizeRerankMaxLength(value: unknown, { label = 'rerankMaxLength' }: { label?: string } = {}): number | null {
  if (value === undefined || value === null || value === '') return null
  const normalized = Number(value)
  if (!Number.isInteger(normalized) || normalized <= 0) {
    throw new Error(`${label} must be a positive integer, got: ${value}`)
  }
  return normalized
}

function resolveRerankMaxLength({
  env = process.env,
  rerankDevice = resolveRerankDevicePreference({ env }),
}: { env?: Environment; rerankDevice?: string } = {}): number {
  void rerankDevice
  const explicit = normalizeRerankMaxLength(env.AIDOC_RERANK_MAX_LENGTH, { label: 'AIDOC_RERANK_MAX_LENGTH' })
  return explicit ?? 256
}

export {
  normalizeRerankDevicePreference,
  normalizeRerankMaxLength,
  resolveRerankDevicePreference,
  resolveRerankMaxLength,
}
