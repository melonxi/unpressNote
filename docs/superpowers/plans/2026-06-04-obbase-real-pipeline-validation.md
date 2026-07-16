# ObBase 真实链路复核 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 ObBase 导入隔离测试笔记库并走当前项目真实 TipTap/LanceDB/RAG 链路,复核 Phase 1 离线召回结论是否在真实 app 检索路径上仍然成立。

**Architecture:** 这不是新建第二套 RAG,而是给现有 app 增加一个**评估 harness**。主进程负责隔离 `userData`、只读扫描 ObBase、向 renderer 暴露评估 IPC; renderer 负责复用现有 markdown→TipTap 导入栈、`noteStore`/`ragStore`、真实 `rebuildRagIndex()` 与 `performRAG()`。查询集合直接复用 Phase 1 的 `obbase-recall-report.json`,这样真实链路报告可以和离线 lower bound 一一对比,而不是重新生成一套不可比的问题。

**Tech Stack:** Electron main/preload IPC, Vue 3 + Pinia renderer stores, Dexie `NotesDB`, TipTap JSON, LanceDB `rag_vectors`, Node.js CLI driver, `node:test` + `node:assert/strict`, 复用 `marked`/`src/utils/editor.js`/`src/store/ragStore.js`/`electron/RagVector.js`。

---

## File Structure

- Create: `electron/eval/obbase-real-eval-lib.js` — 纯 Node 帮助函数:评估环境配置、`userData` override、ObBase 语料扫描、路径默认值。
- Create: `electron/eval/obbase-real-eval-lib.test.js` — 对配置解析和 corpus 扫描做确定性单测。
- Create: `src/eval/obbase-real-pipeline-lib.js` — renderer 纯函数:标题命名、RAG 结果转 evidence、覆盖率计算、真实链路报告汇总/渲染。
- Create: `src/eval/obbase-real-pipeline-lib.test.js` — 对覆盖率和汇总逻辑做单测。
- Create: `src/eval/obbase-real-pipeline-runner.js` — renderer 编排:清空隔离库 → 导入 markdown → 标记知识库 → 重建真实索引 → 运行真实 `performRAG()` → 写报告。
- Create: `src/views/ObbaseRealEvalView.vue` — 评估专用页面,挂载后自动跑 runner 并显示状态。
- Modify: `src/router/index.js` — 增加 `/eval/obbase-real` 路由。
- Modify: `electron/main.js` — 在单例 store require 之前应用 `userData` override,增加评估 IPC,并在 eval 模式下加载评估 route。
- Modify: `electron/preload.js` — 暴露 `electronAPI.eval.*`。
- Create: `scripts/rag-eval-obbase-real.js` — 启动 Vite + Electron 的 CLI driver,等待报告生成并退出。
- Modify: `package.json` — 加 `eval:rag:obbase-real`。
- Create after run: `docs/rag/eval/obbase-real-pipeline-report.json` + `docs/rag/eval/obbase-real-pipeline-report.md`。

---

### Task 1: Main-Process Eval Helpers + Tests

**Files:**
- Create: `electron/eval/obbase-real-eval-lib.js`
- Create: `electron/eval/obbase-real-eval-lib.test.js`

- [ ] **Step 1: Write the failing tests**

Create `electron/eval/obbase-real-eval-lib.test.js`:

