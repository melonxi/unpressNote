# ObBase 真实语料召回验证 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 ~115 篇真实 Obsidian 笔记上先测量"第一次搜索"的答案点召回率下界,再用明确 gate 决定是否值得进入真实 app 索引/RAG 链路,回答"adaptive fallback 在真实语料规模上是否还有用武之地"。

**Architecture:** 这是一个**两阶段 gate 计划**,默认先做 Phase 1 的纯向量召回下界检验,不直接建 app 兼容的 LanceDB 库。理由:纯向量召回是 app 实际召回(hybrid + RRF + rerank)的**下界**——若连下界都显示召回够,app 实际更够,fallback 多余的结论直接成立。Phase 1 流程:只读扫描 ObBase → 清洗(剔客观垃圾) → 简单 markdown 切块 → bge-m3 批量 embed(内存,不落库) → deepseek 采样出题(query + 锚定原文的 answerPoints) → 每 query 纯向量 top-k → 用 `computePointCoverage` 测覆盖 → 输出 cov 分布与判定。只有当下界结果落在灰区(70%-90%)或业务上需要端到端证据时,才进入 Phase 2:把 ObBase 导入**隔离的测试笔记库**(TipTap JSON),重建真实 `rag_vectors`,再走真实 `performRAG()` 链路复核。生产向量库和 Obsidian 源在 Phase 1 全程只读、不改; Phase 2 也只允许写入隔离测试库,不碰日常工作库。

**Tech Stack:** Node.js CommonJS, `node:test` + `node:assert/strict`, 复用 `scripts/eval-inference-helper.js`(本地 bge-m3 embeddings)、`scripts/rag-diagnose-fallback-lib.js`(`computePointCoverage`/`normalizeForCoverage`)、`scripts/rag-eval-agentic.js`(`buildChatProfile`)、`electron/aiGeneration/generationClient.js`(`generateChatCompletion`)。

---

## File Structure

- Create: `scripts/rag-recall-probe-lib.js` — 纯函数:Obsidian 清理、markdown 切块、余弦/topK、语料清洗筛选、出题 prompt/解析、answerPoint 锚定过滤、召回分布汇总。
- Create: `scripts/rag-recall-probe-lib.test.js` — 每个纯函数的确定性单测。
- Create: `scripts/rag-recall-probe.js` — CLI 编排:扫描→清洗→切块→embed→采样出题→纯向量召回→写报告。
- Modify: `package.json` — 加 `eval:rag:recall-probe`。
- Create after run: `docs/rag/eval/obbase-recall-report.md` + `docs/rag/eval/obbase-recall-report.json` — 召回分布与判定。
- Optional follow-up only if gate opens: a **separate** Phase 2 implementation plan for ObBase → TipTap → isolated NotesDB → real RAG index/retrieval validation. Do not silently expand this plan into that work.

## Scope Gate

- **Phase 1 (this plan):** 离线 lower-bound probe。目标是先回答"还有没有必要继续花工程量做真实链路验证"。
- **Stop condition:** `summary.fullRate >= 0.9` 且不要求端到端 demo 证据时,本计划到此结束,不再做 TipTap 导入/测试库写入/真实索引。
- **Escalation condition:** 只有 `0.7 <= summary.fullRate < 0.9` 或明确需要"真实 app 流程证据"时,才新开一份 Phase 2 plan。
- **Phase 2 boundary:** Phase 2 必须写入隔离测试 NotesDB 和隔离 LanceDB 目录,然后调用现有 `chunkTipTapDocument()` / `rebuildRagIndex()` / `performRAG()` 复核;禁止复用用户日常工作库做实验。

---

## Task 1: 纯函数库 + 测试

**Files:**
- Create: `scripts/rag-recall-probe-lib.js`
- Create: `scripts/rag-recall-probe-lib.test.js`

- [ ] **Step 1: Write the failing tests**

