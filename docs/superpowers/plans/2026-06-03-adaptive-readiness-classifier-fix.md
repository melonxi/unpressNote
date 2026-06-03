# Adaptive Readiness 分类器修复 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复 adaptive readiness 分类器的两个独立故障——确定性 fast-path 把相关类题误吞成 `enough`、LLM judge 把负类题误判成 `query_mismatch`——把 abstention 拉回到不低于 baseline 的水平。

**Architecture:** 诊断（来自 `latest-agentic-report.adaptive.json` 的混淆矩阵 + judge 使用率）显示失败来自两个不同子系统，必须分开下刀：
- **线 A（堵 abstention 漏）**：负类 `no_evidence` 9/9 全进 judge，judge 把 6/9 判成 `query_mismatch`，而 fallback 的 second-search 之后没有"仍不匹配就降级 no_evidence"的兜底（final confusion 证明 6/9 零救回）→ 改 controller 降级逻辑（Task 1）+ 改 judge prompt 的 no_evidence/query_mismatch 边界（Task 3）。
- **线 B（收紧 fast-path）**：相关类 `query_mismatch` 7/8、`ranking_uncertain` 5/8 被误判成 `enough`，其中 87% 根本没进 judge——是确定性 `hasConfidentEnoughEvidence` 在 margin 灰区（0.05~0.35）把多笔记题吞了 → 给 enough fast-path 加多笔记守卫，把这类题让给 `ranking_uncertain`→cross-rerank（Task 2）。
- **验收（线 C）**：用 per-label confusion + abstentionCorrectDelta + p95 延迟做门槛，避免 answer-quality 小幅提升继续掩盖 gate 诊断失败（Task 4）。

Task 1–3 是纯确定性/字符串逻辑，可离线单测验证（`node --test`）。Task 4 是集成验收闸，需要真实 LLM 与向量索引环境，无法用单测覆盖，效果只能由 eval 度量。

**Tech Stack:** Node.js（CommonJS）、`node:test` + `node:assert/strict`、项目自带 RAG eval 脚本（`scripts/rag-eval-agentic*.js`）。

---

## File Structure

- `electron/aiGeneration/tools/adaptiveRagController.js` — fallback 编排。Task 1 在此加"second-search 仍 query_mismatch → 降级 no_evidence"。
- `electron/aiGeneration/tools/adaptiveRagController.test.js` — Task 1 单测。
- `electron/aiGeneration/tools/evidenceReadiness.js` — 确定性分类器 + judge prompt。Task 2 加 `countDistinctNotes` 与多笔记守卫；Task 3 改 `buildEvidenceReadinessPrompt` 的 label 边界。
- `electron/aiGeneration/tools/evidenceReadiness.test.js` — Task 2/3 单测。
- `docs/rag/eval/*.json` / `*.md` — Task 4 的 eval 产物与门槛对照（无新代码文件）。

不新增源文件；改动集中在两个既有模块及其测试，遵循现有文件边界。

---

## Task 1: second-search 仍 query_mismatch 时降级为 no_evidence（线 A 核心）

直接攻击混淆矩阵里 `no_evidence → query_mismatch` 的 6 个误判：这些题 initial 被 judge 判成 `query_mismatch` → 走 second-search → 二次仍不匹配，但当前 `finalLabel` 停在 `query_mismatch`，导致 `deriveAnswerPolicy` 给 `answer_supported_parts_only`、答了本该拒答的题。降级为 `no_evidence` 后走 `abstain_no_evidence`。

**Files:**
- Modify: `electron/aiGeneration/tools/adaptiveRagController.js:227-231`
- Test: `electron/aiGeneration/tools/adaptiveRagController.test.js`

- [ ] **Step 1: 写失败测试**

在 `electron/aiGeneration/tools/adaptiveRagController.test.js` 末尾追加：

```js
test('second search still query_mismatch demotes to no_evidence and abstains', async () => {
  const deps = makeDeps({
    results: [
      [doc('citation 相关内容', { chunkId: 'wrong' })],
      [doc('依然离题的内容', { chunkId: 'still-wrong' })],
    ],
    generateResult: {
      text: JSON.stringify({
        label: 'query_mismatch',
        confidence: 0.6,
        reason: 'subject absent after retry',
        missingAspects: ['embeddingDim'],
        followUpQueries: ['embeddingDim rag_vectors'],
      }),
    },
  })

  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.readiness.initialLabel, 'query_mismatch')
  assert.equal(result.readiness.fallbackAction, 'second-search')
  assert.equal(result.readiness.finalLabel, 'no_evidence')
  assert.equal(result.readiness.answerPolicy, 'abstain_no_evidence')
  assert.equal(deps.calls.performRAG.length, 2)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test electron/aiGeneration/tools/adaptiveRagController.test.js`