```js
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  applyEvalUserDataOverride,
  resolveObbaseRealEvalConfig,
  scanObbaseCorpus,
} = require('./obbase-real-eval-lib')

test('resolveObbaseRealEvalConfig returns null outside obbase-real mode', () => {
  assert.equal(resolveObbaseRealEvalConfig({}).mode, 'disabled')
  assert.equal(resolveObbaseRealEvalConfig({}).enabled, false)
})

test('resolveObbaseRealEvalConfig requires vault and phase1 report in eval mode', () => {
  assert.throws(
    () => resolveObbaseRealEvalConfig({ AIDOC_EVAL_MODE: 'obbase-real' }),
    /AIDOC_OBBASE_DIR is required/,
  )
  assert.throws(
    () => resolveObbaseRealEvalConfig({
      AIDOC_EVAL_MODE: 'obbase-real',
      AIDOC_OBBASE_DIR: '/tmp/ObBase',
    }),
    /AIDOC_OBBASE_PHASE1_REPORT is required/,
  )
})

test('applyEvalUserDataOverride sets userData before singleton stores initialize', () => {
  const calls = []
  const appLike = {
    setPath(name, value) {
      calls.push({ name, value })
    },
  }

  const result = applyEvalUserDataOverride(appLike, {
    AIDOC_EVAL_MODE: 'obbase-real',
    AIDOC_EVAL_USER_DATA_DIR: '/tmp/unpressnote-obbase-real',
  })

  assert.equal(result, '/tmp/unpressnote-obbase-real')
  assert.deepEqual(calls, [{ name: 'userData', value: '/tmp/unpressnote-obbase-real' }])
})

test('scanObbaseCorpus keeps real markdown notes and drops junk/short files', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'obbase-real-eval-'))
  fs.mkdirSync(path.join(root, '02_Agent学习'), { recursive: true })
  fs.mkdirSync(path.join(root, '模板'), { recursive: true })

  fs.writeFileSync(
    path.join(root, '02_Agent学习', 'RAG 实战.md'),
    '# RAG\n' + 'a'.repeat(240),
  )
  fs.writeFileSync(
    path.join(root, '模板', '项目复盘模板.md'),
    '# 模板\n' + 'b'.repeat(500),
  )
  fs.writeFileSync(
    path.join(root, '02_Agent学习', '短笔记.md'),
    '# 短\nok',
  )

  const corpus = scanObbaseCorpus(root, { maxCharsPerNote: 12000 })

  assert.equal(corpus.length, 1)
  assert.equal(corpus[0].rel, '02_Agent学习/RAG 实战.md')
  assert.match(corpus[0].rawMarkdown, /# RAG/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test electron/eval/obbase-real-eval-lib.test.js`
Expected: FAIL with `Cannot find module './obbase-real-eval-lib'`.

- [ ] **Step 3: Write minimal implementation**

Create `electron/eval/obbase-real-eval-lib.js`:

```js
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  isCorpusFile,
  stripObsidianSyntax,
} = require('../../scripts/rag-recall-probe-lib')

function resolveObbaseRealEvalConfig(env = process.env) {
  if (env.AIDOC_EVAL_MODE !== 'obbase-real') {
    return { enabled: false, mode: 'disabled' }
  }

  if (!env.AIDOC_OBBASE_DIR) {
    throw new Error('AIDOC_OBBASE_DIR is required for obbase-real eval')
  }
  if (!env.AIDOC_OBBASE_PHASE1_REPORT) {
    throw new Error('AIDOC_OBBASE_PHASE1_REPORT is required for obbase-real eval')
  }

  const stamp = env.AIDOC_EVAL_RUN_ID || new Date().toISOString().replace(/[:.]/g, '-')
  const userDataDir = env.AIDOC_EVAL_USER_DATA_DIR
    || path.join(os.tmpdir(), `unpressnote-obbase-real-${stamp}`)

  return {
    enabled: true,
    mode: 'obbase-real',
    routePath: '/eval/obbase-real',
    devServerUrl: env.ELECTRON_RENDERER_URL || 'http://localhost:5173',
    obbaseDir: env.AIDOC_OBBASE_DIR,
    phase1ReportPath: env.AIDOC_OBBASE_PHASE1_REPORT,
    reportJsonPath: env.AIDOC_OBBASE_REAL_REPORT_JSON || 'docs/rag/eval/obbase-real-pipeline-report.json',
    reportMdPath: env.AIDOC_OBBASE_REAL_REPORT_MD || 'docs/rag/eval/obbase-real-pipeline-report.md',
    topK: Number(env.AIDOC_OBBASE_REAL_TOP_K || '5'),
    userDataDir,
    maxCharsPerNote: Number(env.AIDOC_RECALL_MAX_NOTE_CHARS || '12000'),
  }
}

function applyEvalUserDataOverride(appLike, env = process.env) {
  const config = resolveObbaseRealEvalConfig(env)
  if (!config.enabled) return null
  appLike.setPath('userData', config.userDataDir)
  return config.userDataDir
}

function walkMarkdown(rootDir) {
  const out = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.obsidian' || entry.name === '.git') continue
      const abs = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(abs)
      else if (entry.name.endsWith('.md')) out.push(abs)
    }
  }
  walk(rootDir)
  return out
}

function scanObbaseCorpus(rootDir, { maxCharsPerNote = 12000 } = {}) {
  const files = walkMarkdown(rootDir)
  const corpus = []
  for (const abs of files) {
    const rel = path.relative(rootDir, abs)
    if (!isCorpusFile(rel)) continue
    const rawMarkdown = fs.readFileSync(abs, 'utf8')
    const cleaned = stripObsidianSyntax(rawMarkdown).slice(0, maxCharsPerNote)
    if (cleaned.replace(/\s+/g, '').length < 200) continue
    corpus.push({ rel, abs, rawMarkdown })
  }
  corpus.sort((a, b) => a.rel.localeCompare(b.rel, 'zh-Hans-CN'))
  return corpus
}

module.exports = {
  applyEvalUserDataOverride,
  resolveObbaseRealEvalConfig,
  scanObbaseCorpus,
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test electron/eval/obbase-real-eval-lib.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add electron/eval/obbase-real-eval-lib.js electron/eval/obbase-real-eval-lib.test.js
git commit -m "$(cat <<'EOF'
test: add obbase real-eval main-process helpers

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>
EOF
)"
```