Create `scripts/rag-recall-probe-lib.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  stripObsidianSyntax,
  chunkMarkdown,
  cosineSimilarity,
  topKBySimilarity,
  isCorpusFile,
  parseGeneratedQuestions,
  filterAnchoredQuestions,
  summarizeRecall,
} = require('./rag-recall-probe-lib')

test('stripObsidianSyntax removes frontmatter and unwraps wikilinks', () => {
  const input = '---\ntitle: x\ntags: [a]\n---\n# H\n看 [[RAG 索引|索引]] 和 [[bge-m3]]。'
  const out = stripObsidianSyntax(input)
  assert.equal(out.includes('---'), false)
  assert.equal(out.includes('title: x'), false)
  assert.match(out, /看 索引 和 bge-m3。/)
  assert.match(out, /# H/)
})

test('chunkMarkdown splits by heading and caps long bodies', () => {
  const md = '# 标题A\n' + 'a'.repeat(50) + '\n## 标题B\n' + 'b'.repeat(1500)
  const chunks = chunkMarkdown(md, { maxChars: 1000 })
  assert.equal(chunks.length, 3) // A(50) + B split into 1000 + 500
  assert.equal(chunks[0].headingPath, '标题A')
  assert.equal(chunks[1].headingPath, '标题B')
  assert.equal(chunks[2].headingPath, '标题B')
  assert.ok(chunks[1].text.length <= 1000)
})

test('chunkMarkdown drops tiny fragments below floor', () => {
  const chunks = chunkMarkdown('# H\nok\n\n   \n', { maxChars: 1000, minChars: 30 })
  assert.equal(chunks.length, 0) // "ok" is below minChars 30
})

test('cosineSimilarity computes correctly and handles zero vectors', () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1)
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0)
  assert.equal(cosineSimilarity([0, 0], [1, 1]), 0)
  assert.ok(Math.abs(cosineSimilarity([1, 1], [1, 0]) - 0.7071) < 0.001)
})

test('topKBySimilarity returns the k most similar chunks in order', () => {
  const chunks = [
    { text: 'far', vector: [0, 1] },
    { text: 'near', vector: [1, 0] },
    { text: 'mid', vector: [1, 1] },
  ]
  const top = topKBySimilarity([1, 0], chunks, 2)
  assert.equal(top.length, 2)
  assert.equal(top[0].text, 'near')
  assert.equal(top[1].text, 'mid')
})

test('isCorpusFile rejects junk dirs, templates, drawings; keeps real notes', () => {
  assert.equal(isCorpusFile('02_Agent学习/RAG 实战.md'), true)
  assert.equal(isCorpusFile('01_项目/织词AI/架构.md'), true)
  assert.equal(isCorpusFile('.venv-tools/whatever.md'), false)
  assert.equal(isCorpusFile('模板/项目复盘模板.md'), false)
  assert.equal(isCorpusFile('Excalidraw/Drawing 1.excalidraw.md'), false)
  assert.equal(isCorpusFile('02_Agent学习/首页导航.md'), false)
  assert.equal(isCorpusFile('金融量化Agent岗_笔试逻辑数学题库.md'), false)
})

test('parseGeneratedQuestions accepts valid JSON and rejects malformed', () => {
  const ok = parseGeneratedQuestions(JSON.stringify({
    questions: [{ query: '向量多少维?', answerPoints: ['embeddingDim', 'bge-m3'] }],
  }))
  assert.equal(ok.length, 1)
  assert.equal(ok[0].query, '向量多少维?')
  assert.deepEqual(ok[0].answerPoints, ['embeddingDim', 'bge-m3'])

  assert.deepEqual(parseGeneratedQuestions('not json'), [])
  assert.deepEqual(parseGeneratedQuestions(JSON.stringify({ questions: [{ query: '', answerPoints: [] }] })), [])
})

test('filterAnchoredQuestions keeps only answerPoints present verbatim in the note', () => {
  const note = 'RAG 的 embeddingDim 是 1024,模型是 bge-m3。'
  const questions = [
    { query: 'q1', answerPoints: ['embeddingDim', 'bge-m3'] },
    { query: 'q2', answerPoints: ['embeddingDim', 'nonexistent-term'] },
    { query: 'q3', answerPoints: ['nope'] },
  ]
  const kept = filterAnchoredQuestions(questions, note)
  assert.equal(kept.length, 1)
  assert.equal(kept[0].query, 'q1')
})

test('summarizeRecall reports distribution and verdict', () => {
  const s = summarizeRecall([
    { cov: 1 }, { cov: 1 }, { cov: 1 }, { cov: 0.5 }, { cov: 0 },
  ])
  assert.equal(s.count, 5)
  assert.equal(s.full, 3)
  assert.equal(s.partial, 1)
  assert.equal(s.miss, 1)
  assert.ok(Math.abs(s.mean - 0.7) < 0.001)
  assert.equal(s.fullRate, 0.6)
  assert.equal(typeof s.verdict, 'string')
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test scripts/rag-recall-probe-lib.test.js`
Expected: FAIL with `Cannot find module './rag-recall-probe-lib'`.

