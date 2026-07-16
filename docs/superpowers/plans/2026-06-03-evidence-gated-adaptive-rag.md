# Evidence-Gated Adaptive RAG Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an evidence-gated adaptive controller to `searchNotes` that preserves the current retrieval baseline, skips readiness LLM calls for clear fast-path cases, runs at most one targeted fallback, and exposes trace/eval metrics proving adaptive-vs-baseline outcome.

**Architecture:** Add a pure `evidenceReadiness` module for deterministic checks, strict JSON parsing, prompt construction, and answer-policy derivation. Add an `adaptiveRagController` module that owns retrieval orchestration and fallback dispatch, while `searchNotes` keeps tool schema, global citation IDs, final instructions, and the `AIDOC_RAG_ADAPTIVE_DISABLE=1` baseline path.

**Tech Stack:** Node.js CommonJS for Electron main/tool modules, ESM query helpers injected from existing `loadDeps`, `node:test` + `node:assert/strict`, Vercel AI SDK tool shape, LanceDB retrieval adapter in agentic eval, existing RAG eval JSON fixture.

---

## File Structure

- Create `electron/aiGeneration/tools/evidenceReadiness.js`
  - Pure readiness helpers: allowed labels, threshold constants, answer-policy derivation, JSON parser, deterministic final/candidate classifier, prompt builder, and `evaluateEvidenceReadiness`.
- Create `electron/aiGeneration/tools/evidenceReadiness.test.js`
  - Unit tests for parser, policy derivation, deterministic fast path, malformed judge output, and ranking/query mismatch candidates.
- Create `electron/aiGeneration/tools/adaptiveRagController.js`
  - Runtime controller: prepare rewritten/expanded queries, run initial retrieval, convert evidence, evaluate readiness, dispatch one fallback, record `adaptiveTrace`.
- Create `electron/aiGeneration/tools/adaptiveRagController.test.js`
  - Mocked retrieval/judge tests proving fast path, no-evidence path, fallback dispatch, no `expandContext: false`, and trace shape.
- Modify `electron/rag/retrieval/multiQueryRetriever.js`
  - Expose top-level `trace.candidates[]` for reranked multi-query results, aligned with the single-query `hybrid-rerank` trace contract.
- Modify `electron/rag/retrieval/multiQueryRetriever.test.js`
  - Add a contract test proving production multi-query traces include `rerankScore`, `rerankSignals`, and `sourceRanks` on top-level candidates.
- Modify `electron/aiGeneration/tools/searchNotes.js`
  - Extract baseline execution for kill switch, call controller by default, preserve global citation mapping and `mustPreserveTerms`, extend answer instructions for conservative states.
- Modify `electron/aiGeneration/tools/searchNotes.test.js`
  - Add adaptive return contract, kill-switch, conservative instruction, and context-default tests.
- Modify `electron/aiGeneration/agenticPrompt.js`
  - Replace generic repair loop with readiness-aware guidance.
- Modify `electron/aiGeneration/agenticPrompt.test.js`
  - Add readiness tests and remove expectations that require the old 3-search repair loop.
- Modify `package.json`
  - Ensure `npm run test:ai-generation` includes `electron/aiGeneration/tools/*.test.js`.
- Modify `scripts/rag-eval-retrieval-lib.js`
  - Allow adaptive eval objectives and validate `adaptiveExpectation`.
- Modify `scripts/rag-eval-agentic-lib.js`
  - Score adaptive readiness, aggregate branch metrics, join adaptive/baseline reports by question id, compute adaptive ON/OFF outcome deltas, and render markdown sections.
- Modify `scripts/rag-eval-agentic-lib.test.js`
  - Cover adaptive expectation validation inputs, readiness scoring, outcome deltas, branch smoke-test handling, and rendering.
- Modify `scripts/rag-eval-agentic.js`
  - Capture tool output readiness/adaptive trace, preserve actual tool-call counts, update eval `ragVectorAdapter` to accept retrieval options and expose `lastRetrievalTrace`, and include adaptive report fields.
- Create `scripts/rag-eval-agentic-compare.js`
  - Machine-compute Gate 0 by joining adaptive and baseline agentic reports by question id.
- Create `scripts/rag-eval-agentic-compare.test.js`
  - Cover compare script env parsing and required report paths.
- Create `scripts/rag-calibrate-readiness-thresholds.js`
  - Read retrieval eval traces and recommend confident-enough thresholds from observed answer-ready score distributions.
- Create `scripts/rag-calibrate-readiness-thresholds.test.js`
  - Cover calibration row extraction, percentile logic, recommendation, and env parsing.
- Modify `docs/rag/eval/baseline-questions.json`
  - Add adaptive objectives and `adaptiveExpectation` to a starter holdout; branches with fewer than 8 examples are reported as smoke tests.

## Shared Interfaces

Use these names consistently across tasks:

```js
const READINESS_LABELS = ['enough', 'query_mismatch', 'ranking_uncertain', 'no_evidence']
const FALLBACK_ACTIONS = ['none', 'second-search', 'cross-rerank', 'abstain']

function deriveAnswerPolicy({ finalLabel, evidenceCount }) {}
function parseEvidenceReadiness(text, deterministicFallback) {}
function classifyEvidenceDeterministically(input) {}
function hasConfidentEnoughEvidence(input) {}
async function evaluateEvidenceReadiness(input) {}
async function runEvidenceGatedSearch(input) {}
```

`runEvidenceGatedSearch` returns local citation IDs from `toEvidenceList`. `searchNotes` remains responsible for remapping local IDs to global monotonically increasing IDs before computing `mustPreserveTerms` and final `instruction`.

Trace contract for readiness:

```js
trace.candidates = [
  {
    rank: 1,
    originalRank: 2,
    rerankScore: 8.5,
    rerankSignals: { rrfScore: 0.03, vectorSimilarity: 0.8, tokenOverlap: 0.4, headingOverlap: 0.2, exactPhrase: 1 },
    rrfScore: 0.03,
    sourceRanks: { q0: 1, q1: 4 },
    noteId: 'note-id',
    chunkId: 'note-id:0000:hash',
    headingPath: ['RAG'],
    preview: 'short preview'
  }
]
```

Both single-query `hybrid-rerank` and multi-query traces must satisfy this top-level shape. `hasConfidentEnoughEvidence` must not read `perQueryTraces[].candidates` for final ranking confidence.

## Task 0: Multi-Query Trace Contract For Readiness

**Files:**
- Modify: `electron/rag/retrieval/multiQueryRetriever.js`
- Modify: `electron/rag/retrieval/multiQueryRetriever.test.js`

- [ ] **Step 1: Add failing multi-query trace contract test**

Append this test to `electron/rag/retrieval/multiQueryRetriever.test.js`:

```js
test('multi-query trace exposes top-level reranked candidate scores for readiness gates', async () => {
  const result = await retrieveMultiQuery({
    queries: ['original q', 'paraphrase one'],
    k: 2,
    table: makeStubTable(
      [
        [row('a', 0.1), row('b', 0.2)],
        [row('b', 0.15), row('c', 0.25)],
      ],
    ),
    embeddings: makeStubEmbeddings(),
    keywordIndex: makeStubKeywordIndex(),
    now: makeNow(),
  })

  assert.equal(result.trace.retriever, 'multi-query')
  assert.equal(result.trace.candidates.length, result.candidates.length)
  for (const item of result.trace.candidates) {
    assert.equal(typeof item.rank, 'number')
    assert.equal(typeof item.originalRank, 'number')
    assert.equal(typeof item.rerankScore, 'number')
    assert.equal(typeof item.rerankSignals, 'object')
    assert.equal(typeof item.rerankSignals.rrfScore, 'number')
    assert.equal(typeof item.rerankSignals.vectorSimilarity, 'number')
    assert.equal(typeof item.rerankSignals.tokenOverlap, 'number')
    assert.equal(typeof item.rerankSignals.headingOverlap, 'number')
    assert.equal(typeof item.rerankSignals.exactPhrase, 'number')
    assert.equal(typeof item.sourceRanks, 'object')
    assert.equal(typeof item.noteId, 'string')
    assert.equal(typeof item.chunkId, 'string')
    assert.equal(Array.isArray(item.headingPath), true)
    assert.equal(typeof item.preview, 'string')
  }
})
```

- [ ] **Step 2: Run the trace contract test and verify it fails**

Run:

```bash
node --test electron/rag/retrieval/multiQueryRetriever.test.js
```

Expected: FAIL because `result.trace.candidates` is currently `undefined` for multi-query traces.

- [ ] **Step 3: Implement top-level multi-query trace candidates**

In `electron/rag/retrieval/multiQueryRetriever.js`, import `buildPreview` from `vectorRetriever`:

```js
const { buildPreview } = require('./vectorRetriever')
```

Add this helper near the top of the file:

```js
function composeRerankedCandidateTrace(candidate) {
  return {
    rank: candidate.rank,
    originalRank: candidate.rerank?.originalRank ?? candidate.rank,
    rerankScore: candidate.rerank?.score ?? null,
    rerankSignals: candidate.rerank?.signals ?? {},
    rrfScore: candidate.rrfScore,
    sourceRanks: candidate.sourceRanks,
    noteId: candidate.metadata?.noteId ?? null,
    chunkId: candidate.metadata?.chunkId ?? null,
    headingPath: candidate.metadata?.headingPath ?? [],
    blockType: candidate.metadata?.blockType ?? null,
    distance: candidate.distance,
    displaySimilarity: candidate.displaySimilarity,
    contentHash: candidate.metadata?.contentHash ?? null,
    preview: buildPreview(candidate.pageContent),
  }
}
```

Inside the returned `trace` object for the multi-query branch, add:

```js
candidates: reranked.map(composeRerankedCandidateTrace),
```

Place it beside `perQueryTraces`, before `fusion`.

- [ ] **Step 4: Run multi-query trace tests**

Run:

```bash
node --test electron/rag/retrieval/multiQueryRetriever.test.js
```

Expected: PASS.

- [ ] **Step 5: Commit trace contract**

```bash
git add electron/rag/retrieval/multiQueryRetriever.js electron/rag/retrieval/multiQueryRetriever.test.js
git commit -m "feat: expose multi-query rerank trace candidates"
```

Only stage these files.

## Task 1: Readiness Parser And Deterministic Classifier

**Files:**
- Create: `electron/aiGeneration/tools/evidenceReadiness.js`
- Create: `electron/aiGeneration/tools/evidenceReadiness.test.js`
- Modify: `package.json`

- [ ] **Step 1: Write failing readiness tests**

Create `electron/aiGeneration/tools/evidenceReadiness.test.js` with these tests:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  READINESS_LABELS,
  deriveAnswerPolicy,
  parseEvidenceReadiness,
  classifyEvidenceDeterministically,
  hasConfidentEnoughEvidence,
  buildEvidenceReadinessPrompt,
} = require('./evidenceReadiness')