### Task 2: Renderer Coverage Helpers + Tests

**Files:**
- Create: `src/eval/obbase-real-pipeline-lib.js`
- Create: `src/eval/obbase-real-pipeline-lib.test.js`

- [ ] **Step 1: Write the failing tests**

Create `src/eval/obbase-real-pipeline-lib.test.js`:

```js
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  computeCoverageFromResults,
  makeImportedTitle,
  renderRealPipelineReportMd,
  summarizeRealPipelineRecall,
} from './obbase-real-pipeline-lib.js'

test('makeImportedTitle namespaces rel path for fixture notes', () => {
  assert.equal(
    makeImportedTitle('02_Agent学习/RAG 实战.md'),
    '[ObBase Eval] 02_Agent学习/RAG 实战.md',
  )
})

test('computeCoverageFromResults finds answer points in performRAG tuple results', () => {
  const coverage = computeCoverageFromResults(['rag_vectors', 'contentHash'], [
    [{ pageContent: 'LanceDB 表名是 rag_vectors。' }, 0.01],
    [{ pageContent: 'contentHash 用来跳过重复 embedding。' }, 0.02],
  ])

  assert.equal(coverage.score, 1)
  assert.deepEqual(coverage.found, ['rag_vectors', 'contentHash'])
  assert.deepEqual(coverage.missing, [])
})

test('summarizeRealPipelineRecall reports rates and delta vs phase1', () => {
  const summary = summarizeRealPipelineRecall(
    [
      { cov: 1 },
      { cov: 1 },
      { cov: 0.5 },
      { cov: 0 },
    ],
    { phase1Summary: { fullRate: 0.5, mean: 0.55 } },
  )

  assert.equal(summary.count, 4)
  assert.equal(summary.full, 2)
  assert.equal(summary.partial, 1)
  assert.equal(summary.miss, 1)
  assert.equal(summary.fullRate, 0.5)
  assert.ok(Math.abs(summary.mean - 0.625) < 0.001)
  assert.equal(summary.deltaFullRate, 0)
  assert.equal(typeof summary.verdict, 'string')
})

test('renderRealPipelineReportMd includes verdict and distribution', () => {
  const markdown = renderRealPipelineReportMd({
    generatedAt: '2026-06-04T12:00:00.000Z',
    config: { corpusNotes: 115, importedNotes: 115, topK: 5 },
    summary: {
      count: 2,
      full: 1,
      partial: 1,
      miss: 0,
      fullRate: 0.5,
      mean: 0.75,
      deltaFullRate: 0.1,
      verdict: 'real pipeline improved slightly',
    },
    records: [
      { cov: 0.5, query: '什么是 rag_vectors', sourceRel: '02_Agent学习/RAG 实战.md', answerPoints: ['rag_vectors'] },
    ],
  })

  assert.match(markdown, /real pipeline improved slightly/)
  assert.match(markdown, /full coverage/)
  assert.match(markdown, /\| 0.50 \| 什么是 rag_vectors/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test src/eval/obbase-real-pipeline-lib.test.js`