- [ ] **Step 3: Implement the library**

Create `scripts/rag-recall-probe-lib.js`:

```js
const { computePointCoverage } = require('./rag-diagnose-fallback-lib')

const JUNK_DIR_PREFIXES = ['.venv-tools/', '模板/', 'Excalidraw/']
const JUNK_NAME_PATTERNS = [/首页导航/, /题库/, /\.excalidraw\.md$/i]

function isCorpusFile(relPath) {
  const p = String(relPath || '')
  if (!p.endsWith('.md')) return false
  if (JUNK_DIR_PREFIXES.some((prefix) => p.startsWith(prefix) || p.includes('/' + prefix))) return false
  if (JUNK_NAME_PATTERNS.some((re) => re.test(p))) return false
  return true
}

function stripObsidianSyntax(text) {
  let out = String(text || '')
  // Remove YAML frontmatter at the very top.
  out = out.replace(/^---\n[\s\S]*?\n---\n?/, '')
  // Unwrap wikilinks: [[target|alias]] -> alias, [[target]] -> target.
  out = out.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
  out = out.replace(/\[\[([^\]]+)\]\]/g, '$1')
  // Drop embeds ![[...]] entirely.
  out = out.replace(/!\[\[[^\]]*\]\]/g, '')
  return out
}

function chunkMarkdown(text, { maxChars = 1200, minChars = 30 } = {}) {
  const lines = String(text || '').split('\n')
  const chunks = []
  let heading = ''
  let buf = []
  const flush = () => {
    const body = buf.join('\n').trim()
    if (body) {
      for (let i = 0; i < body.length; i += maxChars) {
        const piece = body.slice(i, i + maxChars).trim()
        if (piece.length >= minChars) chunks.push({ text: piece, headingPath: heading })
      }
    }
    buf = []
  }
  for (const line of lines) {
    const m = /^(#{1,6})\s+(.*)$/.exec(line)
    if (m) { flush(); heading = m[2].trim() }
    else buf.push(line)
  }
  flush()
  return chunks
}

function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  if (na === 0 || nb === 0) return 0
  return dot / (Math.sqrt(na) * Math.sqrt(nb))
}

function topKBySimilarity(queryVector, chunks, k) {
  return (Array.isArray(chunks) ? chunks : [])
    .map((chunk) => ({ chunk, score: cosineSimilarity(queryVector, chunk.vector) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, k)
    .map(({ chunk }) => chunk)
}

function parseGeneratedQuestions(text) {
  let parsed
  try { parsed = JSON.parse(String(text)) } catch { return [] }
  const list = Array.isArray(parsed?.questions) ? parsed.questions : []
  const out = []
  for (const item of list) {
    const query = typeof item?.query === 'string' ? item.query.trim() : ''
    const answerPoints = Array.isArray(item?.answerPoints)
      ? item.answerPoints.filter((p) => typeof p === 'string' && p.trim()).map((p) => p.trim())
      : []
    if (query && answerPoints.length > 0) out.push({ query, answerPoints })
  }
  return out
}

function normalizeForMatch(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase()
}

function filterAnchoredQuestions(questions, noteText) {
  const hay = normalizeForMatch(noteText)
  const out = []
  for (const q of questions) {
    const anchored = q.answerPoints.filter((p) => hay.includes(normalizeForMatch(p)))
    if (anchored.length === q.answerPoints.length && anchored.length > 0) out.push(q)
  }
  return out
}

function summarizeRecall(records) {
  const covs = records.map((r) => Number(r.cov)).filter((v) => Number.isFinite(v))
  const count = covs.length
  const full = covs.filter((c) => c >= 1).length
  const partial = covs.filter((c) => c > 0 && c < 1).length
  const miss = covs.filter((c) => c === 0).length
  const mean = count ? covs.reduce((a, b) => a + b, 0) / count : 0
  const fullRate = count ? full / count : 0
  let verdict
  if (fullRate >= 0.9) {
    verdict = 'Vector-recall lower bound already covers ~all queries; hybrid+rerank only higher → fallback is over-engineered for this corpus.'
  } else if (fullRate >= 0.7) {
    verdict = 'Mostly covered with a real miss tail; build the app-compatible store next to check whether hybrid/rerank closes the gap before judging fallback.'
  } else {
    verdict = 'Substantial recall gap even before ranking; fallback (or better retrieval) likely has genuine value here.'
  }
  return { count, full, partial, miss, mean, fullRate, verdict }
}

function recallForQuestion(question, chunks, { k = 5 } = {}) {
  const top = topKBySimilarity(question.queryVector, chunks, k)
  const evidence = top.map((c) => c.text).join('\n')
  const { score } = computePointCoverage(question.answerPoints, evidence)
  return { cov: score == null ? 0 : score, top }
}

module.exports = {
  isCorpusFile,
  stripObsidianSyntax,
  chunkMarkdown,
  cosineSimilarity,
  topKBySimilarity,
  parseGeneratedQuestions,
  filterAnchoredQuestions,
  summarizeRecall,
  recallForQuestion,
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test scripts/rag-recall-probe-lib.test.js`
Expected: PASS (all tests).

