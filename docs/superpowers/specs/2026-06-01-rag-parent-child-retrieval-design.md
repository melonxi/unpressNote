# RAG 同 section 邻块回填（small-to-big 运行时上下文扩展）

> Status: Designed（待实现）
> Date: 2026-06-01
> Scope: 在**不改 LanceDB schema、不 bump index 版本、用户无需重建索引**的前提下，于 `RagVector.performRAG()` 的 rerank 之后插入一个运行时上下文扩展步骤：对每个命中块在同 section（headingPath 相等）内沿 chunkIndex 回填 ±N 个邻块正文，合并进命中块的 `pageContent` 并共用同一 citationId。对应产品化 RAG 的 parent-child / small-to-big retrieval 能力，解决"命中了正确局部片段、但答案缺少定义/前提/上文背景"的问题。对应 `docs/reasearch/2026-05-27-rag-product-gap-analysis.md` 第 2.6 节与 Phase 5、以及简历补强方向①。运行时/模型层不在本期范围。

## Goal

完成后：

- **命中被切断的同 section 正文时，答案能拿到完整上下文**：长 section 被 chunker 切成多个连续 chunkIndex 的 chunk，命中其中一块时，回填同 `headingPath` 的相邻块正文，合并后喂给 LLM。
- **引用语义不变**：回填正文合并进命中块 `pageContent`，共用同一 `citationId`；evidence 条数 = 命中数；现有 grounded prompt 与 `validateCitations`（`src/rag/citation/grounding.js`）零改动。
- **零迁移**：复用现有 `chunkindex` + `headingpath` 字段，不改 LanceDB schema、不 bump `RAG_INDEX_SCHEMA_VERSION`、用户不需要删库重建。
- **可关闭、可观测、可对照**：env + `performRAG` options 双开关；扩展过程写入 retrieval trace；eval 提供 expand on/off 对照。

## Current Context

1. **检索链路**：`searchNotes` / docChat → `RagVector.performRAG(queryOrQueries, k, noteId, options)`（`electron/RagVector.js:177`）→ `retrieveHybridCandidates` 或 `retrieveMultiQuery` → vector + keyword + RRF + rerank → 得到 `candidates`；performRAG 把它 map 成 `[{ pageContent, metadata }, distance]` → `toEvidenceList`（`src/rag/citation/grounding.js`）编号 evidence → grounded prompt。
2. **candidate 结构**（rerank 输出）：`{ rank, distance, displaySimilarity, pageContent, metadata: { noteId, chunkId, chunkIndex, headingPath, blockType, tokenEstimate, contentHash, source, timestamp } }`。
3. **chunk 顺序与 section 可从现有字段推断**：LanceDB 表 `rag_vectors` 已有 `chunkindex`（Int32，同笔记内顺序号）与 `headingpath`（List&lt;Utf8&gt;）。同 `noteId` 下 `chunkindex` 相邻 = 文档顺序相邻；连续 `chunkindex` 且 `headingPath` 相等 = 同一 section 被切断的部分。`chunkId` 格式为 `noteId:chunkIndex(4 位):contentHash`（`src/rag/chunking/tiptapChunker.js`）。
4. **heading 前缀已在 pageContent 内**：`tiptapChunker.renderChunkContent` 把 `# 标题路径\n\n正文` 拼进每个 chunk 的 `pageContent`，因此"标题层上下文"已具备；本期补的是**相邻正文**。这也意味着合并同 section 多块时会出现重复标题前缀，需要处理（见 Architecture）。
5. **取数能力现状（有性能坑）**：`readRowsForNote(table, noteId)`（`electron/rag/chunkCache.js`）能读单 note 全量行，但实现是 `countRows()` + `table.query().limit(rowCount).toArray()` + JS 端 `noteid` 过滤——即**全表扫描**。索引侧（`addDocumentsCached`）低频可接受，放进 performRAG 热路径每命中 note 全表读不可接受，需改 filtered 查询（见 D6）。`assertSafeNoteId` / `NOTE_ID_PATTERN`（`electron/rag/retrieval/vectorRetriever.js`）已有 noteId 注入防护，filtered 查询复用它。
6. **schema 版本**：`RAG_INDEX_SCHEMA_VERSION = 3`（`electron/embedding/ragVectorIndex.js`），profile 不匹配会 throw 要求用户删库重建。本期不触发该路径。
7. **模块系统差异**：`src/rag/*` 是前端（ESM），`electron/*` 是主进程（CommonJS）。`renderHeadingContext` 当前定义在前端的 `tiptapChunker.js`，electron 端不能直接 require。
8. **eval 绕过 performRAG**：`scripts/rag-eval-retrieval.js` 的 `runRetrieversForQuery`（line 134–334）直接调用 `retrieveVectorCandidates` / `rrfFuse` / `rerankCandidates` / `retrieveMultiQuery` / `crossEncoderStrategy.rerank`，从不 import `RagVector`。因此上下文扩展必须做成可被 eval 复用的纯函数，否则 eval 测不到生产路径的 expansion。

