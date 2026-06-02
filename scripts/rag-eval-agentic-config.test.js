const test = require('node:test')
const assert = require('node:assert/strict')

const {
  buildJudgeProfile,
  resolveAgenticConfig,
} = require('./rag-eval-agentic')

function baseEnv(overrides = {}) {
  return {
    AIDOC_RAG_VECTOR_STORE: '/tmp/aidoc-vector-store',
    AIDOC_AGENTIC_PROFILE_TYPE: 'openaiCompatible',
    AIDOC_AGENTIC_BASE_URL: 'https://agentic.example/v1',
    AIDOC_AGENTIC_API_KEY: 'agentic-key',
    AIDOC_AGENTIC_MODEL: 'agentic-model',
    ...overrides,
  }
}

test('requiring agentic module does not execute main', () => {
  assert.throws(
    () => resolveAgenticConfig({}),
    /AIDOC_RAG_VECTOR_STORE/,
  )
})

test('resolveAgenticConfig reads judge mode, split, objectives, and limit', () => {
  const config = resolveAgenticConfig(baseEnv({
    AIDOC_AGENTIC_JUDGE_MODE: 'both',
    AIDOC_AGENTIC_EVAL_SPLIT: 'holdout',
    AIDOC_AGENTIC_EVAL_OBJECTIVES: 'router,abstention',
    AIDOC_AGENTIC_LIMIT: '8',
  }))

  assert.equal(config.judgeMode, 'both')
  assert.equal(config.evalSplit, 'holdout')
  assert.deepEqual(config.evalObjectives, ['router', 'abstention'])
  assert.equal(config.limit, 8)
})

test('resolveAgenticConfig rejects unsupported judge mode', () => {
  assert.throws(
    () => resolveAgenticConfig(baseEnv({ AIDOC_AGENTIC_JUDGE_MODE: 'unsupported' })),
    /Unsupported AIDOC_AGENTIC_JUDGE_MODE/,
  )
})

test('resolveAgenticConfig rejects explicit invalid limits', () => {
  assert.equal(resolveAgenticConfig(baseEnv({ AIDOC_AGENTIC_LIMIT: '' })).limit, null)
  assert.throws(
    () => resolveAgenticConfig(baseEnv({ AIDOC_AGENTIC_LIMIT: '0' })),
    /AIDOC_AGENTIC_LIMIT/,
  )
  assert.throws(
    () => resolveAgenticConfig(baseEnv({ AIDOC_AGENTIC_LIMIT: 'NaN' })),
    /AIDOC_AGENTIC_LIMIT/,
  )
})

test('buildJudgeProfile returns null without judge-specific env', () => {
  assert.equal(buildJudgeProfile(baseEnv()), null)
})

test('buildJudgeProfile uses judge-specific profile settings when supplied', () => {
  const profile = buildJudgeProfile(baseEnv({
    AIDOC_AGENTIC_JUDGE_PROFILE_TYPE: 'anthropic',
    AIDOC_AGENTIC_JUDGE_BASE_URL: 'https://judge.example/v1',
    AIDOC_AGENTIC_JUDGE_API_KEY: 'judge-key',
    AIDOC_AGENTIC_JUDGE_MODEL: 'judge-model',
  }))

  assert.equal(profile.interfaceType, 'anthropic')
  assert.equal(profile.provider, 'Anthropic')
  assert.deepEqual(profile.anthropic, {
    model: 'judge-model',
    apiKey: 'judge-key',
    baseURL: 'https://judge.example/v1',
  })
})

test('buildJudgeProfile falls back to agentic profile settings', () => {
  const profile = buildJudgeProfile(baseEnv({
    AIDOC_AGENTIC_JUDGE_MODEL: 'judge-model',
  }))

  assert.equal(profile.interfaceType, 'openaiCompatible')
  assert.deepEqual(profile.openaiCompatible, {
    model: 'judge-model',
    apiKey: 'agentic-key',
    baseURL: 'https://agentic.example/v1',
  })
})