Expected: 新测试 FAIL，`finalLabel` 实际为 `'query_mismatch'`、`answerPolicy` 实际为 `'answer_supported_parts_only'`（旧逻辑未降级）。

- [ ] **Step 3: 实现降级逻辑**

在 `electron/aiGeneration/tools/adaptiveRagController.js` 中，找到 fallback 成功分支里采纳新 label 的两行（约 `:227`）：

```js
      finalLabel = fallbackReadiness.label
      finalConfidence = fallbackReadiness.confidence
```

在其后紧接着插入：

```js
      // A second search that still reads as query_mismatch means the subject is
      // absent from the notes, not a fixable phrasing gap. Demote to no_evidence
      // so deriveAnswerPolicy abstains instead of answering supported-parts-only
      // on off-topic evidence (closes the no_evidence -> query_mismatch leak).
      if (fallbackAction === 'second-search' && finalLabel === 'query_mismatch') {
        finalLabel = 'no_evidence'
      }
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test electron/aiGeneration/tools/adaptiveRagController.test.js`
Expected: 全部 PASS（含新测试与既有 5 个测试）。

- [ ] **Step 5: 提交**

```bash
git add electron/aiGeneration/tools/adaptiveRagController.js electron/aiGeneration/tools/adaptiveRagController.test.js
git commit -m "fix: demote stale query_mismatch to no_evidence after second search"
```

---

## Task 2: enough fast-path 增加多笔记守卫（线 B）

确定性根因：`enough` 只要 `margin ≥ 0.05`（`CONFIDENT_MARGIN_THRESHOLD`），而 `ranking_uncertain` 要 `margin ≤ 0.35`（`UNCERTAIN_MARGIN_THRESHOLD`）。落在 0.05~0.35 灰区的题被先判的 `enough` 抢走。当证据跨 ≥2 个笔记且 margin 落在该灰区时，本质是"多个来源分数接近、需要排序确认"，应让给 `ranking_uncertain` → cross-rerank。单笔记或宽 margin 的真 `enough` 不受影响。

**Files:**
- Modify: `electron/aiGeneration/tools/evidenceReadiness.js`（新增 `countDistinctNotes`，改 `hasConfidentEnoughEvidence`，加入 exports）
- Test: `electron/aiGeneration/tools/evidenceReadiness.test.js`

- [ ] **Step 1: 写失败测试**

在 `electron/aiGeneration/tools/evidenceReadiness.test.js` 顶部 import 处加入 `countDistinctNotes`：

```js
const {
  READINESS_LABELS,
  deriveAnswerPolicy,
  parseEvidenceReadiness,
  classifyEvidenceDeterministically,
  hasConfidentEnoughEvidence,
  buildEvidenceReadinessPrompt,
  countDistinctNotes,
} = require('./evidenceReadiness')
```

并在文件末尾追加三个测试：

```js
test('countDistinctNotes counts unique noteIds across the top evidence', () => {
  assert.equal(countDistinctNotes([{ noteId: 'n1' }, { noteId: 'n2' }, { noteId: 'n1' }]), 2)
  assert.equal(countDistinctNotes([{ noteId: 'n1' }, { content: 'no id' }]), 1)
  assert.equal(countDistinctNotes([]), 0)
})

test('hasConfidentEnoughEvidence rejects narrow-margin multi-note evidence', () => {
  const result = hasConfidentEnoughEvidence({
    rewrittenQuery: 'RAG embeddingModel embeddingDim',
    evidence: [
      { noteId: 'n1', content: 'RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。' },
      { noteId: 'n2', content: 'index-profile.json 会校验 embeddingModel 和 embeddingDim。' },
    ],
    trace: traceWithScores([6, 5.9]),
  })
  assert.equal(result, false)
})

test('hasConfidentEnoughEvidence keeps single-note narrow-margin evidence eligible', () => {
  const result = hasConfidentEnoughEvidence({
    rewrittenQuery: 'RAG embeddingModel embeddingDim',
    evidence: [
      { noteId: 'n1', content: 'RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。' },
      { noteId: 'n1', content: 'index-profile.json 会校验 embeddingModel 和 embeddingDim。' },
    ],
    trace: traceWithScores([6, 5.9]),
  })
  assert.equal(result, true)
})

test('classifyEvidenceDeterministically routes narrow-margin multi-note evidence to ranking_uncertain', () => {
  const result = classifyEvidenceDeterministically({
    question: 'embeddingModel 和 embeddingDim 在哪些笔记里？',
    rewrittenQuery: 'RAG embeddingModel embeddingDim',
    evidence: [
      { noteId: 'n1', content: 'RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。' },
      { noteId: 'n2', content: 'index-profile.json 会校验 embeddingModel 和 embeddingDim。' },
    ],
    trace: traceWithScores([6, 5.9]),
  })
  assert.equal(result.label, 'ranking_uncertain')
  assert.equal(result.final, false)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test electron/aiGeneration/tools/evidenceReadiness.test.js`
