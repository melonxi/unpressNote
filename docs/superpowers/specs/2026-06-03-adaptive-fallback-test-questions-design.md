# 补真 fallback 测试题（实证筛选）设计

> 日期：2026-06-03
> 状态：review 后修订，待执行

## 背景与动机

评测集诚实化后（commit `16ce3c3`，14 题从 query_mismatch/ranking_uncertain 重标为 enough），`adaptive-readiness` 这两类各只剩 **1 道真题**：
- query_mismatch：仅 `rag-058`（术语恢复，当前 pipeline 救不回）
- ranking_uncertain：仅 `rag-083`（答案点未覆盖全，系统直接 fast-path 没触发 cross-rerank）

统计意义不足，且暴露出系统**真正的 fallback 能力 ≈ 0**。需要补一批**真**的 query_mismatch / ranking_uncertain 题。

旧 fixture 的教训：label 绑定"设计者希望的修复路线"而非"初始证据是否真的不够"，导致一批初始就能答对的题被错标成 fallback 题（惩罚性标注）。**本设计用实证筛选杜绝这个问题**——题的真值建立在"检索策略本身能否救回"这一客观、可复现的度量上。

## 目标 / 非目标

**目标**
- 基于现有 7 篇 seed 笔记，建立一套可复现的 retrieval-layer 诊断，区分“题型客观成立”和“当前系统能否救回”。
- 产出一份能力缺口报告：记录哪些候选题 oracle 能救、system 救不回，或属于召回/排序缺口。
- best-effort 补入 `baseline-questions.json`：只把当前系统真实路径已救回的真 query_mismatch / ranking_uncertain 题并入正式 fixture。

**非目标（YAGNI）**
- **不修 fallback 能力**（second-search / cross-rerank 的质量）——这是独立的 plan B，本设计只暴露缺口、不修。
- **不引入 LLM judge** 到诊断流程——覆盖率用确定性度量。系统 query rewrite / expand 可调用 chat API，但只用于生成系统真实查询，不用于判分。
- 不改 readiness 分类器代码。

## 关键设计决策

### 决策 1：诊断在 retrieval 层，绕过 readiness gate

诊断脚本直接调用检索策略并测覆盖率，**不经过 readiness 分类器**。这样题的真值与当前 readiness 能力**解耦**——即使 readiness 判定能力≈0，仍能客观判定一道题是不是 fallback 题。

但 query_mismatch 需要再拆一层：人工恢复术语只能作为 **oracle**，用来判定“这题客观上换对术语可召回”；当前系统的 `standaloneQuery` / `expandQuery` 必须作为 **system**，单独度量真实 second-search 能力。不能用同一组人工术语同时证明题型和证明系统能力，否则会退化成自我实现。

### 决策 2：覆盖率用 expectedAnswerPoints 命中率（确定性）

`cov` = 候选题的 `expectedAnswerPoints` 在证据文本中命中的比例（子串/规范化匹配，不用 LLM）。与现有 answer-quality 的 `requiredAssertions` 口径一致，客观、可复现、零 judge 成本。

起草候选后先做 **answer point 预检**：每个 `expectedAnswerPoint` 必须能在 `expectedNoteIds` 对应 chunk 文本里字面命中；否则候选题作废或重写。`expectedAnswerPoints` 优先使用稳定术语、英文标识符、字段名（如 `embeddingDim` / `index-profile.json` / `PointCov`）；中文短语只用于笔记中稳定出现的原文短语。

### 决策 3：cross-encoder 用运行时真实推理客户端

已确认 `createCrossEncoderScoreFn({ inferenceClient: null })`（`electron/rag/retrieval/crossEncoderModel.js:3-7`）在调用时 lazy 取 `getInferenceClient()` 的真实客户端，不是 stub。eval 中 cross-rerank 已成功触发过，故 `cov_cross_system` 可测。

