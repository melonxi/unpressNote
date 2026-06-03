# 补真 fallback 测试题（实证筛选）设计

> 日期：2026-06-03
> 状态：已通过 brainstorming，待评审

## 背景与动机

评测集诚实化后（commit `16ce3c3`，14 题从 query_mismatch/ranking_uncertain 重标为 enough），`adaptive-readiness` 这两类各只剩 **1 道真题**：
- query_mismatch：仅 `rag-058`（术语恢复，当前 pipeline 救不回）
- ranking_uncertain：仅 `rag-083`（答案点未覆盖全，系统直接 fast-path 没触发 cross-rerank）

统计意义不足，且暴露出系统**真正的 fallback 能力 ≈ 0**。需要补一批**真**的 query_mismatch / ranking_uncertain 题。

旧 fixture 的教训：label 绑定"设计者希望的修复路线"而非"初始证据是否真的不够"，导致一批初始就能答对的题被错标成 fallback 题（惩罚性标注）。**本设计用实证筛选杜绝这个问题**——题的真值建立在"检索策略本身能否救回"这一客观、可复现的度量上。

## 目标 / 非目标

**目标**
- 基于现有 7 篇 seed 笔记，实证筛选出真 query_mismatch / ranking_uncertain 题，补入 `baseline-questions.json`。
- 产出一份能力缺口报告：记录哪些候选题当前 fallback 救不回。

**非目标（YAGNI）**
- **不修 fallback 能力**（second-search / cross-rerank 的质量）——这是独立的 plan B，本设计只暴露缺口、不修。
- **不引入 LLM judge** 到诊断流程——覆盖率用确定性度量。
- 不改 readiness 分类器代码。

## 关键设计决策

### 决策 1：诊断在 retrieval 层，绕过 readiness gate

诊断脚本直接调用三种检索策略并测覆盖率，**不经过 readiness 分类器**。这样题的真值与当前 readiness 能力**解耦**——即使 readiness 判定能力≈0，仍能客观判定一道题是不是真 fallback 题（它只取决于"换个检索策略能不能把答案点捞回来"）。

### 决策 2：覆盖率用 expectedAnswerPoints 命中率（确定性）

`cov` = 候选题的 `expectedAnswerPoints` 在 top-k 证据文本中命中的比例（子串/规范化匹配，不用 LLM）。与现有 answer-quality 的 `requiredAssertions` 口径一致，客观、可复现、零 API 成本。

### 决策 3：cross-encoder 用运行时真实推理客户端

已确认 `createCrossEncoderScoreFn({ inferenceClient: null })`（`electron/rag/retrieval/crossEncoderModel.js:3-7`）在调用时 lazy 取 `getInferenceClient()` 的真实客户端，不是 stub。eval 中 cross-rerank 已成功触发过，故 `cov_cross` 可测。

## 组件

### ① 候选题集

手工起草，基于 7 篇 seed 笔记（`seed-rag-embedding-bge-m3`、`seed-rag-hybrid-rrf`、`seed-rag-citation-next`、`seed-rag-golden-questions`、`seed-rag-lancedb-index-profile`、`seed-rag-parent-child-context`、`seed-rag-cache-ui-next`）：

- **query_mismatch 候选**：口语化问法，故意避开笔记里的术语写法（例：笔记写 `embeddingDim=1024`，问"向量是多少维的"）。每题带 `expectedAnswerPoints`（笔记里的术语）+ `expectedNoteIds`。
- **ranking_uncertain 候选**：跨笔记 / 多概念，答案点分散在多个 chunk，初始 top-k 易漏一部分（例：同时要 citation 兜"答案可信"+ golden-set 兜"指标可信"两条线）。

每类起草约 8–10 道。候选以独立 JSON 草稿文件暂存（`docs/rag/eval/fallback-question-candidates.json`），筛选通过后才并入正式 fixture。

### ② 诊断脚本 `scripts/rag-diagnose-fallback.js`

复用 eval 的检索栈（`makeRagVectorAdapter` / `retrieveMultiQuery` / heuristic & cross-encoder strategy）。对每道候选题测三个覆盖率：

