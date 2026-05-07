# RAG Multi-Query Expansion Design

> Status: Draft
> Date: 2026-05-07
> Scope: Add an LLM-based query rewriter that expands one retrieval query into N variants, run each variant through the existing hybrid retrieval pipeline, fuse the results with second-level RRF, and feed the combined candidates into the existing rerank step. Composes after A2 standalone query, before A1 rerank.

## Goal

Build the next retrieval-recall slice: a `expandQuery({ question, generate, count, minLength })` function that takes a single (already-coreference-resolved) question and asks the chat LLM for `count` paraphrases that preserve the intent. The query list — original plus paraphrases — flows into a new `retrieveMultiQuery` orchestrator that calls `retrieveHybridCandidates` per query, RRF-fuses the per-query top-20 lists into a single top-20, then runs the existing rerank step. The renderer-facing `[doc, distance]` contract stays intact. The runtime API `performRAG` accepts `string | string[]`.

The deliverable should let us answer:

- For long, multi-clause, or vocabulary-mismatched questions, does multi-query retrieval recall chunks that single-query retrieval misses?
- At what latency cost? (3 parallel embeddings + 3 LanceDB scans + 3 keyword scans + one extra LLM call.)
- Where does multi-query win, where does it lose, and on what kind of question?
- All without breaking the existing single-query path, without adding a new LLM provider, without changing the LanceDB schema, and without forcing the eval CLI to gain new shape in this phase.

## Current Context

After `a100540 merge: rag multi-turn standalone query rewriter (A2)` the RAG conversation flow is:

1. User types message; `useRag` flag.
2. `src/store/docChatStore.js#sendMessage`:
   - `await standaloneQuery({ question: content, history, generate })` — coreference resolution.
   - `assistantMessage.standaloneQuery = standalone`
   - `await ragStore.performRAG(standalone.rewritten, 5, noteId)` — single string query into the renderer store.
   - `await window.electronAPI.performRAG(query, k, noteId, options)` — IPC to main.
   - `electron/RagVector.js#performRAG(query, k, noteId, options)`:
     - `resolveRerankStrategy(options.rerankStrategyName)` → `null` (heuristic) | cross-encoder.
     - `retrieveHybridCandidates({ query, k, noteId, table, embeddings, keywordIndex, rerank: true, rerankStrategy })`.
3. `retrieveHybridCandidates` embeds once, runs vector + keyword in parallel, RRF-fuses to top-20 (or top-k when rerank is off), reranks to top-k.
4. `toEvidenceList(results)` → `buildGroundedMessages({ question: original, evidence: citations })` → stream answer.

Today's blind spot: a single embedded query represents one phrasing. Long questions ("bge-m3 在中英文混合场景下相对 e5 的优势是什么，还有什么场景不如 e5？") and vocabulary-mismatched questions ("如何让本地知识库回答得更准") embed once, hit one neighborhood in the vector space, and miss chunks that use different but synonymous terminology. Hybrid + rerank can rescue some cases, but cannot manufacture recall that the embedding never returned.

There is no query expansion / multi-query / HyDE / decompose module in the project today. `retrieveHybridCandidates` is single-query by signature.

## Non-Goals

This phase will **not**:

- Implement HyDE or decompose modes. v1 ships only the `rephrase` mode (paraphrase-style rewrites). HyDE risks polluting retrieval with hallucinated hypothetical answers; decompose changes the retrieval semantics (each sub-question retrieves independently, results are concatenated rather than fused). Both are deferred to v2 once we have a multi-query baseline in shipping.
- Cache rewrites or expanded query results. Performance optimization later.
- Add a UI toggle. The expansion is on by default for `useRag === true` paths; turning it off requires a code change in v1.
- Add an "expansion route" to the eval CLI. The fixture has no `dialogHistory` or `longQuestion` flag, and the existing 12 fixture questions are saturated; running multi-query against them won't differentiate. Eval CLI changes happen when the fixture is expanded with multi-clause / vocab-mismatched questions.
- Change the renderer-facing `[doc, distance]` contract returned by `performRAG`.
- Change the LanceDB schema, chunking, embedding provider, or rerank strategy interface.
- Replace or refactor `retrieveHybridCandidates`. The new `retrieveMultiQuery` orchestrator **composes** with it; it does not replace it.
- Skip A2 in the call chain. `expandQuery` always operates on `standalone.rewritten`, not the raw user message. (Edge case: if A2 is skipped because history is empty, `standalone.rewritten === content` and behaviour is identical.)
- Introduce new LLM providers; reuse `currentChatProfile` via `generateChatCompletion`.
- Change generation. `buildGroundedMessages({ question: <original> })` stays.

## Proposed Architecture

```text
┌─────────────────────────── Renderer (Vue 3) ───────────────────────────┐
│ docChatStore.sendMessage(content, useRag=true, noteId)                 │
│                                                                        │
│ if (useRag) {                                                          │
│   1. standalone = await standaloneQuery({ question: content, ... })    │
│   2. expansion = await expandQuery({                                   │
│        question: standalone.rewritten,                                 │
│        generate: <wrapper around generateChatCompletion>,              │
│      })                                                                │
│      // expansion.queries = [original, ...expansion.rewrites]          │
│   3. results = await ragStore.performRAG(expansion.queries, 5, noteId) │
│      // queries is string[]; ragStore unwraps length=1 arrays          │
│   4. citations + buildGroundedMessages with ORIGINAL content (unchanged)│
│ }                                                                      │
└────────────────────────────────────────────────────────────────────────┘
                                 │
                                 ▼
┌──────────────────── src/rag/query/expand.js (new) ─────────────────────┐
│ expandQuery({ question, generate, count=2, minLength=12, now }) → {    │
│   queries: string[],   // [question, ...rewrites], deduped, len ≥ 1    │
│   rewrites: string[],  // rewrites only (excludes original)            │
│   original: string,    // === question                                 │
│   ms: number,                                                          │
│   skipped: boolean,                                                    │
│   error: string | null,                                                │
│ }                                                                      │
│                                                                        │
│ 1. if question is empty / whitespace → skipped, queries = [question]   │
│ 2. if question.length < minLength → skipped, queries = [question]      │
│ 3. messages = [system prompt, user prompt with question]               │
│ 4. try generate; parse text by lines; trim; drop empty / dupes /       │
│    case-insensitive matches against original; cap to count             │
│ 5. queries = dedupe([question, ...rewrites])                           │
│ 6. on error / empty parse → fallback to queries = [question],          │
│    error set, skipped = false                                          │
└────────────────────────────────────────────────────────────────────────┘
                                 │
                                 ▼
┌──────────── src/store/ragStore.js#performRAG (modified) ───────────────┐
│ performRAG(queryOrQueries, k = 5, noteId = null, options = {}) {       │
│   // Accepts string OR string[]; passes through to IPC unchanged.      │
│   return window.electronAPI.performRAG(queryOrQueries, k, noteId,      │
│                                        options)                        │
│ }                                                                      │
└────────────────────────────────────────────────────────────────────────┘
                                 │ IPC (transparent, JS values)
                                 ▼
┌──────────── electron/RagVector.js#performRAG (modified) ───────────────┐
│ async performRAG(queryOrQueries, k, noteId, options) {                 │
│   const queries = Array.isArray(queryOrQueries)                        │
│     ? queryOrQueries                                                   │
│     : [queryOrQueries]                                                 │
│                                                                        │
│   if (queries.length <= 1) {                                           │
│     // Existing single-query path UNCHANGED.                           │
│     return retrieveHybridCandidates({ query: queries[0], ... })        │
│       .then(toRendererTuples)                                          │
│   }                                                                    │
│                                                                        │
│   // Multi-query path                                                  │
│   const rerankStrategy = await this.resolveRerankStrategy(options...)  │
│   const { candidates, trace } = await retrieveMultiQuery({             │
│     queries, k, noteId,                                                │
│     table: this.table, embeddings: this.embeddings,                    │
│     keywordIndex: this.keywordIndex, rerankStrategy,                   │
│   })                                                                   │
│   return toRendererTuples({ candidates, trace })                       │
│ }                                                                      │
└────────────────────────────────────────────────────────────────────────┘
                                 │
                                 ▼
┌──── electron/rag/retrieval/multiQueryRetriever.js (new) ───────────────┐
│ retrieveMultiQuery({                                                   │
│   queries, k = 5, noteId = null,                                       │
│   table, embeddings, keywordIndex,                                     │
│   rerankStrategy = null,                                               │
│   now = () => Date.now(),                                              │
│ }) → { candidates, trace }                                             │
│                                                                        │
│ 1. Run retrieveHybridCandidates per query in parallel, with            │
│    rerank: false, k: HYBRID_OVERFETCH (=20). Each returns 20 RRF-fused │
│    candidates from that query's vector + keyword retrieval.            │
│ 2. rrfFuseCandidateLists(perQueryLists, { c: HYBRID_RRF_C, k: 20 }) →  │
│    a single top-20 list. (Reuse existing rrfFuse logic; the function   │
│    already handles arbitrary list count via NAMES expansion.)          │
│ 3. If rerankStrategy provided OR default heuristic strategy:           │
│      reranked = applyRerankStrategy({                                  │
│        strategy: rerankStrategy || createHeuristicStrategy(),          │
│        query: queries[0],   // original/standalone query is reranker's │
│        candidates: fused, k,                                           │
│      })                                                                │
│ 4. Build trace with retriever name 'multi-query' (or                   │
│    'multi-query-cross-rerank' if cross-encoder strategy is used).      │
│    Trace includes: per-query embed/search timings, RRF stats           │
│    (numQueries, fusedUniqueCount), rerank stats (input/output count,   │
│    rerankMs), final top-k.                                             │
└────────────────────────────────────────────────────────────────────────┘
```

