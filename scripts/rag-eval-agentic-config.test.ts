import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

const {
  buildJudgeEvidencePreview,
  buildJudgeProfile,
  contentHashFromChunkId,
  createUsageAccumulator,
  normalizeLlmJudgeResult,
  readQuestions,
  resolveAgenticConfig,
  sourceRelFromEvalNoteTitle,
  v3ObservationItemToEvidence,
} = require('./rag-eval-agentic.ts')
function baseEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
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

test('createUsageAccumulator totals every model call and marks missing provider usage', () => {
  const usage = createUsageAccumulator()
  usage.add({ promptTokens: 10, completionTokens: 2, totalTokens: 12 })
  usage.add({ promptTokens: 5, completionTokens: 1, totalTokens: null })
  usage.add(null)
  assert.deepEqual(usage.snapshot(), {
    calls: 3,
    reportedCalls: 2,
    promptTokens: 15,
    completionTokens: 3,
    totalTokens: 18,
    complete: false,
  })
})

test('createUsageAccumulator preserves a forced finalization request in cost accounting', () => {
  const usage = createUsageAccumulator()
  usage.add({
    promptTokens: 30,
    completionTokens: 5,
    totalTokens: 35,
    raw: {
      toolLoop: { inputTokens: 10, outputTokens: 2, totalTokens: 12 },
      finalText: { inputTokens: 20, outputTokens: 3, totalTokens: 23 },
    },
  }, 2)

  assert.deepEqual(usage.snapshot(), {
    calls: 2,
    reportedCalls: 2,
    promptTokens: 30,
    completionTokens: 5,
    totalTokens: 35,
    complete: true,
  })
})

test('contentHashFromChunkId recovers V3 evaluator-only stable anchors without exposing them to the model', () => {
  assert.equal(
    contentHashFromChunkId('note-123:42:0123456789ABCDEF0123456789ABCDEF'),
    '0123456789abcdef0123456789abcdef',
  )
  assert.equal(
    contentHashFromChunkId('note-123:42:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  )
  assert.equal(contentHashFromChunkId('note-123:42:not-a-content-hash'), '')
})

test('sourceRelFromEvalNoteTitle restores fixture provenance only for evaluator evidence', () => {
  assert.equal(
    sourceRelFromEvalNoteTitle('[ObBase Eval] 02_Agent学习/知识/example.md'),
    '02_Agent学习/知识/example.md',
  )
  assert.equal(sourceRelFromEvalNoteTitle('Normal visible note title'), '')
})

test('V3 evaluator evidence uses the frozen note-id provenance when getContext exposes only a visible title', () => {
  const evidence = v3ObservationItemToEvidence({
    citationId: 3,
    noteId: 'note-3',
    noteTitle: 'Visible note title',
    location: 'Section',
    text: 'context text',
    anchor: { chunkId: 'note-3:0007:0123456789abcdef0123456789abcdef' },
  }, {
    getSourceRel: () => '[ObBase Eval] notes/context.md',
  })

  assert.equal(evidence.sourceRel, 'notes/context.md')
  assert.equal(evidence.contentHash, '0123456789abcdef0123456789abcdef')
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
  assert.equal(config.splitManifestPath, 'docs/rag/eval/obbase-agentic-split-manifest.json')
})

test('resolveAgenticConfig allows explicitly disabling the split manifest for other fixtures', () => {
  const config = resolveAgenticConfig(baseEnv({ AIDOC_AGENTIC_SPLIT_MANIFEST: 'none' }))
  assert.equal(config.splitManifestPath, null)
})

test('resolveAgenticConfig uses a global max-step ceiling and ignores the retired budget override', () => {
  const defaultConfig = resolveAgenticConfig(baseEnv())
  const overriddenConfig = resolveAgenticConfig(baseEnv({
    AIDOC_AGENTIC_MAX_STEPS: '9',
    AIDOC_AGENTIC_UNLIMITED_BUDGET: '1',
  }))

  assert.equal(defaultConfig.maxSteps, 6)
  assert.equal(overriddenConfig.maxSteps, 9)
  assert.equal(Object.hasOwn(overriddenConfig, 'unlimitedBudget'), false)
})

test('readQuestions rejects mutations to frozen fixture or development oracle', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aidoc-agentic-freeze-'))
  const fixturePath = path.join(dir, 'fixture.json')
  const oraclePath = path.join(dir, 'oracle.json')
  const manifestPath = path.join(dir, 'manifest.json')
  const fixture = `${JSON.stringify({ records: [{ query: 'q', sourceRel: 'note.md', answerPoints: ['a'] }] })}\n`
  const oracle = `${JSON.stringify({ questions: {} })}\n`
  fs.writeFileSync(fixturePath, fixture)
  fs.writeFileSync(oraclePath, oracle)
  fs.writeFileSync(manifestPath, JSON.stringify({
    sourceFixture: { sha256: crypto.createHash('sha256').update(fixture).digest('hex') },
    developmentOracle: { sha256: crypto.createHash('sha256').update(oracle).digest('hex') },
    holdoutIds: [],
  }))

  assert.equal(readQuestions(fixturePath, oraclePath, manifestPath)[0].evalSplit, 'dev')
  fs.appendFileSync(oraclePath, ' ')
  assert.throws(
    () => readQuestions(fixturePath, oraclePath, manifestPath),
    /development oracle hash mismatch/,
  )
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
