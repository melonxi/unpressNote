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

## Task 9: `inferenceWorker` — EP 选择 + 启动自检 + 启动期回退

**Files:**
- Modify: `electron/inference/inferenceWorker.js`
- Modify: `electron/inference/inferenceWorker.test.js`

**目标**：worker 内部状态机：根据 `devicePreference` 决定先尝试 CoreML 还是 CPU；CoreML 路径下跑 `epSelfCheck`，参考 `compareEmbedSelfCheck/compareRerankSelfCheck`；任意一项失败或加载抛错 → 丢弃 CoreML、加载 CPU；最终 `activeDevice` 通过 `result.payload.activeDevice` 报给 client。

- [ ] **Step 1: 写失败测试**

打开 `electron/inference/inferenceWorker.test.js`，先看一下文件末尾结构（可能已有 init 测试），追加：

```js
test('init: devicePreference=cpu 时只加载 CPU pipeline', async () => {
  const calls = { sessionOptions: [] }
  const loader = async () => ({
    pipeline: async (task, repo, opts) => {
      calls.sessionOptions.push(opts.session_options || null)
      return async (texts) => ({ tolist: () => texts.map(() => [0.1, 0.2, 0.3, 0.4]) })
    },
    AutoTokenizer: { from_pretrained: async () => (q, o) => ({ batch: (o.text_pair || []).length || 1 }) },
    AutoModelForSequenceClassification: {
      from_pretrained: async () => async (inputs) => ({ logits: { data: new Float32Array(inputs.batch).fill(0.42) } }),
    },
    env: {},
  })
  const core = createInferenceCore({ transformersLoader: loader })
  const res = await core.handle({
    requestId: 'r1', type: 'init',
    payload: {
      modelDir: '/tmp',
      embedManifest: { repo: 'a/b', revision: '0', dtype: 'q8' },
      rerankManifest: { repo: 'a/c', revision: '0', dtype: 'q8' },
      devicePreference: 'cpu',
    },
  })
  assert.strictEqual(res.type, 'result')
  assert.strictEqual(res.payload.ready, true)
  assert.strictEqual(res.payload.activeDevice, 'cpu')
})

test('init: devicePreference=coreml-auto 时若加载抛错则回退 cpu，上报 fallback reason', async () => {
  let coremlAttempts = 0
  const loader = async () => ({
    pipeline: async (task, repo, opts) => {
      const isCoreml = opts.session_options?.executionProviders?.[0] === 'coreml'
      if (isCoreml) {
        coremlAttempts += 1
        throw new Error('CoreML EP not available')
      }
      return async (texts) => ({ tolist: () => texts.map(() => [0.1, 0.2, 0.3, 0.4]) })
    },
    AutoTokenizer: { from_pretrained: async () => (q, o) => ({ batch: (o.text_pair || []).length || 1 }) },
    AutoModelForSequenceClassification: {
      from_pretrained: async (repo, opts) => {
        if (opts.session_options?.executionProviders?.[0] === 'coreml') throw new Error('CoreML EP not available')
        return async (inputs) => ({ logits: { data: new Float32Array(inputs.batch).fill(0.42) } })
      },
    },
    env: {},
  })
  const core = createInferenceCore({
    transformersLoader: loader,
    selfCheckDeps: { hasReferenceData: () => true, compareEmbedSelfCheck: () => ({ pass: true }), compareRerankSelfCheck: () => ({ pass: true }) },
  })
  const res = await core.handle({
    requestId: 'r1', type: 'init',
    payload: {
      modelDir: '/tmp',
      embedManifest: { repo: 'a/b', revision: '0', dtype: 'q8' },
      rerankManifest: { repo: 'a/c', revision: '0', dtype: 'q8' },
      devicePreference: 'coreml-auto',
    },
  })
  assert.strictEqual(res.payload.activeDevice, 'cpu')
  assert.match(res.payload.fallbackReason || '', /CoreML EP not available|ep-unavailable/)
  assert.ok(coremlAttempts >= 1)
})

test('init: coreml-auto 自检 cosine 不达标则回退 cpu', async () => {
  const loader = async () => ({
    pipeline: async () => async (texts) => ({ tolist: () => texts.map(() => [1, 0, 0, 0]) }),
    AutoTokenizer: { from_pretrained: async () => (q, o) => ({ batch: (o.text_pair || []).length || 1 }) },
    AutoModelForSequenceClassification: { from_pretrained: async () => async (inputs) => ({ logits: { data: new Float32Array(inputs.batch).fill(0) } }) },
    env: {},
  })
  const core = createInferenceCore({
    transformersLoader: loader,
    selfCheckDeps: {
      hasReferenceData: () => true,
      compareEmbedSelfCheck: () => ({ pass: false, cosine: 0.5 }),
      compareRerankSelfCheck: () => ({ pass: true }),
    },
  })
  const res = await core.handle({
    requestId: 'r1', type: 'init',
    payload: {
      modelDir: '/tmp',
      embedManifest: { repo: 'a/b', revision: '0', dtype: 'q8' },
      rerankManifest: { repo: 'a/c', revision: '0', dtype: 'q8' },
      devicePreference: 'coreml-auto',
    },
  })
  assert.strictEqual(res.payload.activeDevice, 'cpu')
  assert.match(res.payload.fallbackReason, /selfcheck-cosine-low|cosine/i)
})

test('init: coreml-auto 但参考数据缺失时直接走 cpu', async () => {
  const loader = async () => ({
    pipeline: async () => async (texts) => ({ tolist: () => texts.map(() => [0.1]) }),
    AutoTokenizer: { from_pretrained: async () => () => ({ batch: 1 }) },
    AutoModelForSequenceClassification: { from_pretrained: async () => async () => ({ logits: { data: new Float32Array([0]) } }) },
    env: {},
  })
  const core = createInferenceCore({
    transformersLoader: loader,
    selfCheckDeps: { hasReferenceData: () => false, compareEmbedSelfCheck: () => ({ pass: true }), compareRerankSelfCheck: () => ({ pass: true }) },
  })
  const res = await core.handle({
    requestId: 'r1', type: 'init',
    payload: {
      modelDir: '/tmp',
      embedManifest: { repo: 'a/b', revision: '0', dtype: 'q8' },
      rerankManifest: { repo: 'a/c', revision: '0', dtype: 'q8' },
      devicePreference: 'coreml-auto',
    },
  })
  assert.strictEqual(res.payload.activeDevice, 'cpu')
  assert.match(res.payload.fallbackReason, /selfcheck-reference-missing/)
})
```