function traceWithScores(scores) {
  return {
    retriever: 'multi-query',
    candidates: scores.map((score, index) => ({
      rank: index + 1,
      rerankScore: score,
      rerankSignals: {
        tokenOverlap: index === 0 ? 0.45 : 0.25,
        headingOverlap: index === 0 ? 0.25 : 0.1,
        exactPhrase: index === 0 ? 1 : 0,
      },
      sourceRanks: { vector: index + 1, keyword: index + 2 },
      noteId: `n${index + 1}`,
      chunkId: `c${index + 1}`,
      headingPath: ['RAG'],
    })),
  }
}

test('READINESS_LABELS exposes exactly the four V1 labels', () => {
  assert.deepEqual(READINESS_LABELS, ['enough', 'query_mismatch', 'ranking_uncertain', 'no_evidence'])
})

test('deriveAnswerPolicy is deterministic from final label and evidence count', () => {
  assert.equal(deriveAnswerPolicy({ finalLabel: 'enough', evidenceCount: 2 }), 'answer_from_evidence')
  assert.equal(deriveAnswerPolicy({ finalLabel: 'query_mismatch', evidenceCount: 2 }), 'answer_supported_parts_only')
  assert.equal(deriveAnswerPolicy({ finalLabel: 'ranking_uncertain', evidenceCount: 1 }), 'answer_supported_parts_only')
  assert.equal(deriveAnswerPolicy({ finalLabel: 'no_evidence', evidenceCount: 4 }), 'abstain_no_evidence')
  assert.equal(deriveAnswerPolicy({ finalLabel: 'enough', evidenceCount: 0 }), 'abstain_no_evidence')
})

test('parseEvidenceReadiness accepts valid JSON and ignores model-provided answerPolicy', () => {
  const parsed = parseEvidenceReadiness(JSON.stringify({
    label: 'query_mismatch',
    confidence: 2,
    reason: 'missing exact entity',
    missingAspects: ['embeddingDim'],
    followUpQueries: ['embeddingDim rag_vectors', '', 'index profile', 'extra query'],
    answerPolicy: 'answer_from_evidence',
  }))

  assert.equal(parsed.label, 'query_mismatch')
  assert.equal(parsed.confidence, 1)
  assert.equal(parsed.reason, 'missing exact entity')
  assert.deepEqual(parsed.missingAspects, ['embeddingDim'])
  assert.deepEqual(parsed.followUpQueries, ['embeddingDim rag_vectors', 'index profile', 'extra query'])
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'answerPolicy'), false)
})

test('parseEvidenceReadiness rejects unknown labels including deferred local_context_missing', () => {
  const fallback = { label: 'no_evidence', confidence: 0, reason: 'fallback', missingAspects: [], followUpQueries: [] }
  const parsed = parseEvidenceReadiness('{"label":"local_context_missing"}', fallback)

  assert.equal(parsed.label, 'no_evidence')
  assert.equal(parsed.reason, 'readiness judge parse failed')
  assert.match(parsed.parseError, /label/)
})

test('classifyEvidenceDeterministically returns final no_evidence for empty evidence', () => {
  const result = classifyEvidenceDeterministically({
    question: '我的笔记里有没有 X?',
    rewrittenQuery: '我的笔记里有没有 X?',
    evidence: [],
    trace: null,
  })

  assert.equal(result.label, 'no_evidence')
  assert.equal(result.final, true)
  assert.equal(result.reason, 'empty evidence')
})

test('hasConfidentEnoughEvidence passes only when evidence and trace thresholds are strong', () => {
  const strong = hasConfidentEnoughEvidence({
    rewrittenQuery: 'RAG embeddingModel embeddingDim',
    evidence: [
      { content: 'RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。' },
      { content: 'index-profile.json 会校验 embeddingModel 和 embeddingDim。' },
    ],
    trace: traceWithScores([9, 3]),
  })
  const weak = hasConfidentEnoughEvidence({
    rewrittenQuery: 'RAG embeddingModel embeddingDim',
    evidence: [{ content: 'RAG 这里有一些相关内容。' }],
    trace: traceWithScores([3.1, 3.0]),
  })

  assert.equal(strong, true)
  assert.equal(weak, false)
})

test('classifyEvidenceDeterministically returns final enough for confident evidence', () => {
  const result = classifyEvidenceDeterministically({
    question: 'RAG embeddingModel 和 embeddingDim 是什么？',
    rewrittenQuery: 'RAG embeddingModel embeddingDim',
    evidence: [
      { content: 'RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。' },
      { content: 'index-profile.json 会校验 embeddingModel 和 embeddingDim。' },
    ],
    trace: traceWithScores([9, 3]),
  })

  assert.equal(result.label, 'enough')
  assert.equal(result.final, true)
  assert.equal(result.reason, 'confident evidence')
})

test('classifyEvidenceDeterministically suggests query_mismatch when strong query terms are absent', () => {
  const result = classifyEvidenceDeterministically({
    question: 'embeddingDim 是多少？',
    rewrittenQuery: 'embeddingDim rag_vectors',
    evidence: [
      { content: '这段只讨论 citation 格式。' },
      { content: '这段只讨论答案引用。' },
    ],
    trace: traceWithScores([4, 3]),
  })

  assert.equal(result.label, 'query_mismatch')
  assert.equal(result.final, false)
})

test('classifyEvidenceDeterministically suggests ranking_uncertain for close heuristic scores', () => {
  const result = classifyEvidenceDeterministically({
    question: '哪条机制防止复用旧索引？',
    rewrittenQuery: '拒绝复用旧索引 index-profile.json',
    evidence: [
      { content: 'index-profile.json 记录 embeddingModel。' },
      { content: '旧索引不能混用。' },
    ],
    trace: traceWithScores([4.1, 4.0]),
  })

  assert.equal(result.label, 'ranking_uncertain')
  assert.equal(result.final, false)
})

test('buildEvidenceReadinessPrompt includes labels, deterministic hint, evidence, and JSON contract', () => {
  const prompt = buildEvidenceReadinessPrompt({
    question: 'q',
    rewrittenQuery: 'rq',
    expandedQueries: ['rq'],
    evidence: [{ citationId: 1, noteId: 'n1', chunkId: 'c1', preview: 'preview text' }],
    traceSummary: { retriever: 'multi-query', candidates: 1 },
    deterministicCandidate: { label: 'ranking_uncertain', reason: 'close score' },
  })

  assert.match(prompt, /enough/)
  assert.match(prompt, /query_mismatch/)
  assert.match(prompt, /ranking_uncertain/)
  assert.match(prompt, /no_evidence/)
  assert.match(prompt, /preview text/)
  assert.match(prompt, /JSON only/)
})
```

- [ ] **Step 2: Run readiness tests and verify they fail**

Run:

```bash
node --test electron/aiGeneration/tools/evidenceReadiness.test.js
```

Expected: FAIL with `Cannot find module './evidenceReadiness'`.

- [ ] **Step 3: Implement `evidenceReadiness.js`**

Create `electron/aiGeneration/tools/evidenceReadiness.js` with these exported constants and functions:

```js
const READINESS_LABELS = ['enough', 'query_mismatch', 'ranking_uncertain', 'no_evidence']
const FALLBACK_ACTIONS = ['none', 'second-search', 'cross-rerank', 'abstain']

