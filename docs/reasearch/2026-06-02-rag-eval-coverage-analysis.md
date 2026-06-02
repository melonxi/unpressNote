# RAG 测评体系覆盖度分析

> 日期：2026-06-02
> 最新质量复测：2026-06-02 08:26:53 CST（`2026-06-02T00:26:53.749Z`）
> 最新可运维性复测：2026-06-02 07:15 CST（LanceDB native 日志静音与 eval shutdown 修复后）
> 背景：当前项目已有 6 个 `eval:*` npm 入口、72 道 RAG golden questions、10 种 retriever 对比能力。本文基于 P0-A/B/C、BM25 keyword sidecar、以及 holdout/router/answerJudge 数据集扩展后的最新 hard-set 复测，分析测评怎么做、覆盖了什么、缺少什么。

---

## 0. 最新复测结论

本次先完成了 P0-C：把 `docs/rag/eval/baseline-questions.json` 从 32 题扩到 52 题，其中 hard slice 重点补 C/F/G/I，并给 16 道 scored hard 题加入 `relevanceJudgments` 与 hard negatives。随后继续把题集扩到 72 题：新增 20 道 `holdout` 验收题，补 C/F/G/I 各 4 道 hard positive，以及 4 道 X 类 router 题，其中 2 道是 `abstain-after-search`。新增字段包括 `evalSplit`、`evalObjectives`、`routerExpectation`、`answerJudge`。

`scripts/rag-eval-baseline.test.js` 现在固化两层门槛：第一层确保总题量 >=50，C>=6、F>=8、G>=7、I>=5，且至少 16 题有 relevance judgments、至少 12 题有 hard negatives；第二层确保总题量 >=72，holdout>=20、routerExpectation>=16、abstention>=2、answerJudge>=16，并覆盖 retrieval / noise / rewrite / expansion / router / abstention / answer-quality / citation-support objectives。

这次质量结论采用 hard-set fast eval：

```bash
AIDOC_RAG_EVAL_RETRIEVERS="vector,hybrid,hybrid-rerank,multi-query" \
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
npm run eval:rag:retrieval
```

脚本成功写出：

- `docs/rag/eval/latest-report.json`
- `docs/rag/eval/latest-summary.md`

随后补做了 eval runner 可运维性修复：`scripts/rag-eval-retrieval.js` 和 `scripts/rag-eval-agentic.js` 在加载 `@lancedb/lancedb` 之前默认设置 `LANCEDB_LOG=warn`、`LANCEDB_LOG_STYLE=never`，并用显式 shutdown guard 关闭 inference worker。再之后把 keyword 路从 FlexSearch strict query 换成 BM25 sidecar + CJK bigram + stopwords。72 题 fast eval 约 5.9 秒自然退出，日志 18 行 / 1.1KB，未检出 `TRACE` / `DEBUG` / `lance_encoding` / `datafusion`。

复测题集：72 题，其中 55 道 scored、17 道 unscored。

### 0.1 Overall 结果

| retriever | Hit@5 | Recall@5 | Precision@5 | nDCG@5 | MAP@5 | MRR | AnsReady | PointCov | p50/p95 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| vector | 0.91 | 0.80 | 0.31 | 0.73 | 0.66 | 0.77 | 0.78 | 0.86 | 3 / 4ms |
| hybrid | 1.00 | 0.95 | 0.37 | 0.86 | 0.80 | 0.91 | 0.96 | 0.99 | 3 / 4ms |
| hybrid-rerank | 1.00 | 0.95 | 0.37 | 0.89 | 0.84 | 0.91 | 0.96 | 0.99 | 3 / 4ms |
| multi-query | 1.00 | 0.96 | 0.37 | 0.92 | 0.87 | 0.95 | 0.98 | 0.99 | 4 / 47ms |

### 0.2 直接结论