- [ ] **Step 2: 跑测试确认失败**

```bash
node --test electron/inference/inferenceWorker.test.js
```

Expected：新 case 全部 FAIL（`activeDevice` 字段不存在 / `selfCheckDeps` 未注入）。

- [ ] **Step 3: 改实现**

修改 `electron/inference/inferenceWorker.js`，把 `createInferenceCore` 函数签名扩展为接受 `selfCheckDeps`，并加入 EP 路径切换逻辑：

```js
const { validateRequest } = require('./inferenceProtocol')

function createInferenceCore({ transformersLoader, selfCheckDeps = null }) {
  let initialized = false
  let env = null
  let embedRepo = null
  let rerankRepo = null
  let embedPipe = null
  let rerankTokenizer = null
  let rerankModel = null
  let transformers = null
  let activeDevice = 'cpu'
  let stickyFallback = false

  const selfCheck = selfCheckDeps || require('./epSelfCheck')

  async function ensureTransformers() {
    if (!transformers) {
      transformers = await transformersLoader()
      env = transformers.env
    }
    return transformers
  }

  function sessionOptionsFor(device) {
    if (device === 'coreml') {
      return { session_options: { executionProviders: ['coreml', 'cpu'] } }
    }
    return {}
  }

  async function loadEmbedPipeAt(device) {
    await ensureTransformers()
    return transformers.pipeline('feature-extraction', embedRepo.repo, {
      dtype: embedRepo.dtype || 'q8',
      local_files_only: true,
      revision: embedRepo.revision,
      ...sessionOptionsFor(device),
    })
  }

  async function loadRerankAt(device) {
    await ensureTransformers()
    const tok = await transformers.AutoTokenizer.from_pretrained(rerankRepo.repo, {
      local_files_only: true,
      revision: rerankRepo.revision,
    })
    const model = await transformers.AutoModelForSequenceClassification.from_pretrained(rerankRepo.repo, {
      local_files_only: true,
      revision: rerankRepo.revision,
      dtype: rerankRepo.dtype || 'q8',
      ...sessionOptionsFor(device),
    })
    return { tokenizer: tok, model }
  }

  async function runSelfCheckOn(device) {
    const tmpEmbed = await loadEmbedPipeAt(device)
    const eOut = await tmpEmbed([selfCheck.EMBED_SELFCHECK_TEXT], { pooling: 'mean', normalize: true })
    const eList = eOut.tolist ? eOut.tolist() : eOut
    const eVec = Array.isArray(eList[0]) ? eList[0] : eList
    const eRes = selfCheck.compareEmbedSelfCheck(eVec, selfCheck.EMBED_REFERENCE_VECTOR_CPU)
    if (!eRes.pass) {
      return { ok: false, reason: `selfcheck-cosine-low (cosine=${eRes.cosine?.toFixed(4)})` }
    }
    const { tokenizer, model } = await loadRerankAt(device)
    const rInputs = tokenizer(selfCheck.RERANK_SELFCHECK_QUERY, {
      text_pair: selfCheck.RERANK_SELFCHECK_PASSAGES,
      padding: true,
      truncation: true,
    })
    const rOut = await model(rInputs)
    const rRaw = rOut?.logits?.data
    const rScores = rRaw ? Array.from(rRaw).slice(0, selfCheck.RERANK_SELFCHECK_PASSAGES.length) : []
    const rRes = selfCheck.compareRerankSelfCheck(rScores, selfCheck.RERANK_REFERENCE_LOGITS_CPU)
    if (!rRes.pass) {
      return { ok: false, reason: `selfcheck-rerank-diff-high (max=${rRes.maxAbsDiff?.toExponential(2)})` }
    }
    return { ok: true, embedPipe: tmpEmbed, tokenizer, model }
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
    const pref = payload.devicePreference || 'cpu'

    let fallbackReason = null

    if (pref === 'coreml-auto') {
      if (!selfCheck.hasReferenceData()) {
        fallbackReason = 'selfcheck-reference-missing'
      } else {
        try {
          const check = await runSelfCheckOn('coreml')
          if (check.ok) {
            embedPipe = check.embedPipe
            rerankTokenizer = check.tokenizer
            rerankModel = check.model
            activeDevice = 'coreml'
            initialized = true
            return result(requestId, { ready: true, activeDevice })
          }
          fallbackReason = check.reason
        } catch (e) {
          fallbackReason = `ep-unavailable: ${e.message}`
        }
      }
    }

    // CPU 路径（pref === 'cpu' 或 coreml 自检失败）
    activeDevice = 'cpu'
    embedPipe = null
    rerankTokenizer = null
    rerankModel = null
    initialized = true
    return result(requestId, { ready: true, activeDevice, ...(fallbackReason ? { fallbackReason } : {}) })
  }

  async function loadEmbedLazy() {
    if (embedPipe) return embedPipe
    embedPipe = await loadEmbedPipeAt(activeDevice)
    return embedPipe
  }
  async function loadRerankLazy() {
    if (rerankTokenizer && rerankModel) return { tokenizer: rerankTokenizer, model: rerankModel }
    const { tokenizer, model } = await loadRerankAt(activeDevice)
    rerankTokenizer = tokenizer
    rerankModel = model
    return { tokenizer, model }
  }

  async function handleEmbed(requestId, payload) {
    if (!initialized) return err(requestId, 'inference worker not initialized — call init first')
    const pipe = await loadEmbedLazy()
    const t0 = Date.now()
    const output = await pipe(payload.texts, { pooling: 'mean', normalize: true })
    const list = output.tolist ? output.tolist() : output
    const vectors = Array.isArray(list[0]) ? list : [list]
    return result(requestId, { vectors, dim: vectors[0]?.length || 0, ms: Date.now() - t0 })
  }

  async function handleRerank(requestId, payload) {
    if (!initialized) return err(requestId, 'inference worker not initialized — call init first')
    const { tokenizer, model } = await loadRerankLazy()
    const t0 = Date.now()
    const inputs = tokenizer(payload.query, {
      text_pair: payload.passages, padding: true, truncation: true,
    })
    const output = await model(inputs)
    const raw = output?.logits?.data
    const scores = raw ? Array.from(raw).slice(0, payload.passages.length) : []
    return result(requestId, { scores, ms: Date.now() - t0 })
  }

  async function handleWarmup(requestId, payload) {
    if (!initialized) return err(requestId, 'inference worker not initialized — call init first')
    const t0 = Date.now()
    if (payload.kind === 'embed') await loadEmbedLazy()
    else if (payload.kind === 'rerank') await loadRerankLazy()
    return result(requestId, { ms: Date.now() - t0 })
  }

  async function handle(message) {
    try { validateRequest(message) } catch (e) { return err(message?.requestId || 'unknown', e.message) }
    try {
      switch (message.type) {
        case 'init': return await handleInit(message.requestId, message.payload)
        case 'embed': return await handleEmbed(message.requestId, message.payload)
        case 'rerank': return await handleRerank(message.requestId, message.payload)
        case 'warmup': return await handleWarmup(message.requestId, message.payload)
        case 'shutdown': return result(message.requestId, { bye: true })
      }
    } catch (e) {
      return err(message.requestId, e.message)
    }
  }

  return { handle }
}

if (require.main === module) {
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

注意：本 task 不做 runtime sticky-fallback（推理中 ORT 抛错时的回退）。runtime 路径放在 Task 10 client 侧实现：worker 报错时 client 检测 activeDevice === coreml + 错误特征 → 重 init 一次 devicePreference='cpu' + 重试。这样能保持 worker 状态机简单。

- [ ] **Step 4: 跑测试**

```bash
node --test electron/inference/inferenceWorker.test.js
```

Expected：全 PASS。如果旧 test（`init 设置 modelDir 后 ready`）测的是 `res.payload.ready === true`，会继续通过，因为 payload 还是含 ready 字段，新加 activeDevice 不破坏。

- [ ] **Step 5: 跑全量测试**

```bash
npm run test:embedding && npm run test:rag-retrieval && npm run test:rag-cross-rerank
```

Expected：全绿。

- [ ] **Step 6: Commit**

```bash
git add electron/inference/inferenceWorker.js electron/inference/inferenceWorker.test.js
git commit -m "feat(inference): worker EP 选择 + 启动期自检 + 启动期回退 CPU"
```

### Task 9 额外清理项（Task 6 实施期发现的两个先前 bug）

在写 Step 3 实现时**必须**同时修复：

1. **rerank tokenize 签名**：当前 worker `handleRerank` 用 `tokenizer(payload.query, { text_pair: payload.passages, ... })`，在 transformers v4 下当 `passages.length >= 1` 时抛 `text_pair must also be a string`。正确写法是把 query 复制 N 份成数组：

   ```js
   const queries = new Array(payload.passages.length).fill(payload.query)
   const inputs = tokenizer(queries, {
     text_pair: payload.passages, padding: true, truncation: true,
   })
   ```

   `runSelfCheckOn` 内的 rerank 调用同理。

2. **flat-path 模型加载**：`modelManager` 把文件下到 `<root>/<repo>/<revision>/<file>`，但 transformers v4 + `local_files_only: true` 只在 `<root>/<repo>/<file>` 找文件。两种修复路径择一：
   - (a) **改 worker**：`loadEmbedPipeAt` / `loadRerankAt` 把 `env.localModelPath` 设为 `modelManager.modelDir(kind)` 的父级，并把 repo 拼写从 `entry.repo` 改成"包含 revision 的相对路径"——但 transformers 不接受 `/` 作 repo 分隔符以外的语义，这条不通。
   - (b) **改 modelManager.modelDirFor**（推荐）：去掉 revision 子目录层，直接下到 `<root>/<repo>/<file>`；revision 锁定通过 SHA256 校验保证唯一性。同步改 `classifyManifestEntry` / `downloadEntry` 路径计算。
   - (c) **下载后扁平化**：保留 `<repo>/<revision>/<file>` 作为原始位置，再额外 symlink/copy 到 `<repo>/<file>`。但这是 regen 脚本里的 workaround——不应进生产代码（多余复杂度、与 purge/校验路径耦合）。
   
   **采纳 (b)**。改 `modelDirFor` 一处，配合更新 `modelManager.test.js` 里所有用 `0'.repeat(40)` 拼 revision 路径的 fixture。