Expected: FAIL。`countDistinctNotes` 未导出（`TypeError: countDistinctNotes is not a function`）；多笔记守卫测试中 `hasConfidentEnoughEvidence` 仍返回 `true`、classify 仍判 `enough`。

- [ ] **Step 3: 实现 countDistinctNotes 并加入守卫**

在 `electron/aiGeneration/tools/evidenceReadiness.js` 中，于 `combinedTermSignal` 函数之后、`hasConfidentEnoughEvidence` 之前新增：

```js
function countDistinctNotes(evidence) {
  const ids = new Set()
  for (const item of (Array.isArray(evidence) ? evidence : []).slice(0, 3)) {
    const id = item?.noteId
    if (id != null && String(id).trim()) ids.add(String(id))
  }
  return ids.size
}
```

在 `hasConfidentEnoughEvidence` 内，找到 `const termSignal = combinedTermSignal(top)` 这一行，在它之后、`return top.rerankScore >= t.CONFIDENT_SCORE_THRESHOLD` 之前插入：

```js
  // Multi-note evidence with a narrow rerank margin is a ranking problem, not a
  // confident answer: several notes look comparably relevant and need cross-rerank
  // confirmation. Don't let the enough fast-path swallow these — they were the bulk
  // of the ranking_uncertain/query_mismatch -> enough misses in the adaptive eval.
  const distinctNotes = countDistinctNotes(evidence)
  if (distinctNotes >= 2 && margin <= t.UNCERTAIN_MARGIN_THRESHOLD) return false
```

在文件底部 `module.exports` 对象中加入 `countDistinctNotes,`：

```js
module.exports = {
  READINESS_LABELS,
  FALLBACK_ACTIONS,
  READINESS_THRESHOLDS,
  deriveAnswerPolicy,
  parseEvidenceReadiness,
  classifyEvidenceDeterministically,
  hasConfidentEnoughEvidence,
  countDistinctNotes,
  buildEvidenceReadinessPrompt,
  evaluateEvidenceReadiness,
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test electron/aiGeneration/tools/evidenceReadiness.test.js`
Expected: 全部 PASS。既有的 `confident evidence`、`does not require natural Chinese paraphrases` 等测试不受影响（它们的证据无 `noteId` → `distinctNotes` 为 0/1，守卫不触发；或 margin 远大于 0.35）。

- [ ] **Step 5: 提交**

```bash
git add electron/aiGeneration/tools/evidenceReadiness.js electron/aiGeneration/tools/evidenceReadiness.test.js
git commit -m "fix: keep narrow-margin multi-note evidence out of enough fast-path"
```

---

## Task 3: 强化 judge prompt 的 no_evidence / query_mismatch 边界（线 A judge 侧）

`no_evidence` 题 9/9 全进 judge，judge 系统性把"非空但离题"解释成"再搜一次"（query_mismatch）。Prompt 当前对两个 label 的定义过于接近，没有"先判主题在不在"的准则。本任务只能用单测断言 prompt 含新指令；分类准确率的真实改善在 Task 4 的 eval 度量。

**Files:**
- Modify: `electron/aiGeneration/tools/evidenceReadiness.js`（`buildEvidenceReadinessPrompt`，约 `:242-245`）
- Test: `electron/aiGeneration/tools/evidenceReadiness.test.js`

- [ ] **Step 1: 写失败测试**