1. **holdout 扩集继续打破 easy-set 天花板。** 72 题后 `hybrid-rerank` overall MRR=0.91，不再高于 `hybrid`；新增 C/F/G/I 题把排序回退和 query expansion 收益暴露得更明显。
2. **BM25 keyword 路的收益更稳。** `vector -> hybrid` 带来 Hit +0.09、Recall +0.15、MRR +0.14、nDCG +0.13、MAP +0.14；wins 从 9 继续增加到 15，both-miss 仍为 0。
3. **heuristic rerank 是混合结果上的排序器，不是无条件增强器。** 它提升 overall nDCG/MAP（+0.03/+0.04），但 MRR 持平；I 类从 hybrid 0.69 提到 0.94，F 类却从 hybrid 0.90 降到 0.81。
4. **G 类 query rewrite 信号更强。** `hybrid-rerank` 的 G original MRR=0.89，rewritten MRR=1.00，A2 增益扩大到 +0.11。
5. **multi-query 在 72 题上开始过 A3，但仍不宜直接默认全开。** overall 相比 `hybrid-rerank` 提升 nDCG/MAP/MRR（+0.03/+0.03/+0.03），F 类 MRR 从 0.81 恢复到 0.92；代价是 p95 从 4ms 到 47ms，且仍依赖 hand-authored `expandedQueries`。
6. **vector 与 hybrid 不再等价。** 之前等价的根因是 keyword retriever 对长自然语言 query 空召回；BM25 sidecar 修复后，keyword 路持续改写 top-k 排序，尤其 I/G/C/F holdout 题收益明显。
7. **router / answer judge 的数据层已落地，但 gate 还没完成。** `routerExpectation` 与 `answerJudge` 已经进 fixture 和 schema；下一步要让 agentic eval 消费这些字段，产出 router accuracy、abstention accuracy、correctness / faithfulness / citation support。
8. **eval runner 的 LanceDB trace 与进程不退出已修复。** 之前默认 runner 会被 native trace 洪水拖到几十 MB 日志，并在 report 写完后挂住；现在 fast hard-set run 可安静完成并自然退出。full 10 retriever gate 仍需单独复测 cross-encoder 权重与延迟预算。

---

## 1. 现有测评怎么做

### 1.1 检索评测（核心）

**类比**：图书馆找书。用户问一个问题，系统从笔记库里找 top 5 段文本。事先标注好“这道题应该找到哪些笔记 / chunk / 证据等级”，然后看检索结果有没有命中、排第几、噪声多不多、证据是否足够回答。

**流程**：

1. 准备 72 道考题（`docs/rag/eval/baseline-questions.json`），每道题可写：
   - `expectedNoteIds`：该命中的笔记 ID
   - `expectedChunkIds`：该命中的 chunk ID
   - `expectedAnswerPoints`：答案里应该包含的关键短语
   - `relevanceJudgments`：grade 0-3 的强/弱相关与 hard negative 标注
   - `hardNegativeNoteIds` / `hardNegativeChunkIds`：显式干扰项
   - `category`：题目类别（A-I / X）
   - `evalSplit` / `evalObjectives`：dev/holdout 与这题服务的 gate
   - `routerExpectation`：该不该搜、该不该基于笔记回答、搜不到该不该拒答
   - `answerJudge`：参考答案、必须覆盖事实、禁止幻觉和 citation support 要求
2. 用检索策略跑一遍。默认支持 10 条：`vector` / `hybrid` / `hybrid-rerank` / `hybrid-cross-rerank` / `multi-query` / `multi-query-cross-rerank` 以及各自的 `+expand` 变体。
3. 对比 top-k 指标（`k=5`）：

| 指标 | 含义 |
|---|---|
| **Hit@5** | top 5 里是否至少命中 1 个正相关证据 |
| **Recall@5** | top 5 覆盖了多少期望正相关证据 |
| **Precision@5** | top 5 中有多少比例是正相关证据 |
| **nDCG@5** | 高 grade 证据是否排在更前面 |
| **MAP@5** | 多个正相关证据的排序质量 |
| **MRR** | 第一个正相关证据排在第几位 |
| **AnsReady** | 命中正确来源且答案要点全覆盖 |
| **PointCov** | `expectedAnswerPoints` 被 top 5 证据文本覆盖的比例 |

