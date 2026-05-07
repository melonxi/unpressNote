const test = require('node:test')
const assert = require('node:assert/strict')

const { tokenize } = require('./bigramTokenizer')

test('returns empty array for empty input', () => {
  assert.deepEqual(tokenize(''), [])
  assert.deepEqual(tokenize('   '), [])
  assert.deepEqual(tokenize('，。!?'), [])
})

test('lowercases and word-splits ASCII tokens preserving _ and -', () => {
  assert.deepEqual(tokenize('A B-c_d'), ['a', 'b-c_d'])
  assert.deepEqual(tokenize('Ollama BGE-M3 v1.0'), ['ollama', 'bge-m3', 'v1', '0'])
})

test('emits overlapping bigrams for CJK runs', () => {
  assert.deepEqual(tokenize('向量数据库'), ['向量', '量数', '数据', '据库'])
})

test('emits a unigram for a single CJK character run', () => {
  assert.deepEqual(tokenize('A 一 B'), ['a', '一', 'b'])
})

test('mixes CJK bigrams and ASCII tokens', () => {
  assert.deepEqual(
    tokenize('当前项目用 Ollama bge-m3 接入'),
    ['当前', '前项', '项目', '目用', 'ollama', 'bge-m3', '接入'],
  )
})

test('hiragana and katakana act as separators (not indexed)', () => {
  assert.deepEqual(tokenize('A の B'), ['a', 'b'])
  assert.deepEqual(tokenize('テスト'), [])
})

test('does not produce tokens spanning whitespace or punctuation', () => {
  assert.deepEqual(tokenize('foo, bar'), ['foo', 'bar'])
  assert.deepEqual(tokenize('一  二'), ['一', '二'])
})
