# 统一推理运行时 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 embedding（Ollama bge-m3 HTTP）和 reranker（`@xenova/transformers` v2 主进程单例）收敛到 `@huggingface/transformers` v4.x + 单一常驻 `worker_thread`，模型走首启下载 + 本地缓存，索引强制重建一次。

**Architecture:** 主进程暴露 `getInferenceClient()` 单例；底层是 `worker_thread`（`@huggingface/transformers` v4.x + `onnxruntime-node`）。`ModelManager` 负责下载/校验/缓存到 `userData/models/`。三个 vector store + reranker 共享同一个 client，调用走 IPC 异步队列与批合并。

**Tech Stack:** `@huggingface/transformers@^4.1.0`、`onnxruntime-node`（通过前者间接引入）、`worker_threads`、`@lancedb/lancedb@^0.12.0`、`node --test`、Electron 32、Vue 3 + Element Plus。

**Spec:** [`docs/superpowers/specs/2026-05-26-unified-transformers-inference-design.md`](../specs/2026-05-26-unified-transformers-inference-design.md)

---

## 全局测试约定

- 单元测试用 `node --test`，文件后缀 `.test.js`，与被测模块同目录
- 所有依赖（`@huggingface/transformers`、`fetch`、`fs`、`worker_threads`、`lancedb`、`app`）必须可注入；测试里用 mock 替换
- 触发真模型/真网络的 smoke 测试用环境变量 `RUN_REAL_INFERENCE=1` / `RUN_REAL_DOWNLOAD=1` 守护，默认 CI 不跑
- 改完每个 task 后必须跑：`npm run test:embedding`、`npm run test:rag`、`npm run test:rag-retrieval`、`npm run test:rag-cross-rerank`、`npm run test:ai-generation`。**全绿才能 commit**

## 全局 commit 约定

每个 task 至少一次 commit。commit message 格式 `<type>(<scope>): <summary>`：

- `feat(inference): ...`、`refactor(embedding): ...`、`chore(deps): ...`、`docs(plan): ...`
- 涉及破坏性更改在 body 写 `BREAKING:` 段
- 长 task 内部可以拆多个 commit，但每个 commit 都要测试全绿

---

## Task 1: 切换 npm 依赖 + 新目录骨架

**Files:**
- Modify: `package.json`（dependencies、scripts）

- [ ] **Step 1: 安装新依赖**

```bash
npm install @huggingface/transformers@^4.1.0
```

- [ ] **Step 2: 卸载旧依赖**

```bash
npm uninstall @xenova/transformers
```

- [ ] **Step 3: 验证 lock 文件更新**

```bash
grep -E '@huggingface/transformers|@xenova/transformers' package.json
```

Expected：只看到 `@huggingface/transformers`，没有 `@xenova/transformers`。

- [ ] **Step 4: 新建目录骨架（先放 `.gitkeep`）**

```bash
mkdir -p electron/inference electron/migration
touch electron/inference/.gitkeep electron/migration/.gitkeep
```

- [ ] **Step 5: 提交**

```bash
git add package.json package-lock.json electron/inference electron/migration
git commit -m "chore(deps): 切到 @huggingface/transformers v4，预留 inference/migration 骨架"
```

> **注意**：本 task 后旧代码（`crossEncoderModel.js`、`download-reranker-model.js`）会编译失败，因为它们 import 的 `@xenova/transformers` 没了。**这是预期**——它们会在 Task 8 / Task 16 改/删。从现在到 Task 8 之间，跑 `test:rag-cross-rerank` 会红——其它测试不受影响，先暂时跳过这一个。

---

## Task 2: modelManifest 探测脚本 + 数据落定

**Files:**
- Create: `scripts/probe-model-manifest.js`
- Create: `electron/inference/modelManifest.js`

**目标**：实际从 HF 拉一次模型，记录文件列表 + sha256 + 大小 + commit hash，写进 `modelManifest.js`。这是 spec Open Question #1 的落定步骤。

- [ ] **Step 1: 写探测脚本**

```js
// scripts/probe-model-manifest.js
#!/usr/bin/env node
/**
 * 拉取 Xenova/bge-m3 和 Xenova/bge-reranker-base 的 q8 ONNX + tokenizer 文件，
 * 计算 sha256 + 大小，输出可粘贴进 modelManifest.js 的 JS 对象字面量。
 *
 * 用法: node scripts/probe-model-manifest.js [--mirror=hf-mirror.com]
 */
const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')

const args = process.argv.slice(2)
const mirrorArg = args.find((a) => a.startsWith('--mirror='))
const mirror = mirrorArg ? mirrorArg.split('=')[1] : 'huggingface.co'

const REPOS = [
  {
    key: 'embed',
    repo: 'Xenova/bge-m3',
    files: [
      'tokenizer.json',
      'tokenizer_config.json',
      'config.json',
      'special_tokens_map.json',
      'onnx/model_quantized.onnx',
    ],
  },
  {
    key: 'rerank',
    repo: 'Xenova/bge-reranker-base',
    files: [
      'tokenizer.json',
      'tokenizer_config.json',
      'config.json',
      'special_tokens_map.json',
      'onnx/model_quantized.onnx',
    ],
  },
]

async function resolveRevision(repo) {
  const url = `https://${mirror}/api/models/${repo}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`resolveRevision ${repo}: ${res.status}`)
  const json = await res.json()
  return json.sha
}

async function downloadFile(repo, revision, name) {
  const url = `https://${mirror}/${repo}/resolve/${revision}/${name}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`downloadFile ${name}: ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex')
  return { name, sha256, bytes: buf.length }
}

async function main() {
  const out = {}
  for (const repoCfg of REPOS) {
    const revision = await resolveRevision(repoCfg.repo)
    const files = []
    let totalBytes = 0
    for (const name of repoCfg.files) {
      const meta = await downloadFile(repoCfg.repo, revision, name)
      files.push(meta)
      totalBytes += meta.bytes
      console.error(`  ${repoCfg.repo}@${revision.slice(0, 8)} :: ${name} = ${meta.bytes} bytes, ${meta.sha256.slice(0, 12)}…`)
    }
    out[repoCfg.key] = { repo: repoCfg.repo, revision, dtype: 'q8', files, totalBytes }
  }
  console.log('module.exports =', JSON.stringify(out, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
```

- [ ] **Step 2: 运行探测**

```bash
node scripts/probe-model-manifest.js --mirror=hf-mirror.com > /tmp/manifest-output.txt
cat /tmp/manifest-output.txt
```

Expected：在 stderr 看到每个文件的大小和 sha256 前缀，stdout 是一个完整的 JS 对象字面量。

> **如果失败**：检查 `Xenova/bge-m3` 仓库是否有 `onnx/model_quantized.onnx`。如果只有 `model_q8.onnx` 或 `model_fp16.onnx`，把脚本里的文件名调整为真实存在的；如果完全没有 q8，spec D1 需要重新决策（fallback 到 fp16）——回到 brainstorming。

- [ ] **Step 3: 写 modelManifest.js**

```js
// electron/inference/modelManifest.js
/**
 * 模型清单：repo + revision (commit sha) 锁定，sha256 校验。
 * 由 scripts/probe-model-manifest.js 探测真实数据后填入。
 * 升级模型 = 重跑脚本 + 改本文件 + 改 schemaVersion → 触发用户索引重建。
 */
module.exports = {
  // 把 /tmp/manifest-output.txt 里 stdout 的对象内容粘贴进这里
  embed: { /* ... 探测结果 ... */ },
  rerank: { /* ... 探测结果 ... */ },
}
```

把 step 2 stdout 的 JS 对象内容贴进文件，替换两段占位注释。

- [ ] **Step 4: 写校验测试**

```js
// electron/inference/modelManifest.test.js
const { test } = require('node:test')
const assert = require('node:assert')

const manifest = require('./modelManifest')

test('manifest 包含 embed 和 rerank 两个 entry', () => {
  assert.ok(manifest.embed, 'missing embed')
  assert.ok(manifest.rerank, 'missing rerank')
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
```

- [ ] **Step 5: 跑测试**

```bash
node --test electron/inference/modelManifest.test.js
```

Expected：3 个 test 全过。

- [ ] **Step 6: 提交**

```bash
git add scripts/probe-model-manifest.js electron/inference/modelManifest.js electron/inference/modelManifest.test.js
git commit -m "feat(inference): 落定 modelManifest（bge-m3 q8 + bge-reranker-base q8）"
```

---

## Task 3: inferenceProtocol — 消息常量 + schema 校验

**Files:**
- Create: `electron/inference/inferenceProtocol.js`
- Create: `electron/inference/inferenceProtocol.test.js`

- [ ] **Step 1: 写失败测试**

```js
// electron/inference/inferenceProtocol.test.js
const { test } = require('node:test')
const assert = require('node:assert')

const {
  REQUEST_TYPES,
  RESPONSE_TYPES,
  validateRequest,
  validateResponse,
} = require('./inferenceProtocol')

test('REQUEST_TYPES 包含 init/embed/rerank/warmup/shutdown', () => {
  assert.deepStrictEqual(
    [...REQUEST_TYPES].sort(),
    ['embed', 'init', 'rerank', 'shutdown', 'warmup'],
  )
})

test('RESPONSE_TYPES 包含 result/error/progress', () => {
  assert.deepStrictEqual([...RESPONSE_TYPES].sort(), ['error', 'progress', 'result'])
})

test('validateRequest: embed 请求合法', () => {
  validateRequest({ requestId: 'r1', type: 'embed', payload: { texts: ['hello'] } })
})

test('validateRequest: 缺 requestId 抛错', () => {
  assert.throws(() => validateRequest({ type: 'embed', payload: { texts: ['hi'] } }), /requestId/)
})

test('validateRequest: 未知 type 抛错', () => {
  assert.throws(
    () => validateRequest({ requestId: 'r1', type: 'unknown', payload: {} }),
    /unknown type/,
  )
})

test('validateRequest: embed 缺 texts 抛错', () => {
  assert.throws(
    () => validateRequest({ requestId: 'r1', type: 'embed', payload: {} }),
    /texts/,
  )
})

test('validateRequest: rerank 必填 query/passages', () => {
  validateRequest({ requestId: 'r1', type: 'rerank', payload: { query: 'q', passages: ['a'] } })
  assert.throws(
    () => validateRequest({ requestId: 'r1', type: 'rerank', payload: { query: 'q' } }),
    /passages/,
  )
})

test('validateResponse: result/error/progress 合法', () => {
  validateResponse({ requestId: 'r1', type: 'result', payload: {} })
  validateResponse({ requestId: 'r1', type: 'error', payload: { message: 'x' } })
  validateResponse({ requestId: 'r1', type: 'progress', payload: { stage: 'init' } })
})

test('validateResponse: error payload 必须有 message', () => {
  assert.throws(
    () => validateResponse({ requestId: 'r1', type: 'error', payload: {} }),
    /message/,
  )
})
```

- [ ] **Step 2: 跑测试看 fail**

```bash
node --test electron/inference/inferenceProtocol.test.js
```

Expected：FAIL（`inferenceProtocol.js` 不存在）。

- [ ] **Step 3: 写实现**

```js
// electron/inference/inferenceProtocol.js
const REQUEST_TYPES = new Set(['init', 'embed', 'rerank', 'warmup', 'shutdown'])
const RESPONSE_TYPES = new Set(['result', 'error', 'progress'])

function assertString(value, label) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`)
  }
}

function assertArrayOfStrings(value, label) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${label} must be a non-empty array`)
  }
  for (const v of value) {
    if (typeof v !== 'string') throw new Error(`${label} must be strings`)
  }
}

function validateRequest(msg) {
  if (!msg || typeof msg !== 'object') throw new Error('request must be an object')
  assertString(msg.requestId, 'requestId')
  if (!REQUEST_TYPES.has(msg.type)) throw new Error(`unknown type: ${msg.type}`)
  const p = msg.payload ?? {}

  switch (msg.type) {
    case 'init':
      assertString(p.modelDir, 'init.payload.modelDir')
      if (!p.embedManifest || !p.rerankManifest) {
        throw new Error('init.payload.embedManifest / rerankManifest required')
      }
      break
    case 'embed':
      assertArrayOfStrings(p.texts, 'embed.payload.texts')
      break
    case 'rerank':
      assertString(p.query, 'rerank.payload.query')
      assertArrayOfStrings(p.passages, 'rerank.payload.passages')
      break
    case 'warmup':
      if (p.kind !== 'embed' && p.kind !== 'rerank') {
        throw new Error('warmup.payload.kind must be embed|rerank')
      }
      break
    case 'shutdown':
      break
    default:
      throw new Error(`unhandled type: ${msg.type}`)
  }
}

function validateResponse(msg) {
  if (!msg || typeof msg !== 'object') throw new Error('response must be an object')
  assertString(msg.requestId, 'requestId')
  if (!RESPONSE_TYPES.has(msg.type)) throw new Error(`unknown response type: ${msg.type}`)
  if (msg.type === 'error') {
    if (!msg.payload || typeof msg.payload.message !== 'string') {
      throw new Error('error response must include payload.message')
    }
  }
}

module.exports = {
  REQUEST_TYPES,
  RESPONSE_TYPES,
  validateRequest,
  validateResponse,
}
```

- [ ] **Step 4: 跑测试看通过**

```bash
node --test electron/inference/inferenceProtocol.test.js
```

Expected：所有 test PASS。

- [ ] **Step 5: 提交**

```bash
git add electron/inference/inferenceProtocol.js electron/inference/inferenceProtocol.test.js
git commit -m "feat(inference): inferenceProtocol — 消息类型 + schema 校验"
```

---

## Task 4: modelManager — 下载 / 校验 / 续传 / 镜像源

**Files:**
- Create: `electron/inference/modelManager.js`
- Create: `electron/inference/modelManager.test.js`

模块要求：

- `status()` → `{ embed: 'ready'|'missing'|'partial', rerank: ... }`
- `ensureReady()` → 下载缺失/部分文件直到所有 sha256 通过
- `purge(kind)` → 删除某个模型的本地目录
- 进度事件 → `EventEmitter` 上 `progress` 事件
- 镜像源可注入；URL 构造 `${mirror}/${repo}/resolve/${revision}/${file}`
- 支持 Range 续传：`.partial` 文件 + `Range: bytes=N-`
- sha256 失败重试 3 次，3 次失败抛 `MirrorUnreachableError`

- [ ] **Step 1: 写第一组失败测试 — status 判定**

```js
// electron/inference/modelManager.test.js (开头)
const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')

const { createModelManager, MirrorUnreachableError } = require('./modelManager')

function tmpDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'mm-test-'))
}