| 度量 | 检索方式 |
| --- | --- |
| `cov_initial` | multi-query + heuristic rerank，top-k |
| `cov_second` | second-search：用 `expandedQueries`（含恢复术语）重检索 + heuristic rerank |
| `cov_cross` | 同 initial 查询，cross-encoder rerank |

输入：候选题 JSON（含 `question` / `expandedQueries` / `expectedAnswerPoints` / `expectedNoteIds`）。
环境：复用 eval 的 `AIDOC_RAG_VECTOR_STORE` + embedding（本地 bge-m3）。chat API 仅在候选需要 query 改写时用（可选；优先用人工写好的 `expandedQueries` 避免 API 依赖）。
输出：每题一行 `{id, cov_initial, cov_second, cov_cross, classification}` + 汇总。

### ③ 分类规则

- `cov_initial < 1` 且 `cov_second ≥ THRESHOLD`（默认 1.0）→ **真 query_mismatch**
- `cov_initial < 1` 且 `cov_cross ≥ THRESHOLD` 且 `cov_second < THRESHOLD` → **真 ranking_uncertain**
- `cov_initial ≥ THRESHOLD` → **enough**（剔除，不是 fallback 题）
- 三者都 `< THRESHOLD` → **能力缺口**（进报告，不入 fixture）

边界（both second & cross 都救回）：优先归 query_mismatch（second-search 更轻量）。

### ④ 产出物

- 达标真题并入 `docs/rag/eval/baseline-questions.json`，`adaptiveExpectation` 的 `rationale` 引用实测 cov（如 `"cov_initial=0.4 -> cov_cross=1.0; cross-rerank recovers the dispersed answer point"`）。fixture 格式保持现有风格（2-space 缩进、数组/对象单行）。
- `docs/rag/eval/adaptive-fallback-capability-report.md`：记录被判"能力缺口"的候选题及其 cov，作为独立 plan B（修 fallback 能力）的输入与靶子。

## 数据流

```
候选题草稿 JSON
      │
      ▼
rag-diagnose-fallback.js ── 对每题跑 initial / second-search / cross-rerank ── 测 expectedAnswerPoints 命中率
      │
      ▼
分类规则
      ├── 真 query_mismatch / 真 ranking_uncertain ──► 并入 baseline-questions.json
      ├── enough ──► 丢弃（或转纯 answer-quality 题）
      └── 能力缺口 ──► adaptive-fallback-capability-report.md
```

## 测试

诊断脚本的**分类逻辑**用确定性单测覆盖（不依赖检索）：
- 把 `{cov_initial, cov_second, cov_cross}` 抽成纯函数 `classifyFallback(covs, {threshold})`，单测各分支：
  - `{0.4, 1.0, 0.4}` → query_mismatch
  - `{0.4, 0.4, 1.0}` → ranking_uncertain
  - `{1.0, ...}` → enough
  - `{0.3, 0.3, 0.3}` → capability_gap
  - 边界 `{0.4, 1.0, 1.0}` → query_mismatch（优先）
- 覆盖率计算 `coverage(answerPoints, evidenceText)` 单测：命中/缺失/大小写与中英文混合。

检索层（实跑 bge-m3 + cross-encoder）作为集成步骤，用 1–2 道已知题（rag-058 / rag-054）冒烟，不进单测。

## 组件边界

- `classifyFallback(covs, opts)` — 纯函数，输入三个覆盖率，输出分类。可独立测试。
- `coverage(answerPoints, evidenceText)` — 纯函数，确定性命中率。可独立测试。
- `rag-diagnose-fallback.js` — 编排：读候选 → 调检索栈 → 算 cov → `classifyFallback` → 写产出。依赖 eval 检索栈 + 向量库。

## 风险

- **筛不出 ranking_uncertain 题**：已知 cross-rerank 能力弱，可能多数候选落"能力缺口"。这是**预期内**的结果（产出边界已定为"造题 + 能力缺口报告"），不是失败——缺口报告本身就是 plan B 的依据。
- **cov 阈值过严/过松**：默认 `THRESHOLD=1.0`（答案点全覆盖才算救回）。若实测发现过严（真题被误判缺口），在诊断阶段调到 0.8 并记录依据；不写死、可配置。
- **候选题质量**：口语化"避开术语"若避得太狠会变成 no_evidence（主题都不在）。诊断会把这类归入能力缺口，人工复核时剔除。
