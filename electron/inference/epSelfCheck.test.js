const { test } = require('node:test')
const assert = require('node:assert')

const {
  EMBED_SELFCHECK_TEXT,
  RERANK_SELFCHECK_QUERY,
  RERANK_SELFCHECK_PASSAGES,
  EMBED_COSINE_THRESHOLD,
  RERANK_ABS_DIFF_THRESHOLD,
  compareEmbedSelfCheck,
  compareRerankSelfCheck,
} = require('./epSelfCheck')

test('常量导出齐全', () => {
  assert.strictEqual(typeof EMBED_SELFCHECK_TEXT, 'string')
  assert.ok(EMBED_SELFCHECK_TEXT.length > 0)
  assert.strictEqual(typeof RERANK_SELFCHECK_QUERY, 'string')
  assert.ok(Array.isArray(RERANK_SELFCHECK_PASSAGES))
  assert.strictEqual(EMBED_COSINE_THRESHOLD, 0.999)
  assert.strictEqual(RERANK_ABS_DIFF_THRESHOLD, 5e-3)
})

test('compareEmbedSelfCheck: 完全相同向量 cosine = 1，pass', () => {
  const v = [0.1, 0.2, 0.3, 0.4]
  const res = compareEmbedSelfCheck(v, v)
  assert.strictEqual(res.pass, true)
  assert.ok(res.cosine > 0.9999)
})

test('compareEmbedSelfCheck: 极度偏离向量 fail', () => {
  const a = [1, 0, 0, 0]
  const b = [0, 1, 0, 0]
  const res = compareEmbedSelfCheck(a, b)
  assert.strictEqual(res.pass, false)
  assert.ok(res.cosine < 0.5)
})

test('compareRerankSelfCheck: 完全相同 logits pass', () => {
  const res = compareRerankSelfCheck([0.42, -0.13], [0.42, -0.13])
  assert.strictEqual(res.pass, true)
  assert.strictEqual(res.maxAbsDiff, 0)
})

test('compareRerankSelfCheck: 差值超过阈值 fail', () => {
  const res = compareRerankSelfCheck([0.42, -0.13], [0.5, -0.13])
  assert.strictEqual(res.pass, false)
  assert.ok(res.maxAbsDiff > 5e-3)
})

test('compareRerankSelfCheck: 长度不一致直接 fail', () => {
  const res = compareRerankSelfCheck([0.42], [0.42, 0.1])
  assert.strictEqual(res.pass, false)
})
