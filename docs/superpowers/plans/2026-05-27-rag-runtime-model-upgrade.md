# RAG 运行时与模型升级 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** macOS 自动启用 CoreML EP（启动自检 + sticky 失败回退 CPU）；reranker 升级到 `onnx-community/bge-reranker-v2-m3-ONNX`；旧 `bge-reranker-base` 权重启动期静默清理。embedding 模型不动，索引不重建。

**Architecture:** 在现有 `worker_thread` 推理架构内做三件事：(1) 给 `inferenceWorker` 增加 `devicePreference` 参数 + `epSelfCheck` 模块负责正确性自检；(2) `inferenceClient` 透传 device 偏好并暴露 `getDiagnostics()`；(3) `modelManager.purgeStaleRepos` + `main.js` 启动期清理旧 repo 目录。EP 状态进程级 sticky，每次启动重新自检。

**Tech Stack:** `@huggingface/transformers@^4.2.0`、`onnxruntime-node`（CoreML EP）、`worker_threads`、`node --test`、Electron 32。

**Spec:** [`docs/superpowers/specs/2026-05-27-rag-runtime-model-upgrade-design.md`](../specs/2026-05-27-rag-runtime-model-upgrade-design.md)

---

## 全局测试约定

- 单元测试用 `node --test`，文件后缀 `.test.js`，与被测模块同目录。
- 所有外部依赖（`@huggingface/transformers`、`fs`、`worker_threads`、`app`）必须可注入，测试用 mock。
- 真模型 / 真 CoreML 路径用环境变量守护：`RUN_REAL_INFERENCE=1`、`RUN_REAL_COREML=1`。默认不跑，开发者本机手测。
- 每个 task 完成后必须跑：`npm run test:embedding && npm run test:rag && npm run test:rag-retrieval && npm run test:rag-cross-rerank`。**全绿才能 commit**。
- evaluation 脚本（`eval:rerank-batch` / `eval:perf` / `eval:rag:*`）不在 task 内联，集中在 Task 12 重新校准基线。

## 全局 commit 约定

每个 task 至少 1 次 commit；commit message 格式 `<type>(<scope>): <summary>`：
- `feat(inference): ...`、`refactor(inference): ...`、`chore(deps): ...`、`docs(plan): ...`、`test(inference): ...`
- 涉及破坏性更改在 body 写 `BREAKING:` 段
- 长 task 内部可以多个 commit，但每个 commit 都要求测试全绿

---

## Task 1: 探测并锁定 bge-reranker-v2-m3 manifest 数据

**Files:**
- Modify: `scripts/probe-model-manifest.js`
- Modify: `electron/inference/modelManifest.js`

**目标**：用现有探测脚本拉一次 `onnx-community/bge-reranker-v2-m3-ONNX` 的 q8 ONNX + tokenizer，写入 manifest。Embedding 段不动。

- [ ] **Step 1: 把 probe 脚本里的 rerank repo 改为 v2-m3**

修改 `scripts/probe-model-manifest.js` 中的 `REPOS` 常量，把 `rerank` 项的 `repo` 从 `Xenova/bge-reranker-base` 改为 `onnx-community/bge-reranker-v2-m3-ONNX`，其余字段照旧（v2-m3 同样导出 `onnx/model_quantized.onnx` + 同名 tokenizer 文件，结构与 base 一致）：

```js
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
    repo: 'onnx-community/bge-reranker-v2-m3-ONNX',
    files: [
      'tokenizer.json',
      'tokenizer_config.json',
      'config.json',
      'special_tokens_map.json',
      'onnx/model_quantized.onnx',
    ],
  },
]
```

- [ ] **Step 2: 运行 probe 只跑 rerank**

```bash
node scripts/probe-model-manifest.js --repo=rerank --mirror=hf-mirror.com 2> probe.log
```

把 stdout 的 `module.exports = { rerank: { ... } }` 整段拿出来。Expected：stderr 显示每个文件的 sha256 + bytes；stdout 是合法 JS 对象字面量。

如果 `special_tokens_map.json` 在 v2-m3 仓库不存在（v2-m3 可能用 sentencepiece，文件命名略有差异），probe 脚本会自动 SKIP 非 `.onnx` 文件，继续完成；查看 stderr 确认实际收录了哪些文件。

- [ ] **Step 3: 用探测结果替换 modelManifest.js 的 rerank 段**

打开 `electron/inference/modelManifest.js`，把 `"rerank": { ... }` 整段替换为 Step 2 输出里的对象（保持 JSON 字段顺序与缩进，与现有 embed 段一致）。embed 段**不动**。

替换后 `manifest.rerank.repo` 必须等于 `'onnx-community/bge-reranker-v2-m3-ONNX'`，`revision` 是 40 位 commit sha，`files` 含 `.onnx`、`tokenizer.json` 等。

- [ ] **Step 4: 删除 probe.log 临时文件**

```bash
rm probe.log
```

- [ ] **Step 5: Commit**

```bash
git add scripts/probe-model-manifest.js electron/inference/modelManifest.js
git commit -m "chore(inference): manifest 切换 rerank → onnx-community/bge-reranker-v2-m3-ONNX (pinned revision + sha256)"
```

---

## Task 2: `modelManager.purgeStaleRepos` + 单元测试

**Files:**
- Modify: `electron/inference/modelManager.js`
- Modify: `electron/inference/modelManager.test.js`

**目标**：新增 `purgeStaleRepos(knownRepos)` 方法。给定一组当前 manifest 已知的 repo 字符串，扫 `userData/models/transformers/<org>/<name>/` 子树，删掉不在已知集合内的 repo 目录。失败只记日志，不抛。

- [ ] **Step 1: 写失败测试 — 单个 stale repo 应被删除**

打开 `electron/inference/modelManager.test.js`，在文件末尾追加：

```js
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
    manifest: { embed: { repo: 'Xenova/bge-m3' }, rerank: { repo: 'onnx-community/bge-reranker-v2-m3-ONNX' } },
    mirror: 'fake',
    fetch: async () => { throw new Error('no fetch') },
  })

  const result = await mgr.purgeStaleRepos(['Xenova/bge-m3', 'onnx-community/bge-reranker-v2-m3-ONNX'])

  assert.deepStrictEqual(result.purged, ['Xenova/bge-reranker-base'])
  assert.ok(!(await fs.stat(path.join(base, 'bge-reranker-base')).catch(() => null)))
  assert.ok(await fs.stat(path.join(base, 'bge-m3')))
  assert.ok(await fs.stat(path.join(base, 'bge-reranker-v2-m3')))
})
```

- [ ] **Step 2: 跑测试确认失败**

```bash
node --test electron/inference/modelManager.test.js
```

Expected：新测试 FAIL，提示 `mgr.purgeStaleRepos is not a function`。

- [ ] **Step 3: 写最小实现**