Key reuse: `rrfFuse` in `electron/rag/retrieval/hybridRetriever.js` already takes `rankedLists` (an array of arrays) and labels them via a `NAMES` array. The current implementation labels first two as `vector` / `keyword` and the rest as `list2`, `list3`, etc. Multi-query passes N lists; the labelling falls back gracefully. We will add a small generalization: when used by `multiQueryRetriever`, labels become `q0` ... `qN-1` so the trace's `sourceRanks` field is meaningful. (This is a non-breaking change to `rrfFuse` since callers can supply names.)

## Function Contracts

### `expandQuery`

```javascript
// src/rag/query/expand.js
export async function expandQuery({
  question,            // string (required)
  generate,            // async ({ messages }) => { text } (required)
  count = 2,           // number of paraphrases to generate
  minLength = 12,      // skip expansion when question.length < minLength
  now = Date.now,
}): Promise<{
  queries: string[],   // [question, ...rewrites], deduped, len >= 1
  rewrites: string[],  // rewrites only (without original); len in [0, count]
  original: string,    // === question
  ms: number,          // total elapsed ms (LLM + parsing)
  skipped: boolean,    // true on short/empty input or full fallback
  error: string | null,// non-null when generate() threw or returned garbage
}>
```

Invariants:

- `queries[0] === question` always.
- `queries.length >= 1` always.
- `original === question` always.
- `error !== null` ⇒ `queries === [question]` (and `rewrites === []`).
- `skipped === true` ⇒ `queries === [question]` and `error === null` (skipped because pre-conditions fail, not because of error).
- `rewrites` does not contain `question` (case-insensitive equality strip).
- All entries in `queries` are non-empty strings, deduped (case-insensitive).
- `generate` is the only side-effect entry. No I/O, no console output beyond optional `console.warn` on error.