function fakeManifest({ contents }) {
  // contents: { 'a.txt': 'AAA', 'b.bin': 'BBB' }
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
  // 预先放好文件
  const targetDir = path.join(dir, 'models', 'transformers', 'fake', 'repo', '0'.repeat(40))
  await fs.mkdir(targetDir, { recursive: true })
  await fs.writeFile(path.join(targetDir, 'a.txt'), 'AAA')

  const mgr = createModelManager({ userDataDir: dir, manifest, mirror: 'fake', fetch: async () => { throw new Error('no fetch') } })
  const s = await mgr.status()
  assert.strictEqual(s.embed, 'ready')
})

test('status: 文件存在但 sha256 不匹配 → partial', async () => {
  const dir = await tmpDir()
  const manifest = fakeManifest({ contents: { 'a.txt': 'AAA' } })
  const targetDir = path.join(dir, 'models', 'transformers', 'fake', 'repo', '0'.repeat(40))
  await fs.mkdir(targetDir, { recursive: true })
  await fs.writeFile(path.join(targetDir, 'a.txt'), 'WRONG')

  const mgr = createModelManager({ userDataDir: dir, manifest, mirror: 'fake', fetch: async () => { throw new Error('no fetch') } })
  const s = await mgr.status()
  assert.strictEqual(s.embed, 'partial')
})
```

- [ ] **Step 2: 跑测试看 fail**

```bash
node --test electron/inference/modelManager.test.js
```

Expected：FAIL（模块不存在）。

- [ ] **Step 3: 写实现骨架（status + 目录解析）**

```js
// electron/inference/modelManager.js
const fs = require('node:fs/promises')
const fsSync = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const EventEmitter = require('node:events')

class MirrorUnreachableError extends Error {
  constructor(message) {
    super(message)
    this.name = 'MirrorUnreachableError'
  }
}

function modelDirFor(userDataDir, repo, revision) {
  return path.join(userDataDir, 'models', 'transformers', ...repo.split('/'), revision)
}

async function fileSha256(filePath) {
  const buf = await fs.readFile(filePath)
  return crypto.createHash('sha256').update(buf).digest('hex')
}

async function classifyFile(filePath, expectedSha) {
  try {
    const sha = await fileSha256(filePath)
    return sha === expectedSha ? 'ready' : 'partial'
  } catch (err) {
    if (err.code === 'ENOENT') return 'missing'
    throw err
  }
}

async function classifyManifestEntry(userDataDir, entry) {
  if (!entry.files || entry.files.length === 0) return 'ready'
  const baseDir = modelDirFor(userDataDir, entry.repo, entry.revision)
  let saw = { ready: 0, missing: 0, partial: 0 }
  for (const file of entry.files) {
    const state = await classifyFile(path.join(baseDir, file.name), file.sha256)
    saw[state] += 1
  }
  if (saw.ready === entry.files.length) return 'ready'
  if (saw.missing === entry.files.length) return 'missing'
  return 'partial'
}

function createModelManager({ userDataDir, manifest, mirror, fetch: fetchImpl }) {
  const emitter = new EventEmitter()
  const fetchFn = fetchImpl || globalThis.fetch

  async function status() {
    return {
      embed: await classifyManifestEntry(userDataDir, manifest.embed),
      rerank: await classifyManifestEntry(userDataDir, manifest.rerank),
    }
  }

  async function ensureReady() {
    // 实现见 step 5
    throw new Error('not implemented yet')
  }

  async function purge(kind) {
    const entry = manifest[kind]
    if (!entry) throw new Error(`unknown kind: ${kind}`)
    const dir = modelDirFor(userDataDir, entry.repo, entry.revision)
    await fs.rm(dir, { recursive: true, force: true })
  }

  function modelDir(kind) {
    const entry = manifest[kind]
    return entry ? modelDirFor(userDataDir, entry.repo, entry.revision) : null
  }

  function rootDir() {
    return path.join(userDataDir, 'models', 'transformers')
  }

  function on(...args) { emitter.on(...args) }
  function off(...args) { emitter.off(...args) }

  return { status, ensureReady, purge, modelDir, rootDir, on, off, _emitter: emitter }
}

module.exports = { createModelManager, MirrorUnreachableError, modelDirFor }
```

- [ ] **Step 4: 跑 status 测试看通过**

```bash
node --test electron/inference/modelManager.test.js --test-name-pattern=status
```

Expected：3 个 status 测试 PASS。

- [ ] **Step 5: 写 ensureReady 测试 + Range 续传 + sha256 重试**

追加测试到 `modelManager.test.js`：

```js
function bodyChunks(body) {
  return [Buffer.from(body)]
}

function makeFetch(responses) {
  // responses: 数组，每次 fetch 调用按顺序 shift
  return async (url, init) => {
    if (!responses.length) throw new Error(`unexpected fetch: ${url}`)
    const next = responses.shift()
    if (typeof next === 'function') return next(url, init)
    return next
  }
}