在 `electron/aiGeneration/tools/evidenceReadiness.test.js` 末尾追加：

```js
test('buildEvidenceReadinessPrompt instructs no_evidence over query_mismatch when subject is absent', () => {
  const prompt = buildEvidenceReadinessPrompt({
    question: 'q',
    rewrittenQuery: 'rq',
    expandedQueries: ['rq'],
    evidence: [{ citationId: 1, noteId: 'n1', chunkId: 'c1', preview: 'preview text' }],
    traceSummary: { retriever: 'multi-query', candidates: 1 },
    deterministicCandidate: { label: 'query_mismatch', reason: 'x' },
  })

  assert.match(prompt, /核心实体\/主题完全缺席/)
  assert.match(prompt, /这个主题到底在不在笔记里/)
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test electron/aiGeneration/tools/evidenceReadiness.test.js`
Expected: 新测试 FAIL（prompt 不含这两段文字）。

- [ ] **Step 3: 改写 label 定义与判定准则**

在 `electron/aiGeneration/tools/evidenceReadiness.js` 的 `buildEvidenceReadinessPrompt` 返回数组中，找到这三行：

```js
    '- query_mismatch: 检索到的内容偏离问题中的关键实体/术语，需要换 query 再检索。',
    '- ranking_uncertain: 证据相关但排序不确定，需要更强的重排。',
    '- no_evidence: 笔记里没有相关记录。',
```

替换为：

```js
    '- query_mismatch: 笔记里确实有这个主题，只是检索词没打中（实体/术语写法不同），换 query 再检索很可能找到。',
    '- ranking_uncertain: 多条证据都与问题相关，但谁更准不确定，需要更强的重排来确认排序。',
    '- no_evidence: 笔记里根本没有这个主题。即使证据非空，只要核心实体/主题完全缺席、只是字面沾边，也判 no_evidence，而不是 query_mismatch。',
    '',
    '判定准则：先问“这个主题到底在不在笔记里”。在、但没搜准 -> query_mismatch；不在 -> no_evidence。不要因为“也许再搜一次能找到”就默认 query_mismatch。',
```

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test electron/aiGeneration/tools/evidenceReadiness.test.js`
Expected: 全部 PASS（含 Task 2 的测试）。

- [ ] **Step 5: 跑全部相关单测确认无回归**

Run: `node --test electron/aiGeneration/tools/evidenceReadiness.test.js electron/aiGeneration/tools/adaptiveRagController.test.js`
Expected: 全部 PASS。

- [ ] **Step 6: 提交**

```bash
git add electron/aiGeneration/tools/evidenceReadiness.js electron/aiGeneration/tools/evidenceReadiness.test.js
git commit -m "fix: sharpen judge prompt boundary between no_evidence and query_mismatch"
```

---

## Task 4: eval 集成验收 + per-label 门槛（线 C）

非单测——需要真实 LLM 与向量索引环境。重跑 adaptive 与 baseline，生成对比，对照门槛。`abstentionCorrectDelta ≥ 0` 是**必须通过的回归守门**（adaptive 拒答率不得低于 baseline）；其余为改善目标。

**Files:**
- 产物：`docs/rag/eval/latest-agentic-report.adaptive.json`、`docs/rag/eval/latest-agentic-report.adaptive-baseline.json`、`docs/rag/eval/latest-agentic-adaptive-comparison.json`、对应 `latest-agentic-summary.adaptive*.md`

- [ ] **Step 1: 重跑 adaptive 报告**

```bash
AIDOC_AGENTIC_REPORT=docs/rag/eval/latest-agentic-report.adaptive.json \
node scripts/rag-eval-agentic.js
```
Expected: 写出 `docs/rag/eval/latest-agentic-report.adaptive.json` 与 `latest-agentic-summary.adaptive.md`；mode key 为 `agentic`。

- [ ] **Step 2: 重跑 baseline 报告**

```bash
AIDOC_RAG_ADAPTIVE_DISABLE=1 \
AIDOC_AGENTIC_REPORT=docs/rag/eval/latest-agentic-report.adaptive-baseline.json \
node scripts/rag-eval-agentic.js
```
Expected: 写出 `docs/rag/eval/latest-agentic-report.adaptive-baseline.json`；mode key 为 `agentic-baseline`。

- [ ] **Step 3: 生成对比 JSON**

```bash
AIDOC_AGENTIC_COMPARE_ADAPTIVE_REPORT=docs/rag/eval/latest-agentic-report.adaptive.json \
AIDOC_AGENTIC_COMPARE_BASELINE_REPORT=docs/rag/eval/latest-agentic-report.adaptive-baseline.json \
node scripts/rag-eval-agentic-compare.js
```
Expected: 写出 `docs/rag/eval/latest-agentic-adaptive-comparison.json`，stdout 打印 `Joined questions`、`Deterministic pass delta`、`Assertion coverage delta`。

- [ ] **Step 4: 对照门槛**

从 `docs/rag/eval/latest-agentic-summary.adaptive.md` 的 "Adaptive readiness gates" 表读 per-label 准确率，从 `latest-agentic-adaptive-comparison.json` 读 `summary.abstentionCorrectDelta` 与 `summary.latencyDeltaMs.p95`：

| 指标 | 来源 | 修复前 | 门槛 |
| --- | --- | --- | --- |
| abstentionCorrectDelta | comparison.json `summary.abstentionCorrectDelta` | -2 | **≥ 0（必须，回归守门）** |
| `no_evidence` final label acc | summary.adaptive.md readiness 表 | 33.3% | ≥ 66%（救回过半） |
| `query_mismatch` initial acc | 同上 | 0% | > 0 |
| `ranking_uncertain` initial acc | 同上 | 12.5% | ≥ 37.5%（≥ 3/8） |
| latency p95 delta | comparison.json `summary.latencyDeltaMs.p95` | +10533 | 不高于修复前（期望下降，cross-rerank 误触发减少） |

- 若 `abstentionCorrectDelta < 0`：回归守门未过，停止合并，回到 Task 1/Task 3 排查 second-search 后仍漏判的题。
- 若其余目标未达但守门已过：记录差距，作为下一轮 judge prompt / 阈值校准的输入，不阻塞本轮合并。

- [ ] **Step 5: 提交 eval 产物**

```bash
git add docs/rag/eval/latest-agentic-report.adaptive.json \
        docs/rag/eval/latest-agentic-report.adaptive-baseline.json \
        docs/rag/eval/latest-agentic-adaptive-comparison.json \
        docs/rag/eval/latest-agentic-summary.adaptive.md \
        docs/rag/eval/latest-agentic-summary.adaptive-baseline.md
