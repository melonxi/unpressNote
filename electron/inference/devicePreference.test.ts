const test = require('node:test')
const assert = require('node:assert')

const {
  resolveRerankMaxLength,
  resolveRerankDevicePreference,
} = require('./devicePreference')

test('resolveRerankDevicePreference defaults rerank device to cpu', () => {
  assert.strictEqual(resolveRerankDevicePreference({ env: {}, platform: 'darwin' }), 'cpu')
})

test('resolveRerankDevicePreference rejects coreml-auto', () => {
  assert.throws(
    () => resolveRerankDevicePreference({
      env: { AIDOC_RERANK_DEVICE: 'coreml-auto' },
      platform: 'darwin',
    }),
    /AIDOC_RERANK_DEVICE/,
  )
})

test('resolveRerankDevicePreference rejects explicit coreml', () => {
  assert.throws(
    () => resolveRerankDevicePreference({ env: { AIDOC_RERANK_DEVICE: 'coreml' }, platform: 'darwin' }),
    /AIDOC_RERANK_DEVICE/,
  )
})

test('resolveRerankDevicePreference accepts explicit cpu', () => {
  assert.strictEqual(
    resolveRerankDevicePreference({ env: { AIDOC_RERANK_DEVICE: 'cpu' }, platform: 'darwin' }),
    'cpu',
  )
})

test('resolveRerankDevicePreference rejects unknown values', () => {
  assert.throws(
    () => resolveRerankDevicePreference({ env: { AIDOC_RERANK_DEVICE: 'cuda' }, platform: 'darwin' }),
    /AIDOC_RERANK_DEVICE/,
  )
})

test('resolveRerankMaxLength defaults to 256 for cpu', () => {
  assert.strictEqual(resolveRerankMaxLength({ env: {}, rerankDevice: 'cpu' }), 256)
})

test('resolveRerankMaxLength accepts explicit env override', () => {
  assert.strictEqual(
    resolveRerankMaxLength({
      env: { AIDOC_RERANK_MAX_LENGTH: '384' },
      rerankDevice: 'cpu',
    }),
    384,
  )
})

test('resolveRerankMaxLength rejects invalid env override', () => {
  assert.throws(
    () => resolveRerankMaxLength({
      env: { AIDOC_RERANK_MAX_LENGTH: '0' },
      rerankDevice: 'cpu',
    }),
    /AIDOC_RERANK_MAX_LENGTH/,
  )
})
