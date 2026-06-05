# Evidence-Driven RAG Optimization 面试叙事

这份文档用于面试表达，不是论文式 benchmark 报告。核心目标是把项目讲成一条完整、可追问、可自圆其说的工程叙事：我不是简单接一个向量库，而是围绕真实笔记库建立了 RAG pipeline、eval 系统和数据驱动的优化闭环。

## 一句话定位

我在一个个人知识库笔记应用里实现并验证了一套 evidence-driven RAG pipeline：用 TipTap 结构化笔记切 chunk，结合 vector retrieval、BM25 keyword retrieval、RRF hybrid fusion、heuristic rerank 和 context expansion，并用真实 ObBase 笔记库构建 eval 来判断哪些优化应该进入默认链路，哪些只适合作为实验开关。

## 60 秒开场回答

这个项目不是单纯把笔记丢进向量库。我做的是一个可验证的个人知识库 RAG 系统。

最开始我用 pure vector recall 做 lower bound，在 117 篇真实 ObBase 笔记、2263 个 chunks、59 条 QA eval 上，full coverage 只有 4/59，mean coverage 0.157。这说明单纯 embedding 对个人笔记库不够，尤其是精确术语、标题结构、跨 chunk 答案点都会漏。

然后我把真实 app pipeline 跑起来：vector retrieval 和 BM25 keyword retrieval 并行召回，用 RRF 做 hybrid fusion，再做 heuristic rerank，最后用 context expansion 把命中的小 chunk 扩成可回答的上下文。这个 normalized baseline 达到 46/59 full coverage，mean coverage 0.822。

后续我没有盲目加功能，而是做了多组对照：deterministic query expansion、metadata catalog、source/title metadata retrieval、note-local expansion、note diversity。结果发现很多看起来合理的方案只救少数 case，但会伤害整体 top5，所以没有默认开启。最后保留的是有证据支撑的默认 pipeline、完整 stage diagnostics、embedding/index cache 和 eval reports。

## 项目为什么不是简单 RAG 套壳

普通 RAG demo 往往只证明“能搜到一些东西”。这个项目的重点是回答三个工程问题：

1. 默认 retrieval pipeline 是否真的比 pure vector 更好？
2. 如果答案没召回，是 vector、keyword、hybrid、rerank 还是 context expansion 哪一步出问题？
3. 一个看似合理的新策略到底是稳定收益，还是只在少数样本上碰巧有用？

所以我把系统拆成两条线：

- **线上默认 pipeline**：用户真正使用的 RAG 检索和上下文生成链路。
- **离线 eval pipeline**：用真实笔记库和自动生成的 QA 对默认链路做分阶段验证。

这个设计让优化不依赖感觉，而是能用同一批问题做前后对比。

## 默认 RAG Pipeline

当前默认链路可以概括为：

```text
TipTap note
  -> structure-aware chunking
  -> embedding index + keyword index
  -> vector retrieval
  -> BM25 keyword retrieval
  -> RRF hybrid fusion
  -> heuristic rerank
  -> section-level context expansion
  -> final evidence for answer generation
```

### 1. TipTap 结构化 chunking

笔记不是纯文本，而是 TipTap JSON 文档。chunking 阶段会保留：

- `noteId`
- `chunkId`
- `contentHash`
- `headingPath`
- `blockType`
- `source`
- `chunkIndex`

这样后续不仅能做向量检索，还能做 cache、定位、上下文扩展和 stage diagnostics。

这里的关键取舍是：小 chunk 负责“找得准”，context expansion 负责“给得全”。如果直接切大块，召回容易变钝；如果只返回小块，答案点经常不完整。

### 2. Vector Retrieval

vector retrieval 负责语义相似召回，适合处理用户自然语言问题和笔记表达不完全一致的情况。

但 eval 证明，pure vector 不是足够的默认方案。Phase 1 lower bound 在同一批 ObBase 数据上只有：

| 指标 | 结果 |
| --- | ---: |
| notes | 117 |
| chunks | 2263 |
| QA | 59 |
| top-k | 5 |
| full coverage | 4/59 |
| mean coverage | 0.157 |

这个结果说明：向量召回能提供基础语义能力，但在个人知识库里，精确术语、标题结构、列表答案、代码名和路径名都可能被漏掉。