3. **删除 regen 脚本里的 workaround**：`scripts/regen-ep-selfcheck-reference.js` 里的 `flattenRevisionFiles` 函数及其调用、以及"绕开 client.rerank 自加载 reranker"的 fallback 代码块全部删除，让脚本回归到 plan 原本的 30 行简洁形态。

4. **重跑 regen 脚本**确认参考向量 / logits 与修好的 worker 输出一致（应相同到浮点位）。

### Task 9 Acceptance

完成判定：
- `npm run test:rag-cross-rerank` 全绿（含 batch rerank 真实路径）
- `RUN_REAL_INFERENCE=1 node scripts/eval-rerank-batch-vs-single.js` 通过（`maxDiff < 1e-4`、speedup ≥ 2×）——这意味着 worker rerank 真的能跑
- regen 脚本里的 `flattenRevisionFiles` 与 in-script rerank fallback 已删除
- 新单测覆盖 EP 选择 4 分支（cpu / coreml-success / coreml-load-fail / cosine-low / missing-ref）
- 模型目录布局变更（如采 (b) 方案）：`userData/models/transformers/<repo>/` 下直接是文件，没有 revision 子目录

---

## Task 10: `inferenceClient` — devicePreference 透传 + `getDiagnostics()` + runtime sticky 回退