## Non-Goals

本期**不**做：

- **不**做跨 section 扩展（`headingPath` 前缀匹配 / 父小节回填）。只做同 `headingPath` 邻块。
- **不**物化 `parentId` / `sectionId` / `prevChunkId` / `nextChunkId` / `depth`（那是路径 B，需改 chunker + schema + 重建，已在 brainstorming 中被否决）。
- **不**改 LanceDB schema、**不** bump `RAG_INDEX_SCHEMA_VERSION`、**不**动 `indexProfile`。
- **不**做 context compression / 摘要式压缩（留给后续 spec）。
- **不**碰 metadata filtering、adaptive retrieval policy、claim-level grounding（各自独立 spec）。
- **不**改 grounded prompt 与 `validateCitations` 的契约。
- **不**支持运行期热改窗口大小 / token 预算（常量 + env 覆盖，发版改）。

## Decisions

| # | 决策 | 选择 | 理由 |
|---|---|---|---|
| D1 | 实现路径 | 纯运行时回填，不改 schema / 不重建 | 复用现有 `chunkindex` + `headingpath`，零迁移，YAGNI；最快出 eval 对照 |
| D2 | 回填粒度 | 同 section 内邻块窗口 | 精准补回被切断的同小节正文，又不把相邻小节无关块拉进来 |
| D3 | 窗口大小 N | 默认 `1`，可配 | 量小、延迟增量低；N 大收益递减、context 膨胀 |
| D4 | section 边界判定 | `headingPath` 数组**完全相等** | 最保守最相关；前缀匹配留作未来扩展 |
| D5 | evidence 编号 | 邻块正文合并进命中块，共用 `citationId` | 对 grounding / `validateCitations` 零破坏；最符合 small-to-big 本意 |
| D6 | 取邻块数据源 | 新增 `readRowsForNoteFiltered(table, noteId)`（`table.query().where(\`noteid = "..."\`)` + `assertSafeNoteId`），expander 内按 `noteId` memo、单 note 只查一次 | **不**复用 `readRowsForNote`——它是 `countRows()` + `limit(rowCount)` 全表扫描，热路径每命中 note 全表读不可接受；`readRowsForNote` 保留给 `addDocumentsCached` |
| D7 | 取数接口边界 | 注入 `loadNoteChunks(noteId)` 返回规范化 `[{ chunkIndex, chunkId, headingPath, text }]`（按 chunkIndex 升序） | expander 不碰 LanceDB 小写列名细节，可独立测试 |
| D8 | heading 前缀重复 | 合并时剥离邻块的重复前缀，最终结果只保留一份 | `tiptapChunker` 已把 `# 标题` 拼进每块 `pageContent`，不处理会重复 N 次 |
| D9 | `renderHeadingContext` 复用 | 在 `contextExpander` 内置等价实现（约 5 行纯函数），**不**跨 src/electron 端依赖 | 两端模块系统不同（ESM vs CJS），复制 5 行比强行共享简单（YAGNI） |
| D10 | overlap 去重 | 最长 suffix-prefix overlap，长度需 ≥ `MIN_OVERLAP_CHARS`（默认 24）且 ≤ `overlapTokens*4`（≈240）才截断，否则保留 | chunker `overlapTokens=60` 仅在超大 unit 被切分时产生重叠；设下限避免误删短词/标点/常见短语 |
| D11 | token 预算 | `maxExpandedTokens` 默认 `1200`，命中块正文必保留，超限从离命中块最远端逐块丢弃 | 控制 context 膨胀与生成延迟/成本 |
| D12 | 触发时机 | 默认开启 | 邻块查询是本地的、无 embedding，延迟增量小 |
| D13 | 关闭开关 | `RAG_CONTEXT_EXPANSION_DISABLE=1`（env）+ `options.expandContext === false` | eval 对照 / 排障；与项目惯例一致（每个优化都有 disable 开关） |
| D14 | 模块位置 | 新增 `electron/rag/retrieval/contextExpander.js`，纯逻辑 + 注入取数 | 单一职责，可独立测试，performRAG 只做编排 |
| D15 | 集成点 | expander 是可复用纯函数，**生产与 eval 共用**：`performRAG` 在 rerank/multi-query 之后调用，`rag-eval-retrieval.js` 每个精排变体也在 reranked candidates 上调用同一函数 | eval 当前绕过 `performRAG` 直接调底层；只挂 performRAG 会导致 eval 测不到 expansion |
| D16 | 返回契约 | `expandCandidates` 返回 `{ candidates, expansionTrace }` | 单返回 candidates 无法支撑 trace 的 `perHit` 与 error 的 `expandFailed`；显式返回 trace 让调用方组装 |

