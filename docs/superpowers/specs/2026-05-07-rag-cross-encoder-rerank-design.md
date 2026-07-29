# RAG Cross-Encoder Reranker Design

> Status: Draft
> Date: 2026-05-07
> Scope: Add an injectable cross-encoder rerank strategy to the existing hybrid retrieval pipeline, run it locally via transformers.js (ONNX), expose it as a measurable retriever in the eval CLI, and keep the heuristic reranker as the default until a quality decision is made on real data.
> Superseded default decision: the 2026-07-27 relevance design makes cross-encoder the runtime default and adds an independent relevance gate; this document remains the historical implementation record.

## Goal

Build the next retrieval-quality slice: a cross-encoder reranker (`Xenova/bge-reranker-base`, ONNX, int8-quantized) that scores `(query, passage)` pairs jointly with a transformer model, plug it into the existing hybrid retrieval stack as an **injectable strategy**, and let the eval CLI report `hybrid-rerank` (heuristic, current default) vs `hybrid-cross-rerank` (this phase) side-by-side on the existing golden question set.

The deliverable should let us answer:

- Does cross-encoder rerank beat the deterministic v1 reranker on Hit@k / Recall@k / MRR / AnsReady on the existing baseline?
- At what latency cost (p50, p95, max)?
- Where does cross-encoder win, where does it lose, and on what kind of question?
- All of the above without breaking the existing renderer-facing `[doc, distance]` contract, without forcing a new native dependency, and without changing the LanceDB schema or chunking behavior.

## Current Context

After the WIP-snapshot commit `c3b167e` the RAG stack is:

1. `src/rag/chunking/tiptapChunker.js` produces structured chunks (`chunkId`, `headingPath`, `blockType`, `tokenEstimate`, `contentHash`).
2. `electron/workers/vectorWorker.js` writes the 11-column `rag_vectors` LanceDB table; cache + stale-deletion via `electron/rag/chunkCache.js`.
3. `electron/RagVector.js#performRAG(query, k, noteId?)` delegates to `electron/rag/retrieval/hybridRetriever.js#retrieveHybridCandidates` with `rerank: true`.
4. `hybridRetriever` runs vector + keyword in parallel, fuses with RRF, and (when `rerank=true`) calls `electron/rag/retrieval/reranker.js#rerankCandidates` — a deterministic heuristic that scores by RRF score, vector similarity, token overlap, heading overlap, and exact phrase.
5. `scripts/rag-eval-retrieval.js` runs the golden fixture and reports `vector` / `hybrid` / `hybrid-rerank` retrievers side-by-side; output goes to `docs/rag/eval/latest-report.json`.
6. `resources/transformers/BAAI/bge-small-zh-v1.5/` is already in the repo from an earlier (now removed) embedding path. The directory + `extraResources` packaging is reusable.

Today's eval shows `hybrid-rerank` ties `vector` and `hybrid` on the controlled fixture (Hit@5 / Recall@5 / MRR all 1.00, AnsReady 0.73). The heuristic reranker has no signal to fall back on once token / heading / exact-phrase overlap saturates — semantically related but lexically different chunks systematically lose to lexically overlapping but topically off chunks. Cross-encoder is the canonical fix.

There is **no** model-based reranker in the project today. There is **no** transformers.js usage in runtime today (`@xenova/transformers` is not in `package.json`). The retired `BAAI/bge-small-zh-v1.5/` model is an embedding model — it cannot serve as a reranker.

## Non-Goals

This phase will **not**:

