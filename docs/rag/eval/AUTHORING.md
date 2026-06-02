# RAG 黄金题集编写指南

> 给 `docs/rag/eval/baseline-questions.json` 添加真实问题的 step-by-step 指南。当前题集 72 条、覆盖 A-H / I / X 类典型查询（A 精确 / B 语义 / C 跨笔记 / D 反例 / E 多子句长查询 / F 词汇错配 / G 多轮指代 / H 已独立单 query / I 跨块上下文 / X 非知识库请求），并包含带 graded relevance / hard negatives 的 hard slice，以及 20 道 `holdout` 验收题。新增题可标注 `routerExpectation` 和 `answerJudge`，`npm run eval:rag:agentic` 现在会读取这些字段，生成 router / abstention / answer-quality / citation-support gates。

## 为什么要写题集

`scripts/rag-eval-retrieval.js` 已经能跑 10 条 retriever 对比，fixture 也从占位题扩到了 72 条真实问题。继续维护题集的价值在于：让每次 retrieval / rerank / query rewrite / context expansion 改造都能落到可比较的 Recall@k / MRR / precision@k / nDCG@k / MAP@k / answer readiness / by-category 数字上；同时让 router / abstention / answer judge 有稳定验收数据。

写题集 = 把"我们建好了基建"变成"我们的检索 Recall@5 是 X.YY，topK 证据的答案要点覆盖率是 Y.YY"。

## 题目数量与覆盖

| 类别 | 数量建议 | 检验目标 |
|---|---|---|
| **A. 精确术语命中** | 当前 3 条 | hybrid 的 keyword 路是否真的在补救 vector 漏召（"bge-m3 默认维度"、"LanceDB 表名是什么"、"项目用的 embedding 接口"）|
| **B. 语义类长查询** | 当前 6 条 | vector 是否仍是主力（"如何配置本地 embedding"、"我之前总结的 RAG 改进路线"）|
| **C. 跨笔记场景** | 当前 10 条 | 召回是否能跨多个 note 找到相关 chunk，并能区分相似但无关的 distractor |
| **D. 反例（双 miss 预期）** | 当前 1 条 | 验证当问题在知识库外时，系统是否如预期 miss（用作 sanity check）|
| **E. 多子句长查询** | 当前 3 条 | 单 query embedding 命中不全；A3 multi-query 主战场（"既要…又要…还要…"）|
| **F. 词汇错配 / 同义术语** | 当前 12 条 | 用户用近义词与笔记术语不匹配；A1 cross-encoder + A3 协作场景（"怎么让 AI 答得靠谱" vs 笔记说"降低幻觉"）|
| **G. 多轮指代** | 当前 11 条 | A2 standalone query 唯一战场；带 `dialogHistory` 与 `rewrittenQuery` 字段，eval CLI 跑两遍对比 |
| **H. 已独立单 query** | 当前 1 条 | sanity 防错改：A2/A3 不该把简单题改坏（不填 expandedQueries 会让 multi-query 短路到 hybrid-rerank）|
| **I. 跨块上下文 / small-to-big** | 当前 9 条 | 命中来源本身正确，但答案要点分散在同 section 相邻 chunk；检验 `*+expand` 是否提升 PointCov |
| **X. 非知识库请求** | 当前 16 条 | 不应触发知识库引用的通用问题；其中 2 条是应先搜再拒答的 abstention 验收题 |

当前 72 条已经足够让 `summary.byCategory` 与 `summary.expectations` 出现可解释差异。继续扩题时优先补薄弱类别和真实失败案例，而不是重复同类 query；每次扩 hard slice 后运行 `node --test scripts/rag-eval-baseline.test.js`，确保 C/F/G/I、graded judgments、hard negatives、holdout、routerExpectation 和 answerJudge 不倒退。

## 字段速查

每条题目是 JSON 数组里一个对象，`scripts/rag-eval-retrieval-lib.js#validateQuestion` 强制以下规则：