**Files:**
- Modify: `electron/inference/inferenceClient.js`
- Modify: `electron/inference/inferenceClient.test.js`

**目标**：
- (A) `createInferenceClient` 新增 `devicePreference` 选项，透传给 worker `init`。
- (B) 新增 `getDiagnostics() → { activeDevice, devicePreference, fallbackReason, stickyFallback }`。
- (C) 推理 (`embed`/`rerank`) 报错且 `activeDevice === 'coreml'` 时：标记 `stickyFallback=true`、重新 init worker（devicePreference='cpu'）、重跑当前请求一次；仍失败 → 透出原始错误。

- [ ] **Step 1: 写失败测试**

打开 `electron/inference/inferenceClient.test.js`，追加：

```js
test('devicePreference 透传给 worker init', async () => {
  const sentMessages = []
  const fakeWorker = {
    on: () => {},
    postMessage: (m) => {
      sentMessages.push(m)
      // 模拟立刻回 init 成功
      if (m.type === 'init') {
        process.nextTick(() => attachedListeners.message?.({ requestId: m.requestId, type: 'result', payload: { ready: true, activeDevice: 'coreml' } }))
      }
    },
    terminate: () => Promise.resolve(),
  }
  const attachedListeners = {}
  fakeWorker.on = (event, handler) => { attachedListeners[event] = handler }

  const client = createInferenceClient({
    modelManager: { ensureReady: async () => {}, rootDir: () => '/tmp' },
    spawnWorker: () => fakeWorker,
    manifest: { embed: { repo: 'a/b', revision: '0' }, rerank: { repo: 'a/c', revision: '0' } },
    devicePreference: 'coreml-auto',
  })
  await client.ensureReady()
  const initMsg = sentMessages.find((m) => m.type === 'init')
  assert.strictEqual(initMsg.payload.devicePreference, 'coreml-auto')
  const diag = client.getDiagnostics()
  assert.strictEqual(diag.activeDevice, 'coreml')
  assert.strictEqual(diag.devicePreference, 'coreml-auto')
})

test('getDiagnostics 在未 init 之前返回默认值', () => {
  const client = createInferenceClient({
    modelManager: { ensureReady: async () => {}, rootDir: () => '/tmp' },
    spawnWorker: () => ({ on: () => {}, postMessage: () => {}, terminate: () => Promise.resolve() }),
    manifest: { embed: {}, rerank: {} },
  })
  const diag = client.getDiagnostics()
  assert.strictEqual(diag.activeDevice, null)
  assert.strictEqual(diag.stickyFallback, false)
})
```