- Replace the deterministic heuristic reranker. Both strategies coexist; the runtime default stays `heuristic` until eval data justifies a switch.
- Change the LanceDB schema, chunking behavior, embedding provider, or the renderer-facing `[doc, distance]` contract.
- Move reranker inference to a worker / utility process. First version runs in the Electron main process, lazily loaded, single-instance.
- Add a remote reranker provider (Cohere Rerank, Jina Reranker API). This phase is local-only; remote adapters are a later concern.
- Add automatic eviction or warmup logic. The pipeline initializes on first use and stays loaded for the app's lifetime.
- Re-run the existing baseline against rewrites of the question fixture. The fixture is whatever is checked in.
- Add a UI toggle for the reranker strategy. The choice is exposed via `performRAG(query, k, noteId, options)` only; UI integration is a follow-up.
- Bundle the model weights into git. They are downloaded on demand via a script and `.gitignore`'d.

## Proposed Architecture

```text
┌────────────────────────────── Existing App ──────────────────────────────┐
│ Renderer                                                                 │
│  ragStore.performRAG(query, k, noteId?)            (no signature change) │
└───────────────────────────────┬──────────────────────────────────────────┘
                                ▼
┌──────────────────────── electron/RagVector.js ───────────────────────────┐
│  performRAG(query, k, noteId, options = {})                              │
│   - resolveRerankStrategy(options.rerankStrategyName)                    │
│       'cross-encoder' → lazy singleton from crossEncoderModel.js         │
│       null/'heuristic' → returns null → hybridRetriever uses default     │
│   - retrieveHybridCandidates({ ..., rerank: true, rerankStrategy })      │
└───────────────────────────────┬──────────────────────────────────────────┘
                                ▼
┌──────── electron/rag/retrieval/hybridRetriever.js ───────────────────────┐
│  retrieveHybridCandidates({ ..., rerank, rerankStrategy })               │
│   - vector + keyword + RRF fuse  (unchanged)                             │
│   - if rerank:                                                           │
│       strategy = rerankStrategy || createHeuristicStrategy()             │
│       reranked = await applyRerankStrategy(strategy, ...)                │
│       trace.retriever = strategy.name === 'heuristic'                    │
│         ? 'hybrid-rerank' : `hybrid-${strategy.name}`                    │
└───────────────────────────────┬──────────────────────────────────────────┘
                                ▼
┌────────── electron/rag/retrieval/rerankStrategy.js (new) ────────────────┐
│  createHeuristicStrategy() → { name:'heuristic', rerank() }              │
│    Wraps existing reranker.js#rerankCandidates                           │
│  applyRerankStrategy({ strategy, query, candidates, k })                 │
│    Validates strategy + delegates                                        │
└──────────────────────────────────────────────────────────────────────────┘

┌──────── electron/rag/retrieval/crossEncoderReranker.js (new) ────────────┐
│  createCrossEncoderStrategy({ scoreFn })                                 │
│    Returns { name:'cross-encoder', async rerank({ query, candidates, k })│
│    For each candidate: score = await scoreFn({ query, passage })         │
│    Sort desc, slice k, attach { rerank: { score, originalRank, ... } }   │
└──────────────────────────────────────────────────────────────────────────┘

┌──────── electron/rag/retrieval/crossEncoderModel.js (new) ───────────────┐
│  createCrossEncoderScoreFn({ loadPipeline, app })                        │
│    Lazy singleton over an @xenova/transformers text-classification       │
│    pipeline (Xenova/bge-reranker-base, quantized).                       │
│    Each call: pipe({ text: query, text_pair: passage }) → score          │
│    Loader path:                                                          │
│      app.isPackaged ? process.resourcesPath/transformers/BAAI/...        │
│                     : repo/resources/transformers/BAAI/...               │
└──────────────────────────────────────────────────────────────────────────┘

┌──────── scripts/rag-eval-retrieval.js (modified) ────────────────────────┐
│  Adds 'hybrid-cross-rerank' as a fourth retriever name.                  │
│  Same overfetch+fuse path as 'hybrid-rerank'; only the rerank step       │
│  differs (cross-encoder strategy instead of heuristic).                  │
│  CLI runs all four retrievers in one pass for direct comparison.         │
└──────────────────────────────────────────────────────────────────────────┘
```

## Strategy Interface (the load-bearing contract)

