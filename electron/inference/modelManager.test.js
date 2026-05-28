const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')

const { createModelManager, MirrorUnreachableError, modelDirFor } = require('./modelManager')

function tmpDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'mm-test-'))
}

function fakeManifest({ contents }) {
  const files = Object.entries(contents).map(([name, body]) => ({
    name,
    sha256: crypto.createHash('sha256').update(body).digest('hex'),
    bytes: Buffer.byteLength(body),
  }))
  return {
    embed: {
      repo: 'fake/repo',
      revision: '0'.repeat(40),
      dtype: 'q8',
      files,
      totalBytes: files.reduce((acc, f) => acc + f.bytes, 0),
    },
    rerank: {
      repo: 'fake/rerank',
      revision: '1'.repeat(40),
      dtype: 'q8',
      files: [],
      totalBytes: 0,
    },
  }
}

test('status: 全部缺失 → missing', async () => {
  const dir = await tmpDir()
  const manifest = fakeManifest({ contents: { 'a.txt': 'AAA' } })
  const mgr = createModelManager({ userDataDir: dir, manifest, mirror: 'fake', fetch: async () => { throw new Error('no fetch') } })
  const s = await mgr.status()
  assert.strictEqual(s.embed, 'missing')
})

test('status: 全部文件存在且 sha256 对得上 → ready', async () => {
  const dir = await tmpDir()
  const manifest = fakeManifest({ contents: { 'a.txt': 'AAA' } })
  const targetDir = path.join(dir, 'models', 'transformers', 'fake', 'repo')
  await fs.mkdir(targetDir, { recursive: true })
  await fs.writeFile(path.join(targetDir, 'a.txt'), 'AAA')

  const mgr = createModelManager({ userDataDir: dir, manifest, mirror: 'fake', fetch: async () => { throw new Error('no fetch') } })
  const s = await mgr.status()
  assert.strictEqual(s.embed, 'ready')
})

test('status: 文件存在但 sha256 不匹配 → partial', async () => {
  const dir = await tmpDir()
  const manifest = fakeManifest({ contents: { 'a.txt': 'AAA' } })
  const targetDir = path.join(dir, 'models', 'transformers', 'fake', 'repo')
  await fs.mkdir(targetDir, { recursive: true })
  await fs.writeFile(path.join(targetDir, 'a.txt'), 'WRONG')

  const mgr = createModelManager({ userDataDir: dir, manifest, mirror: 'fake', fetch: async () => { throw new Error('no fetch') } })
  const s = await mgr.status()
  assert.strictEqual(s.embed, 'partial')
})

function fakeResponse({ status = 200, body = '', headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => headers[k.toLowerCase()] || null },
    arrayBuffer: async () => Buffer.from(body),
  }
}

function makeFetch(responses) {
  return async (url, init) => {
    if (!responses.length) throw new Error(`unexpected fetch: ${url}`)
    const next = responses.shift()
    if (typeof next === 'function') return next(url, init)
    return next
  }
}

test('ensureReady: 缺文件 → 下载 + sha256 校验通过 → ready', async () => {
  const dir = await tmpDir()
  const manifest = fakeManifest({ contents: { 'a.txt': 'AAA' } })
  const fetchImpl = makeFetch([fakeResponse({ body: 'AAA' })])
  const mgr = createModelManager({ userDataDir: dir, manifest, mirror: 'fake.test', fetch: fetchImpl })

  await mgr.ensureReady()
  assert.strictEqual((await mgr.status()).embed, 'ready')
})

test('ensureReady: sha256 反复不匹配 3 次 → MirrorUnreachableError', async () => {
  const dir = await tmpDir()
  const manifest = fakeManifest({ contents: { 'a.txt': 'AAA' } })
  const fetchImpl = makeFetch([
    fakeResponse({ body: 'WRONG1' }),
    fakeResponse({ body: 'WRONG2' }),
    fakeResponse({ body: 'WRONG3' }),
  ])
  const mgr = createModelManager({ userDataDir: dir, manifest, mirror: 'fake.test', fetch: fetchImpl })

  await assert.rejects(mgr.ensureReady(), MirrorUnreachableError)
})

test('ensureReady: 已有 partial 文件 → 用 Range 续传', async () => {
  const dir = await tmpDir()
  const manifest = fakeManifest({ contents: { 'a.txt': 'HELLO_WORLD' } })
  const targetDir = path.join(dir, 'models', 'transformers', 'fake', 'repo')
  await fs.mkdir(targetDir, { recursive: true })
  await fs.writeFile(path.join(targetDir, 'a.txt.partial'), 'HELLO_')

  let seenRange = null
  const fetchImpl = async (url, init) => {
    seenRange = init?.headers?.Range || init?.headers?.range || null
    return fakeResponse({ status: 206, body: 'WORLD' })
  }
  const mgr = createModelManager({ userDataDir: dir, manifest, mirror: 'fake.test', fetch: fetchImpl })

  await mgr.ensureReady()
  assert.match(seenRange, /^bytes=6-/, `期望 Range bytes=6-，实际 ${seenRange}`)
  assert.strictEqual((await mgr.status()).embed, 'ready')
})

