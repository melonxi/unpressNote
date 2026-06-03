const { test } = require('node:test')
const assert = require('node:assert')

const manifest = require('./modelManifest')

test('manifest 包含 embed 和 rerank 两个 entry', () => {
  assert.ok(manifest.embed, 'missing embed')
  assert.ok(manifest.rerank, 'missing rerank')
})

test('rerank manifest uses smaller BGE base ONNX model', () => {
  assert.strictEqual(manifest.rerank.repo, 'onnx-community/bge-reranker-base-ONNX')
})

test('每个 entry 的字段齐全', () => {
  for (const key of ['embed', 'rerank']) {
    const m = manifest[key]
    assert.strictEqual(typeof m.repo, 'string', `${key}.repo`)
    assert.match(m.revision, /^[a-f0-9]{40}$/, `${key}.revision 必须是 40 位 commit sha`)
    assert.strictEqual(m.dtype, 'q8', `${key}.dtype`)
    assert.ok(Array.isArray(m.files) && m.files.length >= 3, `${key}.files`)
    assert.ok(typeof m.totalBytes === 'number' && m.totalBytes > 0, `${key}.totalBytes`)
    for (const f of m.files) {
      assert.strictEqual(typeof f.name, 'string')
      assert.match(f.sha256, /^[a-f0-9]{64}$/, `${f.name} sha256`)
      assert.ok(typeof f.bytes === 'number' && f.bytes > 0, `${f.name} bytes`)
    }
  }
})

test('totalBytes 等于所有 files.bytes 之和', () => {
  for (const key of ['embed', 'rerank']) {
    const m = manifest[key]
    const sum = m.files.reduce((acc, f) => acc + f.bytes, 0)
    assert.strictEqual(sum, m.totalBytes, `${key}.totalBytes 不一致`)
  }
})