- [ ] **Step 5: Commit**

```bash
git add scripts/rag-recall-probe-lib.js scripts/rag-recall-probe-lib.test.js
git commit -m "$(cat <<'EOF'
test: add recall-probe pure helpers

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>
EOF
)"
```

---

## Task 2: 召回探针 CLI

**Files:**
- Create: `scripts/rag-recall-probe.js`
- Modify: `package.json`

- [ ] **Step 1: Create the CLI**

Create `scripts/rag-recall-probe.js`:

```js
#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')

const { configureQuietNativeLogging } = require('./rag-eval-native-logging')
configureQuietNativeLogging(process.env)

const { setupEvalInferenceClient } = require('./eval-inference-helper')
const { createShutdownGuard } = require('./eval-shutdown-guard')
const { generateChatCompletion } = require('../electron/aiGeneration/generationClient')
const { buildChatProfile } = require('./rag-eval-agentic')

const {
  isCorpusFile,
  stripObsidianSyntax,
  chunkMarkdown,
  parseGeneratedQuestions,
  filterAnchoredQuestions,
  summarizeRecall,
  recallForQuestion,
} = require('./rag-recall-probe-lib')

const shutdownGuard = createShutdownGuard()

function resolveConfig(env = process.env) {
  if (!env.AIDOC_OBBASE_DIR) throw new Error('AIDOC_OBBASE_DIR is required (path to the Obsidian vault)')
  if (!env.AIDOC_AGENTIC_MODEL) throw new Error('AIDOC_AGENTIC_MODEL is required (chat model for question generation)')
  const sampleN = Number(env.AIDOC_RECALL_SAMPLE_N || '40')
  if (!Number.isInteger(sampleN) || sampleN <= 0) throw new Error('AIDOC_RECALL_SAMPLE_N must be a positive integer')
  return {
    obbaseDir: env.AIDOC_OBBASE_DIR,
    sampleN,
    k: Number(env.AIDOC_RECALL_K || '5'),
    maxCharsPerNote: Number(env.AIDOC_RECALL_MAX_NOTE_CHARS || '12000'),
    reportJson: env.AIDOC_RECALL_REPORT_JSON || 'docs/rag/eval/obbase-recall-report.json',
    reportMd: env.AIDOC_RECALL_REPORT_MD || 'docs/rag/eval/obbase-recall-report.md',
    chat: {
      profileType: env.AIDOC_AGENTIC_PROFILE_TYPE || 'openaiCompatible',
      baseUrl: env.AIDOC_AGENTIC_BASE_URL,
      apiKey: env.AIDOC_AGENTIC_API_KEY,
      model: env.AIDOC_AGENTIC_MODEL,
    },
  }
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

function buildQuestionPrompt(noteText) {
  return [
    '你是一个帮助构造检索测试题的助手。下面是一篇用户笔记的正文。',
    '请基于这篇笔记，生成 1-2 个"用户口吻"的检索问题(口语化、像真实用户提问，不要照抄笔记原句)。',
    '每个问题配 2-4 个 answerPoints：必须是**笔记原文里逐字出现**的关键术语/短语(英文标识符、字段名、专有名词优先)。',
    '只输出 JSON：{"questions":[{"query":"...","answerPoints":["...","..."]}]}',
    '',
    '笔记正文：',
    noteText.slice(0, 8000),
  ].join('\n')
}

function sample(array, n) {
  const copy = [...array]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy.slice(0, n)
}

async function main() {
  const config = resolveConfig(process.env)
  const chatProfile = buildChatProfile(config.chat.profileType, {
    baseUrl: config.chat.baseUrl,
    apiKey: config.chat.apiKey,
    model: config.chat.model,
  })
  const generate = async (prompt) => {
    const r = await generateChatCompletion({ profile: chatProfile, messages: [{ role: 'user', content: prompt }] })
    return r.text || ''
  }

  // 1. Scan + clean corpus.
  const allFiles = walkMarkdown(config.obbaseDir)
  const corpus = []
  for (const abs of allFiles) {
    const rel = path.relative(config.obbaseDir, abs)
    if (!isCorpusFile(rel)) continue
    const raw = fs.readFileSync(abs, 'utf8')
    const text = stripObsidianSyntax(raw).slice(0, config.maxCharsPerNote)
    if (text.replace(/\s+/g, '').length < 200) continue // content-level floor (drop tiny notes)
    corpus.push({ rel, text })
  }
  console.log(`corpus: ${corpus.length} notes (from ${allFiles.length} md files)`)

  // 2. Chunk + embed all corpus chunks (in memory).
  const { embeddings, shutdown } = await setupEvalInferenceClient()
  shutdownGuard.setShutdown(shutdown)
  const chunks = []
  for (const note of corpus) {
    for (const c of chunkMarkdown(note.text)) chunks.push({ ...c, rel: note.rel })
  }
  console.log(`chunks: ${chunks.length}; embedding...`)
  const BATCH = 64
  for (let i = 0; i < chunks.length; i += BATCH) {
    const slice = chunks.slice(i, i + BATCH)
    const vectors = await embeddings.embedDocuments(slice.map((c) => c.text))
    slice.forEach((c, j) => { c.vector = vectors[j] })
  }

  // 3. Sample notes, generate questions, keep only anchored ones.
  const sampled = sample(corpus, Math.min(config.sampleN, corpus.length))
  const questions = []
  for (const note of sampled) {
    let raw = ''
    try { raw = await generate(buildQuestionPrompt(note.text)) } catch (err) { console.error(`gen failed ${note.rel}: ${err.message}`); continue }
    const anchored = filterAnchoredQuestions(parseGeneratedQuestions(raw), note.text)
    for (const q of anchored) questions.push({ ...q, sourceRel: note.rel })
  }
  console.log(`questions: ${questions.length} (anchored, from ${sampled.length} sampled notes)`)

  // 4. Embed each query, measure top-k vector recall.
  const records = []
  for (const q of questions) {
    q.queryVector = await embeddings.embedQuery(q.query)
    const { cov, top } = recallForQuestion(q, chunks, { k: config.k })
    records.push({ query: q.query, sourceRel: q.sourceRel, answerPoints: q.answerPoints, cov, topRels: top.map((c) => c.rel) })
  }

  // 5. Summarize + write report.
  const summary = summarizeRecall(records)
  const generatedAt = new Date().toISOString()
  const report = { generatedAt, config: { sampleN: config.sampleN, k: config.k, corpusNotes: corpus.length, chunks: chunks.length }, summary, records }
  fs.mkdirSync(path.dirname(config.reportJson), { recursive: true })
  fs.writeFileSync(config.reportJson, `${JSON.stringify(report, null, 2)}\n`)

  const md = [
    '# ObBase Recall Probe (vector lower bound)',
    '',
    `Generated: ${generatedAt}`,
    `Corpus: ${corpus.length} notes, ${chunks.length} chunks; queries: ${records.length}; top-k=${config.k}`,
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
    '',
    '## Miss / partial queries',
    '',
    '| cov | query | source note | answer points |',
    '| ---: | --- | --- | --- |',
    ...records.filter((r) => r.cov < 1).sort((a, b) => a.cov - b.cov)
      .map((r) => `| ${r.cov.toFixed(2)} | ${r.query.replace(/\|/g, '/')} | ${r.sourceRel} | ${r.answerPoints.join(', ').replace(/\|/g, '/')} |`),
    '',
  ].join('\n')
  fs.writeFileSync(config.reportMd, md)

  console.log(`\nfull-coverage rate: ${(summary.fullRate * 100).toFixed(1)}%  mean cov: ${summary.mean.toFixed(3)}`)
  console.log(`verdict: ${summary.verdict}`)
  console.log(`report: ${config.reportMd}`)
  await shutdownGuard.shutdownOnce()
}

main().catch(async (error) => {
  await shutdownGuard.shutdownOnce()
  console.error(error.message)
  process.exit(1)
})
```