test('ensureReady: progress 事件按 file/totalBytes 推进', async () => {
  const dir = await tmpDir()
  const manifest = fakeManifest({ contents: { 'a.txt': 'AAA', 'b.txt': 'BBBB' } })
  const fetchImpl = makeFetch([
    fakeResponse({ body: 'AAA' }),
    fakeResponse({ body: 'BBBB' }),
  ])
  const mgr = createModelManager({ userDataDir: dir, manifest, mirror: 'fake.test', fetch: fetchImpl })
  const events = []
  mgr.on('progress', (e) => events.push(e))

  await mgr.ensureReady()

  const last = events[events.length - 1]
  assert.strictEqual(last.downloadedBytes, 7)
  assert.strictEqual(last.totalBytes, 7)
  assert.ok(events.some((e) => e.file === 'a.txt'))
  assert.ok(events.some((e) => e.file === 'b.txt'))
})

test('rootDir() 返回模型根目录', async () => {
  const dir = await tmpDir()
  const manifest = fakeManifest({ contents: { 'a.txt': 'A' } })
  const mgr = createModelManager({ userDataDir: dir, manifest, mirror: 'fake', fetch: async () => { throw new Error('') } })
  assert.strictEqual(mgr.rootDir(), path.join(dir, 'models', 'transformers'))
})

test('modelDir(kind) 返回特定模型路径', async () => {
  const dir = await tmpDir()
  const manifest = fakeManifest({ contents: { 'a.txt': 'A' } })
  const mgr = createModelManager({ userDataDir: dir, manifest, mirror: 'fake', fetch: async () => { throw new Error('') } })
  assert.strictEqual(mgr.modelDir('embed'), path.join(dir, 'models', 'transformers', 'fake', 'repo'))
})

test('purge: 删除指定模型目录', async () => {
  const dir = await tmpDir()
  const manifest = fakeManifest({ contents: { 'a.txt': 'AAA' } })
  const targetDir = path.join(dir, 'models', 'transformers', 'fake', 'repo')
  await fs.mkdir(targetDir, { recursive: true })
  await fs.writeFile(path.join(targetDir, 'a.txt'), 'AAA')

  const mgr = createModelManager({ userDataDir: dir, manifest, mirror: 'fake', fetch: async () => { throw new Error('') } })
  assert.strictEqual((await mgr.status()).embed, 'ready')
  await mgr.purge('embed')
  assert.strictEqual((await mgr.status()).embed, 'missing')
})

test('purgeStaleRepos: 删除不在 knownRepos 里的 repo 目录', async () => {
  const dir = await tmpDir()
  // 构造 userData/models/transformers/Xenova/{bge-m3, bge-reranker-base, bge-reranker-v2-m3}
  const base = path.join(dir, 'models', 'transformers', 'Xenova')
  await fs.mkdir(path.join(base, 'bge-m3'), { recursive: true })
  await fs.mkdir(path.join(base, 'bge-reranker-base'), { recursive: true })
  await fs.mkdir(path.join(base, 'bge-reranker-v2-m3'), { recursive: true })
  await fs.writeFile(path.join(base, 'bge-reranker-base', 'dummy.bin'), 'x')

  const mgr = createModelManager({
    userDataDir: dir,
    manifest: { embed: { repo: 'Xenova/bge-m3' }, rerank: { repo: 'Xenova/bge-reranker-v2-m3' } },
    mirror: 'fake',
    fetch: async () => { throw new Error('no fetch') },
  })

  const result = await mgr.purgeStaleRepos(['Xenova/bge-m3', 'Xenova/bge-reranker-v2-m3'])

  assert.deepStrictEqual(result.purged, ['Xenova/bge-reranker-base'])
  assert.ok(!(await fs.stat(path.join(base, 'bge-reranker-base')).catch(() => null)))
  assert.ok(await fs.stat(path.join(base, 'bge-m3')))
  assert.ok(await fs.stat(path.join(base, 'bge-reranker-v2-m3')))
})

test('purgeStaleRepos: root 目录不存在时返回空 purged', async () => {
  const dir = await tmpDir() // 没建任何 models 子树
  const mgr = createModelManager({
    userDataDir: dir,
    manifest: { embed: { repo: 'a/b' }, rerank: { repo: 'a/c' } },
    mirror: 'fake',
    fetch: async () => { throw new Error('no fetch') },
  })
  const result = await mgr.purgeStaleRepos(['a/b', 'a/c'])
  assert.deepStrictEqual(result.purged, [])
})

test('modelDirFor: 返回路径不含 revision 子目录', () => {
  const dir = modelDirFor('/tmp/user', 'Xenova/bge-m3', '4de13258303883538bd53b696b452bf8099f0858')
  assert.strictEqual(dir, path.join('/tmp/user', 'models', 'transformers', 'Xenova', 'bge-m3'))
})