如果文件目前没有 import `createInferenceClient` 直接（而是测 `getInferenceClient` singleton），用 `resetInferenceClientForTests` 重置后再测；参照文件已有用法。

- [ ] **Step 2: 跑测试确认失败**

```bash
node --test electron/inference/inferenceClient.test.js
```

Expected：新 case FAIL。

- [ ] **Step 3: 改实现 — devicePreference + diagnostics（增量编辑，非整文件替换）**

打开 `electron/inference/inferenceClient.js`。做下列**增量编辑**（不要整体替换文件）：

**(a) 函数签名加 `devicePreference`**

把：

```js
function createInferenceClient({ modelManager, spawnWorker, manifest }) {
```

改为：

```js
function createInferenceClient({ modelManager, spawnWorker, manifest, devicePreference = 'cpu' }) {
```

**(b) 顶部状态变量增 4 个**

在 `const MAX_RESTART = 1` 这一行下面增加：

```js
  let activeDevice = null
  let fallbackReason = null
  let stickyFallback = false
  let restartingFlag = false
  let effectiveDevicePreference = devicePreference
```

**(c) `attachWorker` 的 `exit` 处理：受控重启不计入 restartCount**

把 `w.on('exit', (code) => { ... })` 整段改为：

```js
    w.on('exit', (code) => {
      if (shutdownFlag) return
      worker = null
      initialized = false
      const pendingList = [...pending.values()]
      pending.clear()
      const isControlled = restartingFlag
      restartingFlag = false
      if (!isControlled) restartCount += 1
      if (restartCount > MAX_RESTART) {
        for (const p of pendingList) p.reject(new Error(`worker exited (code ${code}) after ${MAX_RESTART + 1} attempts`))
      } else {
        for (const p of pendingList) p.reject(new Error(`worker exited (code ${code}), will respawn on next call`))
      }
    })
```

