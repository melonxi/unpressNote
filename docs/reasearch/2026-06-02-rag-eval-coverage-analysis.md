# RAG 测评体系覆盖度分析

> 日期：2026-06-02
> 复测：2026-06-02 05:42:11 CST（`2026-06-01T21:42:11.640Z`）
> 背景：当前项目已有 6 个 `eval:*` npm 入口、32 道考题、10 种 retriever 对比。本文基于最新复测结果分析测评怎么做、覆盖了什么、缺少什么。

---

## 0. 本次复测结论

本次用现有题集重新跑了 `eval:rag:retrieval`。裸跑 `npm run eval:rag:retrieval` 会失败，因为真实检索评测必须显式传入本机 LanceDB RAG 索引路径：

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" npm run eval:rag:retrieval
```

脚本成功写出：

- `docs/rag/eval/latest-report.json`
- `docs/rag/eval/latest-summary.md`

复测题集：32 题，其中 23 道 scored、9 道 unscored。

### 0.1 Overall 结果

| retriever | Hit@5 | Recall@5 | MRR | AnsReady | PointCov | p50/p95 |
|---|---:|---:|---:|---:|---:|---:|
| vector | 0.91 | 0.91 | 0.86 | 0.91 | 0.93 | 9 / 13ms |
| hybrid | 0.91 | 0.91 | 0.86 | 0.91 | 0.93 | 8 / 12ms |
| hybrid-rerank | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 9 / 13ms |
| hybrid-rerank+expand | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 32 / 40ms |
| hybrid-cross-rerank | 1.00 | 1.00 | 0.97 | 1.00 | 1.00 | 724 / 1139ms |
| hybrid-cross-rerank+expand | 1.00 | 1.00 | 0.97 | 1.00 | 1.00 | 743 / 1161ms |
| multi-query | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 12 / 93ms |
| multi-query+expand | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 | 33 / 113ms |
| multi-query-cross-rerank | 1.00 | 1.00 | 0.97 | 1.00 | 1.00 | 729 / 853ms |
| multi-query-cross-rerank+expand | 1.00 | 1.00 | 0.97 | 1.00 | 1.00 | 753 / 877ms |

### 0.2 直接结论

1. **当前题集仍然存在明显天花板效应。** `hybrid-rerank`、`hybrid-rerank+expand`、`multi-query`、`multi-query+expand` 在 23 道 scored 题上全部满分，无法继续区分这些策略。
2. **cross-encoder 不是无条件收益。** 这次 `hybrid-cross-rerank` 和 `multi-query-cross-rerank` 的 Hit/Recall 仍为 1.00，但 MRR 从 1.00 降到 0.97，主要体现在 G 类 original query 的排序回退；同时 p95 延迟升到 853-1161ms。
3. **context expansion 当前测不出质量收益。** I 类在 `hybrid-rerank` 下已经 PointCov=1.00，`+expand` 没有提升，只增加延迟。
4. **multi-query 对弱 baseline 仍有一点信号。** A3（E∪F 类）里 `hybrid` MRR=0.92、`multi-query` MRR=1.00，Δ=+0.08，仍然是 4 个期望假设里唯一通过的一项。
5. **vector/hybrid baseline 还有诊断价值。** 它们在 F 类 MRR=0.83、G original MRR=0.75、I 类 MRR=0.00，能暴露词汇错配、多轮指代和跨块问题；但一旦进入 rerank/multi-query 层，现有题集太容易。

---

## 1. 现有测评怎么做

### 1.1 检索评测（核心）

**类比**：图书馆找书。用户问一个问题，系统从笔记库里找 top 5 段文本。事先标注好"这道题应该找到哪些笔记"，然后看检索结果有没有命中。

**流程**：

1. 准备 32 道"考题"（`docs/rag/eval/baseline-questions.json`），每道题写了：
   - `expectedNoteIds`：该命中的笔记 ID
   - `expectedChunkIds`：该命中的 chunk ID（更精确，可选）
   - `expectedAnswerPoints`：答案里应该包含的关键短语
   - `category`：题目类别（A-I / X）
2. 用 10 种检索策略分别跑一遍：`vector` / `hybrid` / `hybrid-rerank` / `hybrid-cross-rerank` / `multi-query` / `multi-query-cross-rerank` 以及各自的 `+expand` 变体
3. 对比每个策略的 5 个指标（`k=5`）：

| 指标 | 含义 |
|---|---|
| **Hit@5** | top 5 里有没有命中？至少命中 1 个 = 1.0，全没中 = 0.0 |
| **Recall@5** | top 5 里命中了几个期望笔记？命中 2/3 = 0.67 |
| **MRR** | 第一个命中排在第几位？排第 1 = 1.0，排第 2 = 0.5 |
| **AnsReady** | 命中正确来源 **且** 答案要点全覆盖 → 1.0 |
| **PointCov** | `expectedAnswerPoints` 中被 top 5 证据文本覆盖的比例 |

4. 按题目类别切片看 MRR：

| 类别 | 含义 | 题量 |
|---|---|---|
| A | 精确术语命中 | 3 |
| B | 语义类长查询 | 6 |
| C | 跨笔记场景 | 2 |
| D | 反例（应 miss） | 1 |
| E | 多子句长查询 | 3 |
| F | 词汇错配 / 同义术语 | 3 |
| G | 多轮指代（带 dialogHistory + rewrittenQuery） | 3 |
| H | 已独立单 query（防退化的 sanity check） | 1 |
| I | 跨块上下文 | 2 |
| X | 非知识库请求（不应触发搜索） | 8 |

5. 跑 4 个"期望假设"对比：
   - **A1**：cross-encoder 在 F 类是否有 MRR 提升
   - **A2**：query 改写在 G 类是否恢复 MRR
   - **A3**：multi-query 在 E∪F 类是否有提升
   - **A4**：context expansion 在 I 类是否提升 PointCov

**命令**：

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" npm run eval:rag:retrieval
```