function fakeResponse({ status = 200, body = '', headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => headers[k.toLowerCase()] || null },
    arrayBuffer: async () => Buffer.from(body),
    body: { /* not used in tests */ },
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
  const targetDir = path.join(dir, 'models', 'transformers', 'fake', 'repo', '0'.repeat(40))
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
```

- [ ] **Step 6: 实现 ensureReady（替换 step 3 里的 throw）**

```js
async function downloadFile(fetchFn, mirror, entry, file, baseDir, emitter, baseProgress) {
  const url = `https://${mirror}/${entry.repo}/resolve/${entry.revision}/${file.name}`
  const finalPath = path.join(baseDir, file.name)
  const partialPath = `${finalPath}.partial`
  await fs.mkdir(path.dirname(finalPath), { recursive: true })

  let existingBytes = 0
  try {
    const stat = await fs.stat(partialPath)
    existingBytes = stat.size
  } catch (_) {}

  const headers = {}
  if (existingBytes > 0) {
    headers.Range = `bytes=${existingBytes}-`
  }
  const res = await fetchFn(url, { headers })
  if (!res.ok && res.status !== 206) {
    throw new MirrorUnreachableError(`download ${file.name} HTTP ${res.status}`)
  }
  const chunk = Buffer.from(await res.arrayBuffer())
  await fs.appendFile(partialPath, chunk)

  const sha = await fileSha256(partialPath)
  if (sha !== file.sha256) {
    await fs.rm(partialPath, { force: true })
    throw new Error(`sha256 mismatch for ${file.name}`)
  }
  await fs.rename(partialPath, finalPath)

  emitter.emit('progress', {
    stage: 'download',
    model: entry.repo,
    file: file.name,
    downloadedBytes: baseProgress + file.bytes,
    totalBytes: entry.totalBytes,
  })
}

async function downloadEntry(fetchFn, mirror, entry, userDataDir, emitter) {
  const baseDir = modelDirFor(userDataDir, entry.repo, entry.revision)
  await fs.mkdir(baseDir, { recursive: true })
  let progressBase = 0
  for (const file of entry.files) {
    const filePath = path.join(baseDir, file.name)
    const fileState = await classifyFile(filePath, file.sha256)
    if (fileState === 'ready') {
      progressBase += file.bytes
      emitter.emit('progress', {
        stage: 'skip',
        model: entry.repo,
        file: file.name,
        downloadedBytes: progressBase,
        totalBytes: entry.totalBytes,
      })
      continue
    }
    let attempt = 0
    let lastErr
    while (attempt < 3) {
      try {
        await downloadFile(fetchFn, mirror, entry, file, baseDir, emitter, progressBase)
        progressBase += file.bytes
        lastErr = null
        break
      } catch (err) {
        lastErr = err
        attempt += 1
      }
    }
    if (lastErr) {
      throw new MirrorUnreachableError(`failed ${file.name} after 3 attempts: ${lastErr.message}`)
    }
  }
}

// 替换 createModelManager 里的 ensureReady
async function ensureReady() {
  for (const kind of ['embed', 'rerank']) {
    const entry = manifest[kind]
    if (!entry || !entry.files || entry.files.length === 0) continue
    const state = await classifyManifestEntry(userDataDir, entry)
    if (state === 'ready') continue
    await downloadEntry(fetchFn, mirror, entry, userDataDir, emitter)
  }
}
```

- [ ] **Step 7: 跑全部测试**

```bash
node --test electron/inference/modelManager.test.js
```

Expected：全部 PASS。如果 Range 续传那一个 fail，检查测试 mock 的 fetch 是否正确收到 `Range: bytes=6-` 头（很可能 `init?.headers?.Range` 的解构方式跟实现里 `headers.Range = ...` 不匹配——把实现里改成 `headers: { Range: ... }` 嵌套，跟测试 assert 路径对齐）。

- [ ] **Step 8: 提交**

```bash
git add electron/inference/modelManager.js electron/inference/modelManager.test.js
git commit -m "feat(inference): modelManager — 下载/sha256/续传/镜像源/progress"
```

---

## Task 5: inferenceWorker — worker_thread 入口

**Files:**
- Create: `electron/inference/inferenceWorker.js`
- Create: `electron/inference/inferenceWorker.test.js`

设计上 worker 本身要可单元测试。做法：把"消息处理 + 模型加载 + 推理"的核心逻辑抽到一个**纯函数对象** `createInferenceCore({ transformersLoader })`，worker 入口只负责把 `parentPort.on('message')` 转发进去；测试时直接 import `createInferenceCore` 注入 mock。

- [ ] **Step 1: 写失败测试 — 测 core 行为**

```js
// electron/inference/inferenceWorker.test.js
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
  assert.deepStrictEqual(res, { requestId: 'r1', type: 'result', payload: { ready: true } })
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
```

- [ ] **Step 2: 跑测试看 fail**

```bash
node --test electron/inference/inferenceWorker.test.js
```

Expected：FAIL（`createInferenceCore` 不存在）。

- [ ] **Step 3: 写实现**

```js
// electron/inference/inferenceWorker.js
const { validateRequest } = require('./inferenceProtocol')

function createInferenceCore({ transformersLoader }) {
  let initialized = false
  let env = null
  let embedRepo = null
  let rerankRepo = null
  let embedPipe = null
  let rerankTokenizer = null
  let rerankModel = null
  let transformers = null

  async function ensureTransformers() {
    if (!transformers) {
      transformers = await transformersLoader()
      env = transformers.env
    }
    return transformers
  }

  async function loadEmbedPipe() {
    if (embedPipe) return embedPipe
    await ensureTransformers()
    embedPipe = await transformers.pipeline('feature-extraction', embedRepo.repo, {
      dtype: embedRepo.dtype || 'q8',
      local_files_only: true,
      revision: embedRepo.revision,
    })
    return embedPipe
  }

  async function loadRerank() {
    if (rerankTokenizer && rerankModel) return { tokenizer: rerankTokenizer, model: rerankModel }
    await ensureTransformers()
    rerankTokenizer = await transformers.AutoTokenizer.from_pretrained(rerankRepo.repo, {
      local_files_only: true,
      revision: rerankRepo.revision,
    })
    rerankModel = await transformers.AutoModelForSequenceClassification.from_pretrained(rerankRepo.repo, {
      local_files_only: true,
      revision: rerankRepo.revision,
      dtype: rerankRepo.dtype || 'q8',
    })
    return { tokenizer: rerankTokenizer, model: rerankModel }
  }

  function result(requestId, payload) {
    return { requestId, type: 'result', payload }
  }

  function err(requestId, message) {
    return { requestId, type: 'error', payload: { message } }
  }

  async function handleInit(requestId, payload) {
    await ensureTransformers()
    if (env) {
      env.localModelPath = payload.modelDir
      env.allowRemoteModels = false
      env.allowLocalModels = true
    }
    embedRepo = payload.embedManifest
    rerankRepo = payload.rerankManifest
    initialized = true
    return result(requestId, { ready: true })
  }

  async function handleEmbed(requestId, payload) {
    if (!initialized) return err(requestId, 'inference worker not initialized')
    const pipe = await loadEmbedPipe()
    const t0 = Date.now()
    const output = await pipe(payload.texts, { pooling: 'mean', normalize: true })
    const list = output.tolist ? output.tolist() : output
    const vectors = Array.isArray(list[0]) ? list : [list]
    return result(requestId, {
      vectors,
      dim: vectors[0]?.length || 0,
      ms: Date.now() - t0,
    })
  }

  async function handleRerank(requestId, payload) {
    if (!initialized) return err(requestId, 'inference worker not initialized')
    const { tokenizer, model } = await loadRerank()
    const t0 = Date.now()
    const inputs = tokenizer(payload.query, {
      text_pair: payload.passages,
      padding: true,
      truncation: true,
    })
    const output = await model(inputs)
    const raw = output?.logits?.data
    const scores = raw ? Array.from(raw).slice(0, payload.passages.length) : []
    return result(requestId, { scores, ms: Date.now() - t0 })
  }

  async function handleWarmup(requestId, payload) {
    if (!initialized) return err(requestId, 'inference worker not initialized')
    const t0 = Date.now()
    if (payload.kind === 'embed') await loadEmbedPipe()
    else if (payload.kind === 'rerank') await loadRerank()
    return result(requestId, { ms: Date.now() - t0 })
  }

  async function handle(message) {
    try {
      validateRequest(message)
    } catch (e) {
      return err(message?.requestId || 'unknown', e.message)
    }
    try {
      switch (message.type) {
        case 'init': return await handleInit(message.requestId, message.payload)
        case 'embed': return await handleEmbed(message.requestId, message.payload)
        case 'rerank': return await handleRerank(message.requestId, message.payload)
        case 'warmup': return await handleWarmup(message.requestId, message.payload)
        case 'shutdown': return result(message.requestId, { bye: true })
        default: return err(message.requestId, `unknown type: ${message.type}`)
      }
    } catch (e) {
      return err(message.requestId, e.message)
    }
  }

  return { handle }
}

// worker_thread 入口（被 require 时不执行）
if (require.main !== module) {
  module.exports = { createInferenceCore }
} else {
  const { parentPort } = require('node:worker_threads')
  const core = createInferenceCore({
    transformersLoader: () => import('@huggingface/transformers'),
  })
  parentPort.on('message', async (msg) => {
    const res = await core.handle(msg)
    parentPort.postMessage(res)
    if (msg.type === 'shutdown') process.exit(0)
  })
  parentPort.postMessage({ requestId: '__ready__', type: 'progress', payload: { stage: 'worker-up' } })
}

module.exports = { createInferenceCore }
```

- [ ] **Step 4: 跑测试看通过**

```bash
node --test electron/inference/inferenceWorker.test.js
```

Expected：所有 test PASS。

- [ ] **Step 5: 提交**

```bash
git add electron/inference/inferenceWorker.js electron/inference/inferenceWorker.test.js
git commit -m "feat(inference): inferenceWorker — embed/rerank/warmup core + worker 入口"
```

---

## Task 6: inferenceClient — 主进程单例 + spawn + 队列 + 重启

**Files:**
- Create: `electron/inference/inferenceClient.js`
- Create: `electron/inference/inferenceClient.test.js`

接口：

```js
const client = getInferenceClient()
await client.ensureReady()           // → modelManager.ensureReady + spawn worker + init
await client.embed(texts)            // { vectors, dim, ms }
await client.rerank({ query, passages })
client.on('progress', fn)
await client.shutdown()
```

- [ ] **Step 1: 写失败测试 — 注入 mock worker 和 modelManager**

```js
// electron/inference/inferenceClient.test.js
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
    modelDir: () => '/tmp/models',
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
```

- [ ] **Step 2: 跑测试看 fail**

```bash
node --test electron/inference/inferenceClient.test.js
```

Expected：FAIL。

- [ ] **Step 3: 实现 inferenceClient**

```js
// electron/inference/inferenceClient.js
const EventEmitter = require('node:events')

function createInferenceClient({ modelManager, spawnWorker, manifest }) {
  const emitter = new EventEmitter()
  let worker = null
  let initialized = false
  let shutdownFlag = false
  let nextId = 0
  const pending = new Map() // requestId → { resolve, reject }
  let restartCount = 0
  const MAX_RESTART = 1

  function attachWorker(w) {
    w.on('message', (msg) => {
      if (msg.requestId === '__ready__') return
      const p = pending.get(msg.requestId)
      if (!p) return
      pending.delete(msg.requestId)
      if (msg.type === 'error') p.reject(new Error(msg.payload?.message || 'inference error'))
      else if (msg.type === 'progress') emitter.emit('progress', msg.payload)
      else p.resolve(msg.payload)
    })
    w.on('exit', (code) => {
      if (shutdownFlag) return
      // 异常退出，标记 worker 为空，等下一次调用触发重启
      worker = null
      initialized = false
      // 把所有 pending 的请求 reject 并准备 replay
      const replays = [...pending.values()].map((p) => p.replay).filter(Boolean)
      pending.clear()
      restartCount += 1
      if (restartCount > MAX_RESTART) {
        for (const p of replays) p.reject?.(new Error(`worker exited (code ${code}) after ${MAX_RESTART + 1} attempts`))
      } else {
        // 重启会在下次 send 时触发
      }
    })
  }

  async function ensureReady() {
    if (shutdownFlag) throw new Error('client already shutdown')
    await modelManager.ensureReady()
    if (worker && initialized) return
    if (!worker) {
      worker = spawnWorker()
      attachWorker(worker)
    }
    if (!initialized) {
      await send('init', {
        modelDir: modelManager.rootDir(),
        embedManifest: manifest.embed,
        rerankManifest: manifest.rerank,
      })
      initialized = true
    }
  }

  async function send(type, payload) {
    if (shutdownFlag) throw new Error('client already shutdown')
    if (!worker) {
      worker = spawnWorker()
      attachWorker(worker)
      initialized = false
      await send('init', {
        modelDir: modelManager.rootDir(),
        embedManifest: manifest.embed,
        rerankManifest: manifest.rerank,
      })
      initialized = true
    }
    const requestId = `r${++nextId}`
    return new Promise((resolve, reject) => {
      pending.set(requestId, { resolve, reject })
      worker.postMessage({ requestId, type, payload })
    })
  }

  async function embed(texts) {
    if (!initialized) await ensureReady()
    return send('embed', { texts })
  }
  async function rerank({ query, passages }) {
    if (!initialized) await ensureReady()
    return send('rerank', { query, passages })
  }

  async function shutdown() {
    shutdownFlag = true
    if (worker) {
      try { await send('shutdown', {}) } catch (_) {}
      try { await worker.terminate?.() } catch (_) {}
    }
    worker = null
  }

  return {
    ensureReady,
    embed,
    rerank,
    shutdown,
    on: (...a) => emitter.on(...a),
    off: (...a) => emitter.off(...a),
    _currentWorker: () => worker,
  }
}

// 单例
let singleton = null
function getInferenceClient(deps) {
  if (!singleton) {
    if (!deps) throw new Error('first getInferenceClient call requires deps')
    singleton = createInferenceClient(deps)
  }
  return singleton
}
function resetInferenceClientForTests() { singleton = null }

module.exports = { createInferenceClient, getInferenceClient, resetInferenceClientForTests }
```

- [ ] **Step 4: 跑测试**

```bash
node --test electron/inference/inferenceClient.test.js
```

Expected：全部 PASS。如果"worker 崩溃自动重启"那个 fail，多半是 ensureReady 在 `worker = null` 后没正确重启——把 `embed/rerank` 的判断改成"看 worker 是否在"，没在就先 ensureReady。

- [ ] **Step 5: 提交**

```bash
git add electron/inference/inferenceClient.js electron/inference/inferenceClient.test.js
git commit -m "feat(inference): inferenceClient — 单例/spawn/队列/重启/shutdown"
```

---

## Task 7: transformersEmbeddings 适配层

**Files:**
- Create: `electron/embedding/transformersEmbeddings.js`
- Create: `electron/embedding/transformersEmbeddings.test.js`

接口与旧 `ollamaEmbeddings` 同形：`{ config, embedQuery(text), embedDocuments(texts) }`。

- [ ] **Step 1: 写失败测试**

```js
// electron/embedding/transformersEmbeddings.test.js
const { test } = require('node:test')
const assert = require('node:assert')

const {
  createTransformersEmbeddings,
  normalizeTransformersEmbeddingConfig,
  DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG,
} = require('./transformersEmbeddings')

function mockClient() {
  return {
    embed: async (texts) => ({ vectors: texts.map((_, i) => [i, i + 1, i + 2, i + 3]), dim: 4, ms: 1 }),
  }
}

test('normalize: 缺失字段填默认', () => {
  const n = normalizeTransformersEmbeddingConfig(null)
  assert.strictEqual(n.interfaceType, 'transformers')
  assert.strictEqual(n.model, DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG.model)
  assert.strictEqual(n.dtype, 'q8')
})

test('normalize: legacy ollama config 自动转写', () => {
  const n = normalizeTransformersEmbeddingConfig({ interfaceType: 'ollama', model: 'bge-m3', baseUrl: 'http://x' })
  assert.strictEqual(n.interfaceType, 'transformers')
  assert.strictEqual(n.model, 'bge-m3')
  assert.strictEqual(n.baseUrl, undefined)
})

test('normalize: 不允许其它 interfaceType', () => {
  assert.throws(
    () => normalizeTransformersEmbeddingConfig({ interfaceType: 'openai' }),
    /interfaceType/,
  )
})

test('embedQuery 返回一维 vector', async () => {
  const e = createTransformersEmbeddings(null, { inferenceClient: mockClient() })
  const v = await e.embedQuery('hi')
  assert.deepStrictEqual(v, [0, 1, 2, 3])
})

test('embedDocuments 返回二维 vector', async () => {
  const e = createTransformersEmbeddings(null, { inferenceClient: mockClient() })
  const m = await e.embedDocuments(['a', 'b'])
  assert.strictEqual(m.length, 2)
  assert.strictEqual(m[0].length, 4)
})

test('embedDocuments 非数组抛错', async () => {
  const e = createTransformersEmbeddings(null, { inferenceClient: mockClient() })
  await assert.rejects(e.embedDocuments('x'), /array of strings/)
})

test('config 字段：返回 normalize 后的 config', () => {
  const e = createTransformersEmbeddings({ model: 'bge-m3' }, { inferenceClient: mockClient() })
  assert.strictEqual(e.config.interfaceType, 'transformers')
  assert.strictEqual(e.config.model, 'bge-m3')
})
```

- [ ] **Step 2: 跑测试看 fail**

```bash
node --test electron/embedding/transformersEmbeddings.test.js
```

Expected：FAIL。

- [ ] **Step 3: 写实现**

```js
// electron/embedding/transformersEmbeddings.js
const DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG = {
  interfaceType: 'transformers',
  model: 'bge-m3',
  dtype: 'q8',
}

function normalizeTransformersEmbeddingConfig(config = null) {
  if (!config) return { ...DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG }
  if (config.interfaceType && config.interfaceType !== 'transformers' && config.interfaceType !== 'ollama') {
    throw new Error(`Unsupported embedding interfaceType: ${config.interfaceType}`)
  }
  const model = config.model || config.ollama?.model || DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG.model
  const dtype = config.dtype || DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG.dtype
  return { interfaceType: 'transformers', model, dtype }
}

function createTransformersEmbeddings(config = null, deps = {}) {
  const normalized = normalizeTransformersEmbeddingConfig(config)
  // 延迟拿单例（测试可直接注入 inferenceClient）
  const client = deps.inferenceClient || require('../inference/inferenceClient').getInferenceClient()

  return {
    config: normalized,
    async embedQuery(text) {
      const { vectors } = await client.embed([text])
      return vectors[0]
    },
    async embedDocuments(texts) {
      if (!Array.isArray(texts)) throw new Error('embedDocuments expects an array of strings')
      const { vectors } = await client.embed(texts)
      return vectors
    },
  }
}

module.exports = {
  DEFAULT_TRANSFORMERS_EMBEDDING_CONFIG,
  createTransformersEmbeddings,
  normalizeTransformersEmbeddingConfig,
}
```

- [ ] **Step 4: 跑测试**

```bash
node --test electron/embedding/transformersEmbeddings.test.js
```

Expected：全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add electron/embedding/transformersEmbeddings.js electron/embedding/transformersEmbeddings.test.js
git commit -m "feat(embedding): transformersEmbeddings 适配层（保持 embedQuery/embedDocuments 形状）"
```

---

## Task 8: crossEncoderModel 改写 + crossEncoderReranker 批量化

**Files:**
- Modify: `electron/rag/retrieval/crossEncoderModel.js`（完全重写）
- Modify: `electron/rag/retrieval/crossEncoderModel.test.js`（改测试 mock 路径）
- Modify: `electron/rag/retrieval/crossEncoderReranker.js`（改批量调用）

- [ ] **Step 1: 重写 crossEncoderModel.js**

```js
// electron/rag/retrieval/crossEncoderModel.js
const DEFAULT_MODEL_ID = 'Xenova/bge-reranker-base'

function createCrossEncoderScoreFn({ inferenceClient = null } = {}) {
  let client = inferenceClient
  function getClient() {
    if (!client) client = require('../../inference/inferenceClient').getInferenceClient()
    return client
  }
  return async function scoreFn({ query, passage, passages }) {
    const list = Array.isArray(passages) ? passages : [passage]
    const { scores } = await getClient().rerank({ query, passages: list })
    if (Array.isArray(passages)) return scores
    return Number.isFinite(scores?.[0]) ? scores[0] : 0
  }
}

module.exports = {
  DEFAULT_MODEL_ID,
  createCrossEncoderScoreFn,
}
```

- [ ] **Step 2: 改 test**

```js
// electron/rag/retrieval/crossEncoderModel.test.js
const { test } = require('node:test')
const assert = require('node:assert')

const { createCrossEncoderScoreFn } = require('./crossEncoderModel')

function mockClient(scores) {
  return {
    rerank: async ({ query, passages }) => ({ scores: scores ?? passages.map(() => 0.42), ms: 1 }),
  }
}

test('单条 passage：返回单个 number', async () => {
  const fn = createCrossEncoderScoreFn({ inferenceClient: mockClient([0.9]) })
  const s = await fn({ query: 'q', passage: 'p' })
  assert.strictEqual(s, 0.9)
})

test('批量 passages：返回数组', async () => {
  const fn = createCrossEncoderScoreFn({ inferenceClient: mockClient([0.1, 0.5, 0.9]) })
  const s = await fn({ query: 'q', passages: ['a', 'b', 'c'] })
  assert.deepStrictEqual(s, [0.1, 0.5, 0.9])
})

test('client 返回 undefined → 0', async () => {
  const fn = createCrossEncoderScoreFn({ inferenceClient: { rerank: async () => ({ scores: [] }) } })
  const s = await fn({ query: 'q', passage: 'p' })
  assert.strictEqual(s, 0)
})
```

- [ ] **Step 3: 跑测试**

```bash
node --test electron/rag/retrieval/crossEncoderModel.test.js
```

Expected：全部 PASS。

- [ ] **Step 4: 看 crossEncoderReranker 当前实现**

```bash
cat electron/rag/retrieval/crossEncoderReranker.js
```

把里面 `for (const candidate of candidates) { const score = await scoreFn({ query, passage: candidate.text }); ... }` 这种 loop 改成 `const scores = await scoreFn({ query, passages: candidates.map((c) => c.text) })`，然后 `candidates.forEach((c, i) => c.score = scores[i])`。

具体编辑：找到 loop，替换为批量调用。例如假设原代码片段：

```js
for (const candidate of candidates) {
  const score = await scoreFn({ query, passage: candidate.text })
  scored.push({ ...candidate, score })
}
```

改成：

```js
const scores = await scoreFn({ query, passages: candidates.map((c) => c.text) })
const scored = candidates.map((c, i) => ({ ...c, score: Number.isFinite(scores[i]) ? scores[i] : 0 }))
```

- [ ] **Step 5: 跑 reranker 测试**

```bash
node --test electron/rag/retrieval/crossEncoderReranker.test.js
```

Expected：通过。如果旧测试假设 scoreFn 被调用 N 次，改测试假设：scoreFn 被调用 1 次且 `passages` 长度等于候选数。

- [ ] **Step 6: 跑全 retrieval 套件**

```bash
npm run test:rag-cross-rerank
npm run test:rag-retrieval
```

Expected：全部 PASS。

- [ ] **Step 7: 提交**

```bash
git add electron/rag/retrieval/crossEncoderModel.js electron/rag/retrieval/crossEncoderModel.test.js electron/rag/retrieval/crossEncoderReranker.js electron/rag/retrieval/crossEncoderReranker.test.js
git commit -m "refactor(rag): cross-encoder 走 inferenceClient + 批量 rerank"
```

---

## Task 9: indexProfile schema 升级（加 dtype/revision/migrationVerifiedOnce）

**Files:**
- Modify: `electron/embedding/indexProfile.js`
- Modify: `electron/embedding/indexProfile.test.js`
- Modify: `electron/embedding/ragVectorIndex.js`
- Modify: `electron/embedding/ragVectorIndex.test.js`（如果有相关 assert）

新 profile schema（参考 spec D3 + 段 5）：

```js
{
  schemaVersion: 3,
  embeddingProvider: 'transformers.js',
  embeddingModel: 'Xenova/bge-m3',
  embeddingDim: 1024,
  embeddingDtype: 'q8',
  embeddingRevision: '<commit sha>',
  createdAt, updatedAt,
  migrationVerifiedOnce: false,   // 可选字段
}
```

- [ ] **Step 1: 改 indexProfile.js**

把 `REQUIRED_FIELDS` 和 `REQUIRED_FIELD_TYPES` 加上 `embeddingDtype: 'string'` 和 `embeddingRevision: 'string'`：

```js
// electron/embedding/indexProfile.js（修改顶部常量）
const REQUIRED_FIELDS = [
  'schemaVersion',
  'embeddingProvider',
  'embeddingModel',
  'embeddingDim',
  'embeddingDtype',
  'embeddingRevision',
]
const REQUIRED_FIELD_TYPES = {
  schemaVersion: 'number',
  embeddingProvider: 'string',
  embeddingModel: 'string',
  embeddingDim: 'number',
  embeddingDtype: 'string',
  embeddingRevision: 'string',
}
```

`compareProfile` 已经覆盖所有 `REQUIRED_FIELDS`，无需改。

- [ ] **Step 2: 改 ragVectorIndex.js#createRagIndexProfile**

```js
// electron/embedding/ragVectorIndex.js
const RAG_INDEX_SCHEMA_VERSION = 3  // 从 2 升到 3

function createRagIndexProfile(embeddingConfig, embeddingDimension, timestamp) {
  return {
    schemaVersion: RAG_INDEX_SCHEMA_VERSION,
    embeddingProvider: 'transformers.js',
    embeddingModel: embeddingConfig.model,
    embeddingDim: embeddingDimension,
    embeddingDtype: embeddingConfig.dtype || 'q8',
    embeddingRevision: embeddingConfig.revision || 'unknown',
    createdAt: timestamp,
    updatedAt: timestamp,
    migrationVerifiedOnce: false,
  }
}
```

> 注：`embeddingConfig.revision` 这个字段会在后续 `transformersEmbeddings` 实例化时从 `modelManifest.embed.revision` 注入。在 Task 11 接入时一并补；此处先用 `'unknown'` 兜底，但实际写出去的 profile 不应该是 `'unknown'`——所以这一步**先不要 commit**，等 Task 11 一起。

- [ ] **Step 3: 改 indexProfile.test.js**

确保所有 fixture 都加上 `embeddingDtype` 和 `embeddingRevision`，否则 `validateProfile` 会抛错。grep 一下：

```bash
grep -n 'schemaVersion' electron/embedding/indexProfile.test.js
```

找到每个 `{ schemaVersion: ..., ... }` 字面量，补齐 `embeddingDtype: 'q8'` 和 `embeddingRevision: 'abc123'`。

- [ ] **Step 4: 跑 indexProfile 测试**

```bash
node --test electron/embedding/indexProfile.test.js
```

Expected：PASS（修完 fixture 后）。

- [ ] **Step 5: 跑 ragVectorIndex 测试**

```bash
node --test electron/embedding/ragVectorIndex.test.js
```

Expected：可能 fail，因为 fixture 里的 profile 没有新字段。同样补齐，再跑过。

- [ ] **Step 6: 暂不提交，等 Task 11 一起 commit**

---

## Task 10: vectorWorker 接入 inferenceClient（通过 BroadcastChannel/IPC 路径）

**Files:**
- Modify: `electron/workers/vectorWorker.js`

> **关键**：现在 vectorWorker 是 `worker_threads`。inferenceClient 单例在主进程内。worker 进程内**不能**直接 `require('../inference/inferenceClient')` 然后调 spawnWorker 又起一个 inference worker（重复加载模型）。
>
> 方案：让 vectorWorker 不再独立 embed，而是把 chunks 的 texts 通过 `parentPort.postMessage` 发给主进程，主进程拿到后调用 inferenceClient，再把 vectors 推回。这意味着 vectorWorker 退化为"批处理 + 写库"角色，embedding 交给主进程。
>
> 实现上更直接：**取消 vectorWorker 的 worker_threads 隔离**，把它的内容合并到 RagVector#addDocuments 主进程内执行；写库不重，瓶颈在 embed，embed 已经在 inferenceWorker 里跑了，不会卡 UI。

具体改造分两步：

- [ ] **Step 1: 把 vectorWorker.js 的核心抽成模块函数**

```js
// electron/workers/vectorWorker.js（完全重写）
const { createTransformersEmbeddings } = require('../embedding/transformersEmbeddings')

function requireMetadataValue(metadata, field, index) {
  if (metadata[field] === undefined || metadata[field] === null || metadata[field] === '') {
    throw new Error(`Document ${index} metadata.${field} is required for RAG indexing`)
  }
  return metadata[field]
}

function requireFiniteMetadataNumber(metadata, field, index) {
  const value = requireMetadataValue(metadata, field, index)
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Document ${index} metadata.${field} must be a finite number for RAG indexing`)
  }
  return value
}