## Architecture

### 模块边界

```text
electron/rag/retrieval/
  contextExpander.js (新增)
    - expandCandidates({ candidates, loadNoteChunks, options }) → { candidates, expansionTrace }
      （candidates 同引用、pageContent 已合并；expansionTrace 供调用方挂到 trace，见 Trace 段）
    - 纯逻辑：按 noteId 分组、取 section 内窗口、剥离重复 heading 前缀、overlap 去重、token 预算裁剪、写诊断字段
    - 内置 renderHeadingContext(headingPath)（等价 tiptapChunker 实现，约 5 行）
    - loadNoteChunks(noteId) 由调用方注入；返回规范化 [{ chunkIndex, chunkId, headingPath, text }]，按 chunkIndex 升序
    - 是 retrieval 层可复用纯函数：生产（performRAG）与 eval（rag-eval-retrieval.js）共用同一实现（D15）
  contextExpander.test.js (新增)

electron/rag/chunkCache.js
  readRowsForNoteFiltered(table, noteId) (新增)
    - assertSafeNoteId(noteId) 后 table.query().where(`noteid = "${noteId}"`).toArray()
    - 不做全表 limit(rowCount) 扫描；现有 readRowsForNote 保留给 addDocumentsCached

electron/
  RagVector.js
    - performRAG：拿到 rerank 后的 candidates 后，若 expandContext 未关闭，则调用 expandCandidates；
      注入的 loadNoteChunks = (noteId) => 映射 readRowsForNoteFiltered(this.table, noteId) 为规范化结构；
      expander 内部按 noteId memo，单 note 只查一次。
    - 把返回的 expansionTrace 挂到 this.lastRetrievalTrace.expansion（不破坏既有 trace 字段）。
```

### 数据流：同 section 邻块回填

```text
expandCandidates({ candidates, loadNoteChunks, options: { windowN = 1, maxExpandedTokens = 1200 } }):
  noteCache = new Map()                       // noteId -> 规范化 rows（升序）
  expansionTrace = { enabled: true, windowN, maxExpandedTokens, perHit: [] }
  for hit in candidates:
    rows = noteCache.get(hit.metadata.noteId) ?? loadNoteChunks(hit.metadata.noteId)
    byIndex = Map(row.chunkIndex -> row)
    i = hit.metadata.chunkIndex

    // 向左：j = i-1, i-2 ... 直到越过窗口、缺块、或 headingPath 不等
    left = []
    for (j = i-1; j >= i - windowN; j--):
      row = byIndex.get(j); if (!row) break
      if (!headingPathEqual(row.headingPath, hit.metadata.headingPath)) break
      left.unshift(row)
    // 向右：对称
    right = []
    for (j = i+1; j <= i + windowN; j++):
      row = byIndex.get(j); if (!row) break
      if (!headingPathEqual(row.headingPath, hit.metadata.headingPath)) break
      right.push(row)

    window = [...left, hitRow(i), ...right]     // 已按 chunkIndex 升序
    bodies = window.map(row => stripHeadingPrefix(row.text, row.headingPath))
    bodies = dedupeOverlap(bodies)              // 相邻去重
    body = applyTokenBudget(bodies, hitBodyIndex, maxExpandedTokens)  // 命中块必保留
    merged = join([renderHeadingContext(hit.metadata.headingPath), body], '\n\n')

    hit.pageContent = merged
    hit.metadata.expandedFrom = hit.metadata.chunkId
    hit.metadata.neighborChunkIds = (left ++ right).map(r => r.chunkId)
    hit.metadata.expansionTruncated = (被预算丢弃过邻块)
    expansionTrace.perHit.push({ chunkId, neighborChunkIds, mergedTokenEstimate, truncated, expandFailed })
  return { candidates, expansionTrace }                              // 条数不变、引用语义不变
```

