const test = require('node:test')
const assert = require('node:assert/strict')

const {
  buildJudgeEvidencePreview,
  buildJudgeProfile,
  normalizeLlmJudgeResult,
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

test('normalizeLlmJudgeResult preserves valid judge scores and reason text', () => {
  const result = normalizeLlmJudgeResult({
    correctness: 1,
    faithfulness: 0.5,
    citationSupport: 0,
    passes: false,
    reason: 'citation missing',
  })

  assert.deepEqual(result, {
    correctness: 1,
    faithfulness: 0.5,
    citationSupport: 0,
    passes: false,
    reason: 'citation missing',
  })
})

test('normalizeLlmJudgeResult rejects malformed judge score and pass fields', () => {
  const invalidCases = [
    [{ correctness: '1', faithfulness: 0.5, citationSupport: 0.5, passes: true }, /correctness must be a finite number in \[0, 1\]/],
    [{ correctness: true, faithfulness: 0.5, citationSupport: 0.5, passes: true }, /correctness must be a finite number in \[0, 1\]/],
    [{ correctness: null, faithfulness: 0.5, citationSupport: 0.5, passes: true }, /correctness must be a finite number in \[0, 1\]/],
    [{ correctness: 1.1, faithfulness: 0.5, citationSupport: 0.5, passes: true }, /correctness must be a finite number in \[0, 1\]/],
    [{ correctness: 1, faithfulness: Number.NaN, citationSupport: 0.5, passes: true }, /faithfulness must be a finite number in \[0, 1\]/],
    [{ correctness: 1, faithfulness: 0.5, citationSupport: -0.1, passes: true }, /citationSupport must be a finite number in \[0, 1\]/],
    [{ correctness: 1, faithfulness: 0.5, citationSupport: 0.5, passes: 'false' }, /passes must be a boolean/],
    [{ correctness: 1, faithfulness: 0.5, citationSupport: 0.5, passes: false }, /reason must be a string/],
    [{ correctness: 1, faithfulness: 0.5, citationSupport: 0.5, passes: false, reason: 42 }, /reason must be a string/],
  ]

  for (const [parsed, pattern] of invalidCases) {
    assert.throws(
      () => normalizeLlmJudgeResult(parsed),
      pattern,
    )
  }
})

test('buildJudgeEvidencePreview limits evidence count and truncates preview text to 240 chars', () => {
  const evidence = [
    {
      citationId: 1,
      noteId: 'n1',
      chunkId: 'c1',
      preview: 'p'.repeat(300),
      content: 'unused',
    },
    {
      citationId: 2,
      noteId: 'n2',
      chunkId: 'c2',
      content: 'c'.repeat(300),
    },
    ...Array.from({ length: 8 }, (_, index) => ({
      citationId: index + 3,
      noteId: `n${index + 3}`,
      chunkId: `c${index + 3}`,
      preview: 'short',
    })),
  ]

  const preview = buildJudgeEvidencePreview(evidence)

  assert.equal(preview.length, 8)
  assert.equal(preview[0].preview, 'p'.repeat(240))
  assert.equal(preview[1].preview, 'c'.repeat(240))
  assert.deepEqual(preview[0], {
    citationId: 1,
    noteId: 'n1',
    chunkId: 'c1',
    preview: 'p'.repeat(240),
  })
})