### `retrieveMultiQuery`

```javascript
// electron/rag/retrieval/multiQueryRetriever.js
async function retrieveMultiQuery({
  queries,              // string[] (length >= 1)
  k = 5,
  noteId = null,
  table,                // LanceDB table
  embeddings,           // ollama embeddings adapter
  keywordIndex,         // { index, idToRow, ... }
  rerankStrategy = null,// null → heuristic
  now = () => Date.now(),
}): Promise<{
  candidates: Candidate[],  // top-k after rerank
  trace: {
    retriever: 'multi-query' | 'multi-query-cross-rerank' | `multi-query-${name}`,
    queries: string[],
    k: number,
    noteId: string | null,
    perQueryTraces: Array<{ query, embedMs, vectorSearchMs, keywordSearchMs, fuseMs, totalMs, candidates }>,
    fusion: { numQueries, fusedUniqueCount, rrfC, overfetch, finalK },
    rerank: { inputCount, outputCount, rerankMs, signals? },
    timings: { totalMs, perQueryMaxMs, fuseMs, rerankMs },
  },
}>
```

Invariants:

- `queries.length === 0` is rejected with a thrown error (programming error).
- `queries.length === 1` short-circuits to `retrieveHybridCandidates({ rerank: true })` for byte-equivalent behaviour with the existing single-query path.
- `candidates.length <= k`.
- `trace.retriever` follows the pattern `multi-query-<strategy.name>` for non-heuristic strategies, and just `multi-query` for heuristic (mirrors the `hybrid-rerank` / `hybrid-cross-rerank` convention).

### `performRAG` (signature widening)

`src/store/ragStore.js` and `electron/RagVector.js`:

```javascript
performRAG(
  queryOrQueries: string | string[],
  k = 5,
  noteId = null,
  options = {},
): Promise<Array<[Document, number]>>
```

The IPC bridge serializes `string | string[]` transparently; no preload changes needed. Renderer existing callers passing a single string work unchanged.

## Prompt Template

System message:

```
你是 query 改写助手。给定一个检索问题，请生成 2 个表述不同但语义相同的改写问题，每行一个。
- 用同义词或近义词替换关键词。
- 调整语序或问法（陈述 ↔ 疑问 ↔ "如何"/"怎样"）。
- 保持核心实体和限定条件不变。
- 不要解释，不要列点编号，每行一个改写，不加引号或 Markdown 标记。
- 不要输出原问题。
```

User message:

```
原问题：<question>

改写：
```

Notes:

- The "2" in the system prompt is the default `count`. When the caller overrides `count`, the prompt rebuilds with the new number. (Implementation detail in `expand.js`.)
- Trailing `改写：` continues the line, like A2's `独立问题：`.
- No few-shot in v1; same reasoning as A2 — instruction-following models comply with the rule list. If we see drift in real usage, add 1-2 examples in v2.

## Parsing the LLM Response

```javascript
// in expand.js
function parseRewrites(text, { count, original }) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .map((line) => line.replace(/^[-*•·]\s*/, ''))   // strip bullets
    .map((line) => line.replace(/^\d+[.)、]\s*/, '')) // strip "1. " / "1) " / "1、"
    .map((line) => line.replace(/^["「『]|["」』]$/g, '').trim()) // strip quotes
    .filter((line) => line.length > 0)

  const seen = new Set([original.trim().toLowerCase()])
  const rewrites = []
  for (const line of lines) {
    const key = line.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    rewrites.push(line)
    if (rewrites.length >= count) break
  }
  return rewrites
}
```

## RRF Generalization (small `hybridRetriever` change)

Today:

```javascript
// hybridRetriever.js
function rrfFuse(rankedLists, { c, k }) {
  const NAMES = ['vector', 'keyword']
  rankedLists.forEach((list, listIdx) => {
    const sourceName = NAMES[listIdx] || `list${listIdx}`
    ...
  })
}
```