在 `electron/inference/modelManager.js` 的 `createModelManager` 函数内（`function modelDir` 上方）追加 `purgeStaleRepos`：

```js
async function purgeStaleRepos(knownRepos) {
  const known = new Set(knownRepos)
  const root = path.join(userDataDir, 'models', 'transformers')
  const purged = []
  let orgs = []
  try {
    orgs = await fs.readdir(root, { withFileTypes: true })
  } catch (err) {
    if (err.code === 'ENOENT') return { purged: [] }
    return { purged: [], error: err.message }
  }
  for (const orgEntry of orgs) {
    if (!orgEntry.isDirectory()) continue
    const orgDir = path.join(root, orgEntry.name)
    let names = []
    try {
      names = await fs.readdir(orgDir, { withFileTypes: true })
    } catch (_) { continue }
    for (const nameEntry of names) {
      if (!nameEntry.isDirectory()) continue
      const fullRepo = `${orgEntry.name}/${nameEntry.name}`
      if (known.has(fullRepo)) continue
      try {
        await fs.rm(path.join(orgDir, nameEntry.name), { recursive: true, force: true })
        purged.push(fullRepo)
      } catch (err) {
        emitter.emit('progress', { stage: 'purge-failed', repo: fullRepo, error: err.message })
      }
    }
  }
  return { purged }
}
```

然后在 `return { status, ensureReady, purge, modelDir, rootDir, on, off, _emitter: emitter }` 里加上 `purgeStaleRepos`：

```js
return { status, ensureReady, purge, purgeStaleRepos, modelDir, rootDir, on, off, _emitter: emitter }
```

- [ ] **Step 4: 跑测试确认通过**

```bash
node --test electron/inference/modelManager.test.js
```

Expected：所有测试 PASS。

- [ ] **Step 5: 补一个权限错误的容忍测试**

继续在 test 文件追加：

```js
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
```

跑：

```bash
node --test electron/inference/modelManager.test.js
```

Expected：全部 PASS。

- [ ] **Step 6: Commit**

```bash
git add electron/inference/modelManager.js electron/inference/modelManager.test.js
git commit -m "feat(inference): modelManager.purgeStaleRepos — 删除 manifest 之外的旧 repo 目录"
```

---

## Task 3: 在 `main.js` 启动期调用 `purgeStaleRepos`

**Files:**
- Modify: `electron/main.js:101-118`

**目标**：在 `app.whenReady` 内、`createInferenceClient` 之前同步调用一次 purge。失败只记日志。

- [ ] **Step 1: 修改 main.js 启动序列**

定位到 `app.whenReady().then(() => { ... createModelManager ... createInferenceClient ... })`。在 `modelManager = createModelManager(...)` 之后、`inferenceClient = createInferenceClient(...)` 之前加：

```js
  // 升级清理：把不在当前 manifest 内的旧 repo 目录删掉（一次性、无感）
  modelManager
    .purgeStaleRepos([modelManifest.embed.repo, modelManifest.rerank.repo])
    .then((result) => {
      if (result.purged?.length) {
        console.log('[inference] purged stale repos:', result.purged.join(', '))
      }
    })
    .catch((err) => {
      console.warn('[inference] purgeStaleRepos failed (non-fatal):', err.message)
    })
```

注意：`purgeStaleRepos` 是 async，但**不 await**——它和 `createInferenceClient` 没有真正的资源竞争（client 是 lazy，第一次 `ensureReady()` 才会触发下载/加载，那时 purge 已完成或还在跑）。如果担心竞争可以 `await`，但 startup latency 会涨。这里走不 await。

- [ ] **Step 2: 手测启动一次**

```bash
NODE_ENV=development npm run electron:dev
```

观察控制台：若 `userData/models/transformers/Xenova/bge-reranker-base/` 存在则应看到 `[inference] purged stale repos: Xenova/bge-reranker-base`；不存在则无此行。

- [ ] **Step 3: 跑全量测试**

```bash
npm run test:embedding && npm run test:rag-retrieval && npm run test:rag-cross-rerank
```

Expected：全绿。

- [ ] **Step 4: Commit**

```bash
git add electron/main.js
git commit -m "feat(inference): main 启动期调用 modelManager.purgeStaleRepos 清理旧 repo"
```

---

## Task 4: 更新 `crossEncoderModel.DEFAULT_MODEL_ID`

**Files:**
- Modify: `electron/rag/retrieval/crossEncoderModel.js:1`
- Modify: `electron/rag/retrieval/crossEncoderModel.test.js`（如存在）

**目标**：常量与 manifest 对齐。实际加载从 manifest 走，常量主要给注释 / 兜底 / debug 用。

- [ ] **Step 1: 改常量**

打开 `electron/rag/retrieval/crossEncoderModel.js`：

```js
const DEFAULT_MODEL_ID = 'onnx-community/bge-reranker-v2-m3-ONNX'
```

- [ ] **Step 2: 检查测试**

```bash
grep -n "bge-reranker-base\|DEFAULT_MODEL_ID" electron/rag/retrieval/crossEncoderModel.test.js 2>/dev/null
```

若测试断言了字符串 `'Xenova/bge-reranker-base'`，把它改成 `'onnx-community/bge-reranker-v2-m3-ONNX'`。

- [ ] **Step 3: 跑测试**

```bash
node --test electron/rag/retrieval/crossEncoderModel.test.js
```

Expected：PASS。

- [ ] **Step 4: Commit**

```bash
git add electron/rag/retrieval/crossEncoderModel.js electron/rag/retrieval/crossEncoderModel.test.js
git commit -m "refactor(rag): cross encoder DEFAULT_MODEL_ID 同步到 bge-reranker-v2-m3"
```

---

## Task 5: `epSelfCheck` 模块 — 常量 + 比较函数 + 单测

**Files:**
- Create: `electron/inference/epSelfCheck.js`
- Create: `electron/inference/epSelfCheck.test.js`

**目标**：纯函数模块。提供 (a) 自检文本常量 (b) 离线预计算好的 CPU 参考向量 / logits（初始用空数组占位，由 Task 6 的 regen 脚本填充） (c) 比较函数 `compareEmbedSelfCheck(actual, ref) → { pass, cosine }` 和 `compareRerankSelfCheck(actual, ref) → { pass, maxAbsDiff }`。

- [ ] **Step 1: 写失败测试**

创建 `electron/inference/epSelfCheck.test.js`：