```javascript
// rerankStrategy
{
  name: string,                  // 'heuristic' | 'cross-encoder' | future
  async rerank({ query, candidates, k }): Candidate[]
}

// Candidate (input — produced by hybridRetriever#rrfFuse)
{
  rank: number,
  pageContent: string,
  rrfScore: number,
  distance: number | null,
  displaySimilarity: number | null,
  sourceRanks: { vector: number|null, keyword: number|null },
  metadata: { noteId, chunkId, headingPath, blockType, contentHash, ... },
}

// Candidate (output — strategy attaches rerank annotations)
{
  ...input,
  rank: number,                  // 1-indexed in reranked order
  rerank: {
    originalRank: number,        // pre-rerank rank
    score: number,
    signals: object,             // strategy-specific
  },
}
```

This is the **only** contract change in Phase 1. `composeRerankTrace` (existing) is unchanged: it reads `rerank.score` / `rerank.signals` from the candidate, so it works for both strategies without modification.

## Model Choice: `Xenova/bge-reranker-base`

| Option | Params | Local | Multilingual | License |
|---|---|---|---|---|
| `Xenova/bge-reranker-base` | 278M | ✅ via transformers.js ONNX (int8 ~70MB) | ✅ (incl. Chinese) | MIT (model), Apache-2.0 (transformers.js) |
| `Xenova/bge-reranker-large` | 560M | ✅ but ~140MB int8, slower | ✅ | MIT |
| `Xenova/bge-reranker-v2-m3` | 568M | ✅ but slower | ✅ best multilingual | MIT |
| Cohere Rerank API | — | ❌ remote | ✅ | proprietary |

**Choice: `bge-reranker-base`.** Reasons:

1. ~70MB int8 quantized fits the existing `extraResources` packaging budget. `extraResources` currently includes `BAAI/bge-small-zh-v1.5` (the retired embedding model, ~120MB FP32); adding base is well within installer norms.
2. base is fast enough to rerank 20 candidates in <500ms p95 on M-class CPUs (target).
3. v2-m3 is the better model but needs verification it works under transformers.js 2.x ONNX. Defer until we have a baseline number from base.
4. Local-only is a non-negotiable constraint for a personal knowledge base.

If the post-eval data shows base is insufficient, the strategy interface (`createCrossEncoderStrategy({ scoreFn })`) makes swapping the underlying model a 5-line change — only `crossEncoderModel.js` would change.

## Loading Strategy

1. **Lazy singleton.** `createCrossEncoderScoreFn()` returns a closure that resolves the transformers.js `pipeline()` on first invocation, caches the promise, and reuses it forever.
2. **No warmup at app boot.** RAG init does not await the pipeline. First user RAG query with `cross-encoder` strategy pays the warmup cost (200-800ms typical).
3. **No worker thread (yet).** First version runs inference inline in the main process. Cold start ~500ms, warm calls ~30-80ms per pair on CPU. With 20 pairs that's 600-1600ms for one rerank pass — acceptable for v1; if user-perceived latency is a problem, move to a `Worker` thread in a follow-up.
4. **Path resolution** mirrors `electron/RagVector.js:20` (`app.isPackaged ? process.resourcesPath : __dirname`).

## Failure Modes & Fallbacks

| Failure | Behavior | Rationale |
|---|---|---|
| Model files missing in `resources/transformers/BAAI/bge-reranker-base/` | `pipeline()` throws → strategy `rerank()` throws → hybridRetriever propagates → `performRAG()` throws | Loud failure preferred over silent fallback for a development setup; production adds graceful fallback when we know what user setup looks like. |
| `pipeline()` first-call OOM | Throws, same as above | Same. Adding fallback later is cheap. |
| `scoreFn()` returns NaN / non-number for one candidate | Coerced to 0 in `crossEncoderReranker.js`; candidate sinks to bottom | Resilience for ONNX weirdness without complicating the contract. |
| transformers.js not installed | `import('@xenova/transformers')` rejects → strategy resolution throws at first use | Detected at install; npm install fixes it. |

