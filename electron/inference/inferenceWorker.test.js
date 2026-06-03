const { test } = require('node:test')
const assert = require('node:assert')

const { createInferenceCore } = require('./inferenceWorker')

function mockTransformers() {
  const calls = { pipelineCalls: 0, forwardCalls: 0 }
  const fakeEmbedPipe = async (texts, opts) => {
    calls.forwardCalls += 1
    return {
      tolist: () => texts.map(() => Array.from({ length: 4 }, (_, i) => 0.1 * (i + 1))),
    }
  }
  const fakeRerankModel = async (inputs) => {
    return { logits: { data: new Float32Array(inputs.batch).fill(0.42) } }
  }
  const fakeTokenizer = (query, opts) => {
    const list = Array.isArray(opts?.text_pair) ? opts.text_pair : [opts?.text_pair]
    return { batch: list.length }
  }

  return {
    calls,
    loader: async () => ({
      pipeline: async (task, repo, opts) => {
        calls.pipelineCalls += 1
        return fakeEmbedPipe
      },
      AutoTokenizer: { from_pretrained: async () => fakeTokenizer },
      AutoModelForSequenceClassification: { from_pretrained: async () => fakeRerankModel },
      env: {},
    }),
  }
}

test('init 设置 modelDir 后 ready', async () => {
  const { loader } = mockTransformers()
  const core = createInferenceCore({ transformersLoader: loader })
  const res = await core.handle({
    requestId: 'r1', type: 'init',
    payload: { modelDir: '/tmp/x', embedManifest: { repo: 'a', revision: '0' }, rerankManifest: { repo: 'b', revision: '0' } },
  })
  assert.deepStrictEqual(res, {
    requestId: 'r1',
    type: 'result',
    payload: { ready: true, rerankDevice: 'cpu', rerankMaxLength: null },
  })
})

test('embed: 首次调用触发 pipeline 加载，第二次复用', async () => {
  const m = mockTransformers()
  const core = createInferenceCore({ transformersLoader: m.loader })
  await core.handle({ requestId: 'init', type: 'init', payload: { modelDir: '/tmp/x', embedManifest: { repo: 'a', revision: '0' }, rerankManifest: { repo: 'b', revision: '0' } } })
  const r1 = await core.handle({ requestId: 'r1', type: 'embed', payload: { texts: ['hi'] } })
  const r2 = await core.handle({ requestId: 'r2', type: 'embed', payload: { texts: ['ho', 'ha'] } })
  assert.strictEqual(r1.type, 'result')
  assert.strictEqual(r1.payload.vectors.length, 1)
  assert.strictEqual(r1.payload.dim, 4)
  assert.strictEqual(r2.payload.vectors.length, 2)
  assert.strictEqual(m.calls.pipelineCalls, 1, 'pipeline 应该只加载一次')
})

test('rerank: 返回 passages 长度的 scores', async () => {
  const m = mockTransformers()
  const core = createInferenceCore({ transformersLoader: m.loader })
  await core.handle({ requestId: 'init', type: 'init', payload: { modelDir: '/tmp/x', embedManifest: { repo: 'a', revision: '0' }, rerankManifest: { repo: 'b', revision: '0' } } })
  const r = await core.handle({ requestId: 'r1', type: 'rerank', payload: { query: 'q', passages: ['p1', 'p2', 'p3'] } })
  assert.strictEqual(r.payload.scores.length, 3)
  assert.ok(r.payload.scores.every((s) => typeof s === 'number'))
})

test('rerank: init cpu devicePreference 传给 sequence classification model', async () => {
  const observed = { modelOptions: null, tokenizerOptions: null }
  const loader = async () => ({
    pipeline: async () => async (texts) => ({ tolist: () => texts.map(() => [0.1]) }),
    AutoTokenizer: {
      from_pretrained: async () => (query, opts) => {
        observed.tokenizerOptions = opts
        return { batch: opts.text_pair.length }
      },
    },
    AutoModelForSequenceClassification: {
      from_pretrained: async (repo, opts) => {
        observed.modelOptions = opts
        return async (inputs) => ({ logits: { data: new Float32Array(inputs.batch).fill(0.5) } })
      },
    },
    env: {},
  })
  const core = createInferenceCore({ transformersLoader: loader })
  await core.handle({
    requestId: 'init',
    type: 'init',
    payload: {
      modelDir: '/tmp/x',
      embedManifest: { repo: 'a', revision: '0' },
      rerankManifest: { repo: 'b', revision: '0' },
      devicePreference: 'cpu',
      rerankMaxLength: 512,
    },
  })
  const r = await core.handle({
    requestId: 'r1',
    type: 'rerank',
    payload: { query: 'q', passages: ['p1', 'p2'] },
  })
  assert.strictEqual(r.type, 'result')
  assert.strictEqual(observed.modelOptions.device, 'cpu')
  assert.strictEqual(observed.modelOptions.session_options, undefined)
  assert.strictEqual(observed.tokenizerOptions.max_length, 512)
})

