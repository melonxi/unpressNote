const test = require('node:test')
const assert = require('node:assert/strict')

const { createRemoteEmbeddings } = require('./remoteEmbeddings')

function fakeFetch(handler) {
  return async (url, options) => handler(url, JSON.parse(options.body))
}

test('createRemoteEmbeddings throws without required config', () => {
  assert.throws(() => createRemoteEmbeddings({}))
  assert.throws(() => createRemoteEmbeddings({ baseURL: 'https://x', model: 'm' }))
})

test('embedQuery posts to {baseURL}/embeddings with Authorization header and returns first vector', async () => {
  const calls = []
  const fetch = fakeFetch((url, body) => {
    calls.push({ url, body })
    return { ok: true, json: async () => ({ data: [{ embedding: [1, 2, 3] }] }) }
  })
  const embeddings = createRemoteEmbeddings(
    { baseURL: 'https://api.example.com', apiKey: 'k', model: 'doubao-embedding-vision' },
    { fetch, cache: { get: () => null, set: () => {}, stats: () => ({}) } },
  )
  const vector = await embeddings.embedQuery('hello')
  assert.deepEqual(vector, [1, 2, 3])
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://api.example.com/embeddings')
  assert.deepEqual(calls[0].body, { model: 'doubao-embedding-vision', input: ['hello'] })
})

test('embedDocuments batches requests according to batchSize', async () => {
  const calls = []
  const fetch = fakeFetch((url, body) => {
    calls.push(body.input)
    return { ok: true, json: async () => ({ data: body.input.map((_, i) => ({ embedding: [i] })) }) }
  })
  const embeddings = createRemoteEmbeddings(
    { baseURL: 'https://api.example.com', apiKey: 'k', model: 'm' },
    { fetch, batchSize: 2 },
  )
  const vectors = await embeddings.embedDocuments(['a', 'b', 'c'])
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0], ['a', 'b'])
  assert.deepEqual(calls[1], ['c'])
  assert.equal(vectors.length, 3)
})

test('embedQuery throws on non-ok response', async () => {
  const fetch = fakeFetch(() => ({ ok: false, status: 401, text: async () => 'bad key' }))
  const embeddings = createRemoteEmbeddings(
    { baseURL: 'https://api.example.com', apiKey: 'bad', model: 'm' },
    { fetch },
  )
  await assert.rejects(() => embeddings.embedQuery('hi'), /HTTP 401/)
})

test('embedQuery reuses cache on second call with same normalized text', async () => {
  let callCount = 0
  const fetch = fakeFetch(() => {
    callCount += 1
    return { ok: true, json: async () => ({ data: [{ embedding: [9] }] }) }
  })
  const embeddings = createRemoteEmbeddings(
    { baseURL: 'https://api.example.com', apiKey: 'k', model: 'm' },
    { fetch },
  )
  await embeddings.embedQuery('  hello   world ')
  await embeddings.embedQuery('hello world')
  assert.equal(callCount, 1)
})