要点：受控重启时**仍然 reject 当前 pending**（让兄弟 embed/rerank 调用方拿到错误，不挂死），但**不计** `restartCount`，避免触发"worker failed permanently"上限。

**(d) `ensureReady` 在 init 之后保存返回值并发 progress**

把 `if (!initialized) { await postRequest('init', { ... }); initialized = true; }` 整段改为：

```js
    if (!initialized) {
      const initRes = await postRequest('init', {
        modelDir: modelManager.rootDir(),
        embedManifest: manifest.embed,
        rerankManifest: manifest.rerank,
        devicePreference: effectiveDevicePreference,
      })
      activeDevice = initRes?.activeDevice || null
      fallbackReason = initRes?.fallbackReason || null
      initialized = true
      emitter.emit('progress', { stage: 'ep-selected', activeDevice, fallbackReason })
    }
```

**(e) 新增 `getDiagnostics`，并把它加入 return 对象**

在 `async function shutdown() { ... }` 上方插入：

```js
  function getDiagnostics() {
    return {
      activeDevice,
      devicePreference,
      effectiveDevicePreference,
      fallbackReason,
      stickyFallback,
    }
  }
```

并把 return 对象从：

```js
  return {
    ensureReady,
    embed,
    rerank,
    shutdown,
    on: (...a) => emitter.on(...a),
    off: (...a) => emitter.off(...a),
    _currentWorker: () => worker,
  }
```

改为：

```js
  return {
    ensureReady,
    embed,
    rerank,
    shutdown,
    on: (...a) => emitter.on(...a),
    off: (...a) => emitter.off(...a),
    getDiagnostics,
    _currentWorker: () => worker,
  }
```

注意：`postRequest('init', ...)` 返回的 Promise resolve 时拿到的就是 worker `result` payload（attachWorker 里 `p.resolve(msg.payload)`），所以可以直接读 `initRes.activeDevice`。

- [ ] **Step 4: 加 runtime sticky 回退逻辑**

把现有的 `embed` 和 `rerank` 函数：

```js
  async function embed(texts) {
    return send('embed', { texts })
  }

  async function rerank({ query, passages }) {
    return send('rerank', { query, passages })
  }
```

替换为：

```js
  async function tryWithFallback(type, payload) {
    try {
      return await send(type, payload)
    } catch (err) {
      if (activeDevice !== 'coreml' || stickyFallback) throw err
      // CoreML runtime 错误：切 CPU、重 init worker、重试一次
      stickyFallback = true
      fallbackReason = `ep-runtime-fallback: ${err.message}`
      effectiveDevicePreference = 'cpu'
      emitter.emit('progress', { stage: 'ep-runtime-fallback', reason: err.message })
      // 受控重启 worker：restartingFlag 让 exit handler 不把这次计入 restartCount
      restartingFlag = true
      if (worker) {
        try { await worker.terminate?.() } catch (_) {}
      }
      // exit handler 触发后会清 worker / initialized / restartingFlag。这里防御性兜底：
      worker = null
      initialized = false
      await ensureReady()
      return await send(type, payload)
    }
  }

  async function embed(texts) {
    return tryWithFallback('embed', { texts })
  }

  async function rerank({ query, passages }) {
    return tryWithFallback('rerank', { query, passages })
  }
```

`restartingFlag` 已在 Step 3 (b) 声明、(c) 在 exit handler 里短路；这里只是设置 / 复位。tryWithFallback 触发时 pending 列表已经是空（catch 来自 await send 自己的 reject），所以 exit handler 不动 pending 是安全的。

- [ ] **Step 5: 写 runtime 回退的测试**

继续在 `inferenceClient.test.js` 追加：