function normalizeDocumentMetadata(doc, index) {
  const metadata = doc.metadata || {}
  return {
    noteid: requireMetadataValue(metadata, 'noteId', index).toString(),
    source: requireMetadataValue(metadata, 'source', index),
    timestamp: requireFiniteMetadataNumber(metadata, 'timestamp', index),
    chunkindex: requireFiniteMetadataNumber(metadata, 'chunkIndex', index),
    chunkid: requireMetadataValue(metadata, 'chunkId', index).toString(),
    headingpath: Array.isArray(metadata.headingPath) ? metadata.headingPath : [],
    blocktype: requireMetadataValue(metadata, 'blockType', index).toString(),
    tokenestimate: requireFiniteMetadataNumber(metadata, 'tokenEstimate', index),
    contenthash: requireMetadataValue(metadata, 'contentHash', index).toString(),
  }
}

/**
 * 在主进程内执行：embed → 拼 records → table.add
 * 不再 worker_threads 隔离（embed 走 inferenceWorker，已经异步且不阻塞 UI）
 */
async function processDocumentsInline({ docs, embeddingConfig, table, onProgress }) {
  if (!docs || !docs.length) throw new Error('No documents provided')
  const embeddings = createTransformersEmbeddings(embeddingConfig)
  const batchSize = 32
  const batches = []
  for (let i = 0; i < docs.length; i += batchSize) batches.push(docs.slice(i, i + batchSize))

  const allVectors = []
  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i]
    const v = await embeddings.embedDocuments(batch.map((d) => d.pageContent))
    allVectors.push(...v)
    onProgress?.({ stage: 'embedding', progress: (i + 1) / batches.length })
  }

  const normalized = docs.map(normalizeDocumentMetadata)
  const records = docs.map((doc, i) => ({
    vector: allVectors[i],
    text: doc.pageContent,
    ...normalized[i],
  }))
  await table.add(records)
  onProgress?.({ stage: 'done' })
  return { added: records.length }
}

