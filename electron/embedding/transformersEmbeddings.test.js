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

function countingClient() {
  const calls = []
  return {
    calls,
    embed: async (texts) => {
      calls.push([...texts])
      return { vectors: texts.map((_, i) => [i, i + 1, i + 2, i + 3]), dim: 4, ms: 1 }
    },
  }
}

test('embedQuery: 同一文本第二次命中 cache，client.embed 只调一次', async () => {
  const client = countingClient()
  const e = createTransformersEmbeddings(
    { revision: 'r1' },
    { inferenceClient: client },
  )
  const v1 = await e.embedQuery('hello')
  const v2 = await e.embedQuery('hello')
  assert.deepStrictEqual(v1, v2)
  assert.strictEqual(client.calls.length, 1)
})

test('embedQuery: normalize 后等价的不同输入命中同一 cache entry', async () => {
  const client = countingClient()
  const e = createTransformersEmbeddings(
    { revision: 'r1' },
    { inferenceClient: client },
  )
  await e.embedQuery('  hello   world ')
  await e.embedQuery('hello world')
  assert.strictEqual(client.calls.length, 1)
})

test('embedQuery: revision 不同 → cache key 不冲突', async () => {
  const client = countingClient()
  const e1 = createTransformersEmbeddings({ revision: 'r1' }, { inferenceClient: client })
  const e2 = createTransformersEmbeddings({ revision: 'r2' }, { inferenceClient: client })
  await e1.embedQuery('hello')
  await e2.embedQuery('hello')
  assert.strictEqual(client.calls.length, 2)
})

test('embedQuery: EMBED_QUERY_CACHE_DISABLE=1 关闭 cache', async () => {
  const prev = process.env.EMBED_QUERY_CACHE_DISABLE
  process.env.EMBED_QUERY_CACHE_DISABLE = '1'
  try {
    const client = countingClient()
    const e = createTransformersEmbeddings({ revision: 'r1' }, { inferenceClient: client })
    await e.embedQuery('hello')
    await e.embedQuery('hello')
    assert.strictEqual(client.calls.length, 2)
  } finally {
    if (prev === undefined) delete process.env.EMBED_QUERY_CACHE_DISABLE
    else process.env.EMBED_QUERY_CACHE_DISABLE = prev
  }
})

test('embedDocuments: 不走 cache（不影响调用次数）', async () => {
  const client = countingClient()
  const e = createTransformersEmbeddings({ revision: 'r1' }, { inferenceClient: client })
  await e.embedDocuments(['a', 'b'])
  await e.embedDocuments(['a', 'b'])
  assert.strictEqual(client.calls.length, 2)
})

test('embedQuery: cache 返回拷贝（防御写）', async () => {
  const client = countingClient()
  const e = createTransformersEmbeddings({ revision: 'r1' }, { inferenceClient: client })
  const v1 = await e.embedQuery('hello')
  v1[0] = 999
  const v2 = await e.embedQuery('hello')
  assert.notStrictEqual(v2[0], 999)
})

test('getDiagnostics: 暴露 cache stats', async () => {
  const client = countingClient()
  const e = createTransformersEmbeddings({ revision: 'r1' }, { inferenceClient: client })
  await e.embedQuery('hello')
  await e.embedQuery('hello')
  const diag = e.getDiagnostics()
  assert.strictEqual(diag.cache.hits, 1)
  assert.strictEqual(diag.cache.misses, 1)
  assert.strictEqual(diag.cache.size, 1)
})