默认跑全部 10 种 retriever。轻量跑可限制 retriever：

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
AIDOC_RAG_EVAL_RETRIEVERS=vector,hybrid,hybrid-rerank \
npm run eval:rag:retrieval
```

**产出**：
- 终端表格：每个 retriever 的 5 个指标 × 延迟 p50/p95
- `docs/rag/eval/latest-report.json`：完整原始报告
- `docs/rag/eval/latest-summary.md`：markdown 摘要

### 1.2 Agentic 评测

**对比两种模式**：

- **forced-rag**：不管用户问什么，都强制走 RAG 检索 → 生成回答
- **agentic**：让 LLM 自己决定要不要调 searchNotes 工具

**核心指标**：

- 工具调用率：正面问题是否调了工具？反面问题是否忍住没调？
- 证据命中率：调了工具后，拿到的证据是否包含正确笔记？
- 延迟：p50 / p95（agentic 因多轮调用，延迟更高）
- citation validation：引用 ID 是否合法

**命令**：`npm run eval:rag:agentic`（需要配置 LLM API）

### 1.3 推理性能评测

直接给 inference worker 发请求，测：

- 单条 embed / 批量 32 embed 的毫秒数
- 单次 rerank / 批量 20 rerank 的毫秒数
- cold start 耗时
- 4-way 并发 embed（batch on vs off）
- query cache hit 耗时

**命令**：`npm run eval:perf`

### 1.4 Rerank 一致性评测

验证"批量 rerank 20 条"和"逐条 rerank 再拼"两种方式的分数一致性：
- 分数 maxDiff < 1.0（v2-m3 q8 的容差，因 q8 量化舍入）
- 速度 speedup ≥ 1.0×

**命令**：`npm run eval:rerank-batch`

### 1.5 EP 自检参考值生成

用 CPU EP 跑 embed + rerank 的固定 fixture，输出参考向量 / logits，写入 `epSelfCheck.js`。用于 EP 切换后的一致性校验。

**命令**：`npm run eval:regen-ep-ref`

---

## 2. 覆盖度评分

### ✅ 基础骨架已覆盖

| RAG 评测维度 | 覆盖情况 | 具体体现 |
|---|---|---|
| **检索召回质量** | ✅ 良好 | Hit@k / Recall@k / MRR，10 种 retriever 横向对比 |
| **分场景切片** | ✅ 良好 | A-I / X 类题目，有 A1-A4 期望假设 |
| **证据就绪度** | ✅ 良好 | AnsReady + PointCov，不只看"找到没"还看 top-k 证据是否覆盖答案点 |
| **延迟** | ✅ 良好 | p50/p95/max，每条 retriever；本次复测清楚暴露 cross-rerank 的延迟成本 |
| **工具调用决策** | ✅ 有框架 | agentic vs forced-rag，正面/负面分开统计；本次未重跑 agentic，因为它依赖 LLM API |
| **推理性能基线** | ✅ 良好 | embed/rerank/cold start/cache 一应俱全 |
| **跨策略对比** | ⚠️ 框架有了，题集不够硬 | heuristic vs cross-encoder vs multi-query vs expansion 都能跑，但高阶策略已撞到满分天花板 |

### ⚠️ 覆盖但薄弱

| 维度 | 现状 | 缺口 |
|---|---|---|
| **生成质量评测** | 只有 AnsReady（证据关键词覆盖）和 citation validation（引用 ID 合法性） | 没有 LLM-as-judge 或人工评分的 **答案准确性**、**忠实性**、**幻觉率**。AnsReady 只验证"证据里有没有关键词"，不验证"生成答案是否正确" |
| **反例 / 负面测试** | X 类 8 题，但检索评测里标记为 unscored（不参与分数分母） | X 类更适合做 router / abstention 评测；当前还没有测 top-k 噪声比例，也没有 Precision / MAP / nDCG |
| **题集规模和难度** | 32 题（23 scored） | 数量偏小，而且对 rerank/multi-query 太容易。C=2、D=1、H=1、I=2，类别级方差很大 |
| **策略回退归因** | latest-summary 只有 aggregate 和 category MRR | 本次 cross-rerank MRR=0.97，但 summary 不直接列出是哪几题排序回退，需要查 `latest-report.json` |

### ❌ 未覆盖

| RAG 通用评测维度 | 重要性 | 缺失影响 | 补上难度 |
|---|---|---|---|
| **生成质量（Faithfulness / Hallucination）** | 🔴 高 | RAG 最终目标是答案质量，你不知道 LLM 是否基于证据回答、是否编造了内容。当前 AnsReady 只测"证据够不够"，不管答案对不对 | 中 — 可用 LLM-as-judge 自动评分，或人工标注 50 题的参考答案后做 ROUGE/BERTScore |
| **Precision / nDCG / MAP** | 🟡 中 | 当前只测 Recall（"该找的找没找到"），不测 Precision（"找来的有没有不该来的"）。当 top-k 里噪声多时无法量化 | 低 — 在现有 `retrievalMetrics.js` 里加 3 个指标即可，前提是为考题标注 relevance grade |
| **端到端评测（Question → Answer 评分）** | 🟡 中 | 用户最终体验是"答案好不好"，不是"检索准不准"。当前 agentic eval 只看 tool-call 和 evidence-hit，不评判最终回答质量 | 中 — 需要 LLM-as-judge 或人工评分框架 |
| **Reranker 模型横向对比** | 🟡 中 | 已能对比 heuristic rerank vs cross-rerank，但没有系统比较不同 cross-encoder 模型的 MRR 差异和延迟 trade-off | 低 — 改 manifest / model id 即可跑两组，但需要先造出一组让 heuristic 不满分的题集 |
| **Embedding 模型横向对比** | 🟢 低 | 只用 bge-m3，没有对比其他 embedding 模型的基线 | 低 — 同上 |
| **不同 chunking 策略对比** | 🟢 低 | 只有一种 chunker，如果将来做 parent-child 或 sliding window，缺少横向对比框架 | 低 — 框架已足够，只需加新 chunker 后重建索引 |
| **多轮对话端到端** | 🟡 中 | G 类只测了 query rewrite 的 MRR，没有测多轮上下文对最终生成答案的影响 | 高 — 需要更丰富的 dialogHistory fixture 和生成评分 |
| **Eval runner 可运维性** | 🟢 低 | 本次报告已写出后，Node 进程没有自然退出，需要手动终止挂起进程 | 低 — 检查 inference worker / LanceDB 句柄 shutdown，顺手降低 LanceDB trace 噪声 |

---

## 3. 当前最大问题：高阶策略天花板

当前 23 scored 题里，`hybrid-rerank` 已经达到：

| 指标 | 值 |
|---|---|
| Hit@5 | 1.00 |
| Recall@5 | 1.00 |
| MRR | 1.00 |
| AnsReady | 1.00 |
| PointCov | 1.00 |

同时 `multi-query` 也是全 1.00。这意味着现有题集对高阶策略的区分力不足：

- A1（cross-encoder lift on F）失败：`hybrid-rerank` F 类 MRR 已经 1.00，cross-encoder 无法提升。
- A2（rewrite recovery on G）失败：`hybrid-rerank` original / rewritten 都是 1.00，rewrite 恢复效果被天花板遮住。
- A3（multi-query lift on E∪F）通过：`hybrid` 0.92 → `multi-query` 1.00，仍有 +0.08 MRR 信号。
- A4（context expansion lift on I）失败：`hybrid-rerank` I 类 PointCov 已经 1.00，expansion 无法提升。

这次复测还新增了一个重要结论：**cross-rerank 在当前题集上没有质量收益，反而出现轻微 MRR 回退和显著延迟成本**。这不一定说明 cross-encoder 模型本身不好，更可能说明题集没有足够多 hard negative、语义改写、相似干扰项来体现它的价值。

要让测评有意义，需要：

1. **扩充 hard scored 题，而不只是堆数量。** 目标是让 `hybrid-rerank` 不再满分，尤其补 F / I / G / C。
2. **加入 distractor / hard negative。** 让 top-k 里出现看起来相关但实际不支持答案的笔记，以测试 Precision 和 nDCG。
3. **标注 relevance grade。** 仅有 `expectedNoteIds` 不够，需要区分强相关、部分相关、干扰项、错误来源。
4. **保留弱 baseline。** vector/hybrid 的失败分布能帮助确认新题是否真的更难。

---

## 4. 优先建议

按 ROI（投入产出比）排序：

| 优先级 | 行动 | 预期收益 | 工作量 |
|---|---|---|---|
| 🔴 P0 | 扩充 hard scored 题集，让 `hybrid-rerank` 不再满分 | 解锁天花板，让策略对比有意义 | 1-2 天 |
| 🔴 P0 | 加 Precision@k / nDCG@k / MAP，并为题目标 relevance grade | 量化"找来的有没有不该来的"，支撑 distractor 评测 | 半天到 1 天 |
| 🔴 P0 | 给 summary 增加 per-question wins/losses | 快速定位 cross-rerank 这类排序回退来自哪几题 | 半天 |
| 🟡 P1 | 把 X 类拆成 router / abstention eval | 单独衡量"该不该搜"、"搜了是否该拒答"，避免和 retrieval recall 混在一起 | 1 天 |
| 🟡 P1 | 加 LLM-as-judge 生成质量评测 | 补齐 RAG 半壁江山：答案是否忠实、是否有幻觉 | 2-3 天 |
| 🟡 P1 | 修 eval runner 收尾和日志噪声 | 避免报告写完后进程挂住，提升本地评测可重复性 | 半天 |
| 🟢 P2 | Reranker / embedding / chunking 横向对比 | 为换模型、换 chunker 提供数据 | 题集变难后再做 |

## 5. 修正后的总判断

当前 RAG eval 的工程骨架已经不错：能跑真实索引、能横向比较 10 条 retriever、能按类别切片、能输出延迟和答案点覆盖。但它现在更像一个"基础健康检查"，还不是一个能稳定驱动质量优化的评测体系。

最应该立刻做的不是继续加更复杂的 retriever，而是把题集和指标变硬：

1. 让高阶策略不再轻松满分。
2. 让错误证据和干扰项可计分。
3. 让最终生成答案进入评分闭环。

在这三点补齐之前，当前最可靠的产品判断是：`hybrid-rerank` 在现有题集上质量满分且延迟最低，`cross-rerank` 暂时不应因为"理论更强"而直接作为默认路线；它需要更难的 hard-negative 题集证明自己。