- [ ] **Step 2: Add package script**

In `package.json`, next to the other `eval:rag:*` scripts, add:

```json
"eval:rag:recall-probe": "node scripts/rag-recall-probe.js",
```

- [ ] **Step 3: Run lib tests (no regression)**

Run: `node --test scripts/rag-recall-probe-lib.test.js`
Expected: PASS.

- [ ] **Step 4: Run CLI with no env to verify guardrail + require chain**

Run: `npm run eval:rag:recall-probe`
Expected: FAIL fast with `AIDOC_OBBASE_DIR is required (path to the Obsidian vault)`. If it fails with a `Cannot find module` / `undefined` from a require instead, STOP and report it as BLOCKED (do not patch imports).

- [ ] **Step 5: Commit**

```bash
git add package.json scripts/rag-recall-probe.js
git commit -m "$(cat <<'EOF'
feat: add obbase vector recall probe cli

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>
EOF
)"
```

---

## Task 3: 跑探针 + 判定 (deepseek + ObBase)

**Files:**
- Create: `docs/rag/eval/obbase-recall-report.json`
- Create: `docs/rag/eval/obbase-recall-report.md`

- [ ] **Step 1: Run the recall probe**

```bash
AIDOC_OBBASE_DIR="$HOME/Documents/ObBase" \
AIDOC_AGENTIC_PROFILE_TYPE=openaiCompatible \
AIDOC_AGENTIC_BASE_URL="$AIDOC_AGENTIC_BASE_URL" \
AIDOC_AGENTIC_API_KEY="$AIDOC_AGENTIC_API_KEY" \
AIDOC_AGENTIC_MODEL="$AIDOC_AGENTIC_MODEL" \
npm run eval:rag:recall-probe
```