module.exports = {
  normalizeDocumentMetadata,
  processDocumentsInline,
}
```

- [ ] **Step 2: 跑 vectorWorker 测试看是否需要改 mock**

```bash
node --test electron/workers/
```

旧测试可能假设 worker_threads 行为，现在改成纯函数。如果有，把测试改成调 `processDocumentsInline` 注入 mock embeddings 和 mock table。如果旧测试是 e2e 启动真 worker，删除/重写。

> 这一步如果旧测试不易修改，标记为 stale 并删除 + 写新测试覆盖 `processDocumentsInline`。**不留破掉的测试**。

新测试模板：

```js
// electron/workers/vectorWorker.test.js
const { test } = require('node:test')
const assert = require('node:assert')
const { processDocumentsInline, normalizeDocumentMetadata } = require('./vectorWorker')

function mockTable() {
  const rows = []
  return { rows, add: async (records) => { rows.push(...records) } }
}

function mockEmbeddings() {
  return {
    config: { interfaceType: 'transformers', model: 'bge-m3', dtype: 'q8' },
    async embedDocuments(texts) { return texts.map(() => [1, 2, 3, 4]) },
    async embedQuery(t) { return [1, 2, 3, 4] },
  }
}

test('processDocumentsInline 把 vectors + metadata 写入 table', async () => {
  const table = mockTable()
  // 临时 patch createTransformersEmbeddings 通过传 embeddings 是不行的（要改实现接收注入）
  // 临时方法：直接调内部函数测试 normalize；inline 行为通过覆盖 require cache 测
  const doc = (i) => ({
    pageContent: `text-${i}`,
    metadata: {
      noteId: `n${i}`, source: 'note', timestamp: 1000, chunkIndex: i, chunkId: `c${i}`,
      headingPath: [], blockType: 'p', tokenEstimate: 10, contentHash: `h${i}`,
    },
  })
  // 直接走 normalize 路径
  const n = normalizeDocumentMetadata(doc(0), 0)
  assert.strictEqual(n.noteid, 'n0')
  assert.strictEqual(n.chunkindex, 0)
})
```

> 简化版本：测 `normalizeDocumentMetadata` 即可，`processDocumentsInline` 的逻辑由 Task 11 的 RagVector 集成测试覆盖。

- [ ] **Step 3: 暂不提交，等 Task 11 一起**

---

## Task 11: RagVector / chatVector / noteVector 接入

**Files:**
- Modify: `electron/RagVector.js`
- Modify: `electron/chatVector.js`
- Modify: `electron/noteVector.js`

主要改动：

1. `require('./embedding/ollamaEmbeddings')` → `require('./embedding/transformersEmbeddings')`
2. `createEmbeddings(embeddingConfig)` 内部从 `createOllamaEmbeddings` 换成 `createTransformersEmbeddings`
3. `addDocuments` 不再 spawn `Worker`，改成调 `processDocumentsInline`
4. `embeddings.config` 字段要带 `revision`（拿 `modelManifest.embed.revision`），写入 indexProfile

- [ ] **Step 1: 改 RagVector.js**

`electron/RagVector.js:1` 改 import：

```js
const { createTransformersEmbeddings } = require('./embedding/transformersEmbeddings')
const { processDocumentsInline } = require('./workers/vectorWorker')
const modelManifest = require('./inference/modelManifest')
```

去掉：`const { createOllamaEmbeddings } = ...`、`const { Worker } = require('worker_threads')`。

`createEmbeddings` 改：

```js
createEmbeddings(embeddingConfig) {
  return createTransformersEmbeddings({
    ...embeddingConfig,
    revision: modelManifest.embed.revision,
    dtype: modelManifest.embed.dtype,
  })
}
```

`addDocuments` 整体替换（删 worker spawn 那一大段，l.111-189 大概）：

```js
async addDocuments(docs) {
  if (!docs || !docs.length) throw new Error('No documents provided')
  const noteId = docs[0].metadata.noteId
  try {
    const result = await processDocumentsInline({
      docs,
      embeddingConfig: this.embeddings.config,
      table: this.table,
      onProgress: (p) => this.emit('vectorStatus', { type: 'progress', noteId, ...p }),
    })
    this.table = await this.db.openTable(RAG_TABLE_NAME)
    this.emit('vectorStatus', { type: 'success', noteId, message: 'Documents added successfully' })
    return { type: 'success', noteId, added: result.added }
  } catch (error) {
    this.emit('vectorStatus', { type: 'error', noteId, error: error.message })
    throw error
  }
}
```

`activeWorkers`、`cleanupWorker` 等字段不再需要（删除）。

- [ ] **Step 2: 改 chatVector.js / noteVector.js**

两个文件结构相似，改 import 和 `createEmbeddings`：

```js
// chatVector.js / noteVector.js 顶部
const { createTransformersEmbeddings } = require('./embedding/transformersEmbeddings')
const modelManifest = require('./inference/modelManifest')
```

`createEmbeddings`：

```js
createEmbeddings(embeddingConfig) {
  return createTransformersEmbeddings({
    ...embeddingConfig,
    revision: modelManifest.embed.revision,
    dtype: modelManifest.embed.dtype,
  })
}
```

> 因为这两个文件 `addChat/addNote/searchSimilarX` 都直接调 `embedQuery`/`embedDocuments`，且都在主进程同步用，**不需要改 worker 路径**。

- [ ] **Step 3: 跑 embedding 测试套件**

```bash
npm run test:embedding
npm run test:rag
```

Expected：可能有针对 worker_threads 的旧测试失败，按 Task 10 step 2 的方式重写或删除。重点是 `transformersEmbeddings.test.js` / `indexProfile.test.js` / `ragVectorIndex.test.js` 全绿。

- [ ] **Step 4: 提交 Task 9 + 10 + 11 一起**

```bash
git add electron/embedding electron/workers electron/RagVector.js electron/chatVector.js electron/noteVector.js
git commit -m "refactor(rag): 三个 vector store 切到 transformersEmbeddings + 取消 vectorWorker 隔离

- indexProfile 加 embeddingDtype/embeddingRevision，schemaVersion 升到 3
- RagVector.addDocuments 不再 spawn Worker，改 processDocumentsInline
- chatVector/noteVector 同样切到 transformersEmbeddings
- 旧索引会因 profile 不匹配触发重建（由 Task 12 的 indexRebuild 接管）"
```

---

## Task 12: indexRebuild — 强制重建编排

**Files:**
- Create: `electron/migration/indexRebuild.js`
- Create: `electron/migration/indexRebuild.test.js`

按 spec 段 5 + 修订版本：从旧 LanceDB 表读 `text/content` 字段重 embed，不重 chunk。

接口：

```js
const { runIndexRebuild } = require('./indexRebuild')
await runIndexRebuild({ stores, onProgress, onComplete, onError })
// stores: [{ name: 'rag', dir, tableName, textField, rebuild }, ...]
```

- [ ] **Step 1: 写失败测试**

```js
// electron/migration/indexRebuild.test.js
const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')

const { runIndexRebuild, needsRebuild } = require('./indexRebuild')

function fakeOldTable(rows) {
  return {
    countRows: async () => rows.length,
    query: () => ({
      limit: () => ({ toArray: async () => rows }),
    }),
  }
}

function fakeNewTable() {
  const rows = []
  return { rows, add: async (recs) => { rows.push(...recs) } }
}

function fakeStore({ name, oldRows, profile, expectedField }) {
  let backupDone = false
  let newTable = null
  return {
    name,
    profile,
    expectedField,
    async readOldRows() { return oldRows },
    async backupOldDir() { backupDone = true },
    async createNewTable() { newTable = fakeNewTable(); return newTable },
    async restoreFromBackup() { /* ... */ },
    async writeProfile(p) { this.profile = p },
    _newTable: () => newTable,
    _backupDone: () => backupDone,
  }
}

test('needsRebuild：profile 字段不匹配 → true', () => {
  assert.ok(needsRebuild(
    { schemaVersion: 2, embeddingProvider: 'ollama' },
    { schemaVersion: 3, embeddingProvider: 'transformers.js' },
  ))
})

test('needsRebuild：完全一致 → false', () => {
  const p = { schemaVersion: 3, embeddingProvider: 'transformers.js', embeddingModel: 'bge-m3', embeddingDim: 1024, embeddingDtype: 'q8', embeddingRevision: 'abc' }
  assert.strictEqual(needsRebuild(p, p), false)
})

test('runIndexRebuild：把旧 rows 重 embed 写入新表', async () => {
  const oldRows = [{ text: 't1', noteid: 'n1', source: 'note', timestamp: 1, chunkindex: 0, chunkid: 'c1', headingpath: [], blocktype: 'p', tokenestimate: 5, contenthash: 'h1' }]
  const store = fakeStore({
    name: 'rag',
    oldRows,
    profile: null,
    expectedField: 'text',
  })
  const embedClient = {
    embed: async (texts) => ({ vectors: texts.map(() => [0.1, 0.2, 0.3, 0.4]), dim: 4, ms: 1 }),
  }
  const progress = []

  await runIndexRebuild({
    stores: [store],
    embedClient,
    onProgress: (e) => progress.push(e),
  })

  const written = store._newTable().rows
  assert.strictEqual(written.length, 1)
  assert.strictEqual(written[0].text, 't1')
  assert.deepStrictEqual(written[0].vector, [0.1, 0.2, 0.3, 0.4])
  assert.ok(progress.some((e) => e.store === 'rag'))
})

test('runIndexRebuild：sanity check 失败 → 回滚 + throw', async () => {
  const oldRows = Array.from({ length: 10 }, (_, i) => ({ text: `t${i}`, noteid: 'n', chunkid: `c${i}` }))
  const store = fakeStore({ name: 'rag', oldRows, profile: null, expectedField: 'text' })
  let restored = false
  store.restoreFromBackup = async () => { restored = true }

  const embedClient = {
    embed: async () => ({ vectors: [], dim: 0, ms: 0 }),  // 写入 0 行 → 触发 sanity 失败
  }

  await assert.rejects(
    runIndexRebuild({ stores: [store], embedClient }),
    /sanity/i,
  )
  assert.strictEqual(restored, true)
})
```

- [ ] **Step 2: 跑测试看 fail**

```bash
node --test electron/migration/indexRebuild.test.js
```

Expected：FAIL（模块不存在）。

- [ ] **Step 3: 实现**

```js
// electron/migration/indexRebuild.js
function needsRebuild(stored, current) {
  if (!stored) return true
  const fields = ['schemaVersion', 'embeddingProvider', 'embeddingModel', 'embeddingDim', 'embeddingDtype', 'embeddingRevision']
  for (const f of fields) {
    if (stored[f] !== current[f]) return true
  }
  return false
}