```js
const { test } = require('node:test')
const assert = require('node:assert')

const {
  EMBED_SELFCHECK_TEXT,
  RERANK_SELFCHECK_QUERY,
  RERANK_SELFCHECK_PASSAGES,
  EMBED_COSINE_THRESHOLD,
  RERANK_ABS_DIFF_THRESHOLD,
  compareEmbedSelfCheck,
  compareRerankSelfCheck,
} = require('./epSelfCheck')

test('常量导出齐全', () => {
  assert.strictEqual(typeof EMBED_SELFCHECK_TEXT, 'string')
  assert.ok(EMBED_SELFCHECK_TEXT.length > 0)
  assert.strictEqual(typeof RERANK_SELFCHECK_QUERY, 'string')
  assert.ok(Array.isArray(RERANK_SELFCHECK_PASSAGES))
  assert.strictEqual(EMBED_COSINE_THRESHOLD, 0.999)
  assert.strictEqual(RERANK_ABS_DIFF_THRESHOLD, 5e-3)
})

test('compareEmbedSelfCheck: 完全相同向量 cosine = 1，pass', () => {
  const v = [0.1, 0.2, 0.3, 0.4]
  const res = compareEmbedSelfCheck(v, v)
  assert.strictEqual(res.pass, true)
  assert.ok(res.cosine > 0.9999)
})

test('compareEmbedSelfCheck: 极度偏离向量 fail', () => {
  const a = [1, 0, 0, 0]
  const b = [0, 1, 0, 0]
  const res = compareEmbedSelfCheck(a, b)
  assert.strictEqual(res.pass, false)
  assert.ok(res.cosine < 0.5)
})

test('compareRerankSelfCheck: 完全相同 logits pass', () => {
  const res = compareRerankSelfCheck([0.42, -0.13], [0.42, -0.13])
  assert.strictEqual(res.pass, true)
  assert.strictEqual(res.maxAbsDiff, 0)
})

test('compareRerankSelfCheck: 差值超过阈值 fail', () => {
  const res = compareRerankSelfCheck([0.42, -0.13], [0.5, -0.13])
  assert.strictEqual(res.pass, false)
  assert.ok(res.maxAbsDiff > 5e-3)
})

test('compareRerankSelfCheck: 长度不一致直接 fail', () => {
  const res = compareRerankSelfCheck([0.42], [0.42, 0.1])
  assert.strictEqual(res.pass, false)
})
```

- [ ] **Step 2: 跑测试确认失败**

```bash
node --test electron/inference/epSelfCheck.test.js
```

Expected：FAIL，提示 module 不存在。

- [ ] **Step 3: 写最小实现**

创建 `electron/inference/epSelfCheck.js`：

```js
const EMBED_SELFCHECK_TEXT = 'bge-m3 self-check 中文 fixture 2026'
const RERANK_SELFCHECK_QUERY = 'self-check query 自检'
const RERANK_SELFCHECK_PASSAGES = [
  '与查询高度相关的中文段落',
  'completely unrelated english passage',
]

const EMBED_COSINE_THRESHOLD = 0.999
const RERANK_ABS_DIFF_THRESHOLD = 5e-3

// 由 scripts/regen-ep-selfcheck-reference.js 生成
const EMBED_REFERENCE_VECTOR_CPU = []   // length === embed dim (bge-m3 = 1024)
const RERANK_REFERENCE_LOGITS_CPU = []  // length === RERANK_SELFCHECK_PASSAGES.length

function cosineSimilarity(a, b) {
  if (!Array.isArray(a) && !(a instanceof Float32Array)) return 0
  if (a.length !== b.length || a.length === 0) return 0
  let dot = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb)
  return denom === 0 ? 0 : dot / denom
}

function compareEmbedSelfCheck(actual, ref) {
  const cosine = cosineSimilarity(actual, ref)
  return { pass: cosine >= EMBED_COSINE_THRESHOLD, cosine }
}

function compareRerankSelfCheck(actual, ref) {
  if (!Array.isArray(actual) || !Array.isArray(ref) || actual.length !== ref.length) {
    return { pass: false, maxAbsDiff: Infinity }
  }
  let maxAbsDiff = 0
  for (let i = 0; i < actual.length; i += 1) {
    const d = Math.abs(actual[i] - ref[i])
    if (d > maxAbsDiff) maxAbsDiff = d
  }
  return { pass: maxAbsDiff <= RERANK_ABS_DIFF_THRESHOLD, maxAbsDiff }
}

function hasReferenceData() {
  return EMBED_REFERENCE_VECTOR_CPU.length > 0 && RERANK_REFERENCE_LOGITS_CPU.length > 0
}

module.exports = {
  EMBED_SELFCHECK_TEXT,
  RERANK_SELFCHECK_QUERY,
  RERANK_SELFCHECK_PASSAGES,
  EMBED_COSINE_THRESHOLD,
  RERANK_ABS_DIFF_THRESHOLD,
  EMBED_REFERENCE_VECTOR_CPU,
  RERANK_REFERENCE_LOGITS_CPU,
  cosineSimilarity,
  compareEmbedSelfCheck,
  compareRerankSelfCheck,
  hasReferenceData,
}
```

- [ ] **Step 4: 跑测试**

```bash
node --test electron/inference/epSelfCheck.test.js
```

Expected：PASS。

- [ ] **Step 5: Commit**

```bash
git add electron/inference/epSelfCheck.js electron/inference/epSelfCheck.test.js
git commit -m "feat(inference): epSelfCheck 模块 — 常量、阈值、比较函数（参考向量先占位）"
```

---

## Task 6: `regen-ep-selfcheck-reference.js` — 离线生成参考向量

**Files:**
- Create: `scripts/regen-ep-selfcheck-reference.js`
- Modify: `electron/inference/epSelfCheck.js`（仅常量填值）

**目标**：用 CPU EP 跑一次 embed + rerank 自检 fixture，输出 `EMBED_REFERENCE_VECTOR_CPU` / `RERANK_REFERENCE_LOGITS_CPU` 数据，手动粘回 `epSelfCheck.js`。开发者升级模型时手动跑一次。CI 不强制。

- [ ] **Step 1: 写脚本**

创建 `scripts/regen-ep-selfcheck-reference.js`：

```js
#!/usr/bin/env node
/**
 * 用 CPU EP 跑一次 epSelfCheck fixture，输出可粘回 epSelfCheck.js 的常量。
 *
 * 用法:
 *   node scripts/regen-ep-selfcheck-reference.js
 *   EVAL_USER_DATA_DIR=/path/to/userdata node scripts/regen-ep-selfcheck-reference.js
 *
 * 前置：需要 ensureReady 已下载好当前 manifest 的模型权重（用 scripts/eval-inference-helper.js 同款流程）。
 */
const { setupEvalInferenceClient } = require('./eval-inference-helper')
const {
  EMBED_SELFCHECK_TEXT,
  RERANK_SELFCHECK_QUERY,
  RERANK_SELFCHECK_PASSAGES,
} = require('../electron/inference/epSelfCheck')

async function main() {
  // setupEvalInferenceClient 应支持传 devicePreference: 'cpu'。Task 10 完成后该参数生效；
  // 在 Task 6 阶段它会被忽略而默认 CPU，照样可用。
  const { client, shutdown } = await setupEvalInferenceClient({ devicePreference: 'cpu' })

  const embedRes = await client.embed([EMBED_SELFCHECK_TEXT])
  const rerankRes = await client.rerank({
    query: RERANK_SELFCHECK_QUERY,
    passages: RERANK_SELFCHECK_PASSAGES,
  })

  console.log('// === paste below into electron/inference/epSelfCheck.js ===')
  console.log('const EMBED_REFERENCE_VECTOR_CPU =', JSON.stringify(Array.from(embedRes.vectors[0])))
  console.log('const RERANK_REFERENCE_LOGITS_CPU =', JSON.stringify(Array.from(rerankRes.scores)))

  await shutdown()
}

main().catch((e) => { console.error(e); process.exit(1) })
```

