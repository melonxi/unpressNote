const TRUTHY_VALUES = new Set(['1', 'true', 'yes', 'on'])
type NativeLogKey = 'LANCEDB_LOG' | 'LANCEDB_LOG_STYLE'

export interface NativeLoggingResult {
  applied: Partial<Record<NativeLogKey, string>>
  verboseNativeLogs: boolean
}

function isTruthy(value: unknown): boolean {
  return TRUTHY_VALUES.has(String(value || '').trim().toLowerCase())
}

function hasExplicitValue(env: NodeJS.ProcessEnv, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(env, key) && String(env[key] || '').trim() !== ''
}

export function configureQuietNativeLogging(env: NodeJS.ProcessEnv = process.env): NativeLoggingResult {
  const verboseNativeLogs = isTruthy(env.AIDOC_RAG_EVAL_VERBOSE_NATIVE_LOGS)
  if (verboseNativeLogs) {
    return { applied: {}, verboseNativeLogs }
  }

  const applied: Partial<Record<NativeLogKey, string>> = {}
  if (!hasExplicitValue(env, 'LANCEDB_LOG')) {
    env.LANCEDB_LOG = 'warn'
    applied.LANCEDB_LOG = env.LANCEDB_LOG
  }
  if (!hasExplicitValue(env, 'LANCEDB_LOG_STYLE')) {
    env.LANCEDB_LOG_STYLE = 'never'
    applied.LANCEDB_LOG_STYLE = env.LANCEDB_LOG_STYLE
  }

  return { applied, verboseNativeLogs }
}