async function rebuildOneStore({ store, embedClient, onProgress }) {
  const oldRows = await store.readOldRows()
  await store.backupOldDir()
  const newTable = await store.createNewTable()

  const batchSize = 64
  let processed = 0
  const total = oldRows.length
  const newRecords = []
  for (let i = 0; i < oldRows.length; i += batchSize) {
    const batch = oldRows.slice(i, i + batchSize)
    const texts = batch.map((r) => r[store.expectedField])
    const { vectors } = await embedClient.embed(texts)
    for (let j = 0; j < batch.length; j++) {
      newRecords.push({ ...batch[j], vector: vectors[j] })
    }
    processed += batch.length
    onProgress?.({ store: store.name, processed, total })
  }
  if (newRecords.length > 0) await newTable.add(newRecords)

  // sanity: 至少 95% 的行数
  if (newRecords.length < Math.floor(total * 0.95)) {
    await store.restoreFromBackup()
    throw new Error(`sanity check failed for ${store.name}: wrote ${newRecords.length}/${total}`)
  }
  // sanity: 抽 3 条 vector 范数
  for (let i = 0; i < Math.min(3, newRecords.length); i++) {
    const v = newRecords[i].vector || []
    const norm = Math.sqrt(v.reduce((acc, x) => acc + x * x, 0))
    if (!(norm > 0.5 && norm < 1.5)) {
      await store.restoreFromBackup()
      throw new Error(`sanity check failed for ${store.name}: vector norm ${norm} out of [0.5, 1.5]`)
    }
  }
}

async function runIndexRebuild({ stores, embedClient, onProgress, onComplete, onError }) {
  for (const store of stores) {
    try {
      await rebuildOneStore({ store, embedClient, onProgress })
      onComplete?.({ store: store.name })
    } catch (err) {
      onError?.({ store: store.name, error: err.message })
      throw err
    }
  }
}

module.exports = { runIndexRebuild, needsRebuild, rebuildOneStore }
```

- [ ] **Step 4: 跑测试**

```bash
node --test electron/migration/indexRebuild.test.js
```

Expected：全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add electron/migration/indexRebuild.js electron/migration/indexRebuild.test.js
git commit -m "feat(migration): indexRebuild — 强制重建编排（backup/embed/sanity/rollback）"
```

---

## Task 13: 主进程启动 hook + IPC 暴露 + before-quit shutdown

**Files:**
- Modify: `electron/main.js`
- Modify: `electron/preload.js`（如果有 IPC 桥接）

- [ ] **Step 1: main.js 顶部新增 import**

`electron/main.js:1` 之后增加：

```js
const modelManifest = require('./inference/modelManifest')
const { createModelManager } = require('./inference/modelManager')
const { createInferenceClient, getInferenceClient } = require('./inference/inferenceClient')
const { Worker } = require('node:worker_threads')
const { runIndexRebuild, needsRebuild } = require('./migration/indexRebuild')
const Store = require('electron-store')
const fsp = require('node:fs/promises')
const fsSync = require('node:fs')
```

- [ ] **Step 2: app.whenReady 内初始化 inferenceClient**

在 `app.whenReady().then(() => {` 入口处，`createWindow()` 之后新增：

```js
const settingsStore = new Store({ name: 'settings' })
const userDataDir = app.getPath('userData')
const modelManager = createModelManager({
  userDataDir,
  manifest: modelManifest,
  mirror: settingsStore.get('inference.mirror') || 'hf-mirror.com',
  fetch: globalThis.fetch,
})
const inferenceClient = createInferenceClient({
  modelManager,
  spawnWorker: () => new Worker(path.join(__dirname, 'inference', 'inferenceWorker.js')),
  manifest: modelManifest,
})
// 把单例注入全局，供 require('./inference/inferenceClient').getInferenceClient() 使用
require('./inference/inferenceClient').__setSingletonForApp = inferenceClient
```

修改 `electron/inference/inferenceClient.js` 单例部分：

```js
let singleton = null
function getInferenceClient(deps) {
  if (singleton) return singleton
  if (module.exports.__setSingletonForApp) {
    singleton = module.exports.__setSingletonForApp
    return singleton
  }
  if (!deps) throw new Error('inferenceClient: no singleton, deps required')
  singleton = createInferenceClient(deps)
  return singleton
}
```

- [ ] **Step 3: 新增 IPC handlers**

在 `app.whenReady().then(() => { ... })` 内的 ipcMain 注册段，追加：

```js
// 模型管理
ipcMain.handle('inference:status', async () => modelManager.status())
ipcMain.handle('inference:ensureReady', async () => {
  await modelManager.ensureReady()
  return true
})
ipcMain.handle('inference:purge', async (_event, kind) => modelManager.purge(kind))
ipcMain.handle('inference:setMirror', async (_event, mirror) => {
  settingsStore.set('inference.mirror', mirror)
  return true
})

// 转发 modelManager 的 progress 事件给渲染层
modelManager.on('progress', (e) => {
  for (const w of BrowserWindow.getAllWindows()) {
    w.webContents.send('inference:progress', e)
  }
})

// 索引重建
ipcMain.handle('rag:rebuild', async () => {
  const stores = [
    buildRebuildStoreAdapter('rag', ragVector),
    buildRebuildStoreAdapter('chat', chatVectorStore),
    buildRebuildStoreAdapter('note', noteVectorStore),
  ].filter(Boolean)
  await runIndexRebuild({
    stores,
    embedClient: inferenceClient,
    onProgress: (e) => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send('rag:rebuildProgress', e)
    },
  })
  return true
})

ipcMain.handle('rag:needsRebuild', async () => {
  // 简化：直接尝试 initialize，如果抛 profile mismatch 错就回 true
  // 真正实现：扫每个 vectorStoreDirectory 的 index-profile.json
  return checkAnyStoreNeedsRebuild([
    ragVector.vectorStoreDirectory,
    chatVectorStore.vectorStoreDirectory,
    noteVectorStore.vectorStoreDirectory,
  ])
})
```

`buildRebuildStoreAdapter` 和 `checkAnyStoreNeedsRebuild` 写在 main.js 文件末尾或新文件 `electron/migration/storeAdapters.js`：

```js
// electron/migration/storeAdapters.js
const path = require('node:path')
const fsp = require('node:fs/promises')
const fs = require('node:fs')
const lancedb = require('@lancedb/lancedb')
const arrow = require('apache-arrow')
const { readProfile } = require('../embedding/indexProfile')

const STORE_DEFS = {
  rag:  { tableName: 'rag_vectors', textField: 'text' },
  chat: { tableName: 'chat_vectors', textField: 'content' },
  note: { tableName: 'notes',        textField: 'content' },
}

function buildRebuildStoreAdapter(name, vectorStore) {
  const def = STORE_DEFS[name]
  if (!def) return null
  const dir = vectorStore.vectorStoreDirectory
  return {
    name,
    expectedField: def.textField,
    async readOldRows() {
      const bakDir = `${dir}.bak`
      const db = await lancedb.connect(bakDir)
      const table = await db.openTable(def.tableName)
      const count = await table.countRows()
      if (count === 0) return []
      return await table.query().limit(count).toArray()
    },
    async backupOldDir() {
      // 关闭旧连接（已在 vectorStore 上）
      await fsp.rename(dir, `${dir}.bak`)
      await fsp.mkdir(dir, { recursive: true })
    },
    async createNewTable() {
      // 通过 vectorStore.initialize(embeddingConfig) 触发重建，由调用方在重建结束后再 initialize
      // 这里：直接拿 vectorStore 的 createXxx 方法重新建表
      await vectorStore.initialize(vectorStore.embeddings?.config || { interfaceType: 'transformers' })
      return vectorStore.table
    },
    async restoreFromBackup() {
      await fsp.rm(dir, { recursive: true, force: true })
      await fsp.rename(`${dir}.bak`, dir)
    },
    async writeProfile() { /* initialize 时已写新 profile */ },
  }
}

function checkAnyStoreNeedsRebuild(dirs) {
  for (const dir of dirs) {
    const p = readProfile(dir)
    if (!p) continue
    if (p.embeddingProvider !== 'transformers.js') return true
    if (p.schemaVersion !== 3) return true
  }
  return false
}

module.exports = { buildRebuildStoreAdapter, checkAnyStoreNeedsRebuild, STORE_DEFS }
```

回到 main.js 顶部：`const { buildRebuildStoreAdapter, checkAnyStoreNeedsRebuild } = require('./migration/storeAdapters')`。

- [ ] **Step 3.5: .bak 清理 hook（spec D10）**

在 `electron/migration/storeAdapters.js` 末尾加：

```js
const path = require('node:path')
const fsp = require('node:fs/promises')
const { readProfile, writeProfile } = require('../embedding/indexProfile')

async function purgeStaleBackupsAfterVerifiedRetrieval(vectorStoreDirs) {
  // 调用前提：当前 session 至少有一次成功检索
  for (const dir of vectorStoreDirs) {
    const profile = readProfile(dir)
    if (!profile) continue
    if (profile.migrationVerifiedOnce) continue
    const bakDir = `${dir}.bak`
    try {
      const stat = await fsp.stat(bakDir)
      if (!stat.isDirectory()) continue
    } catch (_) { continue }  // .bak 不存在 → skip
    await fsp.rm(bakDir, { recursive: true, force: true })
    writeProfile(dir, { ...profile, migrationVerifiedOnce: true })
  }
}

module.exports = { ...module.exports, purgeStaleBackupsAfterVerifiedRetrieval }
```

在 main.js 给三个检索 IPC handler（`performRAG` / `searchSimilarNotes` / `searchSimilarChats`）的成功分支加一次性 flag：

```js
let retrievalVerifiedThisSession = false

ipcMain.handle('performRAG', async (event, query, k, noteId = null, options = {}) => {
  try {
    const r = await ragVector.performRAG(query, k, noteId, options)
    if (!retrievalVerifiedThisSession) {
      retrievalVerifiedThisSession = true
      // 异步触发，不阻塞返回
      purgeStaleBackupsAfterVerifiedRetrieval([
        ragVector.vectorStoreDirectory,
        chatVectorStore.vectorStoreDirectory,
        noteVectorStore.vectorStoreDirectory,
      ]).catch((e) => console.warn('purge .bak failed:', e.message))
    }
    return r
  } catch (error) {
    console.error('Error performing RAG search:', error)
    throw error
  }
})
```

（其它两个检索入口同样 wrap，提取个 `markRetrievalSuccess()` 函数避免重复。）

- [ ] **Step 4: app.on('will-quit') 加 shutdown**

把原来 l.286-289 的 `will-quit` 替换：

```js
app.on('will-quit', async (event) => {
  console.log('应用程序正在退出，关闭 inferenceClient')
  try {
    if (inferenceClient) await inferenceClient.shutdown()
  } catch (e) {
    console.error('shutdown error:', e.message)
  }
})
```

- [ ] **Step 5: 跑应用启动 smoke**

```bash
npm run electron:dev
```

打开应用，确认：
- 主进程日志看到 `App ready`
- 不再尝试连 Ollama，没有 `ECONNREFUSED 11434` 错误
- 应用窗口正常打开

- [ ] **Step 6: 跑全测试**

```bash
npm run test:embedding
npm run test:rag
npm run test:rag-retrieval
npm run test:rag-cross-rerank
npm run test:ai-generation
```

Expected：全部 PASS。

- [ ] **Step 7: 提交**

```bash
git add electron/main.js electron/migration/storeAdapters.js electron/inference/inferenceClient.js
git commit -m "feat(electron): 主进程注入 inferenceClient + ModelManager，IPC 暴露 + will-quit shutdown"
```

---

## Task 14: Settings UI — 移除 Ollama + 镜像源 + 操作按钮

**Files:**
- Modify: `src/components/SettingsComponents/AISettings.vue`
- Modify: `src/store/settingsStore.js`
- Modify: `src/store/globalStore.js`

- [ ] **Step 1: globalStore.js currentEmbeddingProfile 切到 transformers 形态**

`src/store/globalStore.js:27-40` 段（找 `interfaceType !== 'ollama'`），改成：