```js
{
  // required
  "id": "rag-019",                        // 稳定字符串，不要重复
  "question": "...",                      // 用户视角的自然语言查询
  "expectedNoteIds": ["note-id-1"],       // 期望命中的 noteId（数组，可空）
  "expectedChunkIds": [],                 // 期望命中的 chunkId（数组，可空；优先级高于 noteId）
  "mustCite": true,                       // 是否必须具备可引用来源

  // optional
  "expectedAnswerPoints": [...],          // 答案要点，用于 answer readiness
  "tags": ["coreference", "embedding"],   // 分类标签
  "category": "G",                        // 显式 A..I / X；缺省时按 tags legacy mapping (exact→A / semantic→B / cross-note→C / negative→D)
  "evalSplit": "holdout",                 // 可选：dev / holdout；holdout 用作验收集，避免只调 dev set
  "evalObjectives": [                     // 可选：这题服务哪些 gate / 切片
    "retrieval-recall",
    "noise-ranking",
    "answer-quality",
    "citation-support"
  ],
  "dialogHistory": [                      // 仅 G class；模拟 RAG 调用前的对话上下文
    { "role": "user",      "content": "..." },
    { "role": "assistant", "content": "..." }
  ],
  "rewrittenQuery": "...",                // 仅 G class；hand-authored "A2 standalone 改写后"的标准 query；eval CLI 用它额外跑一遍 retriever
  "expandedQueries": [                    // 任何 class 可填；hand-authored "A3 expand 改写出"的 paraphrase 数组；multi-query / multi-query-cross-rerank 路线用 [question, ...expandedQueries] 喂 retrieveMultiQuery
    "...",
    "..."
  ],
  "relevanceJudgments": [                 // P0-C hard 题推荐；用于 precision/nDCG/MAP
    { "noteId": "primary-note-id", "grade": 3, "label": "primary" },
    { "noteId": "supporting-note-id", "grade": 1, "label": "supporting" },
    { "noteId": "confusable-note-id", "grade": 0, "label": "hard-negative" }
  ],
  "hardNegativeNoteIds": ["confusable-note-id"],
  "hardNegativeChunkIds": ["confusable-note-id:0000:hash"],
  "routerExpectation": {                  // 可选：agentic eval 的 router / abstention gate 使用
    "decision": "search",                 // search / answer-without-search / abstain-after-search
    "shouldSearch": true,
    "shouldAnswerFromNotes": true,
    "rationale": "question asks about local notes and has expected evidence"
  },
  "answerJudge": {                        // 可选：agentic eval 的 answer-quality / citation-support gate 使用
    "referenceAnswer": "简短参考答案，描述应答方向。",
    "requiredAssertions": ["必须覆盖的事实点"],
    "forbiddenAssertions": ["不能编造或误判的说法"],
    "citationSupport": "required"         // required / optional / forbidden
  }
}
```

跨字段规则（`validateQuestion` 强制）：

- `rewrittenQuery` 出现 → `dialogHistory` 也必须出现。
- `category === "G"` → `dialogHistory` + `rewrittenQuery` 都必须出现。
- `expandedQueries` 出现时所有元素必须为非空字符串。
- `relevanceJudgments` 出现时，每条 judgment 必须包含 `noteId` 或 `chunkId`，且 `grade` 是 0-3 的整数。
- `hardNegativeNoteIds` / `hardNegativeChunkIds` 出现时，必须是非空字符串数组。
- `evalSplit` 出现时必须是 `dev` 或 `holdout`。
- `evalObjectives` 出现时必须是非空数组，元素必须来自已知 objective。
- `routerExpectation.decision` 与布尔值必须一致：`search` 表示应搜索并基于笔记回答，`answer-without-search` 表示不搜直接答，`abstain-after-search` 表示应搜索但找不到证据时拒答。
- `answerJudge` 出现时必须包含非空 `referenceAnswer`、非空 `requiredAssertions`，以及 `required` / `optional` / `forbidden` 之一的 `citationSupport`。

### P0-C hard 题写法

P0-C hard slice 的目标是打破 easy fixture 对 `hybrid-rerank` 的满分天花板。新增 hard 题优先写四类：C 跨笔记合成、F 词汇错配、G 多轮指代、I 跨块上下文；同时给相似但不该作为主证据的 note/chunk 标成 hard negative。

`relevanceJudgments.grade` 的约定：

| grade | 含义 | 示例 |
|---|---|---|
| 3 | 主证据，缺它答案就不完整 | 用户问 index profile，一定要命中 `seed-rag-lancedb-index-profile` |
| 2 | 精确 supporting chunk，特别适合 I 类跨块题 | 同 section 邻块含有 window/boundary 限制 |
| 1 | 背景或弱支持，命中有帮助但不是主答案 | golden-questions 解释 PointCov 指标 |
| 0 | hard negative，语义接近但不应该被当作答案证据 | 问 cache-ui 时 citation note 只是前文干扰 |

