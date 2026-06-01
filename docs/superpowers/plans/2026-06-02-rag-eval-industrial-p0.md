# RAG Eval Industrial P0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the existing retrieval eval from recall-only aggregate reporting to noise-aware metrics plus per-question regression diagnostics.

**Architecture:** Keep the current eval runner shape. Add metric primitives in `electron/rag/retrieval/retrievalMetrics.js`, validate optional graded judgments in `scripts/rag-eval-retrieval-lib.js`, aggregate the new fields through existing summaries, and render a compact wins/losses table in `scripts/rag-eval-summary-md.js`.

**Tech Stack:** CommonJS, `node:test`, existing RAG eval scripts, existing JSON fixture format.

---

### Task 1: Noise-Aware Retrieval Metrics

**Files:**
- Modify: `electron/rag/retrieval/retrievalMetrics.js`
- Test: `electron/rag/retrieval/retrievalMetrics.test.js`

- [x] Add failing tests for `precisionAtK`, `ndcgAtK`, and `averagePrecisionAtK` using both legacy expected IDs and optional graded `relevanceJudgments`.
- [x] Run `node --test electron/rag/retrieval/retrievalMetrics.test.js` and verify the new assertions fail because fields are missing.
- [x] Implement relevance extraction, binary precision/AP, graded nDCG, and aggregate `mapAtK`.
- [x] Re-run the metrics tests and verify they pass.

### Task 2: Fixture Schema And Category Aggregation

**Files:**
- Modify: `scripts/rag-eval-retrieval-lib.js`
- Test: `scripts/rag-eval-retrieval-lib.test.js`

- [x] Add failing validation tests for `relevanceJudgments`, `hardNegativeNoteIds`, and `hardNegativeChunkIds`.
- [x] Add failing aggregation tests proving category summaries carry `precisionAtK`, `ndcgAtK`, and `mapAtK`.
- [x] Implement validation and aggregation propagation.
- [x] Re-run `node --test scripts/rag-eval-retrieval-lib.test.js`.

### Task 3: Per-Question Regression Diagnostics

**Files:**
- Modify: `scripts/rag-eval-retrieval-lib.js`
- Modify: `scripts/rag-eval-summary-md.js`
- Test: `scripts/rag-eval-retrieval-lib.test.js`
- Test: `scripts/rag-eval-summary-md.test.js`

- [x] Add failing tests for `buildTopPerQuestionDeltas()` and markdown rendering.
- [x] Implement per-question adjacent retriever deltas sorted by largest absolute MRR/quality movement.
- [x] Add `topPerQuestionDeltas` to the retrieval eval summary.
- [x] Render the Top per-question wins/losses table instead of the placeholder text.
- [x] Re-run retrieval eval tests.

### Task 4: Verification And Commit

**Files:**
- Modify only the files above plus this plan.

- [x] Run `npm run test:rag-retrieval`.
- [x] Run `git diff --check`.
- [x] Inspect `git diff --stat`.
- [ ] Commit the P0 implementation on `codex/rag-eval-industrial-p0`.