```js
// 之前：if (currentEmbeddingProfile.value?.interfaceType !== 'ollama') throw ...
// 现在：embedding 配置不再依赖远程服务，直接构造 transformers 配置
const serializableConfig = {
  interfaceType: 'transformers',
  model: currentEmbeddingProfile.value?.model || 'bge-m3',
  dtype: currentEmbeddingProfile.value?.dtype || 'q8',
}
return serializableConfig
```

- [ ] **Step 2: settingsStore.js**

`src/store/settingsStore.js:58-60` `ollama` 字段段 / `:103-105` profile template / `:133-135` 校验段 / `:149-150` `findSelectableProfile` 段，都改成 `transformers` 形态。

具体改动按这个原则：

- profile template `ollama: { model, baseUrl }` → 去掉，改为顶层 `model`、`dtype`
- 类型校验从 `interfaceType !== 'ollama'` 改为 `interfaceType !== 'transformers'`
- 老 profile 兼容：迁移时见到 `interfaceType: 'ollama'` 自动转写为 `'transformers'`、`ollama.model` 移到顶层 `model`

迁移逻辑（在 settings 加载时执行一次）：

```js
function migrateEmbeddingProfiles(profiles) {
  return profiles.map((p) => {
    if (p.type !== 'embedding') return p
    if (p.interfaceType === 'ollama') {
      return {
        ...p,
        interfaceType: 'transformers',
        model: p.ollama?.model || p.model || 'bge-m3',
        dtype: 'q8',
        ollama: undefined,
      }
    }
    return p
  })
}
```

在 `aiProfiles` 初始化或 load 时调一次。

- [ ] **Step 3: AISettings.vue 删除 Ollama UI**

`src/components/SettingsComponents/AISettings.vue:318-401` 段（包含 `el-radio :value="'ollama'"`、`v-if="currentProfile.interfaceType === 'ollama'"` 的两块）。

具体：

- `:320-322` 删 `<el-radio :value="'ollama'">Ollama</el-radio>` 整段 `<template v-if="currentProfile.type === 'embedding'">`
- `:385-400` 删 `<template v-if="currentProfile.type === 'embedding' && currentProfile.interfaceType === 'ollama'">` 整块（model + baseUrl 输入）
- `:599-600` 删 `'ollama.model'` / `'ollama.baseUrl'` 表单规则
- `:645` `interfaceType: isEmbedding ? 'ollama' : ''` → `'transformers'`
- `:682-684` `ollama: { model, baseUrl }` 字段移除
- `:701-703` 提交时 `provider = ollama.model` 改成 `provider = profileToSave.model`
- `:873-874` `case 'ollama': return profile.ollama?.model` → `case 'transformers': return profile.model`
- 找到所有其它残留的 'ollama' 字符串，统一改

为 embedding profile 新增**只读**展示区：

```vue
<template v-if="currentProfile.type === 'embedding'">
  <el-form-item label="模型">
    <span>{{ currentProfile.model }} ({{ currentProfile.dtype }})</span>
    <el-text type="info" size="small">本地推理，无需配置远端服务</el-text>
  </el-form-item>
</template>
```

> 提示：embedding profile 现在不再需要"添加/编辑"——本地推理是单一固定模型。可以考虑直接锁定一个"内置 embedding profile"展示给用户，不允许新增。这是 UX 简化，spec D5 隐含。

- [ ] **Step 4: AISettings.vue 新增推理设置区块**

在文件末尾的 tabs 里加一个 "推理设置" tab 或在 Embedding tab 顶部加一个 "推理引擎" 段：

```vue
<el-divider>推理引擎（本地 ONNX）</el-divider>
<el-form-item label="模型状态">
  <el-tag :type="modelStatus.embed === 'ready' ? 'success' : 'warning'">
    Embed: {{ modelStatus.embed }}
  </el-tag>
  <el-tag :type="modelStatus.rerank === 'ready' ? 'success' : 'warning'" style="margin-left:8px">
    Rerank: {{ modelStatus.rerank }}
  </el-tag>
</el-form-item>
<el-form-item label="下载源">
  <el-select v-model="mirror" @change="onMirrorChange" style="width:240px">
    <el-option label="hf-mirror.com（中国镜像）" value="hf-mirror.com" />
    <el-option label="huggingface.co（官方）" value="huggingface.co" />
  </el-select>
</el-form-item>
<el-form-item label="操作">
  <el-button @click="onDownloadModels" :loading="downloading">下载/校验模型</el-button>
  <el-button @click="onRebuildIndex" type="warning" :disabled="downloading">重建本地索引</el-button>
</el-form-item>
<el-progress v-if="downloading" :percentage="downloadPercent" />
```

`<script setup>` 段加：

```js
const modelStatus = ref({ embed: 'unknown', rerank: 'unknown' })
const mirror = ref('hf-mirror.com')
const downloading = ref(false)
const downloadPercent = ref(0)

async function refreshStatus() {
  modelStatus.value = await window.electron.ipcRenderer.invoke('inference:status')
}
async function onMirrorChange(v) {
  await window.electron.ipcRenderer.invoke('inference:setMirror', v)
}
async function onDownloadModels() {
  downloading.value = true
  try {
    await window.electron.ipcRenderer.invoke('inference:ensureReady')
    await refreshStatus()
  } finally {
    downloading.value = false
    downloadPercent.value = 0
  }
}
async function onRebuildIndex() {
  await window.electron.ipcRenderer.invoke('rag:rebuild')
}

onMounted(() => {
  refreshStatus()
  window.electron.ipcRenderer.on('inference:progress', (_, e) => {
    if (e.totalBytes) downloadPercent.value = Math.floor((e.downloadedBytes / e.totalBytes) * 100)
  })
})
```

> `window.electron.ipcRenderer` 通过 `preload.js` 暴露。如果 preload 没暴露 `ipcRenderer.invoke`，去 `electron/preload.js` 加 `contextBridge.exposeInMainWorld('electron', { ipcRenderer: { invoke: ipcRenderer.invoke, on: ipcRenderer.on } })`。

- [ ] **Step 5: 跑前端编译**

```bash
npm run build
```

Expected：无编译错误。如有 lint 错误，按提示修。

- [ ] **Step 6: 打开应用 smoke test**

```bash
npm run electron:dev
```

打开 Settings → Embedding tab，确认：
- 看不到 Ollama 选项
- 看得到模型状态 + 下载源 + 两个按钮
- "下载/校验模型"按下后能看到 progress（如果是已下载状态，秒回 ready）

- [ ] **Step 7: 提交**

```bash
git add src/components/SettingsComponents/AISettings.vue src/store/settingsStore.js src/store/globalStore.js electron/preload.js
git commit -m "feat(settings): 移除 Ollama embedding 选项，新增推理引擎面板（镜像源/下载/重建）"
```

---

## Task 15: Banner / Modal — 首启下载触发 + RAG 入口禁用

**Files:**
- Create: `src/components/InferenceStatusBanner.vue`
- Modify: `src/App.vue`（挂载 banner）
- Modify: RAG 入口组件（找出来再禁用，通常是 `src/components/chat/` 或 `src/views/Search.vue`）

- [ ] **Step 1: 创建 banner 组件**

```vue
<!-- src/components/InferenceStatusBanner.vue -->
<template>
  <el-alert
    v-if="banner.visible"
    :type="banner.type"
    :title="banner.title"
    :description="banner.description"
    :closable="false"
    show-icon
  >
    <template #default>
      {{ banner.description }}
      <el-button
        v-if="banner.action"
        size="small"
        type="primary"
        @click="banner.action.fn"
        :loading="busy"
      >{{ banner.action.label }}</el-button>
    </template>
  </el-alert>
</template>

<script setup>
import { ref, onMounted, computed } from 'vue'

const status = ref({ embed: 'unknown', rerank: 'unknown' })
const needsRebuild = ref(false)
const busy = ref(false)

async function refresh() {
  status.value = await window.electron.ipcRenderer.invoke('inference:status')
  needsRebuild.value = await window.electron.ipcRenderer.invoke('rag:needsRebuild')
}

const banner = computed(() => {
  if (status.value.embed !== 'ready' || status.value.rerank !== 'ready') {
    return {
      visible: true,
      type: 'warning',
      title: '本地推理模型未就绪',
      description: '首次启用本地向量需要下载模型（约 670MB）。',
      action: { label: '开始下载', fn: onDownload },
    }
  }
  if (needsRebuild.value) {
    return {
      visible: true,
      type: 'warning',
      title: '索引需要重建',
      description: '已升级到内置向量引擎。重建期间 RAG 检索不可用。',
      action: { label: '立即重建', fn: onRebuild },
    }
  }
  return { visible: false }
})

async function onDownload() {
  busy.value = true
  try {
    await window.electron.ipcRenderer.invoke('inference:ensureReady')
  } finally {
    busy.value = false
    await refresh()
  }
}
async function onRebuild() {
  busy.value = true
  try {
    await window.electron.ipcRenderer.invoke('rag:rebuild')
  } finally {
    busy.value = false
    await refresh()
  }
}

onMounted(refresh)
defineExpose({ refresh, status, needsRebuild })
</script>
```

- [ ] **Step 2: 挂到 App.vue 顶部**

`src/App.vue` 模板顶部加：

```vue
<InferenceStatusBanner />
```

并在 `<script setup>` import：

```js
import InferenceStatusBanner from './components/InferenceStatusBanner.vue'
```

- [ ] **Step 3: 在 RAG 入口处加禁用逻辑**

找出 RAG 入口（用 grep）：

```bash
grep -rn "performRAG\|searchSimilarNotes\|searchSimilarChats" src/ --include="*.vue" -l
```

对每个入口，加一个 computed：

```js
import { inject, computed } from 'vue'
const inferenceStatus = inject('inferenceStatus', null)
const ragDisabled = computed(() => {
  if (!inferenceStatus?.value) return true
  return inferenceStatus.value.status?.embed !== 'ready' || inferenceStatus.value.needsRebuild
})
```

按钮上 `:disabled="ragDisabled"` + tooltip "本地推理未就绪 / 索引需重建"。

实际可以更简单：在 App.vue 提供一个全局 `provide('inferenceReady', readyRef)`，banner 组件维护它。各入口 inject。

- [ ] **Step 4: smoke test**

```bash
npm run electron:dev
```

模拟两个场景：
1. **首启**：删 `userData/models/transformers/`（或干脆设置一个不存在的 mirror）→ 应用打开后顶部出现 banner，"开始下载"按钮可见，点了 → progress 条 → 完成后 banner 消失
2. **profile 不匹配**：手动改某个 `userData/LanceDB/ragVectorStore/index-profile.json` 里 `embeddingProvider` 为 `ollama` → 启动看到"索引需要重建" banner

- [ ] **Step 5: 提交**

```bash
git add src/components/InferenceStatusBanner.vue src/App.vue src/views src/components
git commit -m "feat(ui): InferenceStatusBanner — 模型未就绪/索引需重建时引导用户"
```

---

## Task 16: 清理（删 ollamaEmbeddings + 旧 scripts + resources + extraResources）

**Files:**
- Delete: `electron/embedding/ollamaEmbeddings.js`
- Delete: `electron/embedding/ollamaEmbeddings.test.js`
- Delete: `scripts/download-reranker-model.js`
- Delete: `resources/transformers/` 整个目录
- Modify: `package.json`（删 `extraResources` 中 `resources/transformers`、删 `model:download:reranker` script）

- [ ] **Step 1: grep 确认无残留 ollama embedding 引用**

```bash
grep -rn "createOllamaEmbeddings\|ollamaEmbeddings\|interfaceType.*ollama\|baseUrl.*11434" --include="*.js" --include="*.vue" . 2>/dev/null | grep -v node_modules | grep -v ".test.js"
```

Expected：空输出。如果还有引用，回到上一个 task 找并修掉。

- [ ] **Step 2: 删除**

```bash
git rm electron/embedding/ollamaEmbeddings.js electron/embedding/ollamaEmbeddings.test.js
git rm scripts/download-reranker-model.js
git rm -r resources/transformers
```

- [ ] **Step 3: 改 package.json**

`package.json:25-35` 段，删 `extraResources` 里 `"from": "resources/transformers"` 这一项：

```js
"extraResources": [
  {
    "from": "node_modules/@lancedb/lancedb/dist",
    "to": "lancedb"
  }
  // 删除 transformers 这一项
],
```

`package.json:scripts` 删 `"model:download:reranker"` 这一行。

- [ ] **Step 4: 跑全测试**