cross-rerank 必须在同一个初始召回候选池上重排，避免把召回改善误算成排序改善。诊断固定 `POOL_N=20`、最终 `topK=5`：
- `cov_initial`：initial heuristic topK 的覆盖率。
- `cov_initial_pool`：同一 initial 候选池 top `POOL_N` 的覆盖率，用来证明正确答案点已经被召回，只是排序不够靠前。
- `cov_cross_system`：cross-encoder 对同一 initial pool 重排后的 topK 覆盖率。

## 组件

### ① 候选题集

手工起草，基于 7 篇 seed 笔记（`seed-rag-embedding-bge-m3`、`seed-rag-hybrid-rrf`、`seed-rag-citation-next`、`seed-rag-golden-questions`、`seed-rag-lancedb-index-profile`、`seed-rag-parent-child-context`、`seed-rag-cache-ui-next`）：

- **query_mismatch 候选**：口语化问法，故意避开笔记里的术语写法（例：笔记写 `embeddingDim=1024`，问"向量是多少维的"）。每题带 `expectedAnswerPoints`（笔记里的术语）+ `expectedNoteIds` + `oracleExpandedQueries`（人工恢复术语，只用于定题型）。
- **ranking_uncertain 候选**：跨笔记 / 多概念，答案点分散在多个 chunk，初始 top-k 易漏一部分（例：同时要 citation 兜"答案可信"+ golden-set 兜"指标可信"两条线）。

每类起草约 8–10 道。候选以独立 JSON 草稿文件暂存（`docs/rag/eval/fallback-question-candidates.json`），筛选通过后才并入正式 fixture。

### ② 诊断脚本 `scripts/rag-diagnose-fallback.js`

复用 eval 的检索栈（`makeRagVectorAdapter` / `retrieveMultiQuery` / heuristic & cross-encoder strategy）。对每道候选题测五个覆盖率：

| 度量 | 检索方式 |
| --- | --- |
| `cov_initial` | original question + heuristic rerank，topK |
| `cov_initial_pool` | original question 的同一候选池 top POOL_N，证明是否是召回问题 |
| `cov_second_oracle` | second-search oracle：`[question, ...oracleExpandedQueries]` + heuristic rerank，topK |
| `cov_second_system` | second-search system：真实 `standaloneQuery` + `expandQuery` 生成查询 + heuristic rerank，topK |
| `cov_cross_system` | cross-rerank system：同 initial pool 由 cross-encoder 重排，topK |

输入：候选题 JSON（含 `question` / `oracleExpandedQueries` / `expectedAnswerPoints` / `expectedNoteIds`）。
环境：复用 eval 的 `AIDOC_RAG_VECTOR_STORE` + embedding（本地 bge-m3）。`cov_second_system` 需要 chat API，以复现系统真实 query rewrite / expand；不能用人工 oracle 替代。
输出：每题一行 `{id, cov_initial, cov_initial_pool, cov_second_oracle, cov_second_system, cov_cross_system, classification, capability}` + 汇总。

### ③ 分类规则

统一使用 `THRESHOLD`（默认 1.0，可在诊断阶段降到 0.8 并记录依据）：

- `cov_initial ≥ THRESHOLD` → **enough**（剔除，不是 fallback 题）
- `cov_initial < THRESHOLD` 且 `cov_second_oracle ≥ THRESHOLD` → **真 query_mismatch 题型**
  - 若 `cov_second_system ≥ THRESHOLD` → **system_recovered_query_mismatch**（可并入 baseline）
  - 若 `cov_second_system < THRESHOLD` → **query_mismatch_capability_gap**（进报告，不入 fixture）
- `cov_initial < THRESHOLD` 且 `cov_second_oracle < THRESHOLD` 且 `cov_initial_pool ≥ THRESHOLD` → **真 ranking_uncertain 题型**
  - 若 `cov_cross_system ≥ THRESHOLD` → **system_recovered_ranking_uncertain**（可并入 baseline）
  - 若 `cov_cross_system < THRESHOLD` → **ranking_uncertain_capability_gap**（进报告，不入 fixture；可额外记录 `cov_cross_system - cov_initial` 的相对提升）
- `cov_initial < THRESHOLD` 且 `cov_second_oracle < THRESHOLD` 且 `cov_initial_pool < THRESHOLD` → **retrieval_recall_gap**（候选池里都没有，非排序题，进报告）