git commit -m "docs: refresh adaptive rag eval after readiness classifier fix"
```

---

## 不在本计划范围（YAGNI / 留作下一轮）

- **`deriveAnswerPolicy` 加 confidence 闸门**：Task 1 的降级已覆盖 abstention 主漏点。仅当 Task 4 显示守门仍不达标时再引入，避免扰动当前 87.5% 判对的 `enough` 路径。
- **`query_mismatch` 的中文语义覆盖**（`computeTopEvidenceCoverage` 改用 `rerankSignals`/embedding 而非子串）：独立改动，影响面更大，应单列计划。
- **重新校准 `UNCERTAIN_MARGIN_THRESHOLD` 等"另一端"阈值**（扩展 `rag-calibrate-readiness-thresholds.js`）：需要 `ranking_uncertain` 标注样本分布，单列计划。

---

## Self-Review

**1. Spec coverage：**
- 线 A（堵 abstention 漏）→ Task 1（fallback 降级）+ Task 3（judge prompt 边界）✓
- 线 B（收紧 enough fast-path）→ Task 2（多笔记守卫）✓
- 线 C（per-label 门槛验收）→ Task 4 ✓
- 三条线均有对应任务，无遗漏。

**2. Placeholder scan：** 每个代码步骤均为完整代码块，命令含具体 env 与路径，预期输出明确；无 TBD/“类似上文”/“补充错误处理”等占位。

**3. Type consistency：**
- `countDistinctNotes` 在 Task 2 定义、导出、被测试一致引用。
- `finalLabel` / `fallbackAction` / `answerPolicy` / `initialLabel` 字段名与 `adaptiveRagController.js` 返回的 `readiness` 对象、`deriveAnswerPolicy` 入参一致。
- eval env 变量名（`AIDOC_AGENTIC_REPORT`、`AIDOC_RAG_ADAPTIVE_DISABLE`、`AIDOC_AGENTIC_COMPARE_*`）与 `scripts/rag-eval-agentic.js`、`scripts/rag-eval-agentic-compare.js` 中的读取一致。