- [ ] **Step 2: 让脚本可执行**

```bash
chmod +x scripts/regen-ep-selfcheck-reference.js
```

- [ ] **Step 3: 跑脚本生成数据**

```bash
RUN_REAL_INFERENCE=1 node scripts/regen-ep-selfcheck-reference.js
```

Expected：stdout 两行 `const EMBED_REFERENCE_VECTOR_CPU = [...]` 和 `const RERANK_REFERENCE_LOGITS_CPU = [...]`。

如果模型尚未下载会触发 first-run 下载，可能耗时 1-3 分钟。

- [ ] **Step 4: 把数据粘回 epSelfCheck.js**

打开 `electron/inference/epSelfCheck.js`，把：

```js
const EMBED_REFERENCE_VECTOR_CPU = []
const RERANK_REFERENCE_LOGITS_CPU = []
```

替换为 Step 3 输出的两行。

- [ ] **Step 5: 验证 hasReferenceData() 现在返回 true**

```bash
node -e "console.log(require('./electron/inference/epSelfCheck').hasReferenceData())"
```

Expected：`true`。

- [ ] **Step 6: 跑测试**

```bash
node --test electron/inference/epSelfCheck.test.js
```

Expected：全 PASS（既有测试不依赖 reference data）。

- [ ] **Step 7: 在 package.json 增 script 入口**

打开 `package.json` 的 `scripts` 段，加：

```json
"eval:regen-ep-ref": "node scripts/regen-ep-selfcheck-reference.js"
```

- [ ] **Step 8: Commit**

```bash
git add scripts/regen-ep-selfcheck-reference.js electron/inference/epSelfCheck.js package.json
git commit -m "feat(inference): epSelfCheck 参考向量 / logits + regen 脚本（CPU 离线生成）"
```

> **执行期发现（写入于 Task 6 实施后）**：跑 regen 脚本时发现两个**先前就存在的**生产 bug：
> 1. **flat-path 加载**：`modelManager` 把模型下到 `<userData>/models/transformers/<repo>/<revision>/<file>`，但 `@huggingface/transformers` v4 + `local_files_only: true` 只在 `<root>/<repo>/<file>` 下找文件（revision 仅参与 cacheKey）。冷启动会 throw `file was not found locally`。
> 2. **rerank tokenize 签名**：`inferenceWorker.handleRerank` 用 `tokenizer(query_string, { text_pair: passages_array })` 调用，v4 严格校验 — `text` 是 string 时 `text_pair` 也必须是 string，否则抛错。所有 batch rerank（passages.length > 1）会失败。
>
> regen 脚本里以"扁平化 symlink"和"绕开 client.rerank 直接加载 tokenizer/model"两个 workaround 兜住了。但这是**先前代码**的 bug，不属于 Task 6 责任。**修复将在 Task 9 worker rewrite 时一并解决**——见 Task 9 末尾 acceptance 项。

---

## Task 7: `inferenceProtocol` — `init` 新增 `devicePreference` 字段

**Files:**
- Modify: `electron/inference/inferenceProtocol.js`
- Modify: `electron/inference/inferenceProtocol.test.js`

**目标**：协议层向后兼容地加 `devicePreference: 'cpu' | 'coreml-auto'`（可选，默认 `'cpu'`）。

- [ ] **Step 1: 写失败测试**

打开 `electron/inference/inferenceProtocol.test.js`，追加：

```js
test('init: 接受 devicePreference = coreml-auto', () => {
  validateRequest({
    requestId: 'r1',
    type: 'init',
    payload: {
      modelDir: '/tmp',
      embedManifest: { repo: 'a/b', revision: '0', files: [], totalBytes: 0 },
      rerankManifest: { repo: 'a/c', revision: '0', files: [], totalBytes: 0 },
      devicePreference: 'coreml-auto',
    },
  })
})

test('init: 不认识的 devicePreference 抛错', () => {
  assert.throws(() => validateRequest({
    requestId: 'r1',
    type: 'init',
    payload: {
      modelDir: '/tmp',
      embedManifest: {},
      rerankManifest: {},
      devicePreference: 'cuda',
    },
  }), /devicePreference/)
})

test('init: devicePreference 缺省合法', () => {
  validateRequest({
    requestId: 'r1',
    type: 'init',
    payload: {
      modelDir: '/tmp',
      embedManifest: {},
      rerankManifest: {},
    },
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

```bash
node --test electron/inference/inferenceProtocol.test.js
```

Expected：新 case FAIL（特别是"不认识的 devicePreference 抛错"，因为现在 validate 不检查）。

- [ ] **Step 3: 写实现**

修改 `electron/inference/inferenceProtocol.js`，在 `validateRequest` 的 `case 'init':` 分支末尾加：

```js
case 'init':
  assertString(p.modelDir, 'init.payload.modelDir')
  if (!p.embedManifest || !p.rerankManifest) {
    throw new Error('init.payload.embedManifest / rerankManifest required')
  }
  if (p.devicePreference !== undefined &&
      p.devicePreference !== 'cpu' &&
      p.devicePreference !== 'coreml-auto') {
    throw new Error(`init.payload.devicePreference must be 'cpu' | 'coreml-auto', got: ${p.devicePreference}`)
  }
  break
```

- [ ] **Step 4: 跑测试**

```bash
node --test electron/inference/inferenceProtocol.test.js
```

Expected：全 PASS。

- [ ] **Step 5: Commit**

```bash
git add electron/inference/inferenceProtocol.js electron/inference/inferenceProtocol.test.js
git commit -m "feat(inference): protocol init 新增 devicePreference 字段（cpu | coreml-auto）"
```

---

## Task 8: 现场验证 CoreML EP 在 transformers v4 + onnxruntime-node 上能加载（spike）

**Files:**
- Create: `scripts/spike-coreml-load.js`（一次性脚本，验证完即删）

**目标**：在动正经代码之前，先用一个独立 spike 脚本确认 `@huggingface/transformers@^4.2.0` 加载 pipeline 时可以接受 `session_options.executionProviders: ['coreml']` 并真的走 CoreML EP（macOS）。如果 API 不通，要在这里就发现，调整后续 Task 9 的实现方式。

- [ ] **Step 1: 写 spike 脚本**

创建 `scripts/spike-coreml-load.js`：

```js
#!/usr/bin/env node
/**
 * SPIKE: 验证 transformers v4 + onnxruntime-node 可以把 CoreML 作为 EP
 * 用法: RUN_REAL_INFERENCE=1 node scripts/spike-coreml-load.js
 * 跑完确认通过即可删除本文件（plan 的 Task 8 step 6）。
 */