4. 按题目类别切片看指标：

| 类别 | 含义 | 题量 |
|---|---|---:|
| A | 精确术语命中 | 3 |
| B | 语义类长查询 | 6 |
| C | 跨笔记场景 | 10 |
| D | 反例（应 miss） | 1 |
| E | 多子句长查询 | 3 |
| F | 词汇错配 / 同义术语 | 12 |
| G | 多轮指代（带 dialogHistory + rewrittenQuery） | 11 |
| H | 已独立单 query（防退化 sanity check） | 1 |
| I | 跨块上下文 | 9 |
| X | 非知识库请求 / abstention | 16 |

5. 跑 4 个期望假设：
   - **A1**：cross-encoder 在 F 类是否提升 MRR
   - **A2**：query 改写在 G 类是否恢复 MRR
   - **A3**：multi-query 在 E∪F 类是否有提升
   - **A4**：context expansion 在 I 类是否提升 PointCov

**命令**：

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" npm run eval:rag:retrieval
```

轻量跑可限制 retriever：

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
AIDOC_RAG_EVAL_RETRIEVERS=vector,hybrid,hybrid-rerank,multi-query \
npm run eval:rag:retrieval
```

**产出**：

- 终端表格：每个 retriever 的指标 × 延迟 p50/p95
- `docs/rag/eval/latest-report.json`：完整原始报告
- `docs/rag/eval/latest-summary.md`：markdown 摘要

### 1.2 Agentic 评测

当前 agentic eval 已有框架，但还偏工具调用层：

- **forced-rag**：不管用户问什么，都强制走 RAG 检索
- **agentic**：让 LLM 自己决定要不要调 `searchNotes`

核心指标：

- 工具调用率：正面问题是否调工具，负面问题是否忍住
- 证据命中率：调工具后是否拿到正确笔记
- citation validation：引用 ID 是否合法
- 延迟：p50 / p95

缺口：题集已有 `answerJudge` 标注，但 runner 还没有 LLM-as-judge 评最终回答的 correctness / faithfulness / citation support。

### 1.3 推理与模型性能评测

已有 `npm run eval:perf`、`npm run eval:rerank-batch`、`npm run eval:regen-ep-ref`：

- embed / rerank / cold start / cache / 并发性能
- 批量 rerank 与逐条 rerank 的一致性和 speedup
- EP 自检参考值生成

这部分已经是工程化基线，但还没有与 retrieval hard-set 结果联动成趋势报告。

---

## 2. 覆盖度评分

### ✅ 已覆盖且变强

| RAG 评测维度 | 覆盖情况 | 具体体现 |
|---|---|---|
| **检索召回质量** | ✅ 良好 | Hit@k / Recall@k / MRR，真实 LanceDB index，支持 BM25 keyword + vector 多 retriever 横向对比 |
| **噪声与排序质量** | ✅ 已补齐 | Precision@5 / nDCG@5 / MAP@5 已加入，P0-C hard 题开始使用 graded relevance 和 hard negatives；BM25 后能观察 keyword 排序收益与回退 |
| **分场景切片** | ✅ 良好 | A-I / X 类题目，C/F/G/I 已扩 hard set，并有 20 道 holdout 验收题 |
| **证据就绪度** | ✅ 良好 | AnsReady + PointCov，不只看“找到没”，还看 top-k 证据是否覆盖答案点 |
| **per-question 归因** | ✅ 已补齐 | latest-summary 有 top wins/losses，可直接定位 `rag-038` 这类排序回退 |
| **延迟** | ✅ 良好 | p50/p95/max，每条 retriever；能暴露 multi-query 和 cross-rerank 成本 |
| **推理性能基线** | ✅ 良好 | embed/rerank/cold start/cache/EP 自检一应俱全 |

### ⚠️ 覆盖但薄弱