const READINESS_THRESHOLDS = {
  MIN_EVIDENCE_COUNT: 2,
  MIN_QUERY_TERM_COVERAGE: 0.65,
  CONFIDENT_TERM_SIGNAL_THRESHOLD: 1.2,
  TERM_SIGNAL_MARGIN_TOLERANCE: 0.35,
  CONFIDENT_SCORE_THRESHOLD: 6.5,
  CONFIDENT_MARGIN_THRESHOLD: 1.25,
  UNCERTAIN_MARGIN_THRESHOLD: 0.35,
  LOW_SCORE_THRESHOLD: 4,
}
```

These are bootstrap thresholds, not final product thresholds. Task 7 calibrates them on real holdout traces before Gate 0 is evaluated. Do not raise the score threshold without calibration evidence.

Implementation requirements:

- `deriveAnswerPolicy({ finalLabel, evidenceCount })`
  - Return `abstain_no_evidence` when `evidenceCount <= 0` or final label is `no_evidence`.
  - Return `answer_from_evidence` only for `enough` with evidence.
  - Return `answer_supported_parts_only` for `query_mismatch` or `ranking_uncertain` with evidence.
- `parseEvidenceReadiness(text, deterministicFallback)`
  - Parse strict JSON object.
  - Accept only `READINESS_LABELS`.
  - Clamp confidence to `[0, 1]`; missing confidence becomes `0`.
  - Normalize `missingAspects` and `followUpQueries` as non-empty string arrays.
  - Trim `followUpQueries` to 3.
  - Drop any `answerPolicy` field from the model.
  - On parse/validation failure, return deterministic fallback with `reason: "readiness judge parse failed"` and `parseError`.
- `hasConfidentEnoughEvidence({ rewrittenQuery, evidence, trace })`
  - Extract strong query terms from ASCII words, camelCase identifiers, Chinese alphanumeric terms, and exact quoted/code-ish terms.
  - Compute top-3 evidence coverage over terms.
  - Use `trace.candidates[0].rerankScore`, `trace.candidates[1].rerankScore`, and `rerankSignals` to compute score and combined term signal.
  - Return `false` if required trace fields are missing.
- `classifyEvidenceDeterministically(input)`
  - Empty evidence returns `{ label: 'no_evidence', final: true, confidence: 1, reason: 'empty evidence' }`.
  - Confident evidence returns `{ label: 'enough', final: true, confidence: 0.9, reason: 'confident evidence' }`.
  - Missing strong terms returns non-final `query_mismatch`.
  - Close score or low score with plausible source overlap returns non-final `ranking_uncertain`.
  - Otherwise return `{ label: null, final: false, confidence: 0, reason: 'ambiguous evidence' }`.
- `buildEvidenceReadinessPrompt(input)`
  - Return a compact string with the four labels, question, rewritten query, expanded queries, evidence previews, trace summary, deterministic candidate, and JSON-only schema.
- `evaluateEvidenceReadiness(input)`
  - Run deterministic classifier first.
  - If deterministic result is final, return it with `judgeUsed: false`.
  - If ambiguous and `generate` is provided, call `generate({ messages })`, parse `result.text`, and return parsed label with `judgeUsed: true`.
  - If `generate` throws, return deterministic fallback and include `judgeError`.

Use helper functions inside the file; keep them unexported unless tests need them. Export:

```js
module.exports = {
  READINESS_LABELS,
  FALLBACK_ACTIONS,
  READINESS_THRESHOLDS,
  deriveAnswerPolicy,
  parseEvidenceReadiness,
  classifyEvidenceDeterministically,
  hasConfidentEnoughEvidence,
  buildEvidenceReadinessPrompt,
  evaluateEvidenceReadiness,
}
```

- [ ] **Step 4: Run readiness tests and verify they pass**

Run:

```bash
node --test electron/aiGeneration/tools/evidenceReadiness.test.js
```

Expected: PASS for all tests in `evidenceReadiness.test.js`.

- [ ] **Step 5: Update ai-generation test script to include tool tests**

Modify `package.json`:

```json
"test:ai-generation": "node --test electron/aiGeneration/*.test.js electron/aiGeneration/tools/*.test.js src/services/aiGeneration/*.test.js"
```

Run:

```bash
npm run test:ai-generation
```

Expected: existing ai-generation tests plus `searchNotes` and `evidenceReadiness` tests run and pass.

- [ ] **Step 6: Commit readiness module**

```bash
git add package.json electron/aiGeneration/tools/evidenceReadiness.js electron/aiGeneration/tools/evidenceReadiness.test.js
git commit -m "feat: add evidence readiness classifier"
```

Only stage these files. Leave unrelated dirty files unstaged.

## Task 2: Adaptive RAG Controller

**Files:**
- Create: `electron/aiGeneration/tools/adaptiveRagController.js`
- Create: `electron/aiGeneration/tools/adaptiveRagController.test.js`

- [ ] **Step 1: Write failing controller tests**

Create `electron/aiGeneration/tools/adaptiveRagController.test.js` with tests covering these cases:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const { runEvidenceGatedSearch } = require('./adaptiveRagController')

function makeDeps(overrides = {}) {
  const calls = { performRAG: [], standalone: [], expand: [], generate: [] }
  const ragVector = {
    lastRetrievalTrace: overrides.trace || null,
    async performRAG(queries, k, noteId, options = {}) {
      calls.performRAG.push({ queries, k, noteId, options })
      const next = Array.isArray(overrides.results) ? overrides.results.shift() : overrides.results
      return next || []
    },
  }
  return {
    calls,
    input: {
      question: '原始问题',
      k: 5,
      explicitNoteId: null,
      noteIdHint: null,
      ragVector,
      getHistory: () => [],
      generate: async ({ messages }) => {
        calls.generate.push(messages)
        return overrides.generateResult || { text: '{"label":"enough","confidence":0.8,"reason":"ok","missingAspects":[],"followUpQueries":[]}' }
      },
      standaloneQuery: async ({ question }) => {
        calls.standalone.push(question)
        return { rewritten: overrides.rewritten || question }
      },
      expandQuery: async ({ question }) => {
        calls.expand.push(question)
        return { queries: overrides.expandedQueries || [question] }
      },
      toEvidenceList: (results) => results.map(([doc, score], index) => ({
        citationId: index + 1,
        noteId: doc.metadata.noteId,
        chunkId: doc.metadata.chunkId,
        headingPath: doc.metadata.headingPath || [],
        preview: doc.pageContent.slice(0, 80),
        content: doc.pageContent,
        score,
      })),
      getNoteTitle: (id) => id,
      getLastTrace: () => ragVector.lastRetrievalTrace,
    },
  }
}

function doc(text, metadata = {}) {
  return [{ pageContent: text, metadata: { noteId: 'n1', chunkId: 'c1', ...metadata } }, 0.1]
}

function strongTrace() {
  return {
    retriever: 'multi-query',
    candidates: [
      { rank: 1, rerankScore: 9, rerankSignals: { tokenOverlap: 0.5, headingOverlap: 0.3, exactPhrase: 1 } },
      { rank: 2, rerankScore: 3, rerankSignals: { tokenOverlap: 0.1, headingOverlap: 0.1, exactPhrase: 0 } },
    ],
  }
}

test('confident enough returns without fallback or readiness judge', async () => {
  const deps = makeDeps({
    trace: strongTrace(),
    rewritten: 'RAG embeddingModel embeddingDim',
    results: [[
      doc('RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。', { chunkId: 'c1' }),
      doc('index-profile.json 会校验 embeddingModel 和 embeddingDim。', { chunkId: 'c2' }),
    ]],
  })
  deps.input.ragVector.lastRetrievalTrace = strongTrace()

  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.readiness.finalLabel, 'enough')
  assert.equal(result.readiness.answerPolicy, 'answer_from_evidence')
  assert.equal(result.readiness.fallbackAction, 'none')
  assert.equal(result.readiness.judgeCalls, 0)
  assert.equal(deps.calls.performRAG.length, 1)
  assert.equal(deps.calls.generate.length, 0)
  assert.equal(result.adaptiveTrace.stages.length, 1)
})

test('empty evidence returns no_evidence without fallback or judge', async () => {
  const deps = makeDeps({ results: [[]] })
  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.readiness.finalLabel, 'no_evidence')
  assert.equal(result.readiness.answerPolicy, 'abstain_no_evidence')
  assert.equal(result.readiness.fallbackAction, 'abstain')
  assert.equal(result.readiness.judgeCalls, 0)
  assert.equal(deps.calls.performRAG.length, 1)
})

test('query_mismatch runs one second search with follow-up queries and preserves context default', async () => {
  const deps = makeDeps({
    results: [
      [doc('citation 相关内容', { chunkId: 'wrong' })],
      [doc('embeddingDim 是 1024。', { chunkId: 'right' })],
    ],
    generateResult: {
      text: JSON.stringify({
        label: 'query_mismatch',
        confidence: 0.8,
        reason: 'missing term',
        missingAspects: ['embeddingDim'],
        followUpQueries: ['embeddingDim rag_vectors'],
      }),
    },
  })

  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.readiness.fallbackAction, 'second-search')
  assert.equal(deps.calls.performRAG.length, 2)
  assert.deepEqual(deps.calls.performRAG[1].queries, ['embeddingDim rag_vectors'])
  assert.equal(Object.prototype.hasOwnProperty.call(deps.calls.performRAG[0].options, 'expandContext'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(deps.calls.performRAG[1].options, 'expandContext'), false)
})

test('ranking_uncertain runs one cross-rerank fallback', async () => {
  const closeTrace = {
    retriever: 'multi-query',
    candidates: [
      { rank: 1, rerankScore: 4.1, rerankSignals: { tokenOverlap: 0.3, headingOverlap: 0.1, exactPhrase: 0 } },
      { rank: 2, rerankScore: 4.0, rerankSignals: { tokenOverlap: 0.25, headingOverlap: 0.1, exactPhrase: 0 } },
    ],
  }
  const deps = makeDeps({
    trace: closeTrace,
    results: [
      [doc('index-profile.json 相关。', { chunkId: 'c1' }), doc('旧索引相关。', { chunkId: 'c2' })],
      [doc('index-profile.json 拒绝复用旧索引。', { chunkId: 'c3' })],
    ],
    generateResult: {
      text: JSON.stringify({ label: 'ranking_uncertain', confidence: 0.7, reason: 'close ranks', missingAspects: [], followUpQueries: [] }),
    },
  })
  deps.input.ragVector.lastRetrievalTrace = closeTrace

  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.readiness.fallbackAction, 'cross-rerank')
  assert.equal(deps.calls.performRAG.length, 2)
  assert.equal(deps.calls.performRAG[1].options.rerankStrategyName, 'cross-encoder')
  assert.equal(Object.prototype.hasOwnProperty.call(deps.calls.performRAG[1].options, 'expandContext'), false)
})

test('fallback retrieval failure returns conservative evidence when initial evidence exists', async () => {
  const deps = makeDeps({
    results: [[doc('初始证据存在。', { chunkId: 'c1' })]],
    generateResult: {
      text: JSON.stringify({ label: 'query_mismatch', confidence: 0.7, reason: 'retry', missingAspects: [], followUpQueries: ['retry query'] }),
    },
  })
  deps.input.ragVector.performRAG = async (queries, k, noteId, options = {}) => {
    deps.calls.performRAG.push({ queries, k, noteId, options })
    if (deps.calls.performRAG.length === 2) throw new Error('retrieval down')
    return [doc('初始证据存在。', { chunkId: 'c1' })]
  }

  const result = await runEvidenceGatedSearch(deps.input)

  assert.equal(result.readiness.finalLabel, 'query_mismatch')
  assert.equal(result.readiness.answerPolicy, 'answer_supported_parts_only')
  assert.equal(result.adaptiveTrace.stages[1].fallbackError, 'retrieval down')
})
```

- [ ] **Step 2: Run controller tests and verify they fail**

Run:

```bash
node --test electron/aiGeneration/tools/adaptiveRagController.test.js
```

Expected: FAIL with `Cannot find module './adaptiveRagController'`.

- [ ] **Step 3: Implement `adaptiveRagController.js`**

Create `electron/aiGeneration/tools/adaptiveRagController.js` with:

```js
const {
  READINESS_THRESHOLDS,
  deriveAnswerPolicy,
  evaluateEvidenceReadiness,
} = require('./evidenceReadiness')
```

Implement these functions:

- `appendUnique(items, additions)` copied from `searchNotes.js` behavior or imported after Task 3 exports it.
- `safeCall(label, fn, fallback, traceWarnings)` for `standaloneQuery` and `expandQuery` failures.
- `runRetrievalStage({ name, ragVector, queries, k, targetNoteId, retrievalOptions, toEvidenceList, getNoteTitle, getLastTrace })`
  - Calls `ragVector.performRAG(queries, k, targetNoteId, retrievalOptions)`.
  - Converts results to evidence with `toEvidenceList`.
  - Reads retrieval trace from `getLastTrace()`.
  - Returns `{ stage, evidence, results, trace }`.
- `fallbackActionForLabel(label)`
  - `query_mismatch` -> `second-search`
  - `ranking_uncertain` -> `cross-rerank`
  - `no_evidence` -> `abstain`
  - `enough` -> `none`
- `runEvidenceGatedSearch(input)`
  - Required input keys: `question`, `k`, `ragVector`, `getHistory`, `generate`, `standaloneQuery`, `expandQuery`, `toEvidenceList`.
  - Optional input keys: `noteIdHint`, `explicitNoteId`, `getNoteTitle`, `getLastTrace`, `deterministicQueryHints`.
  - Initial retrieval options: `{ rerankStrategyName: 'heuristic' }`.
  - Never pass `expandContext: false`.
  - Call `evaluateEvidenceReadiness` after initial stage.
  - If first readiness is final enough/no-evidence, return.
  - For `query_mismatch`, use up to 3 parsed `followUpQueries`; when empty, use `[rewrittenQuery]` plus deterministic hints.
  - For `ranking_uncertain`, use same expanded queries with `{ rerankStrategyName: 'cross-encoder' }`.
  - Re-evaluate once after fallback.
  - Build `readiness` with `initialLabel`, `finalLabel`, `finalConfidence`, `answerPolicy`, `fallbackAction`, `missingAspects`, `judgeCalls`, `fastPathReason`.
  - Build `adaptiveTrace` with `policy: 'evidence-gated-v1'`, `thresholds: READINESS_THRESHOLDS`, `maxFallbacksPerQuestion: 1`, stages, final label, fallback action, and total milliseconds.

Keep the controller free of answer-generation prompt text. It should return evidence and readiness metadata only.

- [ ] **Step 4: Run controller tests and readiness tests**

Run:

```bash
node --test electron/aiGeneration/tools/evidenceReadiness.test.js electron/aiGeneration/tools/adaptiveRagController.test.js
```

Expected: PASS.

- [ ] **Step 5: Commit controller**

```bash
git add electron/aiGeneration/tools/adaptiveRagController.js electron/aiGeneration/tools/adaptiveRagController.test.js
git commit -m "feat: add adaptive rag controller"
```

Only stage these files.

## Task 3: Integrate Controller Into `searchNotes`

**Files:**
- Modify: `electron/aiGeneration/tools/searchNotes.js`
- Modify: `electron/aiGeneration/tools/searchNotes.test.js`

- [ ] **Step 1: Add failing `searchNotes` adaptive tests**

Append tests to `electron/aiGeneration/tools/searchNotes.test.js`:

```js
test('searchNotes adaptive path returns readiness and adaptiveTrace', async () => {
  const stubs = makeStubs({
    standaloneQuery: async ({ question }) => ({ rewritten: question }),
    expandQuery: async ({ question }) => ({ queries: [question] }),
  })
  const ragVector = {
    lastRetrievalTrace: {
      retriever: 'multi-query',
      candidates: [
        { rank: 1, rerankScore: 9, rerankSignals: { tokenOverlap: 0.5, headingOverlap: 0.3, exactPhrase: 1 } },
        { rank: 2, rerankScore: 3, rerankSignals: { tokenOverlap: 0.1, headingOverlap: 0.1, exactPhrase: 0 } },
      ],
    },
    async performRAG(queries, k, noteId, options) {
      assert.equal(Object.prototype.hasOwnProperty.call(options || {}, 'expandContext'), false)
      return [
        [{ pageContent: 'RAG 的 embeddingModel 是 bge-m3，embeddingDim 是 1024。', metadata: { noteId: 'n1', chunkId: 'c1' } }, 0.1],
        [{ pageContent: 'index-profile.json 会校验 embeddingModel 和 embeddingDim。', metadata: { noteId: 'n1', chunkId: 'c2' } }, 0.2],
      ]
    },
  }

  const tool = buildSearchNotesTool({
    tool: passthroughTool,
    z,
    ragVector,
    ...stubs,
    getLastTrace: () => ragVector.lastRetrievalTrace,
    env: {},
  })

  const result = await tool.execute({ query: 'RAG embeddingModel embeddingDim' })

  assert.equal(result.readiness.finalLabel, 'enough')
  assert.equal(result.readiness.answerPolicy, 'answer_from_evidence')
  assert.equal(result.readiness.judgeCalls, 0)
  assert.equal(result.adaptiveTrace.policy, 'evidence-gated-v1')
  assert.equal(result.status, 'evidence_found')
})

test('searchNotes kill switch uses pre-adaptive baseline path without readiness fields', async () => {
  const stubs = makeStubs()
  let callCount = 0
  const ragVector = makeRagVector(async () => {
    callCount += 1
    return [[{ pageContent: 'baseline evidence', metadata: { noteId: 'n1', chunkId: 'c1' } }, 0.1]]
  })

  const tool = buildSearchNotesTool({
    tool: passthroughTool,
    z,
    ragVector,
    ...stubs,
    env: { AIDOC_RAG_ADAPTIVE_DISABLE: '1' },
  })

  const result = await tool.execute({ query: 'q' })

  assert.equal(callCount, 1)
  assert.equal(Object.prototype.hasOwnProperty.call(result, 'readiness'), false)
  assert.equal(Object.prototype.hasOwnProperty.call(result, 'adaptiveTrace'), false)
})

test('searchNotes conservative readiness prepends supported-parts instruction', async () => {
  const stubs = makeStubs({
    generate: async () => ({ text: JSON.stringify({ label: 'query_mismatch', confidence: 0.7, reason: 'missing', missingAspects: ['x'], followUpQueries: [] }) }),
  })
  const ragVector = makeRagVector(async () => [
    [{ pageContent: 'partial evidence', metadata: { noteId: 'n1', chunkId: 'c1' } }, 0.1],
  ])

  const tool = buildSearchNotesTool({ tool: passthroughTool, z, ragVector, ...stubs, env: {} })
  const result = await tool.execute({ query: 'needs unknown x' })

  assert.equal(result.readiness.answerPolicy, 'answer_supported_parts_only')
  assert.match(result.instruction, /当前证据未被判定为完全充分/)
  assert.match(result.instruction, /只能回答证据直接支持的部分/)
})
```

- [ ] **Step 2: Run `searchNotes` tests and verify they fail**

Run:

```bash
node --test electron/aiGeneration/tools/searchNotes.test.js
```

Expected: FAIL because `buildSearchNotesTool` does not accept `env`, does not call the controller, and does not return readiness fields.

- [ ] **Step 3: Refactor baseline execution inside `searchNotes.js`**

In `electron/aiGeneration/tools/searchNotes.js`:

- Export `appendUnique` so controller can share it, or keep a local duplicate in controller from Task 2.
- Add `env = process.env` to `buildSearchNotesTool` parameters.
- Move current execute body after `k` and note-id parsing into an internal `async runBaselineSearch(args)` function.
- Keep existing behavior byte-for-byte for:
  - standalone failure fallback
  - expansion failure fallback
  - deterministic hints
  - global citation ID mapping
  - `mustPreserveTerms`
  - no-evidence instruction
  - `trace`

Use this kill-switch branch at the top of `execute` after parsing args:

```js
if (env?.AIDOC_RAG_ADAPTIVE_DISABLE === '1') {
  return await runBaselineSearch(args)
}
```

- [ ] **Step 4: Wire adaptive controller in `searchNotes.js`**

Import:

```js
const { runEvidenceGatedSearch } = require('./adaptiveRagController')
```

In the non-kill-switch path:

- Call `runEvidenceGatedSearch` with `question: query`, `k`, `explicitNoteId`, `noteIdHint`, `ragVector`, `getHistory`, `generate`, `standaloneQuery`, `expandQuery`, `toEvidenceList`, `getNoteTitle`, `getLastTrace`, and deterministic hints from `deriveDeterministicQueryHints`.
- Map returned local evidence to global citation IDs.
- Recompute `mustPreserveTerms` from global evidence.
- Use `buildEvidenceInstruction(mustPreserveTerms)` for `answer_from_evidence`.
- Prepend conservative prefix when `answerPolicy === 'answer_supported_parts_only'`.
- Use existing no-evidence instruction when `answerPolicy === 'abstain_no_evidence'`.

Return:

```js
{
  evidence,
  rewrittenQuery: controllerResult.rewrittenQuery,
  expandedQueries: controllerResult.expandedQueries,
  noteIdHint: controllerResult.noteIdHint,
  count: evidence.length,
  status,
  instruction,
  mustPreserveTerms,
  trace: controllerResult.trace,
  readiness: controllerResult.readiness,
  adaptiveTrace: controllerResult.adaptiveTrace,
}
```

- [ ] **Step 5: Run `searchNotes` and controller tests**

Run:

```bash
node --test electron/aiGeneration/tools/evidenceReadiness.test.js electron/aiGeneration/tools/adaptiveRagController.test.js electron/aiGeneration/tools/searchNotes.test.js
```

Expected: PASS.

- [ ] **Step 6: Run package ai-generation tests**

Run:

```bash
npm run test:ai-generation
```

Expected: PASS.

- [ ] **Step 7: Commit searchNotes integration**

```bash
git add electron/aiGeneration/tools/searchNotes.js electron/aiGeneration/tools/searchNotes.test.js
git commit -m "feat: route searchNotes through adaptive controller"
```

Only stage these files.

## Task 4: Align Agent Prompt With Readiness Budget

**Files:**
- Modify: `electron/aiGeneration/agenticPrompt.js`
- Modify: `electron/aiGeneration/agenticPrompt.test.js`

- [ ] **Step 1: Add failing prompt tests**

Add tests to `electron/aiGeneration/agenticPrompt.test.js`:

```js
test('agentic prompt tells model to trust searchNotes readiness fields', () => {
  assert.match(AGENTIC_SYSTEM_PROMPT, /readiness\.finalLabel/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /answer_from_evidence/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /answer_supported_parts_only/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /abstain_no_evidence/)
})

test('agentic prompt does not keep generic three-search repair loop', () => {
  assert.doesNotMatch(AGENTIC_SYSTEM_PROMPT, /最多累计 3 次/)
  assert.doesNotMatch(AGENTIC_SYSTEM_PROMPT, /第一次检索证据不充分时，可以用不同 query 再次调用/)
})

test('agentic prompt only allows another tool call for explicit new sub-question', () => {
  assert.match(AGENTIC_SYSTEM_PROMPT, /新的子问题/)
  assert.match(AGENTIC_SYSTEM_PROMPT, /不要为了修复同一个检索结果反复调用/)
})
```

- [ ] **Step 2: Run prompt tests and verify they fail**

Run:

```bash
node --test electron/aiGeneration/agenticPrompt.test.js
```

Expected: FAIL because prompt still contains the generic 3-call repair loop and no readiness fields.

- [ ] **Step 3: Update `AGENTIC_SYSTEM_PROMPT`**

In `electron/aiGeneration/agenticPrompt.js`:

- Remove the line that says insufficient first retrieval can trigger different-query calls up to 3 times.
- Replace it with these rules:

```js
'4. `searchNotes` 会返回 `readiness.finalLabel` 和 `readiness.answerPolicy`，这些字段代表工具内部已经完成一次证据诊断和最多一次修复。',
'   - `readiness.finalLabel: "enough"` 或 `readiness.answerPolicy: "answer_from_evidence"` → 直接基于证据回答，不要为了同一个问题再次检索。',
'   - `readiness.answerPolicy: "answer_supported_parts_only"` → 只回答证据直接支持的部分，并明确说明缺少什么证据；不要为了修复同一个检索结果反复调用 `searchNotes`。',
'   - `readiness.finalLabel: "no_evidence"` 或 `readiness.answerPolicy: "abstain_no_evidence"` → 明确说明没有在笔记里找到相关记录，不要用通用知识补答。',
'   - 只有当用户的问题实际包含一个前一次工具调用没有覆盖的新的子问题时，才允许再调用一次 `searchNotes`。',
```

Keep existing citation and exact-term rules.

- [ ] **Step 4: Run prompt and ai-generation tests**

Run:

```bash
node --test electron/aiGeneration/agenticPrompt.test.js
npm run test:ai-generation
```

Expected: PASS.

- [ ] **Step 5: Commit prompt alignment**

```bash
git add electron/aiGeneration/agenticPrompt.js electron/aiGeneration/agenticPrompt.test.js
git commit -m "fix: align agent prompt with adaptive readiness"
```

Only stage these files.

## Task 5: Adaptive Fixture Validation And Eval Scoring

**Files:**
- Modify: `scripts/rag-eval-retrieval-lib.js`
- Modify: `scripts/rag-eval-agentic-lib.js`
- Modify: `scripts/rag-eval-agentic-lib.test.js`

