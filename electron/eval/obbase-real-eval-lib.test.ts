const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  applyEvalUserDataOverride,
  resolveObbaseRealEvalConfig,
  scanObbaseCorpus,
} = require('./obbase-real-eval-lib')

test('resolveObbaseRealEvalConfig returns disabled outside obbase-real mode', () => {
  const config = resolveObbaseRealEvalConfig({})
  assert.equal(config.mode, 'disabled')
  assert.equal(config.enabled, false)
})

test('resolveObbaseRealEvalConfig requires vault and phase1 report in eval mode', () => {
  assert.throws(
    () => resolveObbaseRealEvalConfig({ AIDOC_EVAL_MODE: 'obbase-real' }),
    /AIDOC_OBBASE_DIR is required/,
  )
  assert.throws(
    () => resolveObbaseRealEvalConfig({
      AIDOC_EVAL_MODE: 'obbase-real',
      AIDOC_OBBASE_DIR: '/tmp/ObBase',
    }),
    /AIDOC_OBBASE_PHASE1_REPORT is required/,
  )
})

test('applyEvalUserDataOverride sets userData before singleton stores initialize', () => {
  const calls = []
  const appLike = {
    setPath(name, value) {
      calls.push({ name, value })
    },
  }

  const result = applyEvalUserDataOverride(appLike, {
    AIDOC_EVAL_MODE: 'obbase-real',
    AIDOC_OBBASE_DIR: '/tmp/ObBase',
    AIDOC_OBBASE_PHASE1_REPORT: '/tmp/phase1.json',
    AIDOC_EVAL_USER_DATA_DIR: '/tmp/unpressnote-obbase-real',
  })

  assert.equal(result, '/tmp/unpressnote-obbase-real')
  assert.deepEqual(calls, [{ name: 'userData', value: '/tmp/unpressnote-obbase-real' }])
})

test('resolveObbaseRealEvalConfig parses diagnostic k values', () => {
  const base = {
    AIDOC_EVAL_MODE: 'obbase-real',
    AIDOC_OBBASE_DIR: '/tmp/ObBase',
    AIDOC_OBBASE_PHASE1_REPORT: '/tmp/phase1.json',
  }

  assert.deepEqual(resolveObbaseRealEvalConfig(base).diagnosticKValues, [5, 10, 20])
  assert.deepEqual(
    resolveObbaseRealEvalConfig({
      ...base,
      AIDOC_OBBASE_REAL_K_VALUES: '3, 7, nope, 7, 15',
    }).diagnosticKValues,
    [3, 7, 15],
  )
})

test('resolveObbaseRealEvalConfig parses reuse index mode', () => {
  const config = resolveObbaseRealEvalConfig({
    AIDOC_EVAL_MODE: 'obbase-real',
    AIDOC_OBBASE_DIR: '/tmp/ObBase',
    AIDOC_OBBASE_PHASE1_REPORT: '/tmp/phase1.json',
    AIDOC_OBBASE_REAL_REUSE_INDEX: '1',
  })

  assert.equal(config.reuseExistingIndex, true)
})

test('resolveObbaseRealEvalConfig parses refresh index metadata mode', () => {
  const config = resolveObbaseRealEvalConfig({
    AIDOC_EVAL_MODE: 'obbase-real',
    AIDOC_OBBASE_DIR: '/vault',
    AIDOC_OBBASE_PHASE1_REPORT: '/phase1.json',
    AIDOC_OBBASE_REAL_REUSE_INDEX: '1',
    AIDOC_OBBASE_REAL_REFRESH_INDEX_METADATA: '1',
  })

  assert.equal(config.reuseExistingIndex, true)
  assert.equal(config.refreshIndexMetadata, true)
})

test('resolveObbaseRealEvalConfig parses deterministic query mode', () => {
  const config = resolveObbaseRealEvalConfig({
    AIDOC_EVAL_MODE: 'obbase-real',
    AIDOC_OBBASE_DIR: '/tmp/ObBase',
    AIDOC_OBBASE_PHASE1_REPORT: '/tmp/phase1.json',
    AIDOC_OBBASE_REAL_DETERMINISTIC_QUERIES: '1',
  })

  assert.equal(config.deterministicQueries, true)
})

test('resolveObbaseRealEvalConfig parses query-only deterministic query mode', () => {
  const config = resolveObbaseRealEvalConfig({
    AIDOC_EVAL_MODE: 'obbase-real',
    AIDOC_OBBASE_DIR: '/tmp/ObBase',
    AIDOC_OBBASE_PHASE1_REPORT: '/tmp/phase1.json',
    AIDOC_OBBASE_REAL_DETERMINISTIC_QUERY_MODE: 'query-only',
  })

  assert.equal(config.deterministicQueries, true)
  assert.equal(config.deterministicQueryMode, 'query-only')
})

test('resolveObbaseRealEvalConfig parses metadata catalog query mode', () => {
  const config = resolveObbaseRealEvalConfig({
    AIDOC_EVAL_MODE: 'obbase-real',
    AIDOC_OBBASE_DIR: '/tmp/ObBase',
    AIDOC_OBBASE_PHASE1_REPORT: '/tmp/phase1.json',
    AIDOC_OBBASE_REAL_DETERMINISTIC_QUERY_MODE: 'metadata-catalog',
  })

  assert.equal(config.deterministicQueries, true)
  assert.equal(config.deterministicQueryMode, 'metadata-catalog')
})

test('resolveObbaseRealEvalConfig parses metadata prior mode', () => {
  const config = resolveObbaseRealEvalConfig({
    AIDOC_EVAL_MODE: 'obbase-real',
    AIDOC_OBBASE_DIR: '/tmp/ObBase',
    AIDOC_OBBASE_PHASE1_REPORT: '/tmp/phase1.json',
    AIDOC_OBBASE_REAL_DETERMINISTIC_QUERY_MODE: 'metadata-prior',
  })

  assert.equal(config.deterministicQueries, true)
  assert.equal(config.deterministicQueryMode, 'metadata-prior')
})

test('scanObbaseCorpus keeps real markdown notes and drops junk/short files', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'obbase-real-eval-'))
  fs.mkdirSync(path.join(root, '02_Agent学习'), { recursive: true })
  fs.mkdirSync(path.join(root, '模板'), { recursive: true })

  fs.writeFileSync(
    path.join(root, '02_Agent学习', 'RAG 实战.md'),
    '# RAG\n' + 'a'.repeat(240),
  )
  fs.writeFileSync(
    path.join(root, '模板', '项目复盘模板.md'),
    '# 模板\n' + 'b'.repeat(500),
  )
  fs.writeFileSync(
    path.join(root, '02_Agent学习', '短笔记.md'),
    '# 短\nok',
  )

  const corpus = scanObbaseCorpus(root, { maxCharsPerNote: 12000 })

  assert.equal(corpus.length, 1)
  assert.equal(corpus[0].rel, '02_Agent学习/RAG 实战.md')
  assert.match(corpus[0].rawMarkdown, /# RAG/)
})