Expected:
- prints `corpus: ~115 notes`, `chunks: N`, `questions: M`.
- prints a full-coverage rate, mean cov, and a verdict.
- writes `docs/rag/eval/obbase-recall-report.{json,md}`.

- [ ] **Step 2: Sanity-check the report**

```bash
node - <<'NODE'
const fs = require('node:fs')
const r = JSON.parse(fs.readFileSync('docs/rag/eval/obbase-recall-report.json', 'utf8'))
if (r.records.length === 0) throw new Error('no anchored questions generated — inspect generation/anchoring')
for (const rec of r.records) {
  if (typeof rec.cov !== 'number' || rec.cov < 0 || rec.cov > 1) throw new Error(`bad cov for ${rec.query}`)
}
console.log('records:', r.records.length, 'fullRate:', r.summary.fullRate, 'mean:', r.summary.mean.toFixed(3))
console.log('verdict:', r.summary.verdict)
NODE
```

Expected: prints record count, fullRate, mean, verdict; no throw.

- [ ] **Step 3: Commit the report**

```bash
git add docs/rag/eval/obbase-recall-report.json docs/rag/eval/obbase-recall-report.md
git commit -m "$(cat <<'EOF'
test: record obbase real-corpus recall probe

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>
EOF
)"
```

- [ ] **Step 4: Read the verdict and decide whether Phase 2 is justified**