## Eval Integration

The CLI gains a fourth retriever name `hybrid-cross-rerank`:

- `EVAL_RAG_RETRIEVERS=vector,hybrid,hybrid-rerank,hybrid-cross-rerank npm run eval:rag:retrieval`
- All four run on the same overfetched (vector + keyword + RRF fused) candidate list. Only the rerank step differs.
- `latest-report.json` `byRetriever` block gains the new entry. Existing schema unchanged; consumers that read `byRetriever['hybrid-rerank']` are unaffected.
- No fixture changes. The existing 12-question baseline is the v1 yardstick.

The decision matrix at the end of Task 1.9:

| Observed | Decision |
|---|---|
| Hit@5 holds, MRR up, p95 latency < 500ms | Switch runtime default to `cross-encoder`. |
| Hit@5 holds, MRR holds | Keep `heuristic` default. Surface `cross-encoder` as opt-in setting. |
| Hit@5 down | Don't switch. Expand fixture to 30+ real questions before re-evaluating. |

## Out-of-Scope Risks (Acknowledged, Deferred)

- **Quantization quality drift.** int8 quantized rerankers can score 2-5% below FP32 on multilingual benchmarks. Acceptable for v1; can re-evaluate FP16 once we have a real baseline.
- **First-query stutter.** ~500ms cold start is visible. Not solved here; can be hidden by warming on app idle in a follow-up.
- **Test ergonomics.** Real cross-encoder calls in unit tests are too slow. The strategy is built around an injectable `scoreFn`, so tests pass deterministic mock scoring functions.

## Acceptance

Phase 1 is done when:

1. `npm run test:rag-retrieval` passes (existing 83 tests + new tests, no regressions).
2. `npm run test:rag-cross-rerank` passes (new test script added in Task 1.4).
3. `npm run model:download:reranker` succeeds end-to-end on a clean machine.
4. `npm run eval:rag:retrieval` with `EVAL_RAG_RETRIEVERS=...,hybrid-cross-rerank` writes a `latest-report.json` containing the new retriever's metrics.
5. `docs/reasearch/rag-infrastructure-optimization.md` is updated with the eval delta.
6. Decision (default switch or not) is recorded in the same doc.

## File Inventory (Phase 1)

| File | Action |
|---|---|
| `electron/rag/retrieval/rerankStrategy.js` | new |
| `electron/rag/retrieval/rerankStrategy.test.js` | new |
| `electron/rag/retrieval/crossEncoderReranker.js` | new |
| `electron/rag/retrieval/crossEncoderReranker.test.js` | new |
| `electron/rag/retrieval/crossEncoderModel.js` | new |
| `electron/rag/retrieval/crossEncoderModel.test.js` | new |
| `electron/rag/retrieval/hybridRetriever.js` | modify (accept `rerankStrategy`) |
| `electron/rag/retrieval/hybridRetriever.test.js` | modify (one new test) |
| `electron/RagVector.js` | modify (`performRAG` accepts `options`, resolveStrategy helper) |
| `electron/main.js` | modify (IPC handler accepts options) |
| `electron/preload.js` | modify (IPC bridge accepts options) |
| `scripts/rag-eval-retrieval.js` | modify (new retriever path) |
| `scripts/rag-eval-retrieval-lib.js` | modify (whitelist) |
| `scripts/rag-eval-retrieval-lib.test.js` | modify (whitelist test) |
| `scripts/download-reranker-model.js` | new |
| `package.json` | modify (dep + npm scripts) |
| `package-lock.json` | modify (dep lockfile) |
| `.gitignore` | modify (exclude model weights) |
| `resources/transformers/BAAI/bge-reranker-base/.gitkeep` | new (placeholder) |
| `docs/reasearch/rag-infrastructure-optimization.md` | modify (progress entry) |
| `docs/rag/eval/AUTHORING.md` | modify (retriever name) |