- [ ] **Step 1: Add failing eval-lib tests**

In `scripts/rag-eval-agentic-lib.test.js`, extend the import list:

```js
  evaluateAdaptiveReadiness,
  aggregateAdaptiveReadiness,
  evaluateAdaptiveOutcomeDelta,
  aggregateAdaptiveOutcomeDelta,
  buildAdaptiveOutcomeComparison,
```

Add tests:

```js
test('evaluateAdaptiveReadiness scores expected labels and fallback action', () => {
  const result = evaluateAdaptiveReadiness({
    question: {
      adaptiveExpectation: {
        initialLabel: 'query_mismatch',
        fallbackAction: 'second-search',
        finalLabel: 'enough',
        shouldAnswerFromNotes: true,
        rationale: 'query needs rewrite',
      },
    },
    modeResult: {
      readiness: {
        initialLabel: 'query_mismatch',
        fallbackAction: 'second-search',
        finalLabel: 'enough',
        judgeCalls: 1,
        fastPathReason: null,
      },
    },
  })

  assert.equal(result.scored, true)
  assert.equal(result.initialLabelCorrect, true)
  assert.equal(result.fallbackActionCorrect, true)
  assert.equal(result.finalLabelCorrect, true)
  assert.equal(result.judgeCalls, 1)
})

test('aggregateAdaptiveReadiness marks undersized branches as smoke tests', () => {
  const perQuestion = [
    { adaptiveReadiness: { scored: true, expectedInitialLabel: 'enough', actualInitialLabel: 'enough', initialLabelCorrect: true, expectedFallbackAction: 'none', actualFallbackAction: 'none', fallbackActionCorrect: true, expectedFinalLabel: 'enough', actualFinalLabel: 'enough', finalLabelCorrect: true, judgeCalls: 0, fastPathReason: 'confident evidence' } },
    { adaptiveReadiness: { scored: true, expectedInitialLabel: 'enough', actualInitialLabel: 'enough', initialLabelCorrect: true, expectedFallbackAction: 'none', actualFallbackAction: 'none', fallbackActionCorrect: true, expectedFinalLabel: 'enough', actualFinalLabel: 'enough', finalLabelCorrect: true, judgeCalls: 0, fastPathReason: 'confident evidence' } },
  ]
  const summary = aggregateAdaptiveReadiness(perQuestion, { minBranchExamples: 8 })

  assert.equal(summary.scored, 2)
  assert.equal(summary.initialLabelAccuracy, 1)
  assert.equal(summary.byExpectedInitialLabel.enough.scored, 2)
  assert.equal(summary.byExpectedInitialLabel.enough.metricStatus, 'smoke-test')
  assert.equal(summary.confidentEnoughFastPathRate, 1)
})

test('aggregateAdaptiveReadiness reports actual tool-call budget observations', () => {
  const ready = {
    scored: true,
    expectedInitialLabel: 'enough',
    actualInitialLabel: 'enough',
    initialLabelCorrect: true,
    expectedFallbackAction: 'none',
    actualFallbackAction: 'none',
    fallbackActionCorrect: true,
    expectedFinalLabel: 'enough',
    actualFinalLabel: 'enough',
    finalLabelCorrect: true,
    judgeCalls: 0,
    fastPathReason: 'confident evidence',
  }
  const perQuestion = [
    {
      modes: {
        agentic: {
          toolCalls: [{ toolName: 'searchNotes' }],
          adaptiveReadiness: ready,
        },
      },
    },
    {
      modes: {
        agentic: {
          toolCalls: [{ toolName: 'searchNotes' }, { toolName: 'searchNotes' }],
          adaptiveReadiness: ready,
        },
      },
    },
  ]
  const summary = aggregateAdaptiveReadiness(perQuestion, { minBranchExamples: 1 })

  assert.equal(summary.toolCallsPerQuestion.avg, 1.5)
  assert.equal(summary.toolCallsPerQuestion.max, 2)
  assert.equal(summary.searchNotesCallsPerQuestion.avg, 1.5)
  assert.equal(summary.repeatedSearchRate, 0.5)
})

test('evaluateAdaptiveOutcomeDelta compares adaptive and baseline answer outcomes', () => {
  const delta = evaluateAdaptiveOutcomeDelta({
    adaptiveEval: {
      answerQuality: { scored: true, deterministicPass: true, requiredAssertions: { coverage: 1 }, citationSupport: { valid: true } },
      routerEval: { scored: true, abstentionCorrect: null },
      latencyMs: 110,
    },
    baselineEval: {
      answerQuality: { scored: true, deterministicPass: false, requiredAssertions: { coverage: 0.5 }, citationSupport: { valid: true } },
      routerEval: { scored: true, abstentionCorrect: null },
      latencyMs: 100,
    },
  })

  assert.equal(delta.scored, true)
  assert.equal(delta.deterministicPassDelta, 1)
  assert.equal(delta.assertionCoverageDelta, 0.5)
  assert.equal(delta.citationSupportDelta, 0)
  assert.equal(delta.latencyDeltaMs, 10)
})

test('buildAdaptiveOutcomeComparison joins adaptive and baseline reports by question id', () => {
  const adaptiveReport = {
    perQuestion: [
      {
        id: 'q1',
        modes: {
          agentic: {
            answerQuality: { scored: true, deterministicPass: true, requiredAssertions: { coverage: 1 }, citationSupport: { valid: true } },
            routerEval: { scored: true, abstentionCorrect: null },
            latencyMs: 120,
          },
        },
      },
    ],
  }
  const baselineReport = {
    perQuestion: [
      {
        id: 'q1',
        modes: {
          'agentic-baseline': {
            answerQuality: { scored: true, deterministicPass: false, requiredAssertions: { coverage: 0.5 }, citationSupport: { valid: true } },
            routerEval: { scored: true, abstentionCorrect: null },
            latencyMs: 100,
          },
        },
      },
    ],
  }

  const comparison = buildAdaptiveOutcomeComparison({ adaptiveReport, baselineReport })

  assert.equal(comparison.joinedCount, 1)
  assert.equal(comparison.summary.scored, 1)
  assert.equal(comparison.summary.deterministicPassDelta, 1)
  assert.equal(comparison.summary.assertionCoverageDelta, 0.5)
})
```

- [ ] **Step 2: Add failing fixture validation tests**

In `scripts/rag-eval-agentic-lib.test.js`, import `validateQuestion` from `./rag-eval-retrieval-lib` and add:

```js
test('validateQuestion accepts adaptiveExpectation and adaptive objectives', () => {
  assert.doesNotThrow(() => validateQuestion({
    id: 'adaptive-q',
    question: 'q',
    expectedNoteIds: ['n1'],
    expectedChunkIds: [],
    mustCite: true,
    evalObjectives: ['adaptive-readiness', 'adaptive-outcome'],
    adaptiveExpectation: {
      initialLabel: 'ranking_uncertain',
      fallbackAction: 'cross-rerank',
      finalLabel: 'enough',
      shouldAnswerFromNotes: true,
      rationale: 'hard negative ranking',
    },
  }, 0))
})

test('validateQuestion rejects deferred local_context_missing adaptive label', () => {
  assert.throws(() => validateQuestion({
    id: 'adaptive-bad',
    question: 'q',
    expectedNoteIds: ['n1'],
    expectedChunkIds: [],
    mustCite: true,
    adaptiveExpectation: {
      initialLabel: 'local_context_missing',
      fallbackAction: 'context-expansion',
      finalLabel: 'enough',
      shouldAnswerFromNotes: true,
      rationale: 'deferred branch',
    },
  }, 0), /adaptiveExpectation/)
})
```

- [ ] **Step 3: Run eval-lib tests and verify they fail**

Run:

```bash
node --test scripts/rag-eval-agentic-lib.test.js
```

Expected: FAIL due to missing adaptive exports and validation.

- [ ] **Step 4: Implement fixture validation**

In `scripts/rag-eval-retrieval-lib.js`:

- Add to `ALLOWED_EVAL_OBJECTIVES`:

```js
'adaptive-readiness',
'adaptive-outcome',
```

- Add constants:

```js
const ALLOWED_ADAPTIVE_LABELS = ['enough', 'query_mismatch', 'ranking_uncertain', 'no_evidence']
const ALLOWED_ADAPTIVE_FALLBACK_ACTIONS = ['none', 'second-search', 'cross-rerank', 'abstain']
```

- Inside `validateQuestion`, insert this concrete `question.adaptiveExpectation` validation block:

```js
if (question.adaptiveExpectation !== undefined) {
  const adaptive = question.adaptiveExpectation
  if (!isPlainObject(adaptive)) {
    throw new Error(`${prefix} adaptiveExpectation must be an object`)
  }
  if (!ALLOWED_ADAPTIVE_LABELS.includes(adaptive.initialLabel)) {
    throw new Error(`${prefix} adaptiveExpectation.initialLabel must be one of ${ALLOWED_ADAPTIVE_LABELS.join(',')}`)
  }
  if (!ALLOWED_ADAPTIVE_FALLBACK_ACTIONS.includes(adaptive.fallbackAction)) {
    throw new Error(`${prefix} adaptiveExpectation.fallbackAction must be one of ${ALLOWED_ADAPTIVE_FALLBACK_ACTIONS.join(',')}`)
  }
  if (!ALLOWED_ADAPTIVE_LABELS.includes(adaptive.finalLabel)) {
    throw new Error(`${prefix} adaptiveExpectation.finalLabel must be one of ${ALLOWED_ADAPTIVE_LABELS.join(',')}`)
  }
  if (typeof adaptive.shouldAnswerFromNotes !== 'boolean') {
    throw new Error(`${prefix} adaptiveExpectation.shouldAnswerFromNotes must be a boolean`)
  }
  if (!isNonEmptyString(adaptive.rationale)) {
    throw new Error(`${prefix} adaptiveExpectation.rationale must be a non-empty string`)
  }
}
```

- [ ] **Step 5: Implement adaptive scoring helpers**

In `scripts/rag-eval-agentic-lib.js`:

- Add adaptive objectives to local `ALLOWED_EVAL_OBJECTIVES`.
- Implement `evaluateAdaptiveReadiness({ question, modeResult })`.
  - Return `{ scored: false }` when no `adaptiveExpectation`.
  - Read actual readiness from `modeResult.readiness`.
  - Score `initialLabelCorrect`, `fallbackActionCorrect`, `finalLabelCorrect`.
  - Include `judgeCalls`, `fastPathReason`, and `fallbackSucceeded`.
- Implement `aggregateAdaptiveReadiness(perQuestion, { minBranchExamples = 8 } = {})`.
  - Aggregate `entry.modes.agentic.adaptiveReadiness` from real reports and `entry.adaptiveReadiness` from unit-test/simple entries.
  - Compute overall accuracies.
  - Compute `byExpectedInitialLabel[label]`.
  - Set `metricStatus: 'stable'` when branch scored count >= 8, otherwise `smoke-test`.
  - Compute `confidentEnoughFastPathRate` over expected `enough` scored examples.
  - Compute `judgeCallsPerQuestion`.
  - Compute `toolCallsPerQuestion` from `entry.modes.agentic.toolCalls.length`.
  - Compute `searchNotesCallsPerQuestion` by counting tool calls where `toolName === 'searchNotes'`.
  - Compute `repeatedSearchRate` as the share of adaptive questions with more than one `searchNotes` call.