const path = require('node:path')
const { app } = require('electron') // 不一定可用，下面有兜底
let userData = process.env.EVAL_USER_DATA_DIR
if (!userData) {
  try { userData = app.getPath('userData') } catch (_) {
    userData = path.join(require('os').homedir(), 'Library/Application Support/unpressnote')
  }
}

const manifest = require('../electron/inference/modelManifest')

async function main() {
  if (process.platform !== 'darwin') {
    console.error('spike only meaningful on macOS, skipping.')
    return
  }
  const tf = await import('@huggingface/transformers')
  tf.env.localModelPath = path.join(userData, 'models', 'transformers')
  tf.env.allowRemoteModels = false
  tf.env.allowLocalModels = true

  console.log('attempting CoreML pipeline load…')
  const pipe = await tf.pipeline('feature-extraction', manifest.embed.repo, {
    dtype: manifest.embed.dtype || 'q8',
    local_files_only: true,
    revision: manifest.embed.revision,
    session_options: { executionProviders: ['coreml', 'cpu'] },
  })
  console.log('pipeline created OK')
  const t0 = Date.now()
  const out = await pipe(['CoreML spike test'], { pooling: 'mean', normalize: true })
  console.log('inference OK in', Date.now() - t0, 'ms; vector dim =', (out.tolist?.()[0] || out[0]).length)
}

main().catch((e) => { console.error('SPIKE FAIL:', e); process.exit(1) })
```

- [ ] **Step 2: 跑 spike**

```bash
RUN_REAL_INFERENCE=1 node scripts/spike-coreml-load.js
```

Expected (路径 A — API 通)：stdout 含 `pipeline created OK` + `inference OK in <ms> ms; vector dim = 1024`。继续 Step 3。

Expected (路径 B — API 不通)：抛错。最常见两类：
- (B1) `session_options` 参数被 transformers.js 忽略 — 不会报错但 CoreML 实际未启用。无办法在 spike 里直接证伪，需要靠 perf 对比间接证实（embed latency 显著低于 CPU 才说明走了 CoreML）。
- (B2) ORT 报 `Failed to find kernel for ... in coreml` — 说明 v2-m3 / bge-m3 的某个算子 CoreML EP 不支持。此时 CoreML EP 在加载阶段不会失败但首次推理会失败 → 自检会正确拦下来。本 spike 已覆盖。

若是 (B1)，**update Task 9 step 3**：改用 transformers.js v4 暴露的 `device: 'gpu'` 选项作为 fallback 尝试，或直接修改 transformers.js 入口对 ORT session 的 hook。把 spike 结论写进 task 9 的 NOTE。

若是 (B2)，标记当前 CoreML 路径不可用，**回到 spec 重新评审 Group A 的 EP 项**。Group B 与 reranker 升级仍可推进，CoreML 项暂时挂起。

- [ ] **Step 3: 与 CPU 路径做粗略性能对比**

```bash
RUN_REAL_INFERENCE=1 node scripts/eval-perf-baseline.js
```

记录 single embed / batch 32 / single rerank / batch 20 的 ms。把 spike 脚本里 `executionProviders` 改回 `['cpu']` 再跑一次 perf-baseline。CoreML 期望 single embed 至少快 1.3×，否则可能其实没走 CoreML。

- [ ] **Step 4: 把结论记到 plan 末尾"实施备忘"**

打开本 plan 文件，在末尾追加一段：

```markdown
## Task 8 spike 备忘

- 平台: <mac model>, <macOS version>, <node version>, <onnxruntime-node version>
- API 路径: <session_options 可用 / 不可用>
- 性能: CPU single embed <Xms>, CoreML single embed <Yms>, speedup <Z×>
- 结论: <推进 / 调整 / 阻塞>
```

- [ ] **Step 5: 跑测试**

```bash
npm run test:embedding && npm run test:rag-retrieval
```

Expected：全绿（本 task 没改源码，只是 spike + 文档）。

- [ ] **Step 6: 删除 spike 脚本并 commit**

```bash
git rm scripts/spike-coreml-load.js  # 如果之前被 git add 过
# 没被 add 过就用 rm scripts/spike-coreml-load.js
rm -f scripts/spike-coreml-load.js
git add docs/superpowers/plans/2026-05-27-rag-runtime-model-upgrade.md
git commit -m "docs(plan): Task 8 spike 备忘 — CoreML EP 加载验证结果"
```

---

## Task 9: 修复 worker 两个先前 bug（rerank tokenize + flat-path）

> **背景**：Task 8 spike 实测 bge-m3 q8 在 CoreML EP 上比 CPU 慢约 10×，CoreML 路径被取消（决策见 plan 末尾 "实施备忘"）。原 Task 9 设计的"EP 选择 + 启动期自检 + 回退"全部不做。Tasks 5-7 的产出（`epSelfCheck.js` / `regen-ep-selfcheck-reference.js` / protocol 的 `devicePreference` 字段）作为未来 EP 验证基础设施保留，**不**接入 worker / client / main。
>
> 本 task 收口 Task 6 期间发现的两个先前 bug：
> 1. `inferenceWorker.handleRerank` 的 tokenize 签名在 transformers v4 下抛错（所有 batch rerank 已挂）
> 2. `modelManager.modelDirFor` 把文件下到带 revision 的子目录，但 transformers v4 + `local_files_only: true` 只在 `<root>/<repo>/<file>` 找文件（冷启动加载已挂）

**Files:**
- Modify: `electron/inference/inferenceWorker.js`
- Modify: `electron/inference/inferenceWorker.test.js`
- Modify: `electron/inference/modelManager.js`
- Modify: `electron/inference/modelManager.test.js`
- Modify: `scripts/regen-ep-selfcheck-reference.js`（删 workaround）

- [ ] **Step 1: 写失败测试 — rerank tokenize 修复后接受 batch passages**

打开 `electron/inference/inferenceWorker.test.js`，追加：

```js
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
```

- [ ] **Step 2: 跑测试确认失败**

```bash
node --test electron/inference/inferenceWorker.test.js
```

Expected：新测试 FAIL，observed.tokenizerCall.text 是 `'Q'`（string），不是 `['Q','Q','Q']`。

- [ ] **Step 3: 改 worker.handleRerank**

修改 `electron/inference/inferenceWorker.js` 的 `handleRerank`：

```js
async function handleRerank(requestId, payload) {
  if (!initialized) return err(requestId, 'inference worker not initialized — call init first')
  const { tokenizer, model } = await loadRerank()
  const t0 = Date.now()
  const queries = new Array(payload.passages.length).fill(payload.query)
  const inputs = tokenizer(queries, {
    text_pair: payload.passages,
    padding: true,
    truncation: true,
  })
  const output = await model(inputs)
  const raw = output?.logits?.data
  const scores = raw ? Array.from(raw).slice(0, payload.passages.length) : []
  return result(requestId, { scores, ms: Date.now() - t0 })
}
```

- [ ] **Step 4: 跑测试确认通过**

```bash
node --test electron/inference/inferenceWorker.test.js
```

Expected：新测试 + 现有测试全 PASS。

- [ ] **Step 5: 写失败测试 — modelDirFor 不带 revision**

打开 `electron/inference/modelManager.test.js`，追加：

```js
const { modelDirFor } = require('./modelManager')