### 3. BM25 Keyword Retrieval

keyword retrieval 用 BM25 补 vector 的短板，尤其是：

- 专有名词
- 英文代码符号
- 文件名、函数名、模型名
- 用户问题里和笔记原文高度一致的词

这不是为了替代 vector，而是为了降低纯 semantic search 对 embedding 的依赖。

### 4. RRF Hybrid Fusion

vector 和 keyword 的分数尺度不一致，不能简单加权。因此使用 Reciprocal Rank Fusion：

```text
score = sum(1 / (c + rank_i))
```

它的优点是实现简单、稳定，不需要先校准 vector distance 和 BM25 score 的绝对值。对个人知识库这种数据规模较小、分布会变化的场景，RRF 比手调权重更稳。

### 5. Heuristic Rerank

hybrid fusion 后再做 heuristic rerank，综合：

- RRF score
- vector similarity
- query-token overlap
- heading overlap
- exact phrase match

source/title overlap 和 note diversity 现在有实验开关，但默认不启用。原因是 eval 显示它们不是稳定收益，容易把粗粒度 metadata 当成强相关证据。

### 6. Context Expansion

最终回答不是只看命中的小 chunk，而是进行 section-level context expansion：

- 命中小 chunk 用于定位。
- 根据 `headingPath` 和 `chunkIndex` 找同 section / sibling subsection 的邻近上下文。
- 合并时做 overlap 去重。
- 用 token budget 控制最大上下文长度。

这是当前 pipeline 的关键收益点。stage diagnostics 显示，rerank@5 的 full coverage 是 28/59，而 final@5 能到 46/59，说明很多问题不是“完全没找对文档”，而是命中的小 chunk 不够完整，需要扩成可回答上下文。

## Eval 系统设计

Eval 的目标不是追求漂亮数字，而是让每次 RAG 改动都能回答：

- 有没有提升？
- 提升在哪一步？
- 有没有伤害其他样本？
- 这个策略应不应该默认开启？

### 数据来源

核心 eval 用真实 ObBase 笔记库：

| 项 | 数量 |
| --- | ---: |
| notes | 117 |
| chunks | 2263 |
| independent QA | 59 |
| top-k sweep | 5 / 10 / 20 |

这 59 条 QA 是当前默认 retrieval pipeline 的主要独立验证集。多份 variant report 都是在这同一批 59 条上重复跑，不应该叠加成几百条样本。

另外还有 agentic eval：

| Eval | 数量 | 作用 |
| --- | ---: | --- |
| agentic fixtures | 72 | 验证 router、abstention、answer quality、citation 等外围行为 |

agentic eval 支持整体应用行为判断，但不能完全等同于 retrieval core 的独立召回样本。

### 指标设计

这套 eval 主要看四类指标：

| 指标 | 含义 |
| --- | --- |
| `full coverage` | answerPoints 是否全部出现在最终 evidence 里 |
| `mean coverage` | answerPoints 平均覆盖率 |
| `sourceHit@k` | top-k 是否包含标准来源 note |
| `stage diagnostics` | vector / keyword / hybrid / rerank / final 每一步的召回情况 |

这里的关键是 `answerPoints`。它不是让 LLM 主观打分，而是把问题拆成若干必须命中的答案点，然后检查 evidence 是否覆盖这些点。这让 eval 更可复现，也更适合定位 retrieval 问题。

## 核心实验结果

### 1. Pure Vector Lower Bound

文件：

- `docs/rag/eval/obbase-recall-report.md`
- `docs/rag/eval/obbase-recall-report.json`

结果：

| 指标 | 值 |
| --- | ---: |
| full coverage | 4/59 |
| partial | 15 |
| miss | 40 |
| mean coverage | 0.157 |

结论：pure vector 不能作为默认方案，必须引入 hybrid retrieval 和上下文扩展。

### 2. Real Pipeline Normalized Baseline

文件：

- `docs/rag/eval/obbase-real-pipeline-report.normalized-baseline.md`
- `docs/rag/eval/obbase-real-pipeline-report.normalized-baseline.json`

结果：

| k | fullRate | mean coverage | sourceHit@k |
| ---: | ---: | ---: | ---: |
| 5 | 78.0% | 0.822 | 81.4% |
| 10 | 81.4% | 0.855 | 88.1% |
| 20 | 83.1% | 0.876 | 89.8% |

