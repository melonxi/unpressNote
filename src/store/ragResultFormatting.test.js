import test from 'node:test'
import assert from 'node:assert/strict'

import { formatRagResultForDisplay } from './ragResultFormatting.js'

test('formatRagResultForDisplay handles null keyword scores', () => {
  const line = formatRagResultForDisplay([
    { pageContent: 'BM25 keyword-only result' },
    null,
  ])

  assert.equal(line, '[Score: n/a] BM25 keyword-only result')
})

test('formatRagResultForDisplay formats numeric scores to four decimals', () => {
  const line = formatRagResultForDisplay([
    { pageContent: 'vector result' },
    0.123456,
  ])

  assert.equal(line, '[Score: 0.1235] vector result')
})
