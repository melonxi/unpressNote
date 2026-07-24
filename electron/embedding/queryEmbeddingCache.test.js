const { test } = require('node:test')
const assert = require('node:assert')

const { createQueryEmbeddingCache } = require('./queryEmbeddingCache')

test('get on empty returns null', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 4 })
  assert.strictEqual(c.get('k1'), null)
})

test('set then get returns value', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 4 })
  const v = [1, 2, 3]
  c.set('k1', v)
  assert.strictEqual(c.get('k1'), v)
})

test('LRU 驱逐：超出 maxEntries 时丢最旧', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 3 })
  c.set('a', [1])
  c.set('b', [2])
  c.set('c', [3])
  c.set('d', [4]) // 触发 evict 'a'
  assert.strictEqual(c.get('a'), null)
  assert.deepStrictEqual(c.get('b'), [2])
  assert.deepStrictEqual(c.get('c'), [3])
  assert.deepStrictEqual(c.get('d'), [4])
})

test('LRU 命中后提到末尾，下次 evict 跳过它', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 3 })
  c.set('a', [1])
  c.set('b', [2])
  c.set('c', [3])
  c.get('a') // 'a' 现在是最新
  c.set('d', [4]) // 应当 evict 'b'，不是 'a'
  assert.deepStrictEqual(c.get('a'), [1])
  assert.strictEqual(c.get('b'), null)
})

test('set 同 key 覆盖并提到末尾', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 3 })
  c.set('a', [1])
  c.set('b', [2])
  c.set('a', [9]) // 覆盖 + 提末尾
  c.set('c', [3])
  c.set('d', [4]) // 应当 evict 'b'
  assert.deepStrictEqual(c.get('a'), [9])
  assert.strictEqual(c.get('b'), null)
})

test('stats: hits/misses counted on get; set only stores', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 2 })
  c.set('a', [1])
  c.set('b', [2])
  assert.strictEqual(c.stats().misses, 0)
  c.get('a')                // hits=1
  c.get('nope')             // misses=1
  c.set('c', [3])           // evictions=1
  c.get('c')                // hits=2
  const s = c.stats()
  assert.strictEqual(s.hits, 2)
  assert.strictEqual(s.misses, 1)
  assert.strictEqual(s.evictions, 1)
  assert.strictEqual(s.size, 2)
})

test('clear: 清空全部 + 不重置 hits/misses 计数', () => {
  const c = createQueryEmbeddingCache({ maxEntries: 4 })
  c.set('a', [1])
  c.get('a')
  c.clear()
  assert.strictEqual(c.get('a'), null)
  const s = c.stats()
  assert.strictEqual(s.size, 0)
  assert.strictEqual(s.hits, 1) // 历史 hit 计数保留
})

test('默认 maxEntries 为 256', () => {
  const c = createQueryEmbeddingCache({})
  for (let i = 0; i < 256; i++) c.set(`k${i}`, [i])
  assert.strictEqual(c.stats().size, 256)
  c.set('k256', [256]) // 触发 evict
  assert.strictEqual(c.stats().evictions, 1)
  assert.strictEqual(c.stats().size, 256)
})