结论：完整 app pipeline 明显优于 pure vector lower bound。

### 3. Stage Diagnostics

同一份 baseline 里可以看到每个阶段的表现：

| stage | full@5 | mean@5 | sourceHit@5 |
| --- | ---: | ---: | ---: |
| vector | 20/59 | 0.537 | 78.0% |
| keyword | 24/59 | 0.523 | 72.9% |
| hybrid | 26/59 | 0.604 | 76.3% |
| rerank | 28/59 | 0.646 | 81.4% |
| final | 46/59 | 0.822 | 81.4% |

结论：瓶颈不只是第一步召回。很多 case 的 source note 已经进入候选，但最终答案点不完整，context expansion 对最终可回答性很关键。

### 4. Negative Experiments

这些实验的价值在于证明“不应该默认开启什么”。

| 实验 | 结果 | 结论 |
| --- | --- | --- |
| deterministic query with hints | 有提升但使用 sourceRel/answerPoints，不适合作为真实默认能力 |
| query-only deterministic expansion | 提升有限 |
| metadata catalog / metadata prior | 不稳定，不能默认进入主链路 |
| source/title metadata retrieval | 粗粒度信号会伤害 top5，不能默认开启 |
| note-local expansion | 46/59 到 47/59，收益太小，默认开启不划算 |
| note diversity | 43/59，负收益 |

面试时可以强调：我没有把所有能想到的 retrieval trick 都堆进去，而是用 eval 判断哪些应该默认开启，哪些只保留为实验开关。

## 面试叙事主线

可以按这个顺序讲：

### Step 1：问题定义

个人知识库 RAG 的难点不是“能不能搜”，而是：

- 笔记结构复杂，有标题、列表、代码块、表格。
- 用户问题经常是口语化的，和原文不完全一致。
- 答案可能分散在同一 section 的多个 chunks。
- 只看 top1 小 chunk 经常无法覆盖完整答案点。

### Step 2：基础方案

先做 TipTap chunking 和 vector index，建立最小可用 RAG。

### Step 3：发现 pure vector 不够

用真实 ObBase eval 证明 pure vector lower bound 只有 4/59 full coverage。

### Step 4：设计 hybrid retrieval

引入 BM25 keyword retrieval 补精确词，用 RRF 融合 vector 和 keyword，再用 heuristic rerank 排序。

### Step 5：发现“找准”和“答全”不是一回事

stage diagnostics 显示 rerank@5 只有 28/59，但 final@5 到 46/59。说明 context expansion 是必要的。

### Step 6：用负向实验收敛默认能力

metadata/source/title/note-local 等方案都测过，但没有稳定收益，所以没有默认开启。

### Step 7：形成工程闭环

最终产物不只是 RAG pipeline，还有：

- eval scripts
- reports
- stage diagnostics
- embedding cache
- metadata refresh safety
- regression-ready evidence set

## 面试官可能追问

### Q1：为什么不用纯向量检索？

因为 pure vector 在真实 ObBase eval 上 full coverage 只有 4/59。它对语义相似问题有用，但对精确术语、代码符号、标题结构和跨 chunk 答案点覆盖不稳定。所以我把 vector 当作一路召回，而不是唯一召回。

### Q2：为什么用 BM25？

BM25 补的是 vector 的精确匹配短板。个人笔记里很多信息是代码名、模型名、文件名、阶段名，这些词如果被 embedding 平滑掉，vector 可能排不上来。BM25 对这些词更敏感。

### Q3：为什么用 RRF，而不是直接加权？

vector distance 和 BM25 score 的分布不同，直接加权需要做 score calibration，而且容易随数据集变化失效。RRF 只依赖排名，对小规模个人知识库更稳，也更容易解释和调试。

### Q4：rerank 为什么不用 cross-encoder？

当前默认用 heuristic rerank，是因为本地应用要考虑速度、依赖和稳定性。cross-encoder 已经有接口和测试，但默认链路先用成本更低、可解释性更强的 heuristic rerank。后续可以在性能允许时接入 cross-encoder 做二阶段 rerank。

### Q5：context expansion 为什么重要？