边界（oracle second 与 cross 都能救回）：优先归 query_mismatch（second-search 更轻量），但 system 能力分别记录。

### ④ 产出物

- system 已救回的达标真题并入 `docs/rag/eval/baseline-questions.json`，`adaptiveExpectation` 的 `rationale` 引用实测 cov（如 `"cov_initial=0.4 -> cov_cross_system=1.0; cross-rerank recovers the dispersed answer point from poolN=20"`）。fixture 格式保持现有风格（2-space 缩进、数组/对象单行）。
- `docs/rag/eval/adaptive-fallback-capability-report.md`：记录 oracle 成立但 system 救不回的题、ranking pool 召回但 cross 排不上来的题、以及纯召回缺口，作为独立 plan B（修 fallback 能力）的输入与靶子。

## 数据流

```
候选题草稿 JSON
      │
      ▼
rag-diagnose-fallback.js ── 对每题跑 initial / oracle second / system second / same-pool cross ── 测 expectedAnswerPoints 命中率
      │
      ▼
分类规则
      ├── system 已救回的真 query_mismatch / 真 ranking_uncertain ──► 并入 baseline-questions.json
      ├── enough ──► 丢弃（或转纯 answer-quality 题）
      └── 能力缺口 ──► adaptive-fallback-capability-report.md
```

## 测试

诊断脚本的**分类逻辑**用确定性单测覆盖（不依赖检索）：
- 把 `{cov_initial, cov_initial_pool, cov_second_oracle, cov_second_system, cov_cross_system}` 抽成纯函数 `classifyFallback(covs, {threshold})`，单测各分支：
  - `{cov_initial:1.0, ...}` → enough
  - `{cov_initial:0.4, cov_second_oracle:1.0, cov_second_system:1.0}` → system_recovered_query_mismatch
  - `{cov_initial:0.4, cov_second_oracle:1.0, cov_second_system:0.4}` → query_mismatch_capability_gap
  - `{cov_initial:0.4, cov_second_oracle:0.4, cov_initial_pool:1.0, cov_cross_system:1.0}` → system_recovered_ranking_uncertain
  - `{cov_initial:0.4, cov_second_oracle:0.4, cov_initial_pool:1.0, cov_cross_system:0.6}` → ranking_uncertain_capability_gap
  - `{cov_initial:0.4, cov_second_oracle:0.4, cov_initial_pool:0.4}` → retrieval_recall_gap
  - 边界 `{cov_initial:0.4, cov_second_oracle:1.0, cov_cross_system:1.0}` → query_mismatch（优先）
- 覆盖率计算 `coverage(answerPoints, evidenceText)` 单测：命中/缺失/大小写与中英文混合。

检索层（实跑 bge-m3 + cross-encoder）作为集成步骤，用 1–2 道已知题（rag-058 / rag-054）冒烟，不进单测。

## 组件边界

- `classifyFallback(covs, opts)` — 纯函数，输入五个覆盖率，输出分类。可独立测试。
- `coverage(answerPoints, evidenceText)` — 纯函数，确定性命中率。可独立测试。
- `rag-diagnose-fallback.js` — 编排：读候选 → 调检索栈 → 算 cov → `classifyFallback` → 写产出。依赖 eval 检索栈 + 向量库。

## 风险

- **筛不出可并入 baseline 的 fallback 题**：已知 second-search / cross-rerank 能力弱，可能多数候选落"能力缺口"。这是**预期内**的结果（主产出是诊断 + 能力缺口报告，baseline 补题是 best-effort），不是失败——缺口报告本身就是 plan B 的依据。
- **cov 阈值过严/过松**：默认 `THRESHOLD=1.0`（答案点全覆盖才算救回）。若实测发现过严（真题被误判缺口），在诊断阶段调到 0.8 并记录依据；不写死、可配置。
- **候选题质量**：口语化"避开术语"若避得太狠会变成 no_evidence（主题都不在）。诊断会把这类归入能力缺口，人工复核时剔除。