### 关键子逻辑

- **`renderHeadingContext(headingPath)`**（内置，等价 tiptapChunker）：
  ```js
  const headingPrefix = (level) => '#'.repeat(Math.max(1, Math.min(level, 6)))
  const renderHeadingContext = (headingPath) =>
    (headingPath || [])
      .map((h, i) => (h ? `${headingPrefix(i + 1)} ${h}` : null))
      .filter(Boolean)
      .join('\n')
  ```
- **`stripHeadingPrefix(text, headingPath)`**：`prefix = renderHeadingContext(headingPath)`；若 `text` 以 `prefix + '\n\n'` 开头则截掉返回 body，否则原样返回（防御，避免误删正文）。
- **`headingPathEqual(a, b)`**：长度相等且逐项 `String` 相等（数组深比较）。
- **`dedupeOverlap(bodies)`**：对相邻 body，求后者**开头**与前者**结尾**的最长公共子串（suffix-prefix overlap）；仅当其长度 ≥ `MIN_OVERLAP_CHARS`（默认 24）且 ≤ `overlapTokens*4`（≈240）时，才从后者截掉该重叠；低于下限**不截断**，避免误删短词/标点/常见短语。
- **`applyTokenBudget(bodies, hitIndex, maxExpandedTokens)`**：用 `estimateTokens(text) = ceil(len/4)`（与 chunker 一致）。命中块 body 必保留；从命中块向两侧逐块累加，超 `maxExpandedTokens` 即停止并丢弃更远的块（标记 `expansionTruncated`）。命中块本身超预算时只保留命中块。

### Trace

- 既有 `composeHybridTrace` / rerank trace 字段**不动**。
- `expandCandidates` 返回 `expansionTrace`，由调用方挂到 trace：生产侧 `performRAG` 挂到 `this.lastRetrievalTrace.expansion`，eval 侧挂到该 retriever 变体的 trace。结构：
  ```js
  expansionTrace = {
    enabled: true,
    windowN: 1,
    maxExpandedTokens: 1200,
    perHit: [{ chunkId, neighborChunkIds, mergedTokenEstimate, truncated, expandFailed }],
  }
  ```
- 字段为新增、可选，不破坏现有 trace 消费者。`expandFailed`（loadNoteChunks 抛错/返回空）随对应 `perHit` 项返回，不单独抛错。

## Error Handling

| 场景 | 行为 |
|---|---|
| `loadNoteChunks` 抛错 / 返回空 | 该命中块不扩展，`pageContent` 保持原样；trace 标 `expandFailed: true`；不影响其它命中块 |
| 命中块 `chunkIndex` 在该 note rows 中找不到 | 不扩展（防御），原样返回 |
| `headingPath` 缺失 / 为空数组 | 视为独立 section，仅可能与同样空 `headingPath` 的邻块合并；保守 |
| 命中块本身超 `maxExpandedTokens` | 只保留命中块正文（邻块全丢），`expansionTruncated: true` |
| `expandContext === false` 或 `RAG_CONTEXT_EXPANSION_DISABLE=1` | 跳过整个 expander，performRAG 行为与本期前完全一致 |
| 命中跨多个 note | 按 `noteId` 分组，各自读各自扩展；`noteCache` 保证单 note 只读一次 |
| `stripHeadingPrefix` 未匹配到前缀 | 返回原 `text`（不误删） |

## Testing

### 单元测试（`contextExpander.test.js`）

- 同 section 回填 ±1：命中中间块，左右各补一块，按 chunkIndex 升序合并。
- section 边界截断：邻块 `headingPath` 不等时停止，不跨小节。
- heading 前缀只保留一份：合并 3 块后 `pageContent` 开头只有一份标题路径。
- overlap 去重：构造相邻有重叠的两块，合并后无重复片段。
- evidence 不变：输入 N 个命中 → 输出仍 N 条，`citationId` 顺序不变（在 `toEvidenceList` 之前结构兼容）。
- token 预算：超 `maxExpandedTokens` 时裁剪，命中块正文必保留，`expansionTruncated` 置位。
- 命中块超预算：邻块全丢，仅命中块。
- disable：`options.expandContext === false` 时透传不变。
- 多 note 分组 + `noteCache`：mock `loadNoteChunks` 调用计数，同 note 多命中只读一次。
- 边界：命中在 note 首块 / 尾块 / 单块 note / `headingPath` 为空。

