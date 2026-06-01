const TRUTHY_VALUES = new Set(['1', 'true', 'yes', 'on'])

function isTruthy(value) {
  return TRUTHY_VALUES.has(String(value || '').trim().toLowerCase())
}

function hasExplicitValue(env, key) {
  return Object.prototype.hasOwnProperty.call(env, key) && String(env[key] || '').trim() !== ''
}

function configureQuietNativeLogging(env = process.env) {
  const verboseNativeLogs = isTruthy(env.AIDOC_RAG_EVAL_VERBOSE_NATIVE_LOGS)
  if (verboseNativeLogs) {
    return { applied: {}, verboseNativeLogs }
  }

  const applied = {}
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

module.exports = {
  configureQuietNativeLogging,
}
