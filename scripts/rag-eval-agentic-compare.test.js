const test = require('node:test')
const assert = require('node:assert/strict')

const { resolveConfig } = require('./rag-eval-agentic-compare')

test('resolveConfig requires adaptive and baseline reports', () => {
  assert.throws(() => resolveConfig({}), /ADAPTIVE_REPORT/)
  assert.throws(
    () => resolveConfig({ AIDOC_AGENTIC_COMPARE_ADAPTIVE_REPORT: 'a.json' }),
    /BASELINE_REPORT/,
  )
  assert.deepEqual(resolveConfig({
    AIDOC_AGENTIC_COMPARE_ADAPTIVE_REPORT: 'a.json',
    AIDOC_AGENTIC_COMPARE_BASELINE_REPORT: 'b.json',
    AIDOC_AGENTIC_COMPARE_OUTPUT: 'out.json',
  }), {
    adaptivePath: 'a.json',
    baselinePath: 'b.json',
    outputPath: 'out.json',
  })
})