| 维度 | 现状 | 缺口 |
|---|---|---|
| **生成质量评测** | 已有 `answerJudge` 标注、AnsReady 和 citation validation | 还没有 LLM-as-judge 或人工评分 runner 产出答案准确性、忠实性、幻觉率 |
| **工具调用决策** | 已有 `routerExpectation` 标注，agentic vs forced-rag 有框架 | 还没有独立 router / abstention accuracy gate |
| **cross-rerank / expand hard-set gate** | 默认 runner 支持 10 retriever | LanceDB trace 与 shutdown 已修；仍要补 full 10 复测、cross-encoder 权重检查和 CI 时间预算 |
| **题集规模** | 72 题已能打破天花板，含 20 道 holdout | 仍是 seed-note 小宇宙；需要更多真实用户笔记、更多同标题/同概念 distractors |
| **模型/配置横向对比** | 可通过 env 和 manifest 切换 | 没有固化成一键矩阵：embedding model、reranker model、chunking 策略、topK |

### ❌ 未覆盖

| RAG 通用评测维度 | 重要性 | 缺失影响 | 补上难度 |
|---|---|---|---|
| **端到端答案质量 runner（Correctness / Faithfulness / Hallucination）** | 🔴 高 | 已有标注但还不知道 LLM 是否真的基于证据回答、是否编造内容 | 中 |
| **Router / Abstention 独立 runner** | 🔴 高 | 已有标注但还没有工具调用决策 gate | 中 |
| **CI / nightly gate 与趋势报告** | 🟡 中 | 无法发现质量漂移，报告仍像一次性脚本产物 | 中 |
| **模型与 chunking 矩阵评测** | 🟡 中 | 无法量化换模型、换 chunker 的质量/延迟 trade-off | 中 |
| **多轮对话端到端** | 🟡 中 | G 类只测 rewrite/retrieval，没有测最终多轮回答质量 | 高 |

---

## 3. 72 题 holdout 后的瓶颈判断

旧 32 题让 `hybrid-rerank` 全满分；52 题 hard set 后 BM25 价值显形；72 题 holdout 后，质量瓶颈进一步集中到 rerank 和端到端 judge：

| 切片 | 现象 | 判断 |
|---|---|---|
| F 词汇错配 | `hybrid` MRR=0.90，`hybrid-rerank` MRR=0.81，`multi-query` MRR=0.92 | BM25 keyword 能救词汇错配；heuristic rerank 是当前 F 类主要回退来源，multi-query 能部分恢复 |
| G 多轮指代 | original MRR=0.89，rewritten MRR=1.00 | query rewrite 有效，但还需要端到端多轮答案 judge |
| I 跨块上下文 | vector MRR=0.23，hybrid MRR=0.69，hybrid-rerank MRR=0.94 | BM25 先把相关 parent-child chunk 拉进 top5，rerank 再做排序修正 |
| C 跨笔记 | `hybrid` MRR=1.00，`hybrid-rerank` MRR=0.90，`multi-query` MRR=0.95 | 主证据能召回，但 heuristic rerank 在跨笔记合成上也会回退 |
| E 多子句 | 全部 1.00 | 当前 E 类仍偏简单，multi-query 的价值被低估或题目不够硬 |

具体失败例子：

- `rag-031` / `rag-032` / `rag-046` / `rag-047` / `rag-048` / `rag-065` / `rag-066` / `rag-067`：BM25 hybrid 在 I 类把 parent-child / 邻块证据拉进 top5，是本轮 `vector -> hybrid` 最大收益来源。
- `rag-056`：跨 hybrid RRF + small-to-big 的 C 类 holdout，vector 能命中但证据不完整，hybrid 提升 recall / nDCG / MAP。
- `rag-058`：F 类 holdout 上 `multi-query` 相比 `hybrid-rerank` 有明显恢复，说明 query expansion 对口语错配有价值。
- `rag-064`：G 类 holdout 上 keyword + rewritten context 帮助明显，说明多轮指代与精确术语会交织出现。
- `rag-020`：G 类 original query 从 vector 到 hybrid 有明显 MRR 提升，说明 keyword 能补多轮指代里残留的术语信号。
- `rag-038`：问“搜索不是只靠语义猜，还要照顾代码词和配置词”，`hybrid-rerank` MRR 从 hybrid 的 1.00 降到 0.50，说明 heuristic rerank 会把相似配置/模型证据排到 hybrid 证据前。