```js
test('runtime: CoreML embed 抛错时 sticky 回退 CPU 并重试成功', async () => {
  let workerInstance = 0
  const listenersByWorker = []
  const sentByWorker = []
  const spawnWorker = () => {
    const idx = workerInstance++
    listenersByWorker[idx] = {}
    sentByWorker[idx] = []
    return {
      on: (event, handler) => { listenersByWorker[idx][event] = handler },
      postMessage: (m) => {
        sentByWorker[idx].push(m)
        const lis = listenersByWorker[idx]
        process.nextTick(() => {
          if (m.type === 'init') {
            const isFirst = idx === 0
            lis.message?.({
              requestId: m.requestId, type: 'result',
              payload: { ready: true, activeDevice: isFirst ? 'coreml' : 'cpu' },
            })
          } else if (m.type === 'embed') {
            if (idx === 0) {
              lis.message?.({ requestId: m.requestId, type: 'error', payload: { message: 'CoreML kernel failure' } })
            } else {
              lis.message?.({
                requestId: m.requestId, type: 'result',
                payload: { vectors: [[1, 2, 3, 4]], dim: 4, ms: 10 },
              })
            }
          }
        })
      },
      terminate: () => Promise.resolve(),
    }
  }
  const client = createInferenceClient({
    modelManager: { ensureReady: async () => {}, rootDir: () => '/tmp' },
    spawnWorker,
    manifest: { embed: {}, rerank: {} },
    devicePreference: 'coreml-auto',
  })
  const result = await client.embed(['hello'])
  assert.deepStrictEqual(result.vectors, [[1, 2, 3, 4]])
  const diag = client.getDiagnostics()
  assert.strictEqual(diag.stickyFallback, true)
  assert.strictEqual(diag.effectiveDevicePreference, 'cpu')
  assert.strictEqual(diag.activeDevice, 'cpu')
})
```

- [ ] **Step 6: 跑测试**

```bash
node --test electron/inference/inferenceClient.test.js
```

Expected：全 PASS。如果 attachWorker 的 exit handler 把 pending reject 干扰了 tryWithFallback 的重试 await，调整 attachWorker：在 `worker.removeAllListeners('exit')` 后再 terminate；或直接给 exit handler 加 `if (restartingFlag) return;`。

- [ ] **Step 7: 跑全量测试**

```bash
npm run test:embedding && npm run test:rag-retrieval && npm run test:rag-cross-rerank
```

Expected：全绿。

- [ ] **Step 8: Commit**

```bash
git add electron/inference/inferenceClient.js electron/inference/inferenceClient.test.js
git commit -m "feat(inference): client devicePreference + getDiagnostics + runtime CoreML sticky 回退"
```

---

## Task 11: `main.js` — 读 `forceCpuInference` 设置并注入 `devicePreference`

**Files:**
- Modify: `electron/main.js`

**目标**：从 `inference-settings.json` 读 `forceCpuInference` 字段（默认 false）；macOS 且未强制 CPU → `devicePreference = 'coreml-auto'`；其它情况 → `'cpu'`。把它传给 `createInferenceClient`。把 `inference:progress` 事件加上 `ep-selected` / `ep-runtime-fallback` 透传（已由 client 通过 emitter 发出，main.js 已转发 `progress`）。

- [ ] **Step 1: 改 main.js**

找到 `inferenceClient = createInferenceClient({ ... })`，改为：

```js
  const settings = readSettings();
  const forceCpu = settings.forceCpuInference === true;
  const devicePreference = (process.platform === 'darwin' && !forceCpu) ? 'coreml-auto' : 'cpu';

  inferenceClient = createInferenceClient({
    modelManager,
    spawnWorker: () => new Worker(path.join(__dirname, 'inference', 'inferenceWorker.js')),
    manifest: modelManifest,
    devicePreference,
  });
  setInferenceClientSingleton(inferenceClient);

  // EP 选择 / runtime fallback 事件转发给 renderer
  inferenceClient.on('progress', (e) => {
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.send('inference:progress', e);
    }
  });
```

- [ ] **Step 2: 加 IPC handler 暴露 diagnostics（可选但简单）**

在 `ipcMain.handle('initializeVectorStores', ...)` 旁边加：

```js
  ipcMain.handle('inference:getDiagnostics', () => {
    return inferenceClient ? inferenceClient.getDiagnostics() : null;
  });
```

便于将来 renderer / debug 面板查询。

- [ ] **Step 3: 手测 — macOS 默认路径**

```bash
NODE_ENV=development npm run electron:dev
```

观察主进程控制台是否打印 `[inference] progress: ep-selected coreml`（如果 client 的 emitter.emit 是同步发出且 attach 在 main.js 转发处之前；如果先后顺序错把 ensureReady 之前就 emit 错过，注意调一下顺序：emit 应在 main.js attach progress listener 之后才生效）。

如果观察不到，把 `inferenceClient.on('progress', ...)` 放在 `setInferenceClientSingleton(...)` 之后、但**任何**触发 `ensureReady()` 的 IPC handler 之前。