Expected: FAIL with `Cannot find module './obbase-real-pipeline-lib.js'`.

- [ ] **Step 3: Write minimal implementation**

Create `src/eval/obbase-real-pipeline-lib.js`:

```js
function normalizeForCoverage(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase()
}

export function makeImportedTitle(relPath) {
  return `[ObBase Eval] ${relPath}`
}

export function resultsToEvidenceText(results) {
  return (Array.isArray(results) ? results : [])
    .map((item) => {
      const doc = Array.isArray(item) ? item[0] : item
      return doc?.pageContent || doc?.content || ''
    })
    .join('\n')
}

export function computeCoverageFromResults(answerPoints, results) {
  const evidence = normalizeForCoverage(resultsToEvidenceText(results))
  const points = Array.isArray(answerPoints) ? answerPoints : []
  const found = []
  const missing = []
  for (const point of points) {
    if (evidence.includes(normalizeForCoverage(point))) found.push(point)
    else missing.push(point)
  }
  return {
    score: points.length ? found.length / points.length : 0,
    found,
    missing,
  }
}

export function summarizeRealPipelineRecall(records, { phase1Summary = null } = {}) {
  const covs = records.map((r) => Number(r.cov)).filter((n) => Number.isFinite(n))
  const count = covs.length
  const full = covs.filter((n) => n >= 1).length
  const partial = covs.filter((n) => n > 0 && n < 1).length
  const miss = covs.filter((n) => n === 0).length
  const mean = count ? covs.reduce((sum, n) => sum + n, 0) / count : 0
  const fullRate = count ? full / count : 0
  const deltaFullRate = phase1Summary ? fullRate - Number(phase1Summary.fullRate || 0) : null

  let verdict = 'Real pipeline roughly matches the vector lower bound.'
  if (deltaFullRate != null && deltaFullRate >= 0.1) {
    verdict = 'Real pipeline materially improves over the vector lower bound; hybrid/rerank is closing a meaningful gap.'
  } else if (deltaFullRate != null && deltaFullRate <= -0.05) {
    verdict = 'Real pipeline underperforms the lower bound; investigate import fidelity, indexing, or retrieval config before judging fallback.'
  } else if (fullRate >= 0.9) {
    verdict = 'Real pipeline also covers almost all queries; fallback remains hard to justify for this corpus.'
  }

  return { count, full, partial, miss, mean, fullRate, deltaFullRate, verdict }
}

export function renderRealPipelineReportMd(report) {
  const summary = report.summary
  const records = Array.isArray(report.records) ? report.records : []
  return [
    '# ObBase Real Pipeline Validation',
    '',
    `Generated: ${report.generatedAt}`,
    `Corpus: ${report.config.corpusNotes} notes; imported: ${report.config.importedNotes}; top-k=${report.config.topK}`,
    '',
    '## Verdict',
    '',
    summary.verdict,
    '',
    '## Distribution',
    '',
    `- full coverage (cov=1): ${summary.full}/${summary.count} (${(summary.fullRate * 100).toFixed(1)}%)`,
    `- partial (0<cov<1): ${summary.partial}`,
    `- miss (cov=0): ${summary.miss}`,
    `- mean cov: ${summary.mean.toFixed(3)}`,
    summary.deltaFullRate == null ? '- delta fullRate vs phase1: n/a' : `- delta fullRate vs phase1: ${summary.deltaFullRate.toFixed(3)}`,
    '',
    '## Partial / Miss Queries',
    '',
    '| cov | query | source note | answer points |',
    '| ---: | --- | --- | --- |',
    ...records.filter((r) => r.cov < 1).sort((a, b) => a.cov - b.cov)
      .map((r) => `| ${r.cov.toFixed(2)} | ${r.query.replace(/\|/g, '/')} | ${r.sourceRel} | ${r.answerPoints.join(', ').replace(/\|/g, '/')} |`),
    '',
  ].join('\n')
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test src/eval/obbase-real-pipeline-lib.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/eval/obbase-real-pipeline-lib.js src/eval/obbase-real-pipeline-lib.test.js
git commit -m "$(cat <<'EOF'
test: add obbase real-pipeline coverage helpers

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>
EOF
)"
```