这意味着：当前 RAG 的第一阶段混合召回已经明显改善，下一层瓶颈转向 **heuristic rerank 的 hard negative 排序、端到端答案质量、以及 query expansion 的稳定收益**。

---

## 4. 优先建议

已完成：

| 优先级 | 行动 | 状态 |
|---|---|---|
| P0-A | Precision@k / nDCG@k / MAP + graded relevance schema | ✅ 完成 |
| P0-B | summary 增加 per-question wins/losses | ✅ 完成 |
| P0-C | 扩 hard golden set，重点 F/G/I/C 和 distractors | ✅ 完成，52 题 hard set 已打破满分天花板 |
| P1-C | 修 full eval 的 LanceDB trace、进程不退出、report 写完后 shutdown | ✅ 完成 runner 修复；fast hard-set run 已验证日志 18 行 / 1.1KB、自然退出 |
| P1-D | BM25 keyword sidecar + CJK bigram stopwords | ✅ 完成；72 题 fast hard-set `vector -> hybrid` Recall +0.15、MRR +0.14 |
| P1-E | 扩 holdout / router / answerJudge 验证集 | ✅ 完成；72 题含 20 holdout、20 routerExpectation、2 abstention、16 answerJudge |

下一步按 ROI 排序：

| 优先级 | 行动 | 预期收益 |
|---|---|---|
| 🔴 P1-A | 让 agentic eval 消费 `routerExpectation`，产出 router / abstention accuracy | 单独衡量“该不该搜”“搜不到该不该拒答”，不再混在 retrieval recall 里 |
| 🔴 P1-B | 让 agentic eval 消费 `answerJudge`，增加答案质量 judge | 补齐 correctness / faithfulness / citation support，真正测端到端 RAG |
| 🟡 P1-F | full 10 retriever hard-set 复测 cross-rerank 与 expand | 在 BM25 hybrid + 72 题 holdout 基础上重新判断 `cross-rerank` / `+expand` 是否值得进入默认路线 |
| 🟡 P2 | CI/nightly gate、趋势报告、模型/chunking 横向对比 | 把 eval 从脚本变成上线门禁 |
| 🟢 P2 | 继续扩真实用户 hard negatives | 提升 F/C/G/I 的统计稳定性，降低 seed-note 小样本偏差 |

## 5. 修正后的总判断

当前 RAG eval 的工程骨架已经从“基础健康检查”升级到“能暴露检索瓶颈的 hard-set eval 雏形”：

- 它能跑真实索引、横向比较 retriever、按类别切片、输出延迟和答案点覆盖。
- P0-A/B/C 后，它也能惩罚噪声证据、看 graded ranking，并定位具体失败题。
- 最新 72 题复测已经证明 `hybrid-rerank` 不再满分，BM25 keyword 已经让 `hybrid` 摆脱 vector 等价问题；后续瓶颈集中在 F/C 类 heuristic rerank hard negatives、G 类 rewrite 端到端质量、I 类 expansion full-run 稳定复测，以及 router/answerJudge runner 落地。

但它还不是工业级上线门禁。要到工业级，至少还需要 router/abstention runner、端到端答案 judge runner、full 10 hard-set 复测、趋势报告和模型/chunking 矩阵。当前最可靠的产品判断是：`hybrid-rerank` 仍是默认路线候选，但它不是无条件优于 `hybrid`；`multi-query` 在 72 题上有更清楚的排序收益，尤其 F 类恢复明显，但默认开启前仍要看真实 query expansion 成本；`cross-rerank` 和 `+expand` 必须重新跑 full hard-set，不能只凭理论切默认。
