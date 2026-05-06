const test = require('node:test')
const assert = require('node:assert/strict')

const {
  createOllamaEmbeddings,
  normalizeOllamaEmbeddingConfig,
} = require('./ollamaEmbeddings')

test('normalizeOllamaEmbeddingConfig returns default Ollama config when missing', () => {
  assert.deepEqual(normalizeOllamaEmbeddingConfig(), {
    interfaceType: 'ollama',
    model: 'bge-m3',
    baseUrl: 'http://localhost:11434',
  })
})

test('normalizeOllamaEmbeddingConfig rejects non-Ollama providers', () => {
  assert.throws(
    () => normalizeOllamaEmbeddingConfig({ interfaceType: 'openai', model: 'text-embedding-3-small' }),
    /Only Ollama embeddings are supported for RAG indexing/,
  )
})

test('normalizeOllamaEmbeddingConfig accepts nested Ollama profile shape', () => {
  assert.deepEqual(normalizeOllamaEmbeddingConfig({
    interfaceType: 'ollama',
    ollama: {
      model: 'nomic-embed-text',
      baseUrl: 'http://127.0.0.1:11434',
    },
  }), {
    interfaceType: 'ollama',
    model: 'nomic-embed-text',
    baseUrl: 'http://127.0.0.1:11434',
  })
})

test('embedQuery returns the first vector from /api/embed response', async () => {
  const calls = []
  const embeddings = createOllamaEmbeddings({
    interfaceType: 'ollama',
    model: 'bge-m3',
    baseUrl: 'http://localhost:11434',
  }, {
    fetch: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) })
      return {
        ok: true,
        json: async () => ({ embeddings: [[0.1, 0.2, 0.3]] }),
      }
    },
  })

  const vector = await embeddings.embedQuery('测试文本')

  assert.deepEqual(vector, [0.1, 0.2, 0.3])
  assert.deepEqual(calls, [{
    url: 'http://localhost:11434/api/embed',
    body: { model: 'bge-m3', input: '测试文本' },
  }])
})

test('embedDocuments returns vectors in input order', async () => {
  const embeddings = createOllamaEmbeddings(null, {
    fetch: async () => ({
      ok: true,
      json: async () => ({ embeddings: [[1, 2], [3, 4]] }),
    }),
  })

  const vectors = await embeddings.embedDocuments(['a', 'b'])

  assert.deepEqual(vectors, [[1, 2], [3, 4]])
})

test('embedQuery supports legacy /api/embeddings response shape', async () => {
  const embeddings = createOllamaEmbeddings(null, {
    fetch: async () => ({
      ok: true,
      json: async () => ({ embedding: [7, 8, 9] }),
    }),
  })

  assert.deepEqual(await embeddings.embedQuery('hello'), [7, 8, 9])
})

test('Ollama HTTP errors include model and base URL context', async () => {
  const embeddings = createOllamaEmbeddings({
    interfaceType: 'ollama',
    model: 'missing-model',
    baseUrl: 'http://localhost:11434',
  }, {
    fetch: async () => ({
      ok: false,
      status: 404,
      text: async () => 'model not found',
    }),
  })

  await assert.rejects(
    () => embeddings.embedQuery('hello'),
    /Ollama embedding request failed.*missing-model.*http:\/\/localhost:11434.*404.*model not found/,
  )
})

test('flat embeddings response rejects as malformed', async () => {
  const embeddings = createOllamaEmbeddings(null, {
    fetch: async () => ({
      ok: true,
      json: async () => ({ embeddings: [0.1, 0.2] }),
    }),
  })

  await assert.rejects(
    () => embeddings.embedQuery('hello'),
    /Ollama embedding response.*valid vector/,
  )
})

test('extra embeddings reject when vector count does not match inputs', async () => {
  const embeddings = createOllamaEmbeddings(null, {
    fetch: async () => ({
      ok: true,
      json: async () => ({ embeddings: [[1, 2], [3, 4], [5, 6]] }),
    }),
  })

  await assert.rejects(
    () => embeddings.embedDocuments(['a', 'b']),
    /Ollama returned 3 embeddings for 2 inputs/,
  )
})

test('non-numeric vector values reject as malformed', async () => {
  const embeddings = createOllamaEmbeddings(null, {
    fetch: async () => ({
      ok: true,
      json: async () => ({ embeddings: [[1, 'not-a-number']] }),
    }),
  })

  await assert.rejects(
    () => embeddings.embedQuery('hello'),
    /Ollama embedding response.*finite numbers/,
  )
})

test('network errors include model and base URL context', async () => {
  const embeddings = createOllamaEmbeddings({
    interfaceType: 'ollama',
    model: 'bge-m3',
    baseUrl: 'http://localhost:11434',
  }, {
    fetch: async () => {
      throw new Error('connect ECONNREFUSED')
    },
  })

  await assert.rejects(
    () => embeddings.embedDocuments(['a', 'b']),
    /Ollama embedding request failed.*bge-m3.*http:\/\/localhost:11434.*2 inputs.*connect ECONNREFUSED/,
  )
})

test('invalid JSON errors include model and base URL context', async () => {
  const embeddings = createOllamaEmbeddings({
    interfaceType: 'ollama',
    model: 'bge-m3',
    baseUrl: 'http://localhost:11434',
  }, {
    fetch: async () => ({
      ok: true,
      json: async () => {
        throw new SyntaxError('Unexpected token')
      },
    }),
  })

  await assert.rejects(
    () => embeddings.embedQuery('hello'),
    /Ollama embedding response parse failed.*bge-m3.*http:\/\/localhost:11434.*1 input.*Unexpected token/,
  )
})