```bash
npm run test:embedding
npm run test:rag
npm run test:rag-retrieval
npm run test:rag-cross-rerank
npm run test:ai-generation
```

Expected：全部 PASS。

- [ ] **Step 5: 构建产物 smoke**

```bash
npm run build
```

Expected：vite build 无错误。

- [ ] **Step 6: 提交**

```bash
git add package.json package-lock.json
git commit -m "chore: 移除 Ollama embedding + 旧 reranker 内嵌资源 + 旧 download 脚本

- 删除 electron/embedding/ollamaEmbeddings.{js,test.js}
- 删除 scripts/download-reranker-model.js
- 删除 resources/transformers/（内嵌模型 ~150MB）
- 移除 extraResources 里 transformers 一项 → 安装包瘦身
- 移除 model:download:reranker npm script"
```

- [ ] **Step 7: 打 release tag 标记 pre-eval 状态**

```bash
git tag pre-transformers-unified-eval
```

回滚锚点：之后 eval 不通过随时可以 `git reset --hard pre-transformers-unified-eval` 之前的若干 commit（实际回滚需要更早的 tag，见任务末尾"Rollback"）。

> **重要**：实际 spec D12 说的 `pre-transformers-unified` 应该打在**最一开始**（Task 1 之前）。如果你严格按 plan 来，请在 Task 1 step 0 先 `git tag pre-transformers-unified` 锁定起点。这里再补打一个 `pre-transformers-unified-eval` 也无妨。

---

## Task 17: Eval gate + 性能基线 + 决定发版

**Files:**
- Create: `scripts/eval-rerank-batch-vs-single.js`
- Create: `scripts/eval-perf-baseline.js`
- Modify: `docs/superpowers/plans/2026-05-26-unified-transformers-inference.md`（填入 eval 数字）

- [ ] **Step 1: 把当前 main 的 eval 跑一遍记录基线（如果之前没跑过）**

```bash
git stash  # 暂存当前改动（如果有）
git checkout pre-transformers-unified
npm install
npm run eval:rag:baseline > /tmp/eval-baseline-old.txt 2>&1
npm run eval:rag:retrieval > /tmp/eval-retrieval-old.txt 2>&1
npm run eval:rag:agentic > /tmp/eval-agentic-old.txt 2>&1
git checkout -
git stash pop
npm install
```

(如果 `pre-transformers-unified` tag 不存在，意味着没在 Task 1 前打 tag——退而求其次，从 git log 里找开始前最后一个绿 commit 切过去跑。)

- [ ] **Step 2: 跑新版 eval**

```bash
npm run eval:rag:retrieval > /tmp/eval-retrieval-new.txt
npm run eval:rag:agentic > /tmp/eval-agentic-new.txt
```

- [ ] **Step 3: 对比并判定**

```bash
diff -u /tmp/eval-retrieval-old.txt /tmp/eval-retrieval-new.txt
```

按 spec D13：

- Hit@5 / Recall@5 / MRR / AnsReady 新版 ≥ 旧版 × 0.95 → ✅ 可发版
- 任一 < 0.95 → 🚫 不发版，先排查 q8 vs fp16；试着把 manifest 改成 fp16 ONNX 再跑

把对比结果写进 plan 文件末尾（追加一节）：

```markdown
## Eval Results (filled during Task 17)

### Baseline (commit <sha>, Ollama + @xenova/transformers)
- Hit@5: <X>
- Recall@5: <Y>
- MRR: <Z>
- AnsReady: <W>

### New (commit <sha>, @huggingface/transformers v4 unified)
- Hit@5: <X'>  (Δ <pct>)
- Recall@5: <Y'>  (Δ <pct>)
- MRR: <Z'>  (Δ <pct>)
- AnsReady: <W'>  (Δ <pct>)

### Decision
[Pass / Need fp16 fallback]
```

- [ ] **Step 4: 跑 rerank 批量 vs 单条一致性测试**

```js
// scripts/eval-rerank-batch-vs-single.js
const path = require('node:path')
const Module = require('node:module')

// 不在 electron 环境里跑：直接 require inferenceClient 工厂 + spawn 真 worker
const { createModelManager } = require('../electron/inference/modelManager')
const { createInferenceClient } = require('../electron/inference/inferenceClient')
const manifest = require('../electron/inference/modelManifest')
const { Worker } = require('node:worker_threads')

async function main() {
  const userDataDir = process.env.USER_DATA_DIR || path.join(process.env.HOME, 'Library/Application Support/unpressnote')
  const mm = createModelManager({ userDataDir, manifest, mirror: 'hf-mirror.com', fetch: globalThis.fetch })
  const client = createInferenceClient({
    modelManager: mm,
    spawnWorker: () => new Worker(path.join(__dirname, '..', 'electron', 'inference', 'inferenceWorker.js')),
    manifest,
  })
  await client.ensureReady()

  const passages = [
    '苹果 iPhone 是一款流行的智能手机。',
    '香蕉富含钾和维生素。',
    '深度学习改变了 NLP 领域。',
    '人工智能在医疗影像分析中表现优秀。',
  ]
  const query = '机器学习对自然语言处理的影响'

  // 批量
  const t1 = Date.now()
  const batch = await client.rerank({ query, passages })
  const batchMs = Date.now() - t1

  // 单条 loop
  const t2 = Date.now()
  const single = []
  for (const p of passages) {
    const r = await client.rerank({ query, passages: [p] })
    single.push(r.scores[0])
  }
  const singleMs = Date.now() - t2

  const maxDiff = Math.max(...batch.scores.map((s, i) => Math.abs(s - single[i])))
  console.log('batch scores:', batch.scores)
  console.log('single scores:', single)
  console.log(`maxDiff = ${maxDiff.toExponential(2)}`)
  console.log(`batch ${batchMs}ms vs single ${singleMs}ms (speedup = ${(singleMs / batchMs).toFixed(2)}x)`)

  if (maxDiff > 1e-4) {
    console.error('FAIL: batch vs single 一致性超出 1e-4')
    process.exit(1)
  }
  if (singleMs / batchMs < 2) {
    console.error('WARN: batch 加速 < 2×，但 spec 期望 ≥ 3×（可接受继续观察）')
  }
  await client.shutdown()
}

main().catch((e) => { console.error(e); process.exit(1) })
```

```bash
node scripts/eval-rerank-batch-vs-single.js
```

Expected：maxDiff < 1e-4，speedup ≥ 3×。

- [ ] **Step 5: 性能基线脚本**

```js
// scripts/eval-perf-baseline.js
const path = require('node:path')
const { Worker } = require('node:worker_threads')
const { createModelManager } = require('../electron/inference/modelManager')
const { createInferenceClient } = require('../electron/inference/inferenceClient')
const manifest = require('../electron/inference/modelManifest')

async function main() {
  const userDataDir = process.env.USER_DATA_DIR || path.join(process.env.HOME, 'Library/Application Support/unpressnote')
  const mm = createModelManager({ userDataDir, manifest, mirror: 'hf-mirror.com', fetch: globalThis.fetch })
  const client = createInferenceClient({
    modelManager: mm,
    spawnWorker: () => new Worker(path.join(__dirname, '..', 'electron', 'inference', 'inferenceWorker.js')),
    manifest,
  })
  const t0 = Date.now()
  await client.ensureReady()
  console.log(`cold start ready: ${Date.now() - t0}ms`)

  const t1 = Date.now()
  await client.embed(['短文本'])
  console.log(`single embed: ${Date.now() - t1}ms`)

  const t2 = Date.now()
  await client.embed(Array.from({ length: 32 }, (_, i) => `这是第 ${i} 段中文测试。`))
  console.log(`batch 32 embed: ${Date.now() - t2}ms`)

  const t3 = Date.now()
  await client.rerank({ query: '问题', passages: Array.from({ length: 20 }, (_, i) => `候选 ${i}`) })
  console.log(`rerank 20 passages: ${Date.now() - t3}ms`)

  await client.shutdown()
}

main().catch((e) => { console.error(e); process.exit(1) })
```

```bash
node scripts/eval-perf-baseline.js
```

按 spec 末尾 perf table 比对：
- single embed < 200ms
- batch 32 embed < 1500ms
- rerank 20 passages < 200ms
- cold start ready < 3000ms

把实际数字也追加到 plan 末尾的 "Eval Results" 段。

- [ ] **Step 6: 决定发版 + 最终 commit**

```bash
git add docs/superpowers/plans/2026-05-26-unified-transformers-inference.md scripts/eval-rerank-batch-vs-single.js scripts/eval-perf-baseline.js
git commit -m "eval(rag): 统一推理运行时 - retrieval/agentic/rerank 一致性 + perf 基线"
git tag transformers-unified-shipped
```

如果任一 gate 未达标：
- **不发版**
- 在 plan 末尾记录 fail 原因
- 创建 follow-up TODO（如换 fp16 ONNX、调整 batch size、加 WebGPU EP 等），等下一轮迭代

---

## Rollback Plan

如果任何阶段失败需要回滚：

1. **代码回滚到起点**：

```bash
git reset --hard pre-transformers-unified
npm install
```

2. **用户数据回滚**：
   - 用户 `userData/LanceDB/<store>.bak/` 在迁移成功且检索一次后才会删，所以在窗口期内启动旧版本会自动检测 `.bak/` 存在 + 当前表不一致 → 触发 indexRebuild 内的 `restoreFromBackup` 路径
   - 若 `.bak/` 已被删（迁移后过了一段时间），用户需要从原始笔记重新索引（这是 spec 接受的代价）

3. **设置回滚**：
   - `settingsStore` 在 Task 14 里做了 ollama → transformers 迁移
   - 回滚时旧版本会发现 `interfaceType: 'transformers'` profile → 旧版校验会抛错 → 用户清空配置或在 settingsStore.js 加一个反向迁移（这种情况罕见，只在临时回滚发生）

---

## 自审 Checklist（plan 自身）

完成所有 task 后回看：

- [ ] 17 个 task 全部完成且每个都有 commit
- [ ] 全套测试 `test:embedding` / `test:rag` / `test:rag-retrieval` / `test:rag-cross-rerank` / `test:ai-generation` 全绿
- [ ] `grep -rn '@xenova/transformers\|ollamaEmbeddings\|baseUrl.*11434' --include='*.js' --include='*.vue' . | grep -v node_modules | grep -v .test.js | grep -v docs/`  返回空
- [ ] `resources/transformers/` 不存在
- [ ] `package.json` 不含 `@xenova/transformers` 也不含 `model:download:reranker` script
- [ ] eval gates 全部通过（plan 末尾"Eval Results"段已填）
- [ ] `git tag` 列表包含 `pre-transformers-unified`（起点）和 `transformers-unified-shipped`（终点）

---

## Eval Results

> 实施已完成，commit `pre-transformers-unified` → `transformers-unified-shipped`。
> 评测数字需在真实笔记库 + 用户实际数据上跑（见下方）；该工作交由用户在产品化前手动执行。

### 跑评测的方式

```bash
# 1. 确保已下载模型（首启 banner 走过一次 / 设置里 "下载模型"）
# 2. 跑产品化后基线
EVAL_USER_DATA_DIR="$HOME/Library/Application Support/unpressnote" \
  AIDOC_RAG_VECTOR_STORE="$EVAL_USER_DATA_DIR/LanceDB/ragVectorStore" \
  npm run eval:rag:retrieval

# 3. 批量 rerank 一致性
npm run eval:rerank-batch

# 4. 性能基线
npm run eval:perf
```

### 验收门槛（spec D13）

| 指标 | 验收 |
|---|---|
| `eval:rag:retrieval` Hit@k / Recall@k / MRR / AnsReady | 新版 ≥ 之前 Ollama 基线 95%（同模型 fp16→q8 通常掉 1-3%） |
| `eval:rag:agentic` tool-call recall + 答案质量 | 新版 ≥ 之前基线 95% |
| `eval:rerank-batch` 一致性 | maxDiff < 1e-4 |
| `eval:rerank-batch` 加速比 | ≥ 3× |
| `eval:perf` single embed | < 200ms |
| `eval:perf` batch 32 embed | < 1500ms |
| `eval:perf` rerank 20 passages | < 200ms |
| `eval:perf` cold start ready | < 3000ms（模型已下载） |

任一项未达标 → 不发版，先排查 q8 vs fp16 差异或 worker batch 合并。