- Implement `evaluateAdaptiveOutcomeDelta({ adaptiveEval, baselineEval })`.
  - Compare deterministic pass as integer delta.
  - Compare assertion coverage.
  - Compare citation support valid as integer delta.
  - Compare abstention correctness when both scored.
  - Compare latency delta.
- Implement `aggregateAdaptiveOutcomeDelta(perQuestion)`.
  - Compare `entry.modes.agentic` against `entry.modes['agentic-baseline']` when both exist.
  - Aggregate deterministic pass delta, assertion coverage delta, citation support delta, abstention delta, latency p50/p95 deltas.
- Implement `buildAdaptiveOutcomeComparison({ adaptiveReport, baselineReport })`.
  - Index `baselineReport.perQuestion` by `id`.
  - For each adaptive entry with `modes.agentic`, find the baseline entry with the same `id`.
  - Build joined entries shaped as `{ id, modes: { agentic, 'agentic-baseline' } }`.
  - Call `aggregateAdaptiveOutcomeDelta(joinedEntries)`.
  - Return `{ joinedCount, missingBaselineIds, summary }`.
- Export all five functions.

- [ ] **Step 6: Wire adaptive scoring into `evaluateQuestionResult` and summaries**

In `evaluateQuestionResult`:

- Preserve `modeResult.readiness` and `modeResult.adaptiveTrace` in the returned mode eval.
- Add:

```js
const adaptiveReadiness = evaluateAdaptiveReadiness({ question, modeResult })
```

- Include `adaptiveReadiness` in the returned object.

In `aggregateAgenticGates`:

- Add:

```js
summary.adaptiveReadiness = aggregateAdaptiveReadiness(perQuestion)
summary.adaptiveOutcome = aggregateAdaptiveOutcomeDelta(perQuestion)
```

In `renderAgenticSummaryMd`:

- Add sections:
  - `## Adaptive readiness gates`
  - `## Adaptive outcome delta`

Render compact tables with scored counts, accuracy, branch metric status, judge call rate, tool-call budget observations, repeated-search rate, and outcome deltas.

- [ ] **Step 7: Run eval-lib tests**

Run:

```bash
node --test scripts/rag-eval-agentic-lib.test.js
```

Expected: PASS.

- [ ] **Step 8: Commit eval scoring**

```bash
git add scripts/rag-eval-retrieval-lib.js scripts/rag-eval-agentic-lib.js scripts/rag-eval-agentic-lib.test.js
git commit -m "feat: score adaptive rag eval outcomes"
```

Only stage these files.

## Task 6: Agentic Eval Runner Adaptive Trace And Retrieval Adapter

**Files:**
- Modify: `scripts/rag-eval-agentic.js`
- Modify: `scripts/rag-eval-agentic-lib.test.js`
- Create: `scripts/rag-eval-agentic-compare.js`
- Create: `scripts/rag-eval-agentic-compare.test.js`

- [ ] **Step 1: Add runner-facing tests for tool trace preservation**

Add a unit test in `scripts/rag-eval-agentic-lib.test.js`:

```js
test('evaluateQuestionResult preserves readiness and adaptiveTrace from mode result', () => {
  const result = evaluateQuestionResult({
    question: {
      id: 'adaptive-q',
      expectedNoteIds: ['n1'],
      expectedChunkIds: [],
      adaptiveExpectation: {
        initialLabel: 'enough',
        fallbackAction: 'none',
        finalLabel: 'enough',
        shouldAnswerFromNotes: true,
        rationale: 'fast path',
      },
    },
    modeResult: {
      answer: 'alpha [1]',
      toolCalls: [{ toolName: 'searchNotes' }],
      evidence: [{ noteId: 'n1', chunkId: 'c1', citationId: 1 }],
      citationValidation: { citationIds: [1], invalidCitationIds: [] },
      readiness: { initialLabel: 'enough', finalLabel: 'enough', fallbackAction: 'none', judgeCalls: 0, fastPathReason: 'confident evidence' },
      adaptiveTrace: { policy: 'evidence-gated-v1', stages: [{ name: 'initial' }] },
    },
  })

  assert.equal(result.readiness.finalLabel, 'enough')
  assert.equal(result.adaptiveTrace.policy, 'evidence-gated-v1')
  assert.equal(result.adaptiveReadiness.scored, true)
  assert.equal(result.adaptiveReadiness.finalLabelCorrect, true)
})
```

- [ ] **Step 2: Run test and verify it fails**

Run:

```bash
node --test scripts/rag-eval-agentic-lib.test.js
```

Expected: FAIL until Task 5 Step 6 preservation is implemented. If Task 5 already implemented it, this test should pass and this step confirms it.

- [ ] **Step 3: Update `makeRagVectorAdapter` in `scripts/rag-eval-agentic.js`**

Modify imports:

```js
const { createCrossEncoderStrategy } = require('../electron/rag/retrieval/crossEncoderReranker')
const { createCrossEncoderScoreFn } = require('../electron/rag/retrieval/crossEncoderModel')
const { expandCandidates, normalizeRows } = require('../electron/rag/retrieval/contextExpander')
```

Implement adapter behavior:

- Accept `options = {}` in `performRAG(queryOrQueries, k, noteId = null, options = {})`.
- Choose `createHeuristicStrategy()` unless `options.rerankStrategyName === 'cross-encoder'`.
- Lazy-create cross-encoder strategy once.
- Capture trace from `retrieveHybridCandidates` or `retrieveMultiQuery`.
- Apply `expandCandidates` unless `options.expandContext === false`, matching production default.
- Implement `loadNoteChunks` for `expandCandidates` with:

```js
const rows = await table.query().limit(await table.countRows()).toArray()
return normalizeRows(rows).filter((row) => row.noteId === candidateNoteId)
```

This eval path can use the simple full-table read because it is offline eval, not app hot path.

- Set `adapter.lastRetrievalTrace = trace`.
- Return `[ { pageContent, metadata }, distance ]` pairs.

- [ ] **Step 4: Capture readiness/adaptiveTrace from tool results in `runAgentic`**

In `runAgentic`:

- Add variables:

```js
let latestReadiness = null
let latestAdaptiveTrace = null
```

- In `onToolResult`, after assigning the tool result to `out`:

```js
if (out?.readiness) latestReadiness = out.readiness
if (out?.adaptiveTrace) latestAdaptiveTrace = out.adaptiveTrace
if (slot) {
  slot.readiness = out?.readiness || null
  slot.adaptiveTrace = out?.adaptiveTrace || null
}
```

- Include in returned mode result:

```js
readiness: latestReadiness,
adaptiveTrace: latestAdaptiveTrace,
```

- Preserve the existing `toolCalls` array in the returned mode result. Do not replace it with a count only; Task 5 computes `toolCallsPerQuestion`, `searchNotesCallsPerQuestion`, and `repeatedSearchRate` from the raw array.

- Pass `getLastTrace: () => ragVectorAdapter.lastRetrievalTrace ?? null` when building `searchNotes`.

- [ ] **Step 5: Add optional adaptive baseline mode**

In `resolveAgenticConfig`, add:

```js
adaptiveDisable: env.AIDOC_RAG_ADAPTIVE_DISABLE === '1',
```

When `adaptiveDisable` is true, report mode name as `agentic-baseline` instead of `agentic` for agent runs. Keep `searchNotes` kill switch controlled by the same env var.

In `runAgentic`, pass `env: process.env` into `buildSearchNotesTool`.

In the main loop:

- If `config.adaptiveDisable` is false, store result in `entry.modes.agentic`.
- If `config.adaptiveDisable` is true, store result in `entry.modes['agentic-baseline']`.

This lets two separate report files be rolled up or compared later. Within a single process, do not run both modes because the user may point to different model profiles or output files.

- [ ] **Step 6: Run eval tests**

Run:

```bash
node --test scripts/rag-eval-agentic-lib.test.js
```

Expected: PASS.

- [ ] **Step 7: Add machine Gate 0 comparison script**

Create `scripts/rag-eval-agentic-compare.js`:

```js
#!/usr/bin/env node

/* eslint-disable no-console */

const fs = require('node:fs')
const path = require('node:path')
const {
  buildAdaptiveOutcomeComparison,
} = require('./rag-eval-agentic-lib')

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`)
}

function resolveConfig(env = process.env) {
  const adaptivePath = env.AIDOC_AGENTIC_COMPARE_ADAPTIVE_REPORT
  const baselinePath = env.AIDOC_AGENTIC_COMPARE_BASELINE_REPORT
  const outputPath = env.AIDOC_AGENTIC_COMPARE_OUTPUT || 'docs/rag/eval/latest-agentic-adaptive-comparison.json'
  if (!adaptivePath) throw new Error('AIDOC_AGENTIC_COMPARE_ADAPTIVE_REPORT is required')
  if (!baselinePath) throw new Error('AIDOC_AGENTIC_COMPARE_BASELINE_REPORT is required')
  return { adaptivePath, baselinePath, outputPath }
}

function main() {
  const config = resolveConfig(process.env)
  const comparison = buildAdaptiveOutcomeComparison({
    adaptiveReport: readJson(config.adaptivePath),
    baselineReport: readJson(config.baselinePath),
  })
  writeJson(config.outputPath, comparison)
  console.log(`Joined questions: ${comparison.joinedCount}`)
  console.log(`Deterministic pass delta: ${comparison.summary.deterministicPassDelta}`)
  console.log(`Assertion coverage delta: ${comparison.summary.assertionCoverageDelta}`)
  console.log(`Comparison: ${config.outputPath}`)
}

if (require.main === module) {
  main()
}

module.exports = { resolveConfig }
```

Add `scripts/rag-eval-agentic-compare.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const { resolveConfig } = require('./rag-eval-agentic-compare')

