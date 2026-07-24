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

test('ensureReady: 透传 cpu devicePreference 到 worker init', async () => {
  let workerRef
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => { workerRef = countingFakeWorker(); return workerRef },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
    devicePreference: 'cpu',
  })
  await client.ensureReady()
  const initCall = workerRef._calls.find((c) => c.type === 'init')
  assert.strictEqual(initCall.payload.devicePreference, 'cpu')
  assert.strictEqual(initCall.payload.rerankMaxLength, 256)
  assert.strictEqual(client.getDiagnostics().rerankDevice, 'cpu')
  assert.strictEqual(client.getDiagnostics().rerankMaxLength, 256)
})

test('createInferenceClient: coreml devicePreference is rejected', () => {
  assert.throws(() => createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => fakeWorker(),
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
    devicePreference: 'coreml',
  }), /devicePreference/)
})

test('ensureReady: rerankMaxLength 显式覆盖默认值', async () => {
  let workerRef
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => { workerRef = countingFakeWorker(); return workerRef },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
    devicePreference: 'cpu',
    rerankMaxLength: 384,
  })
  await client.ensureReady()
  const initCall = workerRef._calls.find((c) => c.type === 'init')
  assert.strictEqual(initCall.payload.rerankMaxLength, 384)
  assert.strictEqual(client.getDiagnostics().rerankMaxLength, 384)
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

function countingFakeWorker() {
  const w = new EventEmitter()
  const calls = []
  w.postMessage = (msg) => {
    calls.push({ type: msg.type, payload: msg.payload })
    queueMicrotask(() => {
      if (msg.type === 'init') {
        w.emit('message', { requestId: msg.requestId, type: 'result', payload: { ready: true } })
      } else if (msg.type === 'embed') {
        w.emit('message', {
          requestId: msg.requestId,
          type: 'result',
          payload: {
            vectors: msg.payload.texts.map((t) => [t.length, 0, 0, 0]),
            dim: 4,
            ms: 1,
          },
        })
      } else if (msg.type === 'shutdown') {
        w.emit('message', { requestId: msg.requestId, type: 'result', payload: { bye: true } })
        setImmediate(() => w.emit('exit', 0))
      }
    })
  }
  w.terminate = async () => { w.emit('exit', 0) }
  w._calls = calls
  return w
}

test('embed 微批合并：3 个 Promise.all 调用触发 1 次 worker embed', async () => {
  let workerRef
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => { workerRef = countingFakeWorker(); return workerRef },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  const before = workerRef._calls.filter((c) => c.type === 'embed').length

  const [r1, r2, r3] = await Promise.all([
    client.embed(['short']),
    client.embed(['longer text']),
    client.embed(['x']),
  ])
  const after = workerRef._calls.filter((c) => c.type === 'embed').length

  assert.strictEqual(after - before, 1, '应当合并成 1 次 embed 消息')
  assert.strictEqual(r1.vectors.length, 1)
  assert.deepStrictEqual(r1.vectors[0], [5, 0, 0, 0])      // 'short' 长度 5
  assert.deepStrictEqual(r2.vectors[0], [11, 0, 0, 0])     // 'longer text' 长度 11
  assert.deepStrictEqual(r3.vectors[0], [1, 0, 0, 0])      // 'x' 长度 1
})

test('embed 微批合并：调用方各自传多 texts 时切片正确', async () => {
  let workerRef
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => { workerRef = countingFakeWorker(); return workerRef },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()

  const [rA, rB] = await Promise.all([
    client.embed(['aa', 'bbb']),       // 2 条
    client.embed(['cccc']),            // 1 条
  ])
  assert.strictEqual(rA.vectors.length, 2)
  assert.deepStrictEqual(rA.vectors[0], [2, 0, 0, 0])
  assert.deepStrictEqual(rA.vectors[1], [3, 0, 0, 0])
  assert.strictEqual(rB.vectors.length, 1)
  assert.deepStrictEqual(rB.vectors[0], [4, 0, 0, 0])
})

test('INFERENCE_BATCH_DISABLE=1：每个 embed 调用各自 postMessage', async () => {
  const prev = process.env.INFERENCE_BATCH_DISABLE
  process.env.INFERENCE_BATCH_DISABLE = '1'
  try {
    let workerRef
    const client = createInferenceClient({
      modelManager: fakeModelManager(),
      spawnWorker: () => { workerRef = countingFakeWorker(); return workerRef },
      manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
    })
    await client.ensureReady()
    const before = workerRef._calls.filter((c) => c.type === 'embed').length
    await Promise.all([
      client.embed(['a']),
      client.embed(['b']),
      client.embed(['c']),
    ])
    const after = workerRef._calls.filter((c) => c.type === 'embed').length
    assert.strictEqual(after - before, 3, 'DISABLE 模式应当 3 次 postMessage')
  } finally {
    if (prev === undefined) delete process.env.INFERENCE_BATCH_DISABLE
    else process.env.INFERENCE_BATCH_DISABLE = prev
  }
})