test('init rejects coreml devicePreference', async () => {
  const { loader } = mockTransformers()
  const core = createInferenceCore({ transformersLoader: loader })
  const r = await core.handle({
    requestId: 'init',
    type: 'init',
    payload: {
      modelDir: '/tmp/x',
      embedManifest: { repo: 'a', revision: '0' },
      rerankManifest: { repo: 'b', revision: '0' },
      devicePreference: 'coreml',
    },
  })
  assert.strictEqual(r.type, 'error')
  assert.match(r.payload.message, /devicePreference/)
})

test('unknown type → error 响应', async () => {
  const { loader } = mockTransformers()
  const core = createInferenceCore({ transformersLoader: loader })
  const r = await core.handle({ requestId: 'r1', type: 'bogus', payload: {} })
  assert.strictEqual(r.type, 'error')
  assert.match(r.payload.message, /unknown type/)
})

test('embed 前未 init → error', async () => {
  const { loader } = mockTransformers()
  const core = createInferenceCore({ transformersLoader: loader })
  const r = await core.handle({ requestId: 'r1', type: 'embed', payload: { texts: ['hi'] } })
  assert.strictEqual(r.type, 'error')
  assert.match(r.payload.message, /init/i)
})

test('warmup embed: 触发 pipeline 加载', async () => {
  const m = mockTransformers()
  const core = createInferenceCore({ transformersLoader: m.loader })
  await core.handle({ requestId: 'init', type: 'init', payload: { modelDir: '/tmp/x', embedManifest: { repo: 'a', revision: '0' }, rerankManifest: { repo: 'b', revision: '0' } } })
  const r = await core.handle({ requestId: 'r1', type: 'warmup', payload: { kind: 'embed' } })
  assert.strictEqual(r.type, 'result')
  assert.strictEqual(m.calls.pipelineCalls, 1)
})

test('shutdown: 返回 result', async () => {
  const { loader } = mockTransformers()
  const core = createInferenceCore({ transformersLoader: loader })
  const r = await core.handle({ requestId: 'r1', type: 'shutdown', payload: {} })
  assert.strictEqual(r.type, 'result')
})

test('rerank: 真实 transformers 签名 — query 复制为数组喂 tokenizer', async () => {
  const observed = { tokenizerCall: null }
  const loader = async () => ({
    pipeline: async () => async (texts) => ({ tolist: () => texts.map(() => [0.1]) }),
    AutoTokenizer: {
      from_pretrained: async () => (text, opts) => {
        observed.tokenizerCall = { text, text_pair: opts.text_pair }
        const n = Array.isArray(opts.text_pair) ? opts.text_pair.length : 1
        return { batch: n }
      },
    },
    AutoModelForSequenceClassification: {
      from_pretrained: async () => async (inputs) => ({
        logits: { data: new Float32Array(inputs.batch).fill(0.5) },
      }),
    },
    env: {},
  })
  const core = createInferenceCore({ transformersLoader: loader })
  await core.handle({
    requestId: 'init', type: 'init',
    payload: {
      modelDir: '/tmp',
      embedManifest: { repo: 'a/b', revision: '0', dtype: 'q8' },
      rerankManifest: { repo: 'a/c', revision: '0', dtype: 'q8' },
    },
  })
  const res = await core.handle({
    requestId: 'r1', type: 'rerank',
    payload: { query: 'Q', passages: ['p1', 'p2', 'p3'] },
  })
  assert.strictEqual(res.type, 'result')
  assert.strictEqual(res.payload.scores.length, 3)
  assert.deepStrictEqual(observed.tokenizerCall.text, ['Q', 'Q', 'Q'])
  assert.deepStrictEqual(observed.tokenizerCall.text_pair, ['p1', 'p2', 'p3'])
})