### Task 3: Real-Pipeline Eval Route + Runner

**Files:**
- Modify: `electron/main.js`
- Modify: `electron/preload.js`
- Modify: `src/router/index.js`
- Create: `src/eval/obbase-real-pipeline-runner.js`
- Create: `src/views/ObbaseRealEvalView.vue`

- [ ] **Step 1: Write the runner file and view first**

Create `src/eval/obbase-real-pipeline-runner.js`:

```js
import { htmlToJson, markdownToHtml } from '@/utils/editor'
import {
  computeCoverageFromResults,
  makeImportedTitle,
  renderRealPipelineReportMd,
  summarizeRealPipelineRecall,
} from './obbase-real-pipeline-lib.js'

export async function runObbaseRealPipelineEval({ noteStore, ragStore, globalStore, onStatus = () => {} }) {
  const config = await window.electronAPI.eval.getConfig()
  const corpus = await window.electronAPI.eval.scanObbaseCorpus()
  const phase1 = JSON.parse(await window.electronAPI.eval.readTextFile(config.phase1ReportPath))

  onStatus(`resetting isolated stores (${config.userDataDir})`)
  await noteStore.clearAllNotes()
  await window.electronAPI.deleteSavedRagIndex()
  globalStore.isVectorStoreInitialized = false
  await window.electronAPI.initializeVectorStores({
    interfaceType: 'transformers',
    model: 'bge-m3',
    dtype: 'q8',
  })
  globalStore.isVectorStoreInitialized = true

  const imported = []
  for (const note of corpus) {
    onStatus(`importing ${note.rel}`)
    const noteId = await noteStore.createNote('0', makeImportedTitle(note.rel))
    const tiptapJson = htmlToJson(markdownToHtml(note.rawMarkdown))
    await noteStore.updateNoteInEditor(noteId, 'title', makeImportedTitle(note.rel))
    await noteStore.updateNoteInEditor(noteId, 'content', tiptapJson)
    await noteStore.updateNoteInEditor(noteId, 'is_in_knowledge_base', true)
    imported.push({ noteId, rel: note.rel })
  }

  onStatus(`rebuilding rag index for ${imported.length} notes`)
  const rebuild = await ragStore.rebuildRagIndex({ clearFirst: true })
  const relByNoteId = new Map(imported.map((item) => [item.noteId, item.rel]))

  const records = []
  for (const phase1Record of phase1.records) {
    onStatus(`retrieving ${phase1Record.query}`)
    const results = await ragStore.performRAG(phase1Record.query, config.topK, null)
    const coverage = computeCoverageFromResults(phase1Record.answerPoints, results)
    records.push({
      query: phase1Record.query,
      sourceRel: phase1Record.sourceRel,
      answerPoints: phase1Record.answerPoints,
      cov: coverage.score,
      found: coverage.found,
      missing: coverage.missing,
      topRels: results.map(([doc]) => relByNoteId.get(doc?.metadata?.noteId) || doc?.metadata?.noteId || 'unknown'),
    })
  }

  const summary = summarizeRealPipelineRecall(records, { phase1Summary: phase1.summary })
  const generatedAt = new Date().toISOString()
  const report = {
    generatedAt,
    config: {
      userDataDir: config.userDataDir,
      topK: config.topK,
      corpusNotes: corpus.length,
      importedNotes: imported.length,
      phase1ReportPath: config.phase1ReportPath,
    },
    rebuild,
    summary,
    records,
  }

  await window.electronAPI.eval.writeTextFile(
    config.reportJsonPath,
    `${JSON.stringify(report, null, 2)}\n`,
  )
  await window.electronAPI.eval.writeTextFile(
    config.reportMdPath,
    `${renderRealPipelineReportMd(report)}\n`,
  )
  await window.electronAPI.eval.finish({
    ok: true,
    reportJsonPath: config.reportJsonPath,
    reportMdPath: config.reportMdPath,
  })
  return report
}
```