Generalization: accept an optional `names` parameter:

```javascript
function rrfFuse(rankedLists, { c, k, names = ['vector', 'keyword'] }) {
  ...
  const sourceName = names[listIdx] || `list${listIdx}`
  ...
}
```

Existing callers (the single hybrid path) pass nothing → default names work identically. `multiQueryRetriever` passes `names: queries.map((_, i) => 'q' + i)` for trace clarity.

## Failure Modes & Fallbacks

| Failure | Behavior | Rationale |
|---|---|---|
| `question` empty / whitespace | `expandQuery` returns `{ queries: [question], skipped: true, error: 'empty question' }` | Don't spend an LLM call. Empty question already short-circuits in A2 anyway; this branch handles bypass calls. |
| `question.length < minLength` | `expandQuery` returns `{ queries: [question], skipped: true, error: null }` | Short questions don't benefit from paraphrase; cheaper to skip. |
| `generate()` throws | `expandQuery` returns `{ queries: [question], rewrites: [], error: <msg> }` (skipped: false) | Match A2 fallback ergonomics. |
| `generate()` returns empty / non-parseable | `expandQuery` returns `{ queries: [question], rewrites: [], error: 'no valid rewrites' }` | Same — never embed empty strings. |
| All parsed rewrites equal the original (case-insensitive) | `expandQuery` returns `{ queries: [question], rewrites: [], error: null, skipped: false }` | LLM was honest that the question is already minimal; not a fail. |
| `retrieveMultiQuery` called with `queries === []` | Throw (programming error) | Caller must always include the original query. |
| `retrieveMultiQuery` with one query | Short-circuits to `retrieveHybridCandidates({ rerank: true })` for parity | Avoid pointless extra fuse step. |
| One of the per-query hybrid calls throws (network, embed) | Propagate; callers handle | Same posture as `retrieveHybridCandidates` today. Multi-query is best-effort; if half the embed calls fail we'd produce misleading low-recall results. Better to surface the error. |

## Testing Strategy

### `src/rag/query/expand.test.js`

| Test | What it asserts |
|---|---|
| Empty question | `skipped: true`, queries: `[question]`, error: `'empty question'`, generate not called |
| Whitespace question | Same |
| Short question (length < minLength) | `skipped: true`, queries: `[question]`, error: null, generate not called |
| Custom minLength override | Override to 1 → short questions DO trigger generate |
| Happy path: 2 rewrites returned | `queries` length 3, `rewrites` length 2, original at index 0 |
| Custom count = 3 | `rewrites` length 3 (when LLM provides ≥3) |
| LLM returns more lines than count | Caps to count |
| LLM returns fewer | Returns what's available |
| LLM throws | Fallback to `[question]`, error set |
| LLM returns empty/null/whitespace text | Fallback to `[question]`, `error: 'no valid rewrites'` |
| LLM returns lines that are duplicates of original (case-insensitive) | Drops dupes; if all are dupes → `rewrites: []`, error null |
| Bullet markers / numbers / quotes stripped | "1. Foo" → "Foo"; "- Bar" → "Bar"; '"Baz"' → 'Baz' |
| Dedupe across rewrites | "Foo", "FOO", "foo" → only one survives |
| Synchronous generate-missing throw | Same wrapper pattern as A2 |
| ms is computed from injected now() | Deterministic timing |

### `electron/rag/retrieval/multiQueryRetriever.test.js`

