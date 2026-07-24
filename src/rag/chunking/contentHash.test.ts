import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CONTENT_HASH_HEX_LENGTH,
  isCurrentContentHash,
  isLegacyContentHash,
  LEGACY_CONTENT_HASH_HEX_LENGTH,
  stableContentHash,
} from './contentHash'

test('stableContentHash is deterministic and defaults to a 128-bit prefix', () => {
  const first = stableContentHash('alpha')
  const second = stableContentHash('alpha')

  assert.equal(first, second)
  assert.equal(first.length, CONTENT_HASH_HEX_LENGTH)
  assert.notEqual(first, stableContentHash('beta'))
  assert.equal(isCurrentContentHash(first), true)
})

test('stableContentHash respects valid lengths and safely falls back for invalid values', () => {
  assert.equal(stableContentHash('alpha', { length: 12 }).length, 12)
  assert.equal(stableContentHash('alpha', { length: 0 }).length, CONTENT_HASH_HEX_LENGTH)
  assert.equal(stableContentHash('alpha', { length: -1 }).length, CONTENT_HASH_HEX_LENGTH)
})

test('hash-version guards only accept their exact hexadecimal formats', () => {
  const legacy = 'abcd1234'

  assert.equal(legacy.length, LEGACY_CONTENT_HASH_HEX_LENGTH)
  assert.equal(isLegacyContentHash(legacy), true)
  assert.equal(isCurrentContentHash(legacy), false)
  assert.equal(isLegacyContentHash('not-a-hex'), false)
  assert.equal(isCurrentContentHash(null), false)
})