Create `src/views/ObbaseRealEvalView.vue`:

```vue
<template>
  <div class="obbase-real-eval-view">
    <h1>ObBase Real Pipeline Eval</h1>
    <p>{{ status }}</p>
    <pre v-if="result">{{ result }}</pre>
    <pre v-if="error">{{ error }}</pre>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { useGlobalStore, useNoteStore, useRagStore } from '@/store'
import { runObbaseRealPipelineEval } from '@/eval/obbase-real-pipeline-runner'

const globalStore = useGlobalStore()
const noteStore = useNoteStore()
const ragStore = useRagStore()

const status = ref('booting...')
const result = ref('')
const error = ref('')

onMounted(async () => {
  try {
    const report = await runObbaseRealPipelineEval({
      noteStore,
      ragStore,
      globalStore,
      onStatus: (next) => { status.value = next },
    })
    status.value = 'done'
    result.value = JSON.stringify(report.summary, null, 2)
  } catch (err) {
    status.value = 'failed'
    error.value = err.stack || err.message
    await window.electronAPI.eval.finish({ ok: false, error: err.message || String(err) })
  }
})
</script>
```

- [ ] **Step 2: Wire main/preload/router integration**

Modify `electron/main.js` so the eval override happens before singleton store imports, and add eval IPC:

```js
const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('path')
const fs = require('node:fs')
const { Worker } = require('node:worker_threads')
const {
  applyEvalUserDataOverride,
  resolveObbaseRealEvalConfig,
  scanObbaseCorpus,
} = require('./eval/obbase-real-eval-lib')

applyEvalUserDataOverride(app, process.env)

const ragVector = require('./RagVector')
const noteVectorStore = require('./noteVector')
const chatVectorStore = require('./chatVector')
// ... keep the rest of the existing requires below
```

Inside `createWindow()`:

```js
  const evalConfig = resolveObbaseRealEvalConfig(process.env)
  const startUrl = evalConfig.enabled
    ? `${evalConfig.devServerUrl}#${evalConfig.routePath}`
    : (process.env.ELECTRON_RENDERER_URL || 'http://localhost:5173')

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL(startUrl)
  } else if (evalConfig.enabled) {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'), { hash: evalConfig.routePath })
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }
```

Add eval IPC near the other handlers:

```js
  ipcMain.handle('eval:getConfig', async () => {
    const config = resolveObbaseRealEvalConfig(process.env)
    if (!config.enabled) throw new Error('obbase-real eval mode is not enabled')
    return config
  })

  ipcMain.handle('eval:scanObbaseCorpus', async () => {
    const config = resolveObbaseRealEvalConfig(process.env)
    if (!config.enabled) throw new Error('obbase-real eval mode is not enabled')
    return scanObbaseCorpus(config.obbaseDir, { maxCharsPerNote: config.maxCharsPerNote })
  })

  ipcMain.handle('eval:readTextFile', async (_event, targetPath) => {
    return fs.readFileSync(path.resolve(targetPath), 'utf8')
  })

  ipcMain.handle('eval:writeTextFile', async (_event, targetPath, content) => {
    const abs = path.resolve(targetPath)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, String(content))
    return abs
  })

  ipcMain.handle('eval:finish', async (_event, payload) => {
    console.log('[obbase-real-eval]', payload)
    setTimeout(() => app.quit(), 50)
    return true
  })