test('MAX_BATCH_SIZE：累计满 32 立即 flush，不等窗口', async () => {
  let workerRef
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => { workerRef = countingFakeWorker(); return workerRef },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  const before = workerRef._calls.filter((c) => c.type === 'embed').length

  // 一次扔 33 个，分两个调用方：第一个 32 条 → 立即 flush；第二个 1 条 → 等窗口
  const p1 = client.embed(Array.from({ length: 32 }, (_, i) => `t${i}`))
  const p2 = client.embed(['extra'])
  const [r1, r2] = await Promise.all([p1, p2])
  const after = workerRef._calls.filter((c) => c.type === 'embed').length

  assert.strictEqual(after - before, 2, '应当 2 次 flush（首批 32 满即 flush，第二批等窗口）')
  assert.strictEqual(r1.vectors.length, 32)
  assert.strictEqual(r2.vectors.length, 1)
})

function errorFakeWorker() {
  const w = new EventEmitter()
  w.postMessage = (msg) => {
    queueMicrotask(() => {
      if (msg.type === 'init') {
        w.emit('message', { requestId: msg.requestId, type: 'result', payload: { ready: true } })
      } else if (msg.type === 'embed') {
        w.emit('message', { requestId: msg.requestId, type: 'error', payload: { message: 'mock embed failure' } })
      } else if (msg.type === 'shutdown') {
        w.emit('message', { requestId: msg.requestId, type: 'result', payload: { bye: true } })
        setImmediate(() => w.emit('exit', 0))
      }
    })
  }
  w.terminate = async () => { w.emit('exit', 0) }
  return w
}

test('微批错误传播：worker 报错 → 整批所有调用方都 reject', async () => {
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => errorFakeWorker(),
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  const results = await Promise.allSettled([
    client.embed(['a']),
    client.embed(['b']),
    client.embed(['c']),
  ])
  for (const r of results) {
    assert.strictEqual(r.status, 'rejected')
    assert.match(r.reason.message, /mock embed failure/)
  }
})

test('shutdown：当前 pendingBatch 不能永远挂起，要么完成要么 reject', async () => {
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => fakeWorker(),
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()

  // 发起 embed 但不 await；同 tick 立刻 shutdown
  const p = client.embed(['x']).catch(() => 'rejected')
  await client.shutdown()
  // 期望 p 完成或 reject，但不挂起
  const settled = await Promise.race([
    p,
    new Promise((resolve) => setTimeout(() => resolve('timeout'), 500)),
  ])
  assert.notStrictEqual(settled, 'timeout', 'pendingBatch never settled')
})

test('worker 退出：pendingBatch 立即 reject', async () => {
  let workerRef
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => { workerRef = fakeWorker(); return workerRef },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()

  // 把 worker 的 embed postMessage 换成 noop，让 batch 发出但不回包
  const realPost = workerRef.postMessage
  workerRef.postMessage = (msg) => {
    if (msg.type === 'embed') return // 不回包
    return realPost(msg)
  }
  const p = client.embed(['x'])
  // 等 5ms 窗口让 batch 发出
  await new Promise((r) => setTimeout(r, 20))
  // 然后模拟 worker 异常 exit
  workerRef.emit('exit', 1)
  await assert.rejects(p, /worker exited/)
})

test('getDiagnostics：暴露 batch 统计 + 启用状态', async () => {
  let workerRef
  const client = createInferenceClient({
    modelManager: fakeModelManager(),
    spawnWorker: () => { workerRef = countingFakeWorker(); return workerRef },
    manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
  })
  await client.ensureReady()
  // diagnostics 初值
  let d = client.getDiagnostics()
  assert.strictEqual(d.batch.enabled, true)
  assert.strictEqual(d.batch.batches, 0)
  assert.strictEqual(d.batch.callers, 0)
  assert.strictEqual(d.batch.texts, 0)
  assert.strictEqual(d.batch.windowMs, 5)
  assert.strictEqual(d.batch.maxSize, 32)

  await Promise.all([
    client.embed(['a']),
    client.embed(['b', 'c']),
  ])
  d = client.getDiagnostics()
  assert.strictEqual(d.batch.batches, 1)
  assert.strictEqual(d.batch.callers, 2)
  assert.strictEqual(d.batch.texts, 3)
})

test('getDiagnostics：DISABLE 时 enabled=false 且 batches 不增', async () => {
  const prev = process.env.INFERENCE_BATCH_DISABLE
  process.env.INFERENCE_BATCH_DISABLE = '1'
  try {
    const client = createInferenceClient({
      modelManager: fakeModelManager(),
      spawnWorker: () => countingFakeWorker(),
      manifest: { embed: { repo: 'a', revision: '0' }, rerank: { repo: 'b', revision: '0' } },
    })
    await client.ensureReady()
    await client.embed(['x'])
    await client.embed(['y'])
    const d = client.getDiagnostics()
    assert.strictEqual(d.batch.enabled, false)
    assert.strictEqual(d.batch.batches, 0)
  } finally {
    if (prev === undefined) delete process.env.INFERENCE_BATCH_DISABLE
    else process.env.INFERENCE_BATCH_DISABLE = prev
  }
})