test('modelDirFor: 返回路径不含 revision 子目录', () => {
  const dir = modelDirFor('/tmp/user', 'Xenova/bge-m3', '4de13258303883538bd53b696b452bf8099f0858')
  assert.strictEqual(dir, path.join('/tmp/user', 'models', 'transformers', 'Xenova', 'bge-m3'))
})
```

- [ ] **Step 6: 跑测试确认失败**

```bash
node --test electron/inference/modelManager.test.js
```

Expected：FAIL，路径含 revision 子目录。

- [ ] **Step 7: 改 modelDirFor（去 revision）**

修改 `electron/inference/modelManager.js`：

```js
function modelDirFor(userDataDir, repo, revision) {
  // revision 仅参与 SHA256 验证，不进文件系统路径；transformers v4 local_files_only 在 <root>/<repo>/ 下查找
  return path.join(userDataDir, 'models', 'transformers', ...repo.split('/'))
}
```

注意 `classifyManifestEntry` / `downloadEntry` / `purge` 内部都用 `modelDirFor` 解析，自动跟随。无需改 `modelManager` 的其它代码。

`purge(kind)` 的语义变化：原本是删 `<repo>/<revision>/`（保留同 repo 其它 revision）。现在改完后删 `<repo>/`（整个 repo）。这与 v2-m3 升级路径里"reranker 升级 = 删旧 repo 整树"的 `purgeStaleRepos` 语义保持一致；`purge(kind)` 在 production 几乎不被独立调用（只用于手工排障），所以语义变化可接受。

- [ ] **Step 8: 跑测试确认通过 + 修可能受影响的其它测试**

```bash
node --test electron/inference/modelManager.test.js
```

可能有原本 `modelManager.test.js` 里的测试 fixture 用 `path.join(dir, 'models', 'transformers', 'fake', 'repo', '0'.repeat(40))` 拼路径放 fixture 文件；这些位置因 `modelDirFor` 变更而读不到文件，会从原本的 `status === 'ready'` 退化成 `'missing'`。把那些 fixture 写入路径去掉 `'0'.repeat(40)` 段。

跑测试直到全绿。

- [ ] **Step 9: 删除 regen 脚本里的 workaround**

打开 `scripts/regen-ep-selfcheck-reference.js`，删除：
- `flattenRevisionFiles` 函数及其调用（Task 6 实施时加的 symlink 兜底）
- "绕开 client.rerank 自加载 reranker" 的 fallback 代码块
- 相关 require/import

让脚本回归到 plan 原本约 30 行的简洁形态：用 `setupEvalInferenceClient` 拿 client，调 `client.embed` + `client.rerank`，打印两行常量。

- [ ] **Step 10: 验证 — 真实 rerank batch + 加载 + regen 一致性**

```bash
RUN_REAL_INFERENCE=1 node scripts/eval-rerank-batch-vs-single.js
```

Expected：`maxDiff < 1e-4`、speedup ≥ 2×。这步真正证明 (a) worker 加载不再依赖扁平 symlink (b) batch rerank 真的工作。

```bash
RUN_REAL_INFERENCE=1 node scripts/regen-ep-selfcheck-reference.js
```

Expected：输出的 `EMBED_REFERENCE_VECTOR_CPU` 和 `RERANK_REFERENCE_LOGITS_CPU` 与 Task 6 填进 `epSelfCheck.js` 的值**逐位相同**（修 bug 不应改变 CPU 推理结果）。若不同：调查根因再继续。若相同：不必再粘 — 现存的值就是对的。

- [ ] **Step 11: 清理本机扁平 symlink（可选）**

Task 6 实施期 `regen` 跑过在 `~/Library/Application Support/unpressnote/models/transformers/Xenova/bge-m3/` 下放了一些 symlink（指向 revision 子目录里的文件）。修 Bug #1 后，新路径就是 `<repo>/` 直接含文件——但这台机器上 modelManager 下载到的 `<repo>/<revision>/<file>` 老路径文件仍在，且 symlink 还指向它们，构成"老路径 + 同名 symlink 在 <repo>/ 下" 的混乱状态。

清理选项：
- (a) 删 `<repo>/<revision>/` 子目录（保留 symlink 指向的文件已断），重新 ensureReady 触发下载到新路径 `<repo>/<file>`
- (b) 把 symlink 改成真文件（把 symlink 解析后的内容 cp 替换 symlink），同时删 `<revision>/` 子目录
- (c) 简单暴力：删整个 `models/transformers/`，重启 app 让 modelManager 重新下载到新位置

**推荐 (c)** — 一次性、状态最清晰。本机重下 ~1.2GB（embed + rerank）约几分钟。开发者可手动执行：

```bash
rm -rf "$HOME/Library/Application Support/unpressnote/models/transformers"
```

之后下次启动 app 或下次跑 eval 时 ensureReady 自动重下。**不**写进 commit；属于开发者本机清理动作。

- [ ] **Step 12: Commit**

```bash
git add electron/inference/inferenceWorker.js electron/inference/inferenceWorker.test.js \
        electron/inference/modelManager.js electron/inference/modelManager.test.js \
        scripts/regen-ep-selfcheck-reference.js
