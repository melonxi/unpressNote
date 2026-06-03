const { test } = require('node:test')
const assert = require('node:assert')

const { DEFAULT_MODEL_ID, createCrossEncoderScoreFn } = require('./crossEncoderModel')

function mockClient(scores) {
  return {
    rerank: async ({ query, passages }) => ({ scores: scores ?? passages.map(() => 0.42), ms: 1 }),
  }
}

test('DEFAULT_MODEL_ID points to the smaller BGE base reranker', () => {
  assert.strictEqual(DEFAULT_MODEL_ID, 'onnx-community/bge-reranker-base-ONNX')
})

test('单条 passage：返回单个 number', async () => {
  const fn = createCrossEncoderScoreFn({ inferenceClient: mockClient([0.9]) })
  const s = await fn({ query: 'q', passage: 'p' })
  assert.strictEqual(s, 0.9)
})

test('批量 passages：返回数组', async () => {
  const fn = createCrossEncoderScoreFn({ inferenceClient: mockClient([0.1, 0.5, 0.9]) })
  const s = await fn({ query: 'q', passages: ['a', 'b', 'c'] })
  assert.deepStrictEqual(s, [0.1, 0.5, 0.9])
})

test('client 返回空 scores → 0', async () => {
  const fn = createCrossEncoderScoreFn({ inferenceClient: { rerank: async () => ({ scores: [] }) } })
  const s = await fn({ query: 'q', passage: 'p' })
  assert.strictEqual(s, 0)
})