- [ ] **Step 4: 手测 — forceCpuInference=true 路径**

编辑 `<userData>/inference-settings.json` 加 `"forceCpuInference": true`，重启 app。

```bash
NODE_ENV=development npm run electron:dev
```

观察日志：`ep-selected cpu`，无 fallback reason。

- [ ] **Step 5: 跑全量测试**

```bash
npm run test:embedding && npm run test:rag && npm run test:rag-retrieval && npm run test:rag-cross-rerank
```

Expected：全绿。

- [ ] **Step 6: Commit**

```bash
git add electron/main.js
git commit -m "feat(inference): main 注入 devicePreference（macOS 默认 coreml-auto）+ progress 事件转发 + diagnostics IPC"
```

---

## Task 12: eval 重新校准 + 验收

**Files:**
- Modify: `scripts/eval-perf-baseline.js` (注释中更新基线如有变化)
- Modify: `scripts/eval-rerank-batch-vs-single.js` (同上)

**目标**：用新 reranker + CoreML 路径跑全套 eval，更新预期基线注释。这不是修代码、只是把"现状"写进脚本注释，确认通过。

- [ ] **Step 1: 校准 perf-baseline（CoreML 路径）**

```bash
RUN_REAL_INFERENCE=1 node scripts/eval-perf-baseline.js
```

记录 single embed / batch 32 / single rerank / batch 20 / cold start 数值。

- [ ] **Step 2: 校准 perf-baseline（CPU 路径）**

临时编辑 `<userData>/inference-settings.json` 设 `forceCpuInference: true` 或运行：

```bash
INFERENCE_DEVICE_PREFERENCE=cpu RUN_REAL_INFERENCE=1 node scripts/eval-perf-baseline.js
```

（注：`eval-inference-helper.js` 需要支持读 `INFERENCE_DEVICE_PREFERENCE`；如果不支持，本步骤改为修改 `inference-settings.json`。）

记录数值并对比 CoreML 数据，确认 CoreML 至少不退化（spec 不强制必须更快，但若更慢需要排查）。

- [ ] **Step 3: 跑 rerank batch-vs-single 校准**

```bash
RUN_REAL_INFERENCE=1 node scripts/eval-rerank-batch-vs-single.js
```

Expected：`maxDiff < 1e-4`、`speedup >= 2×`。

如果 v2-m3 的某个数值不再满足，分析原因后更新 `eval-rerank-batch-vs-single.js` 的注释（如改 spec 期望 ≥ X，需回 spec 同步）。

- [ ] **Step 4: 跑 RAG eval**

```bash
RUN_REAL_INFERENCE=1 npm run eval:rag:retrieval
RUN_REAL_INFERENCE=1 npm run eval:rag:baseline
```

观察召回 / nDCG 与之前 v1 reranker 的对比；只要不显著退化即通过（reranker 升级目的是质量提升，预期持平或更优）。如有退化 ≥ 5%，回 spec 评审。

- [ ] **Step 5: 更新 perf-baseline 注释**

若新数值偏离旧 spec 的注释（"single rerank < 50ms"等），打开 `scripts/eval-perf-baseline.js` 把头部注释里的具体阈值更新到与实测匹配的新基线（留 ~20% buffer）。

- [ ] **Step 6: 验收清单（手工 walk through）**

对照 `docs/superpowers/specs/2026-05-27-rag-runtime-model-upgrade-design.md` 末尾的 7 条 Acceptance Criteria 逐条勾对：

1. macOS：`getDiagnostics().activeDevice === 'coreml'`，progress 事件含 `ep-selected coreml`。
2. `forceCpuInference: true`：`activeDevice === 'cpu'`，无 fallback。
3. `eval:rerank-batch` 通过。
4. `eval:perf` CoreML / CPU 两 mode 通过现有阈值。
5. 启动日志含 `purged stale repos: Xenova/bge-reranker-base`（若机器之前下载过旧 reranker）。
6. `test:rag` / `test:rag-retrieval` / `test:embedding` 全绿。
7. Windows / Linux 上（最少在 macOS 设 `forceCpuInference: true` 模拟）无 EP 相关异常事件。

- [ ] **Step 7: Commit**

如果有 perf 注释更新：

```bash
git add scripts/eval-perf-baseline.js scripts/eval-rerank-batch-vs-single.js
git commit -m "chore(eval): perf baseline 注释更新 — bge-reranker-v2-m3 + CoreML 新基线"
```

否则不创建空 commit。Plan 完成。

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