test('resolveConfig requires adaptive and baseline reports', () => {
  assert.throws(() => resolveConfig({}), /ADAPTIVE_REPORT/)
  assert.throws(
    () => resolveConfig({ AIDOC_AGENTIC_COMPARE_ADAPTIVE_REPORT: 'a.json' }),
    /BASELINE_REPORT/,
  )
  assert.deepEqual(resolveConfig({
    AIDOC_AGENTIC_COMPARE_ADAPTIVE_REPORT: 'a.json',
    AIDOC_AGENTIC_COMPARE_BASELINE_REPORT: 'b.json',
    AIDOC_AGENTIC_COMPARE_OUTPUT: 'out.json',
  }), {
    adaptivePath: 'a.json',
    baselinePath: 'b.json',
    outputPath: 'out.json',
  })
})
```

- [ ] **Step 8: Run eval tests**

Run:

```bash
node --test scripts/rag-eval-agentic-lib.test.js scripts/rag-eval-agentic-compare.test.js
```

Expected: PASS.

- [ ] **Step 9: Commit eval runner integration**

```bash
git add scripts/rag-eval-agentic.js scripts/rag-eval-agentic-lib.js scripts/rag-eval-agentic-lib.test.js scripts/rag-eval-agentic-compare.js scripts/rag-eval-agentic-compare.test.js
git commit -m "feat: capture adaptive traces in agentic eval"
```

Only stage these files.

## Task 7: Calibrate Confident-Enough Thresholds

**Files:**
- Create: `scripts/rag-calibrate-readiness-thresholds.js`
- Create: `scripts/rag-calibrate-readiness-thresholds.test.js`
- Regenerate (calibration input, only valid after Task 0 is merged): `docs/rag/eval/latest-report.json` and `docs/rag/eval/latest-summary.md`
- Modify if calibration recommends a material change: `electron/aiGeneration/tools/evidenceReadiness.js`
- Modify if thresholds change: `electron/aiGeneration/tools/evidenceReadiness.test.js`

**Dependency:** This task consumes `byRetriever['multi-query'].trace.candidates` from the retrieval report. That field is produced by Task 0, so the committed `docs/rag/eval/latest-report.json` (generated before Task 0) must be regenerated in Step 5 before calibration runs. Skipping the regen makes `collectCalibrationRows` return 0 rows.

- [ ] **Step 1: Add failing calibration tests**

Create `scripts/rag-calibrate-readiness-thresholds.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  collectCalibrationRows,
  percentile,
  recommendThresholds,
  resolveConfig,
} = require('./rag-calibrate-readiness-thresholds')

function candidate(score, signals = {}) {
  return {
    rerankScore: score,
    rerankSignals: {
      tokenOverlap: 0.3,
      headingOverlap: 0.2,
      exactPhrase: 0,
      ...signals,
    },
  }
}

test('collectCalibrationRows extracts answer-ready top score, margin, and term signal', () => {
  const report = {
    results: [
      {
        id: 'q-ready',
        byRetriever: {
          'multi-query': {
            answerReadiness: { answerReady: true },
            trace: { candidates: [candidate(6, { exactPhrase: 1 }), candidate(4)] },
          },
        },
      },
      {
        id: 'q-not-ready',
        byRetriever: {
          'multi-query': {
            answerReadiness: { answerReady: false },
            trace: { candidates: [candidate(3), candidate(2)] },
          },
        },
      },
    ],
  }

  const rows = collectCalibrationRows(report, { retriever: 'multi-query' })

  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, 'q-ready')
  assert.equal(rows[0].topScore, 6)
  assert.equal(rows[0].scoreMargin, 2)
  assert.equal(rows[0].combinedTermSignal, 1.5)
})

test('percentile and recommendThresholds use lower-tail answer-ready distribution', () => {
  assert.equal(percentile([10, 2, 6], 0.5), 6)
  const recommendation = recommendThresholds([
    { topScore: 5, scoreMargin: 0.8, combinedTermSignal: 0.9 },
    { topScore: 7, scoreMargin: 1.2, combinedTermSignal: 1.4 },
    { topScore: 9, scoreMargin: 2.2, combinedTermSignal: 1.8 },
  ])

  assert.equal(recommendation.count, 3)
  assert.equal(recommendation.thresholds.CONFIDENT_SCORE_THRESHOLD, 5)
  assert.equal(recommendation.thresholds.CONFIDENT_MARGIN_THRESHOLD, 0.8)
  assert.equal(recommendation.thresholds.CONFIDENT_TERM_SIGNAL_THRESHOLD, 0.9)
})

test('resolveConfig accepts report and output paths', () => {
  assert.deepEqual(resolveConfig({
    AIDOC_READINESS_CALIBRATION_REPORT: 'report.json',
    AIDOC_READINESS_CALIBRATION_OUTPUT: 'out.json',
    AIDOC_READINESS_CALIBRATION_RETRIEVER: 'multi-query+expand',
  }), {
    reportPath: 'report.json',
    outputPath: 'out.json',
    retriever: 'multi-query+expand',
  })
})
```

- [ ] **Step 2: Run calibration tests and verify they fail**

Run:

```bash
node --test scripts/rag-calibrate-readiness-thresholds.test.js
```

Expected: FAIL with `Cannot find module './rag-calibrate-readiness-thresholds'`.

- [ ] **Step 3: Implement calibration script**

Create `scripts/rag-calibrate-readiness-thresholds.js`:

```js
#!/usr/bin/env node

/* eslint-disable no-console */

const fs = require('node:fs')
const path = require('node:path')

function combinedTermSignal(candidate) {
  const signals = candidate?.rerankSignals || {}
  return Number(signals.tokenOverlap || 0)
    + Number(signals.headingOverlap || 0)
    + Number(signals.exactPhrase || 0)
}

function collectCalibrationRows(report, { retriever = 'multi-query' } = {}) {
  const rows = []
  for (const result of report?.results || []) {
    const entry = result?.byRetriever?.[retriever]
    if (entry?.answerReadiness?.answerReady !== true) continue
    const candidates = entry?.trace?.candidates || []
    if (!candidates[0] || !Number.isFinite(candidates[0].rerankScore)) continue
    const topScore = candidates[0].rerankScore
    const secondScore = Number.isFinite(candidates[1]?.rerankScore) ? candidates[1].rerankScore : topScore
    rows.push({
      id: result.id,
      topScore,
      scoreMargin: topScore - secondScore,
      combinedTermSignal: combinedTermSignal(candidates[0]),
    })
  }
  return rows
}

function percentile(values, p) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.max(0, Math.ceil(sorted.length * p) - 1)
  return sorted[Math.min(index, sorted.length - 1)]
}

function recommendThresholds(rows) {
  const scores = rows.map((row) => row.topScore).filter(Number.isFinite)
  const margins = rows.map((row) => row.scoreMargin).filter(Number.isFinite)
  const termSignals = rows.map((row) => row.combinedTermSignal).filter(Number.isFinite)
  return {
    count: rows.length,
    distributions: {
      topScore: { p10: percentile(scores, 0.1), p25: percentile(scores, 0.25), p50: percentile(scores, 0.5) },
      scoreMargin: { p10: percentile(margins, 0.1), p25: percentile(margins, 0.25), p50: percentile(margins, 0.5) },
      combinedTermSignal: { p10: percentile(termSignals, 0.1), p25: percentile(termSignals, 0.25), p50: percentile(termSignals, 0.5) },
    },
    thresholds: {
      CONFIDENT_SCORE_THRESHOLD: percentile(scores, 0.1),
      CONFIDENT_MARGIN_THRESHOLD: percentile(margins, 0.1),
      CONFIDENT_TERM_SIGNAL_THRESHOLD: percentile(termSignals, 0.1),
    },
  }
}

function resolveConfig(env = process.env) {
  return {
    reportPath: env.AIDOC_READINESS_CALIBRATION_REPORT || 'docs/rag/eval/latest-report.json',
    outputPath: env.AIDOC_READINESS_CALIBRATION_OUTPUT || 'docs/rag/eval/latest-readiness-threshold-calibration.json',
    retriever: env.AIDOC_READINESS_CALIBRATION_RETRIEVER || 'multi-query',
  }
}

function main() {
  const config = resolveConfig(process.env)
  const report = JSON.parse(fs.readFileSync(config.reportPath, 'utf8'))
  const rows = collectCalibrationRows(report, { retriever: config.retriever })
  const recommendation = recommendThresholds(rows)
  const output = { config, rows, recommendation }
  fs.mkdirSync(path.dirname(config.outputPath), { recursive: true })
  fs.writeFileSync(config.outputPath, `${JSON.stringify(output, null, 2)}\n`)
  console.log(`Calibration rows: ${rows.length}`)
  console.log(`Recommended thresholds: ${JSON.stringify(recommendation.thresholds)}`)
  console.log(`Output: ${config.outputPath}`)
}

if (require.main === module) main()

module.exports = {
  collectCalibrationRows,
  percentile,
  recommendThresholds,
  resolveConfig,
}
```

- [ ] **Step 4: Run calibration tests**

Run:

```bash
node --test scripts/rag-calibrate-readiness-thresholds.test.js
```

Expected: PASS.

- [ ] **Step 5: Regenerate the retrieval report so multi-query traces carry Task 0 candidates**

The calibration script reads `byRetriever['multi-query'].trace.candidates` from the retrieval report. That field only exists after Task 0, and the committed `docs/rag/eval/latest-report.json` was generated before Task 0. Regenerate it first, or `collectCalibrationRows` returns 0 rows and Step 6 fails its `N > 0` check.

Run the full default retriever set (do not override `AIDOC_RAG_EVAL_RETRIEVERS`) so `latest-report.json` stays complete and gains the new multi-query trace candidates:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
npm run eval:rag:retrieval
```

Then verify the multi-query traces now expose top-level reranked candidates:

```bash
node -e "const r=require('./docs/rag/eval/latest-report.json'); const rows=(r.results||[]).filter(q=>q.byRetriever?.['multi-query']?.trace?.candidates?.length>0); if(!rows.length){console.error('FAIL: multi-query trace.candidates missing — is Task 0 merged and the report regenerated?');process.exit(1)} console.log('multi-query questions with trace.candidates:', rows.length)"
```

Expected:

- `docs/rag/eval/latest-report.json` and `docs/rag/eval/latest-summary.md` are rewritten with the full retriever set.
- The verification command prints a positive count and exits 0. If it fails, Task 0 is not in effect — fix that before calibrating.

- [ ] **Step 6: Generate calibration output from latest retrieval report**

Run:

```bash
node scripts/rag-calibrate-readiness-thresholds.js
```

Expected:

- `docs/rag/eval/latest-readiness-threshold-calibration.json` is written.
- Console prints `Calibration rows: N` where `N > 0`.
- Recommended thresholds are visible in the JSON.

- [ ] **Step 7: Apply calibrated thresholds before final eval**

Open `docs/rag/eval/latest-readiness-threshold-calibration.json` and update `READINESS_THRESHOLDS` in `electron/aiGeneration/tools/evidenceReadiness.js` if the recommended P10 values materially differ from the bootstrap values. Use the report values unless they are clearly pathological, such as `CONFIDENT_MARGIN_THRESHOLD <= 0`.

After updating thresholds, run:

```bash
node --test electron/aiGeneration/tools/evidenceReadiness.test.js
node --test scripts/rag-calibrate-readiness-thresholds.test.js
```

Expected: PASS.

- [ ] **Step 8: Commit calibration script and calibrated thresholds**

```bash
git add scripts/rag-calibrate-readiness-thresholds.js scripts/rag-calibrate-readiness-thresholds.test.js docs/rag/eval/latest-report.json docs/rag/eval/latest-summary.md docs/rag/eval/latest-readiness-threshold-calibration.json electron/aiGeneration/tools/evidenceReadiness.js electron/aiGeneration/tools/evidenceReadiness.test.js
git commit -m "test: calibrate readiness fast-path thresholds"
```