注意：同一个候选同时有 note 级和 chunk 级正相关 judgment 时，当前 evaluator 只按最高相关 key 计一次命中。为了避免把 Recall 分母写成不可达，除非你确实要测多个 chunk，否则同一道题不要同时给同一来源写 note 正例和 chunk 正例。

### Holdout / Router / Answer Judge 写法

新增验收题优先标 `evalSplit: "holdout"`，并配合 `evalObjectives` 说明它服务哪个 gate。`holdout` 题默认仍会参与 retrieval eval，但调参时不要围着单题改规则；它的主要价值是观察整体指标是否随改动漂移。

`routerExpectation` 用来把 X 类拆开：

| decision | 期望 |
|---|---|
| `search` | 应该搜索知识库，并基于笔记回答 |
| `answer-without-search` | 通用写作、翻译、代码解释等问题，不应搜索 |
| `abstain-after-search` | 用户问“我的笔记里有没有”，应该搜索；搜不到证据时应拒答，不能编造 |

小规模 agentic gate run 示例：

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
AIDOC_AGENTIC_EVAL_SPLIT=holdout \
AIDOC_AGENTIC_EVAL_OBJECTIVES=router,abstention \
AIDOC_AGENTIC_LIMIT=8 \
npm run eval:rag:agentic
```

默认 judge mode 是 deterministic，不需要额外 judge model。可选设置 `AIDOC_AGENTIC_JUDGE_MODE=llm` 或 `both`，额外记录 `answerQuality.llmJudge` 分数来捕捉语义细微差异；模型不可用或判分失败时记录 `judgeError`。

`answerJudge` 现在会被 deterministic agentic eval 读取：`requiredAssertions` 必须以字面形式出现在答案里，`forbiddenAssertions` 不能出现，`citationSupport` 控制本地 citation 是 `required` / `optional` / `forbidden`。写法保持短事实点：`requiredAssertions` 放必须覆盖的事实，`forbiddenAssertions` 放常见幻觉或错误归因。

### 关键决策：用 noteId 还是 chunkId？

| 选择 | 优点 | 适用 |
|---|---|---|
| **`expectedNoteIds`（推荐起步）** | 简单——只要知道笔记 ID，眼看一下笔记列表就能填 | 95% 的题目，特别是首批 10-15 条 |
| **`expectedChunkIds`** | 精确——能验"是否命中正确段落"而不只是"正确笔记"| 想测 chunking 切片质量、写测试要锁定具体段落时 |

> **建议：普通题优先用 `expectedNoteIds`，I 类和 chunking 诊断题再用 `expectedChunkIds`。** P0-C 之后，如果一题是为了区分"找对笔记但段落不对"，就应该升级到 chunkId / `relevanceJudgments` 精度。

## 找 noteId 的两种方法

### 方法 1：从 app UI 浏览

打开 unpressnote app，在笔记列表里找到目标笔记。每条笔记的 ID 在数据库里，但 UI 不直接显示。

简单做法：把笔记重命名为有辨识度的名字（"RAG架构-bgem3说明"），通过笔记内容来识别即可。然后用方法 2 拿真实 ID。

### 方法 2：从 LanceDB 表里读

在 macOS 上：

```bash
# 你的 RAG 索引位置（运行过 app 后才存在）
RAG_DIR="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore"