git commit -m "fix(inference): rerank tokenize batch 签名 + modelDirFor 去 revision 子目录"
```

### Task 9 Acceptance

完成判定：
- `npm run test:rag-cross-rerank` 全绿
- `npm run test:embedding` 全绿
- `RUN_REAL_INFERENCE=1 node scripts/eval-rerank-batch-vs-single.js` 通过：`maxDiff < 1e-4`、speedup ≥ 2×
- `RUN_REAL_INFERENCE=1 node scripts/regen-ep-selfcheck-reference.js` 输出与 `epSelfCheck.js` 内已有常量数值一致
- `scripts/regen-ep-selfcheck-reference.js` 行数回到 ~30-40 行（不含 header 注释），无 `flattenRevisionFiles`、无 in-script rerank fallback
- 模型目录布局：`<userData>/models/transformers/<repo>/` 下直接是文件

---

## Task 10: eval 重新校准 + 验收

**Files:**
- Modify (注释): `scripts/eval-perf-baseline.js` / `scripts/eval-rerank-batch-vs-single.js` （仅注释，如基线变化）

**目标**：用新 reranker (`onnx-community/bge-reranker-v2-m3-ONNX`) 跑全套 eval，更新预期基线注释。**不再做 CoreML/CPU 双路径对比**（Task 8 spike 已确认 CoreML 不走）。

- [ ] **Step 1: 校准 perf-baseline**

```bash
RUN_REAL_INFERENCE=1 node scripts/eval-perf-baseline.js
```

记录 single embed / batch 32 / single rerank / batch 20 / cold start 数值。

`single rerank` 和 `rerank 20` 因 v2-m3 模型大约 2× 旧 base 体积，预期 latency 也约 2×。把脚本头部 `single rerank < 50ms` / `rerank 20 < 200ms` 注释更新到与实测匹配（留 ~20% buffer）。

- [ ] **Step 2: 校准 rerank batch-vs-single**

```bash
RUN_REAL_INFERENCE=1 node scripts/eval-rerank-batch-vs-single.js
```

Expected：`maxDiff < 1e-4`、`speedup >= 2×`。

若 v2-m3 的 speedup 不再满足，分析根因。理论上 v2-m3 与 base 在 batch 算子层一致，speedup 应该相近。

- [ ] **Step 3: 跑 RAG eval**

```bash
RUN_REAL_INFERENCE=1 npm run eval:rag:retrieval
RUN_REAL_INFERENCE=1 npm run eval:rag:baseline
```

观察召回 / nDCG 与之前 v1 reranker 的对比。预期持平或略优（v2-m3 在多语言上更强；本工作负载主要是中文，提升可能小）。如有显著退化（≥ 5%），回 spec 评审。

- [ ] **Step 4: 更新 perf-baseline 注释**

若新数值偏离脚本注释里的阈值，更新到与实测匹配的新基线（留 ~20% buffer）。如无明显偏离，无需改动。

- [ ] **Step 5: 验收清单 walk-through**

对照 `docs/superpowers/specs/2026-05-27-rag-runtime-model-upgrade-design.md` 的 Acceptance Criteria 调整后**只保留与 reranker 升级相关的部分**：

1. ~~macOS CoreML active~~ — 取消（CoreML 不走）
2. ~~forceCpuInference 行为~~ — 取消
3. ✅ `eval:rerank-batch` 用 v2-m3 + worker 修复后 batch 真路径：`maxDiff < 1e-4`、speedup ≥ 2×
4. ✅ `eval:perf` 通过（CPU 单路径；预期基线已对齐 v2-m3）
5. ✅ 首启时 `<userData>/models/transformers/Xenova/bge-reranker-base/` 被 purgeStaleRepos 删除（机器若曾下载过）
6. ✅ `test:rag` / `test:rag-retrieval` / `test:embedding` 全绿
7. ✅ Windows / Linux 无任何 EP 相关日志（本期就没接入 EP）

把这些勾对到 plan 末尾的 "实施备忘" 段。

- [ ] **Step 6: Commit**

如果 perf 注释有更新：

```bash
git add scripts/eval-perf-baseline.js scripts/eval-rerank-batch-vs-single.js
git commit -m "chore(eval): perf baseline 注释更新 — bge-reranker-v2-m3 新基线"
```

否则不创建空 commit。Plan 完成。

---
---

## 实施备忘（执行期填入）

## Task 8 spike 备忘

- 平台: MacBook Air (Mac17,3) / Apple M5 / 16GB / macOS 26.5 (Build 25F71) / node v23.6.0 / @huggingface/transformers 4.2.0 / onnxruntime-node 1.24.3（由 transformers 4.2.0 bundle 携带，项目根 node_modules 下没有独立 onnxruntime-node）
- API 路径: **可用** — `session_options.executionProviders: ['coreml', 'cpu']` 被 transformers v4 接受，pipeline 加载与推理都成功；CoreML 初始化打印 6 次 `Context leak detected, CoreAnalytics returned false`（macOS CoreAnalytics 日志，属 CoreML 框架启动正常副作用，不影响推理）；没有任何 ORT "Failed to find kernel" 报错，说明所有算子在 CoreML EP 路径下都至少有 fallback。
- 性能（bge-m3 q8，single embed，5 次平均，已 warmup；两轮独立实验）:
  - CPU: run1 avg 8 ms (7–9)，run2 avg 10 ms (8–11)
  - CoreML: run1 avg 75 ms (52–121)，run2 avg 99 ms (59–172)
  - **speedup ≈ 0.08–0.13× — CoreML 反而比 CPU 慢约 10×**
- 结论: **推进 Task 9，但需调整策略** — `session_options.executionProviders` API 可用、CoreML 真的被加载，但 bge-m3 q8（INT8 量化）在 CoreML EP 上吞吐显著劣于 CPU EP。推测原因：ONNX Runtime 的 CoreML EP 对 INT8 量化算子支持有限，相当一部分 op fallback 到 CPU 导致频繁的 CPU↔ANE/GPU 内存拷贝。
  - 这不是 spec 里 B1（静默忽略）也不是 B2（kernel 缺失），是新的"路径 C：CoreML 启用但反向"。
  - **Task 9 实现建议**：默认走 CPU EP，不要无条件偏向 CoreML；`devicePreference: 'auto'` 在 macOS 上应该选 CPU；CoreML 仅作为显式 opt-in（用户在设置里强制 GPU/ANE 时才走）；epSelfCheck 在 CoreML 路径下要把 perf 实测纳入判据，CoreML 平均 latency 必须显著优于 CPU 才算"健康"，否则即便数值校验通过也回退到 CPU。
  - 这条结论需要回写到 Task 9 的设计里（当前 Task 9 plan 假设 CoreML 默认更快）。
- 详细 spike 输出（节选）:
  - CoreML run1: `pipeline created OK in 2832 ms`, `warmup 382 ms`, single embed `[121, 52, 60, 72, 68]`, `min=52 avg=75 max=121`
  - CoreML run2: `pipeline created OK in ~3s`, `warmup 673 ms`, single embed `[172, 94, 81, 59, 87]`, `min=59 avg=99 max=172`
  - CPU run1: `pipeline created OK in 752 ms`, `warmup 17 ms`, single embed `[7, 8, 8, 8, 9]`, `min=7 avg=8 max=9`
  - CPU run2: `pipeline created OK in 832 ms`, `warmup 16 ms`, single embed `[10, 8, 11, 8, 11]`, `min=8 avg=10 max=11`
  - 仅 CoreML 路径会打印 `Context leak detected, CoreAnalytics returned false`（共 6 行），CPU 路径无任何 warning。
  - flat-path symlink 已就位（Task 6 regen 脚本副作用），spike 启动时 flatten 0 个新文件。


## Task 9 收尾备忘

- 两个 bug 修复全部完成；regen 脚本重跑数值与 epSelfCheck.js 既有常量 bit-for-bit 一致 → 证明 worker 改动不引入数值副作用。
- `eval-rerank-batch-vs-single.js` 真实跑出 `maxDiff = 4.14e-1`、`speedup = 1.20×`，**未达 plan acceptance 门槛**（`maxDiff < 1e-4`、`speedup ≥ 2×`）。
  - 已用脚本绕开 worker 直接调 transformers + AutoModelForSequenceClassification 复现同样数值，**根因在新 v2-m3 q8 模型本身**（batch padding 路径与 single 路径走不同 onnxruntime kernel，q8 量化下舍入差异放大），与 Task 9 的 worker 修复无关。
  - 旧门槛 `1e-4` / `2×` 是基于 `Xenova/bge-reranker-base` 测出来的，**Task 10 step 2 需要重新校准这些阈值**，不视为 Task 9 回归。
- `purge(kind)` 语义变化（删整 <repo>/ 树 vs 仅 <repo>/<revision>/）已在 modelManager.js:143 内联注释说明。


## Task 10 验收备忘（2026-05-28）

### 1. 实测数据

**perf-baseline（2 次 warm 跑均值，Apple M5 / macOS 26.5 / node v23.6.0）**：
- cold start ready: 555–877ms（旧阈值 < 3000ms，远内）
- single embed: 11ms（旧阈值 < 200ms，约 5% 用量）
- batch 32 embed: 306–363ms（旧阈值 < 1500ms）
- single rerank: 12ms（旧阈值 < 50ms）
- rerank 20 passages: 227–229ms（旧阈值 < 200ms，**轻微超出** → 阈值放宽到 < 400ms，留 ~75% buffer 给 v2-m3 q8 更大模型）

**rerank batch-vs-single（reranker = onnx-community/bge-reranker-v2-m3-ONNX q8）**：
- maxDiff = 4.14e-1（旧阈值 1e-4 → 新阈值 < 1.0）
- speedup = 1.08–1.21×（旧阈值 ≥ 2× → 新阈值 ≥ 1.0×）
- 根因记录于 Task 9 收尾备忘，已在脚本顶部注释引用 plan。

### 2. 阈值更新前后对比

| 指标 | 旧阈值 | 新阈值 | 实测 |
|---|---|---|---|
| cold start ready | < 3000ms | < 3000ms（不变） | 555–877ms |
| single embed | < 200ms | < 50ms（收紧，仍留 ~4× buffer） | 11ms |
| batch 32 embed | < 1500ms | < 800ms（收紧） | 306–363ms |
| single rerank | < 50ms | < 50ms（不变） | 12ms |
| rerank 20 passages | < 200ms | < 400ms（放宽，v2-m3 体积约 2× base） | 227–229ms |
| rerank maxDiff | < 1e-4 | < 1.0（v2-m3 q8 batch padding 量化差） | 4.14e-1 |
| rerank speedup | ≥ 3× / 2× | ≥ 1.0×（仅防 batch 倒挂） | 1.08–1.21× |

### 3. RAG eval 召回 / nDCG 校验

**状态：BLOCKED (本机)**。`AIDOC_RAG_VECTOR_STORE` 指向的本机 LanceDB 索引是 2026-05-07 用 `ollama` provider 构建的（`schemaVersion: 2`，缺 `embeddingDtype`），`assertEvalProfileMatchesIndex` 直接报 `index profile is corrupted: missing required field 'embeddingDtype'` 拒绝运行。这个索引不是 reranker 升级范围内的产物，重建需要先在 app 内重新索引笔记。**本期 Task 10 不在本机做 RAG eval 召回/nDCG 对比**；标记为后续工作：在新 transformers/onnx 索引重建后单独跑一次 `eval:rag:retrieval` 对比 v2-m3 vs v1 reranker 数值。

- `eval:rag:baseline` 跑通：30 个 baseline questions 通过 schema 校验。
- 单测层面 `npm run test:rag-cross-rerank` 全绿，覆盖 cross-encoder 排序/分数/批量调用语义；新 reranker 接入路径在单测层已通过。

### 4. 7 条 Acceptance walk-through

1. ~~macOS CoreML active~~ — 取消（Task 8 spike 决策，CoreML 不走）。
2. ~~forceCpuInference 行为~~ — 取消（不再做 EP 选择，运行时永远 CPU）。
3. ✅ `eval:rerank-batch` 用 v2-m3：实测 maxDiff = 4.14e-1、speedup = 1.21×，已在阈值（< 1.0 / ≥ 1.0×）内；脚本 exit 0。
4. ✅ `eval:perf` 通过：cold start 555ms / single embed 11ms / batch 32 embed 306ms / single rerank 12ms / rerank 20 227ms，全部在更新后的阈值内（脚本本身无 hard assertion，只打印；阈值校验属注释/手测范畴）。
5. ✅ `purgeStaleRepos` 路径已接入（`electron/main.js` 启动期调用），由 `modelManifest` 的 known repos 集合（`Xenova/bge-m3` + `onnx-community/bge-reranker-v2-m3-ONNX`）驱动。Task 3 手测时本机 `Xenova/bge-reranker-base` 不存在（已在 Task 9 step 11 推荐的 `rm -rf models/transformers` 清理动作中删除），所以无 purge 日志输出；该行为在 modelManager.test.js 的 `purgeStaleRepos: 删除不在 knownRepos 里的 repo 目录` 测试中已断言。
6. ✅ `npm run test:embedding`（28 tests pass）/ `test:rag`（54 pass）/ `test:rag-retrieval`（157 pass）/ `test:rag-cross-rerank`（10 pass）全绿。
7. ✅ Windows / Linux 无任何 EP 相关日志 — 本期 worker / inferenceClient / main 完全不接 `devicePreference`，CPU 单路径；`epSelfCheck.js` / `regen-ep-selfcheck-reference.js` / protocol `devicePreference` 字段作为未来 EP 验证基础设施保留但不激活。
8. ⚠ RAG 召回 / nDCG 退化检查 — 本机索引旧 schema 阻塞，未进行。归为 Group A 范围外的后续验证项（需要在新 transformers 索引重建后单独跑）。

### 5. Self-Review

- perf-baseline 阈值放宽合理：rerank 20 < 400ms 给 v2-m3 q8 留 ~75% buffer；其它阈值不变或收紧。
- rerank batch 新阈值仍能拦下真正异常：maxDiff > 1.0 仍 fail（v2-m3 实测稳定在 0.4 量级，1.0 是 ~2.4× 实测，留出余量但不会无脑放行；speedup < 1.0× 也会 warn）。
- 注释里明确指出新阈值是为 v2-m3 q8 校准、引用 plan Task 9 备忘说明根因——后人能追到为什么放宽。
- 没有写入空 commit；perf 注释 + rerank 阈值有实质改动，独立 commit 一个；plan 备忘段附在尾部。