```

Modify `electron/preload.js`:

```js
  eval: {
    getConfig: () => ipcRenderer.invoke('eval:getConfig'),
    scanObbaseCorpus: () => ipcRenderer.invoke('eval:scanObbaseCorpus'),
    readTextFile: (targetPath) => ipcRenderer.invoke('eval:readTextFile', targetPath),
    writeTextFile: (targetPath, content) => ipcRenderer.invoke('eval:writeTextFile', targetPath, content),
    finish: (payload) => ipcRenderer.invoke('eval:finish', payload),
  },
```

Modify `src/router/index.js`:

```js
import ObbaseRealEvalView from '../views/ObbaseRealEvalView.vue'

const routes = [
  { path: '/', name: 'home', component: NoteView },
  { path: '/note/:id', name: 'note', component: NoteView, props: true },
  { path: '/eval/obbase-real', name: 'obbase-real-eval', component: ObbaseRealEvalView },
]
```

- [ ] **Step 3: Run focused tests and smoke-check imports**

Run: `node --test electron/eval/obbase-real-eval-lib.test.js src/eval/obbase-real-pipeline-lib.test.js`
Expected: PASS.

Run: `npm run build`
Expected: PASS. The new route/view and preload API compile without unresolved imports.

- [ ] **Step 4: Commit**

```bash
git add electron/main.js electron/preload.js src/router/index.js src/eval/obbase-real-pipeline-runner.js src/views/ObbaseRealEvalView.vue
git commit -m "$(cat <<'EOF'
feat: add obbase real-pipeline eval harness

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>
EOF
)"
```

### Task 4: CLI Driver + Package Script

**Files:**
- Create: `scripts/rag-eval-obbase-real.js`
- Modify: `package.json`

- [ ] **Step 1: Create the driver**

Create `scripts/rag-eval-obbase-real.js`:

```js
#!/usr/bin/env node

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const waitOn = require('wait-on')

const { resolveObbaseRealEvalConfig } = require('../electron/eval/obbase-real-eval-lib')

function spawnLogged(cmd, args, opts = {}) {
  const child = spawn(cmd, args, { stdio: 'inherit', ...opts })
  child.on('error', (err) => {
    console.error(`[spawn] ${cmd} failed:`, err.message)
  })
  return child
}

async function waitForFile(targetPath, timeoutMs = 10 * 60 * 1000) {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    if (fs.existsSync(targetPath)) return true
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error(`Timed out waiting for report: ${targetPath}`)
}

