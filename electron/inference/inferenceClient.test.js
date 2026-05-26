const { test } = require('node:test')
const assert = require('node:assert')
const EventEmitter = require('node:events')

const { createInferenceClient } = require('./inferenceClient')

function fakeWorker() {
  const w = new EventEmitter()
  w.postMessage = (msg) => {
    queueMicrotask(() => {
      if (msg.type === 'init') {
        w.emit('message', { requestId: msg.requestId, type: 'result', payload: { ready: true } })
      } else if (msg.type === 'embed') {
        w.emit('message', {
          requestId: msg.requestId,
          type: 'result',
          payload: { vectors: msg.payload.texts.map(() => [1, 2, 3]), dim: 3, ms: 1 },
        })
      } else if (msg.type === 'rerank') {
        w.emit('message', {
          requestId: msg.requestId,
          type: 'result',
          payload: { scores: msg.payload.passages.map(() => 0.5), ms: 1 },
        })
      } else if (msg.type === 'shutdown') {
        w.emit('message', { requestId: msg.requestId, type: 'result', payload: { bye: true } })
        setImmediate(() => w.emit('exit', 0))
      }
    })
  }
  w.terminate = async () => { w.emit('exit', 0) }
  return w
}

function fakeModelManager(opts = {}) {
  let calls = 0
  return {
    status: async () => ({ embed: 'ready', rerank: 'ready' }),
    ensureReady: async () => { calls += 1 },
    modelDir: () => '/tmp/models/transformers/x/y',
    rootDir: () => '/tmp/models/transformers',
    on: () => {},
    off: () => {},
    _calls: () => calls,
    ...opts,
  }
}

test('ensureReady: 调 modelManager.ensureReady + spawn worker + init', async () => {
  const mm = fakeModelManager()
  const client = createInferenceClient({
    modelManager: mm,
    spawnWorker: () => fakeWorker(),
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  assert.strictEqual(mm._calls(), 1)
})

test('embed: 返回 vectors', async () => {
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => fakeWorker(),
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  const out = await client.embed(['a', 'b'])
  assert.strictEqual(out.vectors.length, 2)
  assert.strictEqual(out.dim, 3)
})

test('rerank: 返回 passages 长度的 scores', async () => {
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => fakeWorker(),
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  const out = await client.rerank({ query: 'q', passages: ['p1', 'p2'] })
  assert.deepStrictEqual(out.scores, [0.5, 0.5])
})

test('worker 崩溃 → 自动重启 1 次', async () => {
  let spawnCount = 0
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => {
      spawnCount += 1
      return fakeWorker()
    },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  assert.strictEqual(spawnCount, 1)
  // 模拟 worker 异常退出
  client._currentWorker().emit('exit', 1)
  // 下一次调用应该触发重启
  const out = await client.embed(['x'])
  assert.strictEqual(out.vectors.length, 1)
  assert.strictEqual(spawnCount, 2)
})

test('shutdown: 关闭 worker，后续调用抛错', async () => {
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => fakeWorker(),
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  await client.shutdown()
  await assert.rejects(client.embed(['x']), /shutdown/)
})

test('worker 连续崩溃超 MAX_RESTART → 后续调用拒绝（不再 spawn）', async () => {
  let spawnCount = 0
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => {
      spawnCount += 1
      return fakeWorker()
    },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  assert.strictEqual(spawnCount, 1)
  client._currentWorker().emit('exit', 1)  // restart 1
  // 还能 embed 一次（第二个 worker）
  const out1 = await client.embed(['x'])
  assert.strictEqual(out1.vectors.length, 1)
  assert.strictEqual(spawnCount, 2)
  client._currentWorker().emit('exit', 1)  // 第二次 exit → 超 MAX_RESTART
  // 第三次调用应该被拒绝，不再 spawn
  await assert.rejects(client.embed(['y']), /permanently|no more restarts/)
  assert.strictEqual(spawnCount, 2)  // 没有第三次 spawn
})
