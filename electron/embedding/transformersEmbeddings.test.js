const { test } = require('node:test')
const assert = require('node:assert')

const {
  createTransformersEmbeddings,
  normalizeTransformersEmbeddingConfig,
  DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG,
} = require('./transformersEmbeddings')

function mockClient() {
  return {
    embed: async (texts) => ({ vectors: texts.map((_, i) => [i, i + 1, i + 2, i + 3]), dim: 4, ms: 1 }),
  }
}

test('normalize: 缺失字段填默认', () => {
  const n = normalizeTransformersEmbeddingConfig(null)
  assert.strictEqual(n.interfaceType, 'transformers')
  assert.strictEqual(n.model, DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG.model)
  assert.strictEqual(n.dtype, 'q8')
})

test('normalize: legacy ollama config 自动转写', () => {
  const n = normalizeTransformersEmbeddingConfig({ interfaceType: 'ollama', model: 'bge-m3', baseUrl: 'http://x' })
  assert.strictEqual(n.interfaceType, 'transformers')
  assert.strictEqual(n.model, 'bge-m3')
  assert.strictEqual(n.baseUrl, undefined)
})

test('normalize: 不允许其它 interfaceType', () => {
  assert.throws(
    () => normalizeTransformersEmbeddingConfig({ interfaceType: 'openai' }),
    /interfaceType/,
  )
})

test('embedQuery 返回一维 vector', async () => {
  const e = createTransformersEmbeddings(null, { inferenceClient: mockClient() })
  const v = await e.embedQuery('hi')
  assert.deepStrictEqual(v, [0, 1, 2, 3])
})

test('embedDocuments 返回二维 vector', async () => {
  const e = createTransformersEmbeddings(null, { inferenceClient: mockClient() })
  const m = await e.embedDocuments(['a', 'b'])
  assert.strictEqual(m.length, 2)
  assert.strictEqual(m[0].length, 4)
})

test('embedDocuments 非数组抛错', async () => {
  const e = createTransformersEmbeddings(null, { inferenceClient: mockClient() })
  await assert.rejects(e.embedDocuments('x'), /array of strings/)
})

test('config 字段：返回 normalize 后的 config', () => {
  const e = createTransformersEmbeddings({ model: 'bge-m3' }, { inferenceClient: mockClient() })
  assert.strictEqual(e.config.interfaceType, 'transformers')
  assert.strictEqual(e.config.model, 'bge-m3')
})

test('normalize: 透传 revision 字段（来自 caller）', () => {
  const n = normalizeTransformersEmbeddingConfig({
    interfaceType: 'transformers',
    model: 'bge-m3',
    dtype: 'q8',
    revision: '4de13258303883538bd53b696b452bf8099f0858',
  })
  assert.strictEqual(n.revision, '4de13258303883538bd53b696b452bf8099f0858')
})

test('normalize: revision 缺失时返回 "unknown"', () => {
  const n = normalizeTransformersEmbeddingConfig({ model: 'bge-m3' })
  assert.strictEqual(n.revision, 'unknown')
})