| Test | What it asserts |
|---|---|
| Single-query short-circuit | Calls hybrid with rerank=true once; trace.retriever === 'hybrid-rerank' |
| Empty queries throws | Programming-error guard |
| Multi-query happy path | 3 queries → 3 hybrid calls (rerank=false), RRF fuse, rerank to k. Asserts call count, trace shape, top-k order. |
| Trace contains perQueryTraces | One entry per query with embed/search timings |
| Trace.retriever follows naming | Heuristic strategy → 'multi-query'; mock 'cross-encoder' name → 'multi-query-cross-encoder' |
| Cross-encoder rerank strategy is honored | Inject mock strategy; verify it's called with `query: queries[0]` and the fused candidate list |
| Default `noteId === null` | Filter not applied (current behaviour) |
| `noteId` propagates to per-query hybrid calls | Per-query call receives it |
| Per-query hybrid throws | Propagated unchanged |

### Integration tests are not added in this phase

`docChatStore.js` integration is exercised by manual e2e (Task plan 3.5), same approach as A2.

### `electron/RagVector.js#performRAG` widening

A small unit added to `electron/rag/retrieval/multiQueryRetriever.test.js` (or a new sibling test) to verify:

- `performRAG('single', 5, null)` still hits the single-query branch and returns the existing tuple shape. (We may not be able to unit-test this without a real LanceDB; we'll add a stubbed test if feasible. If not, the manual test in Task 3.5 covers it.)

## Acceptance

Phase 3 is done when:

1. `npm run test:rag` passes (existing 36 + new ≥ 14 = ≥ 50 tests).
2. `npm run test:rag-retrieval` passes (existing 99 + new multi-query tests).
3. `expandQuery` integrated into `docChatStore.sendMessage` after `standaloneQuery` and before `performRAG`.
4. `assistantMessage.queryExpansion` populated on every assistant message that goes through useRag, with shape matching the contract.
5. CLI smoke (run from worktree) shows the rewriter parses LLM output correctly with mock generate.
6. Manual e2e (deferred): in the running app, ask a long multi-clause question with useRag and verify in devtools that `queryExpansion.queries.length === 3`, `queryExpansion.rewrites.length === 2`, and that retrieval returns chunks consistent with the rewrites.
7. `docs/reasearch/rag-infrastructure-optimization.md` updated with the A3 progress entry (and a clear note that CLI eval coverage is deferred until the fixture grows).

## Out-of-Scope Risks (Acknowledged, Deferred)

- **Latency budget**: a chat now spends 2 LLM calls (A2 + A3) plus 3× embed + 3× LanceDB search per RAG turn. p95 latency rises from ~2s today to ~3-5s. Acceptable for personal-KB single-user; if it bites, A2 + A3 share the same fix (lightweight model profile).
- **No quality eval**: the saturated 12-question fixture cannot detect multi-query gain or regression. We're shipping on faith plus the qualitative manual e2e. The first real test case lands when the fixture grows.
- **LLM rewrite drift**: same mitigation as A2 — fallback bounds the worst case to single-query behavior.
- **Trace UI**: same as A2 — data captured on message, no UI render in v1.

## File Inventory (Phase 3)

| File | Action |
|---|---|
| `src/rag/query/expand.js` | new |
| `src/rag/query/expand.test.js` | new |
| `electron/rag/retrieval/multiQueryRetriever.js` | new |
| `electron/rag/retrieval/multiQueryRetriever.test.js` | new |
| `electron/rag/retrieval/hybridRetriever.js` | modify (add `names` param to `rrfFuse`) |
| `electron/rag/retrieval/hybridRetriever.test.js` | modify (1 test for `names` param) |
| `electron/RagVector.js` | modify (`performRAG` accepts `string \| string[]`) |
| `src/store/ragStore.js` | modify (`performRAG` accepts `string \| string[]`) |
| `src/store/docChatStore.js` | modify (sendMessage useRag branch: insert expandQuery, pass array to performRAG) |
| `docs/superpowers/specs/2026-05-07-rag-multi-query-expansion-design.md` | new (this file) |
| `docs/superpowers/plans/2026-05-07-rag-multi-query-expansion.md` | new (next step) |
| `docs/reasearch/rag-infrastructure-optimization.md` | modify (progress entry) |