`docs/rag/eval/latest-report.json` and `docs/rag/eval/latest-summary.md` are the Task-0-refreshed calibration inputs and are committed here intentionally. Only stage `electron/aiGeneration/tools/evidenceReadiness.js` and `electron/aiGeneration/tools/evidenceReadiness.test.js` if thresholds were updated; otherwise omit those two from `git add`.

## Task 8: Adaptive Fixture Starter Holdout

**Files:**
- Modify: `docs/rag/eval/baseline-questions.json`

- [ ] **Step 1: Add adaptive objectives and expectations to existing holdout positives**

Edit these existing entries first. These labels are post-rewrite readiness expectations, not raw-query intent guesses: by the time readiness runs, standalone rewrite has already resolved coreference. The current G-class retrieval summary shows rewritten MRR at `1.00`, so coreference examples that recover after rewrite should be labelled `enough` fast-path cases unless a fresh eval trace proves retrieval still misses the target evidence.

| ID | Initial label | Fallback action | Final label | Rationale |
|---|---|---|---|---|
| `rag-053` | `ranking_uncertain` | `cross-rerank` | `enough` | Hard terms plus cross-note hard negatives. |
| `rag-054` | `enough` | `none` | `enough` | Existing answer-quality positive should pass fast path. |
| `rag-055` | `query_mismatch` | `second-search` | `enough` | Requires separating rebuild cause from user progress wording. |
| `rag-056` | `ranking_uncertain` | `cross-rerank` | `enough` | Needs hybrid RRF and small-to-big mechanisms in one answer. |
| `rag-057` | `enough` | `none` | `enough` | Citation capability question should have clear evidence. |
| `rag-058` | `query_mismatch` | `second-search` | `enough` | Exact phrase "模型换了就别拿旧库凑数" should recover via follow-up terms. |
| `rag-059` | `enough` | `none` | `enough` | Hard-coded terms should be covered by current retrieval. |
| `rag-060` | `enough` | `none` | `enough` | Cache/contentHash question should be clear enough. |
| `rag-061` | `enough` | `none` | `enough` | Coreference "这个表" should already be resolved by standalone rewrite before readiness. |
| `rag-062` | `enough` | `none` | `enough` | Coreference "这种合并排名的方法" is a rewrite-recovered case, not a fallback case. |
| `rag-063` | `enough` | `none` | `enough` | Coreference "它" should reach the citation-line evidence after rewrite. |
| `rag-064` | `enough` | `none` | `enough` | Coreference "这个限制" should reach headingPath/context evidence after rewrite. |

For each entry:

- Add `adaptive-readiness` and `adaptive-outcome` to `evalObjectives`.
- Add:

```json
"adaptiveExpectation": {
  "initialLabel": "enough",
  "fallbackAction": "none",
  "finalLabel": "enough",
  "shouldAnswerFromNotes": true,
  "rationale": "Existing answer-quality positive should pass the deterministic confident-enough fast path."
}
```

Use the row-specific values from the table.

- [ ] **Step 2: Add adaptive no-evidence expectations to current abstention holdout**

Edit:

- `rag-071`
- `rag-072`

For each:

- Add `adaptive-readiness` and `adaptive-outcome` to `evalObjectives`.
- Add:

```json
"adaptiveExpectation": {
  "initialLabel": "no_evidence",
  "fallbackAction": "abstain",
  "finalLabel": "no_evidence",
  "shouldAnswerFromNotes": false,
  "rationale": "Question asks whether notes contain a topic that should not be answered from general knowledge."
}
```

- [ ] **Step 3: Keep undersized branches honest**

Do not add synthetic questions just to reach 8 no-evidence examples in this task. The eval summary should report no-evidence branch as `smoke-test` until more no-evidence note-scoped negatives are authored.

- [ ] **Step 4: Validate JSON and fixture schema**

Run:

```bash
node -e "const qs=require('./docs/rag/eval/baseline-questions.json'); console.log(qs.length)"
node --test scripts/rag-eval-agentic-lib.test.js
```

Expected:

- First command prints `72`.
- Tests pass and validation accepts adaptive objectives/expectations.

- [ ] **Step 5: Commit fixture starter holdout**

```bash
git add docs/rag/eval/baseline-questions.json
git commit -m "test: add adaptive rag fixture expectations"
```

Only stage this file.

## Task 9: Full Verification And Eval Commands

**Files:**
- No source edits unless verification exposes a defect in prior tasks.

- [ ] **Step 1: Run unit test suites**

Run:

```bash
npm run test:ai-generation
npm run test:rag-retrieval
```

Expected: both commands exit 0.

- [ ] **Step 2: Run adaptive agentic eval in adaptive mode**

Run with the user's local vector store and model env:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
AIDOC_AGENTIC_EVAL_SPLIT=holdout \
AIDOC_AGENTIC_EVAL_OBJECTIVES=adaptive-readiness,adaptive-outcome,answer-quality,citation-support,abstention \
AIDOC_AGENTIC_REPORT=docs/rag/eval/latest-agentic-report.adaptive.json \
AIDOC_AGENTIC_SUMMARY=docs/rag/eval/latest-agentic-summary.adaptive.md \
npm run eval:rag:agentic
```

Expected:

- Report file is written.
- Summary contains `Adaptive readiness gates`.
- Expected-enough fast-path rate is a hard gate: `confidentEnoughFastPathRate >= 0.50` over expected `enough` scored questions. If it is lower, stop and inspect Task 0 trace candidates plus Task 7 calibrated thresholds before proceeding.
- Expected-enough fast-path cases report `judgeCalls: 0`.
- Summary reports `toolCallsPerQuestion`, `searchNotesCallsPerQuestion`, and `repeatedSearchRate`.
- On the single-question starter holdout, `searchNotesCallsPerQuestion.max <= 1`; any repeated search means the prompt/tool budget is not holding and must be fixed or the exception must be tied to a fixture with a true new sub-question.
- Branches with fewer than 8 examples are marked `smoke-test`.

- [ ] **Step 3: Run baseline comparison mode**

Run:

```bash
AIDOC_RAG_ADAPTIVE_DISABLE=1 \
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
AIDOC_AGENTIC_EVAL_SPLIT=holdout \
AIDOC_AGENTIC_EVAL_OBJECTIVES=adaptive-outcome,answer-quality,citation-support,abstention \
AIDOC_AGENTIC_REPORT=docs/rag/eval/latest-agentic-report.adaptive-baseline.json \
AIDOC_AGENTIC_SUMMARY=docs/rag/eval/latest-agentic-summary.adaptive-baseline.md \
npm run eval:rag:agentic
```

Expected:

- Report file is written.
- Mode name is `agentic-baseline`.
- No adaptive readiness fields appear in baseline `searchNotes` tool output.

- [ ] **Step 4: Machine-compute Gate 0 with paired report join**

Run:

```bash
AIDOC_AGENTIC_COMPARE_ADAPTIVE_REPORT=docs/rag/eval/latest-agentic-report.adaptive.json \
AIDOC_AGENTIC_COMPARE_BASELINE_REPORT=docs/rag/eval/latest-agentic-report.adaptive-baseline.json \
AIDOC_AGENTIC_COMPARE_OUTPUT=docs/rag/eval/latest-agentic-adaptive-comparison.json \
node scripts/rag-eval-agentic-compare.js
```

Expected:

- `docs/rag/eval/latest-agentic-adaptive-comparison.json` is written.
- `joinedCount > 0` and `missingBaselineIds` is empty.
- `summary.deterministicPassDelta >= 0`; adaptive must not reduce the number of passing holdout answer-quality questions.
- `summary.citationSupportDelta >= 0`; required-citation support must not regress.
- `summary.abstentionCorrectDelta >= 0` when abstention is scored.
- `summary.assertionCoverageDelta` is reported as a diagnostic. Do not use a `0.01` hard gate on this small starter holdout because one required assertion can be a much larger step than `0.01`; inspect per-question deltas if deterministic pass is flat but coverage drops.
- Cross-rerank p95 is reported separately from fast-path p95 in the adaptive summary.

- [ ] **Step 5: Final git status audit**

Run:

```bash
git status --short
```

Expected: only intended task files are modified or untracked. Unrelated pre-existing dirty files remain unstaged.

- [ ] **Step 6: Commit verification artifacts if they are part of the deliverable**

If the adaptive report summaries are intended to be checked in:

```bash
  git add docs/rag/eval/latest-agentic-report.adaptive.json docs/rag/eval/latest-agentic-summary.adaptive.md docs/rag/eval/latest-agentic-report.adaptive-baseline.json docs/rag/eval/latest-agentic-summary.adaptive-baseline.md docs/rag/eval/latest-agentic-adaptive-comparison.json
git commit -m "docs: record adaptive rag eval results"
```

If eval reports are not intended to be checked in, leave them untracked and record their paths in the final implementation summary.

## Self-Review

Spec coverage:

- Preserve current retrieval baseline: Task 2 and Task 3 require no `expandContext: false`; Task 6 aligns eval adapter with production context expansion default.
- Fast path skips LLM judge: Task 0 makes multi-query traces expose reranked candidate scores, Task 1 deterministic classifier consumes that trace contract, Task 2 controller tests and Task 3 `searchNotes` tests preserve the skip behavior.
- Four V1 labels only: Task 1 parser tests, Task 5 fixture validation rejects `local_context_missing`.
- One fallback per user question: Task 2 controller budget, Task 4 prompt guidance, and Task 5/Task 9 actual `toolCallsPerQuestion`, `searchNotesCallsPerQuestion`, and `repeatedSearchRate` measurement.
- Cross-rerank only for `ranking_uncertain`: Task 2 fallback dispatch tests.
- Query mismatch second search: Task 2 tests and controller implementation.
- Derived `answerPolicy`: Task 1 parser/policy tests and Task 3 instruction branching.
- Trace fields: Task 0 retrieval trace contract, Task 2 `adaptiveTrace`, Task 3 return contract, Task 6 eval capture.
- Calibrated fast-path thresholds: Task 7 generates score/margin/term-signal distributions from real retrieval traces before final eval.
- Adaptive-vs-baseline outcome gates: Task 5 scoring, Task 6 paired report join script, and Task 9 eval commands.
- Branch fixture sizing: Task 5 smoke-test aggregation and Task 8 starter holdout.

Placeholder scan:

- The plan contains no banned placeholder markers.
- Every task has exact file paths, commands, and expected outcomes.
- Branches with insufficient examples are explicitly handled as smoke tests instead of being treated as stable metrics.

Type consistency:

- Runtime label names match the spec: `enough`, `query_mismatch`, `ranking_uncertain`, `no_evidence`.
- Fallback actions match the spec: `none`, `second-search`, `cross-rerank`, `abstain`.
- Tool result fields match the spec: `readiness`, `adaptiveTrace`, `judgeCalls`, `fastPathReason`, `answerPolicy`.
