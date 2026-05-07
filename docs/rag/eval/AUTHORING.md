# RAG 黄金题集编写指南

> 给 `docs/rag/eval/baseline-questions.json` 添加真实问题的 step-by-step 指南。目标是 10-20 条题、覆盖 4 类典型查询，让 vector / hybrid / hybrid-rerank 的对比报告能跑出有意义的 Recall@k / MRR / answer readiness 数字。

## 为什么要写题集

`scripts/rag-eval-retrieval.js` 已经能跑 vector + hybrid 双路评估，但 fixture 里只有 1 条 `expectedNoteIds: []` 的占位题，所有 scored metrics 都是 `null`。没有题集 → 评估基建 + hybrid + 报告 schema 这三轮工作的价值无从体现。

写题集 = 把"我们建好了基建"变成"我们的检索 Recall@5 是 X.YY，topK 证据的答案要点覆盖率是 Y.YY"。

## 题目数量与覆盖

| 类别 | 数量建议 | 检验目标 |
|---|---|---|
| **A. 精确术语命中** | 3-5 条 | hybrid 的 keyword 路是否真的在补救 vector 漏召（"bge-m3 默认维度"、"LanceDB 表名是什么"、"项目用的 embedding 接口"）|
| **B. 语义类长查询** | 4-6 条 | vector 是否仍是主力（"如何配置本地 embedding"、"我之前总结的 RAG 改进路线"）|
| **C. 跨笔记场景** | 2-3 条 | 召回是否能跨多个 note 找到相关 chunk（"所有提到 hybrid retrieval 的笔记"）|
| **D. 反例（双 miss 预期）** | 1-2 条 | 验证当问题在知识库外时，系统是否如预期 miss（用作 sanity check）|

总数 10-15 条即可让 `summary.deltas` 有意义。20 条以上边际收益递减。

## 字段速查

每条题目是 JSON 数组里一个对象，`scripts/rag-eval-retrieval-lib.js#validateQuestion` 强制以下规则：

```js
{
  "id": "rag-001",                       // 稳定字符串，不要重复
  "question": "...",                     // 用户视角的自然语言查询
  "expectedNoteIds": ["note-id-1"],      // 期望命中的 noteId（数组，可空）
  "expectedChunkIds": [],                // 期望命中的 chunkId（数组，可空；优先级高于 noteId）
  "mustCite": true,                      // 是否必须具备可引用来源
  "expectedAnswerPoints": [               // 可选：答案要点，用于 answer readiness
    "Ollama /api/embed",
    "bge-m3"
  ],
  "tags": ["embedding", "config"]        // 可选：分类标签
}
```

### 关键决策：用 noteId 还是 chunkId？

| 选择 | 优点 | 适用 |
|---|---|---|
| **`expectedNoteIds`（推荐起步）** | 简单——只要知道笔记 ID，眼看一下笔记列表就能填 | 95% 的题目，特别是首批 10-15 条 |
| **`expectedChunkIds`** | 精确——能验"是否命中正确段落"而不只是"正确笔记"| 想测 chunking 切片质量、写测试要锁定具体段落时 |

> **建议：第一轮全部用 `expectedNoteIds`。** 跑出 baseline，等真要诊断"vector 找对了笔记但段落不对"才升级到 chunkId 精度。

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
  const rows = await table.toArray();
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
3. 按 4 类配比平衡题目（不要全是精确术语，也不要全是模糊查询）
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
   - `summary.byRetriever.{vector,hybrid,hybrid-rerank,hybrid-cross-rerank?}` —— 整体指标
   - `summary.deltas` —— 相邻 retriever 的净改进
   - `summary.wins` —— 哪些题 hybrid 赢、哪些 vector 反而赢
   - `results[].byRetriever.<name>.metrics.missingExpectedNoteIds` —— 没命中的 ID 列表
   - `results[].byRetriever.<name>.answerReadiness.missingAnswerPoints` —— 找到来源但证据不够回答时，缺的答案要点

## 支持的 retriever 名

CLI 通过 `AIDOC_RAG_EVAL_RETRIEVERS=name1,name2,...` 选择要跑的 retriever：

- `vector`：纯向量检索（LanceDB cosine）。基线参照。
- `hybrid`：vector + keyword（FlexSearch + CJK bigram）并行检索 + RRF 融合。
- `hybrid-rerank`（默认含）：在 `hybrid` 的 RRF top 20 候选上跑 deterministic-v1 启发式 rerank（rrf score + vector 相似度 + token / heading overlap + exact phrase）到 top 5。
- `hybrid-cross-rerank`：在 `hybrid` 的 RRF top 20 候选上跑 cross-encoder 语义 rerank 到 top 5。
  - 模型：`Xenova/bge-reranker-base`（int8 ONNX，约 70-90MB 推理权重）
  - 模型位置：`resources/transformers/Xenova/bge-reranker-base/`，需要先 `npm run model:download:reranker`（一次性下载，被 `.gitignore` 排除）
  - 延迟：rerank 单题 600~1600ms（CPU，20 候选），p95 显著高于 heuristic
  - 默认不开启，按需附加：`EVAL_RAG_RETRIEVERS=vector,hybrid,hybrid-rerank,hybrid-cross-rerank npm run eval:rag:retrieval`
  - 运行时启用（renderer / IPC）：`window.electronAPI.performRAG(query, k, noteId, { rerankStrategyName: 'cross-encoder' })`


## 常见误区

- **❌ 题目全是精确名词查询**：会高估 hybrid 的优势，因为 keyword 路天然吃这种题。要平衡 B 类。
- **❌ 题目和笔记里出现的句子高度雷同**：vector 和 keyword 都会赢，无法体现差异。问题应该是"用户怎么问"，而不是"笔记里怎么写"。
- **❌ `expectedNoteIds` 只填 1 个**："跨笔记"的题目应该填 2-3 个 ID，evaluator 会按 Recall = 命中数/期望数 计算。
- **❌ 把 `expectedAnswerPoints` 写成太长的句子**：当前 answer readiness 是确定性字符串覆盖检查，适合写短要点，例如 `"bge-m3"`、`"RRF"`、`"index-profile.json"`。
- **❌ 把 `mustCite: false` 当成 D 类反例的唯一标记**：D 类反例应当 `expectedNoteIds: []` + `expectedChunkIds: []`，让 evaluator 把它标为 unscored，不计入 recall 分母。

## 跑完之后

把第一份报告的 `summary` 部分（不含敏感笔记内容）放进 git 仓库以外的 README / 简历 / interview 备忘——它就是你这套基建的"成绩单"。

报告本身（`docs/rag/eval/latest-report.json`）已加 `.gitignore`，不会污染仓库。