### 集成 evaluation（`scripts/rag-eval-retrieval.js`）

- **接入点（关键）**：eval 绕过 `performRAG`（见 Current Context 8）。须在 `runRetrieversForQuery` 里，对每个会精排/合并的变体（`hybrid-rerank` / `hybrid-cross-rerank` / `multi-query` / `multi-query-cross-rerank`）拿到 reranked candidates 之后，调用**同一个** `expandCandidates`（loadNoteChunks 用 `readRowsForNoteFiltered(table, noteId)`），产出 `*+expand` 对照变体。否则实现完生产路径后 eval 数字不会变。
- 主指标：**答案要点覆盖 PointCov**（small-to-big 的核心假设是提升它）+ p50/p95 延迟（应只增本地查询时间，不增 embedding）。
- **诚实风险（必须处理）**：现有 22 题 fixture（`docs/rag/eval/baseline-questions.json`）多数可能在单块内即命中，测不出 expansion 收益。需补 **2-3 道"答案跨被切断的相邻块 / 同 section 多块"的题**，否则 eval 数字不会动。本期把"补 fixture 题"列为实现任务的一部分；若不补，需在 eval summary 明确标注"现有 fixture 无法证伪本优化"。
- 回归：`test:rag-retrieval`、`test:rag`、`test:embedding` 不退化。

### 手工验证

- 在 DocChat Agent 模式问一个"答案分散在同一小节被切断段落"的问题，查 trace `expansion.perHit[].neighborChunkIds`，确认答案带上了相邻上下文。
- 同一问题 disable 开关前后对比答案完整度。

## Migration & Rollout

- 不改 worker / schema / 模型 / 索引，**零数据迁移**，用户无需重建向量库。
- 启用即生效，可关闭（env + options），可观测（trace + eval）。
- 与既有检索路径解耦：expander 是 performRAG 内 rerank 之后的可选后处理，关闭即回到原行为。

## Open Questions

- `maxExpandedTokens = 1200` 与 `windowN = 1` 的具体取值待 eval 后校准（尤其长笔记类问题可能需要 N=2）。
- 是否需要在 eval summary 按问题类别（长笔记 / 跨块）拆分 PointCov 增益，以更精确地展示收益来源。

## Acceptance Criteria

1. 命中块在同 section 内回填 ±N 邻块，向任一方向遇 `headingPath` 不等即截断（单测）。
2. 合并后 `pageContent` 含命中块 + 邻块正文，heading 前缀只出现一次，相邻 overlap 去重（单测）。
3. evidence 条数 = 命中数，`citationId` 不变；`validateCitations` 行为不变（单测 + 现有 grounding 测试不退化）。
4. 超 `maxExpandedTokens` 时裁剪，命中块正文必保留，`expansionTruncated` 正确置位（单测）。
5. `RAG_CONTEXT_EXPANSION_DISABLE=1` 或 `options.expandContext === false` 时走原路径，行为与本期前一致（单测）。
6. 不改 LanceDB schema、不 bump `RAG_INDEX_SCHEMA_VERSION`、用户无需重建（人工确认 + `test:rag-retrieval` 不退化）。
7. 邻块取数用 `readRowsForNoteFiltered`（`where(noteid=...)` + `assertSafeNoteId`），**不**触发全表扫描（单测：mock `table.query/where`，断言无 `limit(rowCount)` 全表读）。
8. `expandCandidates` 返回 `{ candidates, expansionTrace }`；`expansionTrace.perHit` 含 `neighborChunkIds`/`truncated`/`expandFailed`，调用方据此组装 trace（单测）。
9. `dedupeOverlap` 仅在重叠长度 ≥ `MIN_OVERLAP_CHARS` 时截断，短公共子串不被误删（单测）。
10. eval 在每个精排 retriever 变体的 reranked candidates 后调用同一 `expandCandidates`，产出 `*+expand` 对照；fixture 已补跨块题（集成 eval）。
11. `lastRetrievalTrace.expansion` 记录每个命中的 `neighborChunkIds` 与裁剪情况（单测 + 手工）。