async function main() {
  const baseConfig = resolveObbaseRealEvalConfig({
    ...process.env,
    AIDOC_EVAL_MODE: 'obbase-real',
  })
  const userDataDir = baseConfig.userDataDir || path.join(os.tmpdir(), `unpressnote-obbase-real-${Date.now()}`)
  const env = {
    ...process.env,
    NODE_ENV: 'development',
    AIDOC_EVAL_MODE: 'obbase-real',
    AIDOC_EVAL_USER_DATA_DIR: userDataDir,
    ELECTRON_RENDERER_URL: 'http://127.0.0.1:4173',
  }

  const viteCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx'
  const electronCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx'

  const vite = spawnLogged(viteCmd, ['vite', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
    cwd: process.cwd(),
    env,
  })

  let electron = null
  try {
    await waitOn({ resources: ['http://127.0.0.1:4173'], timeout: 60_000 })
    electron = spawnLogged(electronCmd, ['electron', '.'], {
      cwd: process.cwd(),
      env,
    })

    await waitForFile(path.resolve(baseConfig.reportJsonPath))
    console.log(`report ready: ${path.resolve(baseConfig.reportJsonPath)}`)
  } finally {
    if (electron && !electron.killed) electron.kill('SIGTERM')
    if (!vite.killed) vite.kill('SIGTERM')
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
```

- [ ] **Step 2: Add package script**

In `package.json`, add:

```json
"eval:rag:obbase-real": "node scripts/rag-eval-obbase-real.js",
```

- [ ] **Step 3: Run guardrail check**

Run: `npm run eval:rag:obbase-real`
Expected: FAIL fast with `AIDOC_OBBASE_DIR is required for obbase-real eval` if env is missing. If it fails with `Cannot find module` or an unresolved preload/route import, STOP and fix the require/import chain first.

- [ ] **Step 4: Commit**

```bash
git add scripts/rag-eval-obbase-real.js package.json
git commit -m "$(cat <<'EOF'
feat: add obbase real-pipeline eval driver

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>
EOF
)"
```

### Task 5: Run the Real-Pipeline Validation

**Files:**
- Create: `docs/rag/eval/obbase-real-pipeline-report.json`
- Create: `docs/rag/eval/obbase-real-pipeline-report.md`

- [ ] **Step 1: Run the driver with isolated userData**

```bash
AIDOC_OBBASE_DIR="$HOME/Documents/ObBase" \
AIDOC_OBBASE_PHASE1_REPORT="docs/rag/eval/obbase-recall-report.json" \
AIDOC_OBBASE_REAL_REPORT_JSON="docs/rag/eval/obbase-real-pipeline-report.json" \
AIDOC_OBBASE_REAL_REPORT_MD="docs/rag/eval/obbase-real-pipeline-report.md" \
npm run eval:rag:obbase-real
```

Expected:
- launches Vite and Electron in eval mode
- imports the filtered ObBase corpus into an isolated `NotesDB`
- rebuilds a real `rag_vectors` index under the isolated `userData`
- writes `docs/rag/eval/obbase-real-pipeline-report.{json,md}`

- [ ] **Step 2: Sanity-check the report**

```bash
node - <<'NODE'
const fs = require('node:fs')
const report = JSON.parse(fs.readFileSync('docs/rag/eval/obbase-real-pipeline-report.json', 'utf8'))
if (!Array.isArray(report.records) || report.records.length === 0) {
  throw new Error('real-pipeline report has no records')
}
for (const rec of report.records) {
  if (typeof rec.cov !== 'number' || rec.cov < 0 || rec.cov > 1) {
    throw new Error(`bad cov for ${rec.query}`)
  }
}
console.log('records:', report.records.length)
console.log('fullRate:', report.summary.fullRate)
console.log('mean:', report.summary.mean.toFixed(3))
console.log('verdict:', report.summary.verdict)
NODE
```

Expected: prints record count, fullRate, mean, verdict; no throw.

- [ ] **Step 3: Interpret the result against Phase 1**

- If real-pipeline `fullRate` is still `>= 0.9`, the offline lower bound was not misleading. Adaptive fallback remains hard to justify at this corpus size.
- If real-pipeline `fullRate` is materially higher than Phase 1, hybrid/rerank is buying measurable recall quality, but Phase 1 still served its purpose as a lower-bound gate.
- If real-pipeline `fullRate` is materially lower than Phase 1, do **not** draw product conclusions yet. First inspect markdown→TipTap fidelity, note import completeness, `is_in_knowledge_base` tagging, and isolated index initialization.

- [ ] **Step 4: Commit the report**

```bash
git add docs/rag/eval/obbase-real-pipeline-report.json docs/rag/eval/obbase-real-pipeline-report.md
git commit -m "$(cat <<'EOF'
test: record obbase real-pipeline validation

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>
EOF
)"
```

---

## Self-Review

**1. Spec coverage:**
- Reuse real app import path instead of synthetic format → runner uses `markdownToHtml()` + `htmlToJson()` and writes TipTap JSON into `NotesDB`. ✓
- Reuse real app index/retrieval path → runner calls real `rebuildRagIndex()` and `performRAG()`. ✓
- Keep experiment isolated → `applyEvalUserDataOverride()` forces separate `userData` before singleton vector stores initialize. ✓
- Keep question set comparable to Phase 1 → runner reads `obbase-recall-report.json` rather than generating fresh questions. ✓
- Produce product-decision report → JSON + Markdown outputs with `full/partial/miss`, mean, delta vs Phase 1, and verdict. ✓

**2. Placeholder scan:** no TBD/TODO placeholders; each task names concrete files, code, commands, and expected outputs.

**3. Type consistency:** main-process config names stay `phase1ReportPath` / `reportJsonPath` / `reportMdPath` / `topK`; preload exposes matching `electronAPI.eval.*`; runner consumes `performRAG()` tuple results and writes `cov` as a number in `[0,1]`.
