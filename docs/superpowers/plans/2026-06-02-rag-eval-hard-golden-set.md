# RAG Eval Hard Golden Set Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expand the RAG golden retrieval fixture with hard F/G/I/C cases, graded relevance judgments, and explicit distractors so the eval can expose current retrieval bottlenecks instead of preserving an easy full-score ceiling.

**Architecture:** This is a fixture-and-docs slice, not a retriever behavior change. `docs/rag/eval/baseline-questions.json` remains the canonical golden set; a small node:test guard enforces hard-set coverage; `docs/rag/eval/AUTHORING.md` and the research coverage analysis explain how to keep the set industrial-grade.

**Tech Stack:** Node.js `node:test`, JSON fixtures, existing `scripts/rag-eval-baseline.js`, existing `scripts/rag-eval-retrieval.js`, local LanceDB seed notes under `~/Library/Application Support/unpressnote/LanceDB/ragVectorStore`.

---

### Task 1: Add Fixture Quality Gate

**Files:**
- Create: `scripts/rag-eval-baseline.test.js`
- Read: `docs/rag/eval/baseline-questions.json`
- Use: `scripts/rag-eval-retrieval-lib.js`

- [x] **Step 1: Write the failing test**

Create `scripts/rag-eval-baseline.test.js` with a node:test that validates the baseline fixture, requires at least 50 total questions, and enforces minimum hard-slice coverage of C>=6, F>=8, G>=7, I>=5, at least 16 questions with `relevanceJudgments`, and at least 12 questions with hard negatives.

- [x] **Step 2: Run test to verify it fails**

Run:

```bash
node --test scripts/rag-eval-baseline.test.js
```

Expected: FAIL because the current fixture has 32 questions, only C=2/F=3/G=3/I=2, and no `relevanceJudgments`/hard negative entries.

### Task 2: Expand Hard Golden Questions

**Files:**
- Modify: `docs/rag/eval/baseline-questions.json`

- [x] **Step 1: Append 20 hard questions**

Append `rag-033` through `rag-052` before the closing `]`. Use only existing seed notes/chunks:

```text
seed-rag-cache-ui-next:0000:2eb8af2f
seed-rag-citation-next:0000:afbb5a51
seed-rag-embedding-bge-m3:0000:02f17b41
seed-rag-golden-questions:0000:cffd10ad
seed-rag-hybrid-rrf:0000:e5ba74cf
seed-rag-lancedb-index-profile:0000:3a6f6519
seed-rag-parent-child-context:0000:b9fbd512
seed-rag-parent-child-context:0001:cacc7c62
```

Distribution:

```text
C: rag-033..rag-036
F: rag-037..rag-041
G: rag-042..rag-045
I: rag-046..rag-048
X distractor negatives: rag-049..rag-052
```

Each new scored hard question must include `relevanceJudgments`. Prefer grade 3 for primary evidence, grade 2 for exact chunk evidence, grade 1 for supporting/background notes, and grade 0 for hard negatives. Use `hardNegativeNoteIds` or `hardNegativeChunkIds` for confusable evidence that should not be ranked highly.

- [x] **Step 2: Validate JSON and fixture schema**

Run:

```bash
npm run eval:rag:baseline
```

Expected:

```text
RAG baseline questions: 52
Ready for retrieval evaluation: 52
```

- [x] **Step 3: Run the fixture quality gate**

Run:

```bash
node --test scripts/rag-eval-baseline.test.js
```

Expected: PASS.

### Task 3: Refresh Authoring Guidance

**Files:**
- Modify: `docs/rag/eval/AUTHORING.md`

- [x] **Step 1: Update fixture count and target coverage**

Replace references to 32 questions / 30-35 questions with the new 52-question hard baseline. State that P0-C introduces a hard slice with graded relevance judgments and explicit hard negatives.

- [x] **Step 2: Add hard-question guidance**

Add a short section explaining that P0-C hard questions should prefer semantic paraphrase, pronoun/coreference, cross-note synthesis, cross-chunk evidence completeness, and confusable distractors.

- [x] **Step 3: Run authoring-adjacent tests**

Run:

```bash
npm run test:rag-retrieval
```

Expected: PASS.

### Task 4: Rerun Retrieval Eval and Analyze Bottlenecks

**Files:**
- Generated ignored: `docs/rag/eval/latest-report.json`
- Generated/local summary: `docs/rag/eval/latest-summary.md`
- Modify: `docs/reasearch/2026-06-02-rag-eval-coverage-analysis.md`

- [x] **Step 1: Run real retrieval eval**

Run:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" npm run eval:rag:retrieval
```

Expected: the runner writes `docs/rag/eval/latest-report.json` and `docs/rag/eval/latest-summary.md`. In this run, the full 10-retriever default path produced LanceDB trace noise and did not finish within 5 minutes, so the accepted P0-C result used the fast hard-set retriever subset `vector,hybrid,hybrid-rerank,multi-query`.

- [x] **Step 2: Inspect summary**

Run:

```bash
sed -n '1,220p' docs/rag/eval/latest-summary.md
```

Expected: the fixture line says 52 questions. Record whether `hybrid-rerank` still has Hit/Recall/MRR at 1.00 and whether precision/nDCG/MAP or category rows expose weaknesses.

- [x] **Step 3: Update coverage analysis**

Update `docs/reasearch/2026-06-02-rag-eval-coverage-analysis.md` with concrete P0-C numbers from `latest-summary.md` and a short bottleneck analysis.

### Task 5: Final Verification and Commit

**Files:**
- Modified: `scripts/rag-eval-baseline.test.js`
- Modified: `docs/rag/eval/baseline-questions.json`
- Modified: `docs/rag/eval/AUTHORING.md`
- Modified: `docs/reasearch/2026-06-02-rag-eval-coverage-analysis.md`
- Possibly modified: `docs/rag/eval/latest-summary.md`

- [x] **Step 1: Run all relevant tests**

Run:

```bash
npm run eval:rag:baseline
npm run test:rag-retrieval
```

Expected: both PASS.

- [x] **Step 2: Inspect git diff**

Run:

```bash
git status --short
git diff -- docs/rag/eval/baseline-questions.json scripts/rag-eval-baseline.test.js docs/rag/eval/AUTHORING.md docs/reasearch/2026-06-02-rag-eval-coverage-analysis.md docs/rag/eval/latest-summary.md
```

Expected: only P0-C fixture, test, and doc/report changes are present.

- [ ] **Step 3: Commit**

Run:

```bash
git add docs/rag/eval/baseline-questions.json scripts/rag-eval-baseline.test.js docs/rag/eval/AUTHORING.md docs/reasearch/2026-06-02-rag-eval-coverage-analysis.md docs/rag/eval/latest-summary.md docs/superpowers/plans/2026-06-02-rag-eval-hard-golden-set.md
git commit -m "test: expand rag hard golden set"
```

Expected: commit succeeds on branch `codex/rag-eval-hard-golden-set`.
