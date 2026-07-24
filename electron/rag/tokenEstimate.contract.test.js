const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const cjs = require('./tokenEstimate')

test('CJS and ESM tokenEstimate mirrors stay in lockstep', async () => {
  const esmPath = path.join(__dirname, '../../src/rag/chunking/tokenEstimate.js')
  const esm = await import(pathToFileURL(esmPath).href)

  const samples = [
    '',
    'hello world',
    '12345678',
    '中文测试',
    '中文 embedding 混合 text 123',
    'a'.repeat(100),
    '测'.repeat(100),
  ]

  for (const sample of samples) {
    assert.equal(
      cjs.estimateTokens(sample),
      esm.estimateTokens(sample),
      `estimateTokens mismatch for ${JSON.stringify(sample.slice(0, 20))}`,
    )
    assert.equal(
      cjs.estimateTokens(sample, { profile: 'generation' }),
      esm.estimateTokens(sample, { profile: 'generation' }),
    )
  }

  assert.equal(cjs.maxScanCharsForTokenBudget(100), esm.maxScanCharsForTokenBudget(100))
  assert.equal(cjs.minCharsForTokenBudget(100), esm.minCharsForTokenBudget(100))
})