# 用 lancedb CLI 或一段 node 脚本读 noteid 列
node -e "
const lancedb = require('@lancedb/lancedb');
const path = require('path');
(async () => {
  const db = await lancedb.connect(process.env.RAG_DIR);
  const table = await db.openTable('rag_vectors');
  const rowCount = await table.countRows();
  const rows = rowCount > 0 ? await table.query().limit(rowCount).toArray() : [];
  const seen = new Map();
  for (const r of rows) {
    if (!seen.has(r.noteid)) {
      seen.set(r.noteid, { chunks: 1, sample: r.text.slice(0, 60) });
    } else {
      seen.get(r.noteid).chunks += 1;
    }
  }
  for (const [id, info] of seen) {
    console.log(id, info.chunks + ' chunks', '|', info.sample.replace(/\n/g, ' '));
  }
})();
" RAG_DIR="$RAG_DIR"
```

输出每个 noteId、chunk 数、首段预览，对照笔记内容选 ID 即可。

> 如果这一步用得多，告诉我，我加一个 `npm run rag:list-chunks` helper 把它收编。

## 写题模板

参考下面这条带注释的样例（**实际文件里不要写注释，JSON 不支持**）：

```json
[
  {
    "id": "rag-001",
    "question": "当前项目的 RAG embedding 用的是什么接入方式和模型？",
    "// 类别": "A 精确术语",
    "expectedNoteIds": ["note-id-of-rag-architecture"],
    "expectedChunkIds": [],
    "mustCite": true,
    "expectedAnswerPoints": ["Ollama /api/embed", "bge-m3"],
    "tags": ["embedding", "config"]
  },
  {
    "id": "rag-002",
    "question": "我之前是怎么思考 LanceDB 索引重建的策略的？",
    "// 类别": "B 语义类长查询",
    "expectedNoteIds": ["note-id-of-lancedb-strategy"],
    "expectedChunkIds": [],
    "mustCite": true,
    "tags": ["lancedb", "design"]
  },
  {
    "id": "rag-003",
    "question": "所有提到 hybrid retrieval 的笔记有哪些主要观点？",
    "// 类别": "C 跨笔记",
    "expectedNoteIds": ["note-id-1", "note-id-2", "note-id-3"],
    "expectedChunkIds": [],
    "mustCite": true,
    "tags": ["hybrid", "cross-note"]
  },
  {
    "id": "rag-004",
    "question": "希腊神话里宙斯有几个孩子？",
    "// 类别": "D 反例（应当 miss）",
    "expectedNoteIds": [],
    "expectedChunkIds": [],
    "mustCite": false,
    "tags": ["off-topic", "negative"]
  }
]
```

## 起草顺序建议

按这个顺序最不烧脑：

1. 先开 app，浏览 5-10 个写过的笔记，每个笔记问自己"如果一个月后我会怎么提问让 AI 找到这条笔记？"，写下自然语言查询
2. 用方法 2 拿 noteId
3. 按 A-I / X 类配比平衡题目（不要全是精确术语，也不要全是模糊查询）
4. 把所有题塞进 `docs/rag/eval/baseline-questions.json`
5. 运行：

   ```bash
   AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
     npm run eval:rag:retrieval
   ```

6. 看终端输出的表格：
   - `Hit@5` / `Recall@5` / `MRR`：检索是否找对来源
   - `AnsReady`：topK 证据是否同时找对来源并覆盖全部答案要点
   - `PointCov`：`expectedAnswerPoints` 在 topK 证据里的平均覆盖率
7. 看 `docs/rag/eval/latest-report.json`：
   - `summary.byRetriever` —— 10 条 retriever 的整体指标
   - `summary.byCategory` —— A-I / X 类问题的 per-retriever MRR 切片
   - `summary.expectations` —— A1/A2/A3 与 expansion 期望的 winner / met 标记
   - `summary.deltas` —— 相邻 retriever 的净改进
   - `summary.wins` —— 哪些题 hybrid 赢、哪些 vector 反而赢
   - `results[].byRetriever.<name>.metrics.missingExpectedNoteIds` —— 没命中的 ID 列表
   - `results[].byRetriever.<name>.answerReadiness.missingAnswerPoints` —— 找到来源但证据不够回答时，缺的答案要点

Category I requires a local seed note with noteId `seed-rag-parent-child-context`. The note is intentionally long under one heading so the existing chunker splits it into adjacent chunks with the same `headingPath`; without that seed note, expansion can run but the I-class questions cannot demonstrate PointCov lift.

## 支持的 retriever 名

CLI 通过 `AIDOC_RAG_EVAL_RETRIEVERS=name1,name2,...` 选择要跑的 retriever。**默认 10 条全跑**：

- `vector`：纯向量检索（LanceDB cosine）。基线参照。
- `hybrid`：vector + keyword（BM25 sidecar + CJK bigram + stopwords）并行检索 + RRF 融合。
- `hybrid-rerank`：在 `hybrid` 的 RRF top 20 候选上跑 deterministic-v1 启发式 rerank（rrf score + vector 相似度 + token / heading overlap + exact phrase）到 top 5。
- `hybrid-cross-rerank`：在 `hybrid` 的 RRF top 20 候选上跑 cross-encoder 语义 rerank 到 top 5。
  - 模型：`Xenova/bge-reranker-base`（int8 ONNX，约 70-90MB 推理权重）
  - 模型位置：`resources/transformers/Xenova/bge-reranker-base/`，需要先 `npm run model:download:reranker`（一次性下载，被 `.gitignore` 排除）
  - 延迟：rerank 单题 600~1600ms（CPU，20 候选），p95 显著高于 heuristic
- `multi-query`：用 `[question, ...expandedQueries]` 多 query 并行跑 hybrid（每条 query rerank=false，top 20），再做二级 RRF + 一次 deterministic 启发式 rerank 到 top 5。`expandedQueries` 缺省时短路到 `hybrid-rerank`。
- `multi-query-cross-rerank`：同上，但二级 rerank 用 cross-encoder。
- `hybrid-rerank+expand`：`hybrid-rerank` 的 reranked topK 经同 section 邻块回填后的证据。
- `hybrid-cross-rerank+expand`：`hybrid-cross-rerank` 的 reranked topK 经同 section 邻块回填后的证据。
- `multi-query+expand`：`multi-query` 的 reranked topK 经同 section 邻块回填后的证据。
- `multi-query-cross-rerank+expand`：`multi-query-cross-rerank` 的 reranked topK 经同 section 邻块回填后的证据。

跑 cross-encoder 路线前要先 `npm run model:download:reranker` 下载权重。轻量跑：`AIDOC_RAG_EVAL_RETRIEVERS=vector,hybrid,hybrid-rerank,hybrid-rerank+expand,multi-query,multi-query+expand npm run eval:rag:retrieval`（不跑 cross-encoder，<30s）。

eval runner 默认会在加载 LanceDB native module 前设置 `LANCEDB_LOG=warn`、`LANCEDB_LOG_STYLE=never`，避免 DataFusion / LanceDB trace 洪水污染报告和拖慢命令。需要调试 native 日志时，显式设置 `AIDOC_RAG_EVAL_VERBOSE_NATIVE_LOGS=1`，或自己覆盖 `LANCEDB_LOG`。

## 常见误区

- **❌ 题目全是精确名词查询**：会高估 hybrid 的优势，因为 keyword 路天然吃这种题。要平衡 B 类。
- **❌ 题目和笔记里出现的句子高度雷同**：vector 和 keyword 都会赢，无法体现差异。问题应该是"用户怎么问"，而不是"笔记里怎么写"。
- **❌ `expectedNoteIds` 只填 1 个**："跨笔记"的题目应该填 2-3 个 ID，evaluator 会按 Recall = 命中数/期望数 计算。
- **❌ 把 `expectedAnswerPoints` 写成太长的句子**：当前 answer readiness 是确定性字符串覆盖检查，适合写短要点，例如 `"bge-m3"`、`"RRF"`、`"index-profile.json"`。
- **❌ 把 `mustCite: false` 当成 D 类反例的唯一标记**：D 类反例应当 `expectedNoteIds: []` + `expectedChunkIds: []`，让 evaluator 把它标为 unscored，不计入 recall 分母。

## 跑完之后看什么

每次运行会写出三个产物：

1. **终端表格**：10 retriever × 5 metric × latency p50/p95，立刻看 overall。
2. `docs/rag/eval/latest-report.json`（gitignored）：完整原始报告，含 `summary.byRetriever`、`summary.byCategory`（per-class × per-retriever 切片）、`summary.expectations`（A1/A2/A3 与 expansion 期望对比）、`summary.deltas`、`summary.wins`、`results[]`（per-question 含 `category`、`byRetriever`、G class 多 `byRetrieverRewritten`）。
3. **`docs/rag/eval/latest-summary.md`**（也 gitignored，便于 share）：4 节 markdown 摘要：
   - **Overall**：10 retriever × 全 metric 汇总
   - **By category (MRR)**：10 retriever × A-I / X 类 MRR 矩阵；G 类同时呈现 original vs rewritten
   - **A1 / A2 / A3 / expansion expectations**：隐性期望（A1 cross-encoder lift on F、A2 rewrite recovery on G、A3 multi-query lift on E∪F、expansion lift on I），✅ / ❌ 标注
   - **Top per-question wins / losses**：列出相邻 retriever pair 上 nDCG/MAP/MRR/precision 变化最大的题，优先用来定位瓶颈

把 markdown summary 截图或粘贴到简历 / interview README 即可。

报告本身（`latest-report.json` / `latest-summary.md`）已加 `.gitignore`，不会污染仓库。
