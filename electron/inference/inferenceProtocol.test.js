const { test } = require('node:test')
const assert = require('node:assert')

const {
  REQUEST_TYPES,
  RESPONSE_TYPES,
  validateRequest,
  validateResponse,
} = require('./inferenceProtocol')

test('REQUEST_TYPES 包含 init/embed/rerank/warmup/shutdown', () => {
  assert.deepStrictEqual(
    [...REQUEST_TYPES].sort(),
    ['embed', 'init', 'rerank', 'shutdown', 'warmup'],
  )
})

test('RESPONSE_TYPES 包含 result/error/progress', () => {
  assert.deepStrictEqual([...RESPONSE_TYPES].sort(), ['error', 'progress', 'result'])
})

test('validateRequest: embed 请求合法', () => {
  validateRequest({ requestId: 'r1', type: 'embed', payload: { texts: ['hello'] } })
})

test('validateRequest: 缺 requestId 抛错', () => {
  assert.throws(() => validateRequest({ type: 'embed', payload: { texts: ['hi'] } }), /requestId/)
})

test('validateRequest: 未知 type 抛错', () => {
  assert.throws(
    () => validateRequest({ requestId: 'r1', type: 'unknown', payload: {} }),
    /unknown type/,
  )
})

test('validateRequest: embed 缺 texts 抛错', () => {
  assert.throws(
    () => validateRequest({ requestId: 'r1', type: 'embed', payload: {} }),
    /texts/,
  )
})

test('validateRequest: rerank 必填 query/passages', () => {
  validateRequest({ requestId: 'r1', type: 'rerank', payload: { query: 'q', passages: ['a'] } })
  assert.throws(
    () => validateRequest({ requestId: 'r1', type: 'rerank', payload: { query: 'q' } }),
    /passages/,
  )
})

test('validateResponse: result/error/progress 合法', () => {
  validateResponse({ requestId: 'r1', type: 'result', payload: {} })
  validateResponse({ requestId: 'r1', type: 'error', payload: { message: 'x' } })
  validateResponse({ requestId: 'r1', type: 'progress', payload: { stage: 'init' } })
})

test('validateResponse: error payload 必须有 message', () => {
  assert.throws(
    () => validateResponse({ requestId: 'r1', type: 'error', payload: {} }),
    /message/,
  )
})

test('init: 接受 devicePreference = coreml-auto', () => {
  validateRequest({
    requestId: 'r1',
    type: 'init',
    payload: {
      modelDir: '/tmp',
      embedManifest: { repo: 'a/b', revision: '0', files: [], totalBytes: 0 },
      rerankManifest: { repo: 'a/c', revision: '0', files: [], totalBytes: 0 },
      devicePreference: 'coreml-auto',
    },
  })
})

test('init: 不认识的 devicePreference 抛错', () => {
  assert.throws(() => validateRequest({
    requestId: 'r1',
    type: 'init',
    payload: {
      modelDir: '/tmp',
      embedManifest: {},
      rerankManifest: {},
      devicePreference: 'cuda',
    },
  }), /devicePreference/)
})

test('init: devicePreference 缺省合法', () => {
  validateRequest({
    requestId: 'r1',
    type: 'init',
    payload: {
      modelDir: '/tmp',
      embedManifest: {},
      rerankManifest: {},
    },
  })
})