小 chunk 适合检索，但不一定适合回答。很多问题的答案点分布在同一个 heading section 下多个 chunks。stage diagnostics 里 rerank@5 是 28/59，final@5 是 46/59，说明 context expansion 对 answer point coverage 有明显贡献。

### Q6：你怎么证明优化有效？

我不是只看主观回答，而是建立了真实笔记库 eval。每条问题都有 source note 和 answerPoints。评估时看 top-k 是否命中 source，以及最终 evidence 覆盖了多少 answerPoints。同时保留 vector、keyword、hybrid、rerank、final 每一步的 diagnostics。

### Q7：为什么 metadata/title retrieval 没有默认开启？

因为实测不是稳定收益。source/title/path 是粗粒度信号，容易把同一笔记里不相关 chunk 推上来，伤害 top5。这个实验说明 metadata 可以作为候选方向，但不能无条件进入默认 ranking。

### Q8：59 条 eval 会不会太少？

它不是大规模 benchmark，不能声称泛化到所有知识库。但它足够作为项目内部 regression set，支持架构取舍和负向实验筛选。下一步我会扩到 150-300 条，并按问题类型分层，比如精确术语、跨 chunk、标题结构、代码符号、长文总结等。

### Q9：这个项目最大的工程亮点是什么？

不是用了某个单点技术，而是建立了 evidence-driven optimization loop。每次 RAG 改动都能通过同一批真实问题比较效果，并且能定位问题发生在 retrieval、fusion、rerank 还是 context expansion。

### Q10：如果继续优化，你下一步做什么？

我会优先做三件事：

1. 扩大 eval 到 150-300 条，并做问题类型分层。
2. 建立 query-title/heading alias 的 gated prior，而不是粗暴 metadata retrieval。
3. 优化 context expansion 的读取和缓存，降低 eval 和线上延迟。

## 简历项目描述

可以放在简历里的版本：

> 构建个人知识库 RAG pipeline，支持 TipTap 结构化 chunking、vector retrieval、BM25 keyword retrieval、RRF hybrid fusion、heuristic rerank 与 section-level context expansion。基于 117 篇真实 ObBase 笔记构建 59 条 QA eval，设计 answer point coverage、sourceHit@k 和 stage diagnostics 指标，将 pure vector lower bound 的 full coverage 4/59 提升到 app pipeline 46/59，mean coverage 0.822；同时通过多组负向实验验证 metadata/source/title retrieval、note-local expansion 等方案不适合作为默认策略。

更偏工程的版本：

> 设计并实现 evidence-driven RAG eval 系统，支持真实笔记导入、断点续跑、embedding cache、分阶段 retrieval diagnostics 和报告归档。通过 vector / keyword / hybrid / rerank / final 分层诊断定位召回瓶颈，避免基于主观回答调参。

更偏算法/检索的版本：

> 实现 hybrid retrieval pipeline：结合 dense vector search 与 BM25 sparse retrieval，使用 RRF 融合多路候选，并通过 heuristic rerank 和 heading-aware context expansion 提升 answer point coverage。基于真实知识库 QA eval 做 ablation，对 metadata-aware retrieval、query expansion、note-local expansion 等策略进行对照验证。

## 不要过度包装的点

面试时不要这样说：

- “我做了大规模 RAG benchmark。”
- “我的方案已经证明泛化到所有知识库。”
- “metadata-aware retrieval 没用。”
- “59 条 eval 足够证明最终效果。”

更合理的说法是：

- “这是一个真实个人知识库上的 internal eval set。”
- “它足够支持项目级架构取舍，但还不是公开 benchmark 规模。”
- “metadata-aware retrieval 在我当前数据和默认 top5 目标下没有稳定收益，所以没有默认开启。”
- “后续会扩充样本规模并按问题类型分层。”

## 最终面试主张

这个项目最应该表达成：

> 我做的不是一个简单 RAG demo，而是一套围绕真实笔记库的 RAG 评测和优化系统。核心价值在于我能用数据解释为什么默认 pipeline 是 hybrid retrieval + rerank + context expansion，也能解释为什么一些看似高级的 metadata/query expansion 方案没有默认上线。

这条叙事能同时体现：

- RAG pipeline 设计能力
- retrieval / ranking 基础理解
- eval 指标设计能力
- 工程可观测性
- 负向实验意识
- 对项目边界和证据强度的诚实判断