Interpret `summary.fullRate` (vector-recall lower bound on real notes):
- **≥ 90%** → even the lower bound covers ~all queries; hybrid+rerank only raises it. Conclusion: **adaptive fallback is over-engineered for this corpus scale** — safe to simplify readiness to `enough`/`no_evidence`. Stop here; this answers the original question.
- **70–90%** → real miss tail exists. The lower bound can't tell whether hybrid/rerank closes it. **Do not patch this plan in place.** Open a separate Phase 2 plan for ObBase → TipTap → isolated NotesDB/LanceDB → real `performRAG()` validation.
- **< 70%** → substantial recall gap on real notes; fallback (or better base retrieval) has genuine value. You already have enough evidence for the product decision; only do Phase 2 if you specifically need end-to-end app proof for demo/interview material.

This is the deliverable: a data-backed answer to "does fallback matter at real corpus scale", usable both for the product decision and as an interview talking point.

## Phase 2 Preview (not part of this plan)

If the gate opens, the follow-up plan should validate the real app pipeline with these invariants:

- Convert ObBase markdown into TipTap JSON using the same conversion stack the app already uses for markdown/html import, instead of inventing a parallel content format.
- Write imported notes into an isolated `NotesDB` fixture, not the user's everyday note database.
- Mark the imported notes as `is_in_knowledge_base = true`, rebuild the real RAG index, and verify writes land in an isolated `rag_vectors` directory.
- Run the real retrieval path via existing `performRAG()` entrypoints and compare answer-point coverage against the Phase 1 lower-bound report.
- Tear down or clearly namespace all fixture data so the experiment is repeatable and cannot pollute normal app usage.

---

## Self-Review

**1. Spec coverage:**
- Clean (not select) corpus → `isCorpusFile` (dir/name junk) + CLI content-level <200-char floor. ✓
- Independent of production store / read-only Obsidian → CLI only reads files + embeds in memory; never writes LanceDB or Obsidian. ✓
- LLM sampled question generation with answerPoints anchored to source → `buildQuestionPrompt` + `parseGeneratedQuestions` + `filterAnchoredQuestions`. ✓
- Vector-recall lower bound + verdict → `recallForQuestion` + `summarizeRecall`. ✓
- Phase gate is explicit → `Scope Gate` + Task 3 Step 4 define when to stop vs when to write a separate real-pipeline plan. ✓

**2. Placeholder scan:** every step has complete code/commands and expected output; no TBD/placeholder.

**3. Type consistency:** lib exports (`isCorpusFile`/`stripObsidianSyntax`/`chunkMarkdown`/`cosineSimilarity`/`topKBySimilarity`/`parseGeneratedQuestions`/`filterAnchoredQuestions`/`summarizeRecall`/`recallForQuestion`) match the CLI imports and the test imports. `recallForQuestion` reads `question.queryVector` + `question.answerPoints`, which the CLI sets before calling. Coverage uses the existing `computePointCoverage` (returns `{score,...}`, `score` null when no points → mapped to 0). Chat plumbing (`buildChatProfile` + `generateChatCompletion`) matches the verified signatures used by `rag-diagnose-fallback.js`.
