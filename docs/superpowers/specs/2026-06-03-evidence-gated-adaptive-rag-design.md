# Evidence-Gated Adaptive RAG Design

> Status: Proposed
> Date: 2026-06-03
> Scope: Upgrade the current agentic RAG search path with an evidence-gated controller that preserves the existing strong retrieval baseline, cheaply accepts clearly sufficient evidence, runs at most one targeted fallback for ambiguous cases, records the decision trace, and proves value with adaptive-vs-baseline answer outcome gates.

## Goal

Build an Evidence-Gated Adaptive RAG controller for the current project:

```text
user question
  -> standalone rewrite + multi-query hybrid retrieval + heuristic rerank + current context expansion default
  -> deterministic evidence readiness checks
       -> confident enough: grounded answer, no LLM readiness judge
       -> clear no evidence: abstain, no LLM readiness judge
       -> ambiguous: structured readiness judge
            -> enough: grounded answer
            -> query_mismatch: one second local search
            -> ranking_uncertain: one cross-rerank search
            -> no_evidence: abstain
  -> grounded answer with citations
```

This should make the RAG pipeline more production-like in the specific way that matters for this project: diagnose when the current evidence is not enough and choose the cheapest targeted repair instead of always enabling every expensive retrieval feature.

V1 is deliberately smaller than the original five-label design:

- Context expansion remains part of the current default retrieval path. V1 does not add a separate `local_context_missing` branch.
- The readiness judge is not on the normal fast path. Obvious `enough` and obvious `no_evidence` cases resolve deterministically.
- The primary acceptance gate is final answer outcome against the non-adaptive baseline, not label accuracy alone.
- Agent-level retries and controller-level fallbacks share one per-question budget story.

Done well, this gives the project a clear story:

- Retrieval is already strong, so the next maturity layer is evidence diagnosis and adaptive fallback.
- Cross-encoder rerank is not an always-on feature. It is a targeted repair action for ranking uncertainty.
- Query rewrite fallback is not an implicit chat-model retry. It is a traced second local search.
- Abstention is not just a prompt instruction. It is a final state produced by the evidence controller.
- Every adaptive decision is visible in trace and measurable in eval.

## External Practice Review

This design is not based on a single paper name. It combines patterns that show up across mature open-source frameworks and large-company RAG products.

| Source | Mature practice | Design choice for this project |
|---|---|---|
| [LangGraph self-reflective RAG](https://blog.langchain.com/agentic-rag-with-langgraph/) | Treat RAG as a state machine with document grading, query rewrite, and retry retrieval loops. | Use an explicit finite controller with readiness labels and bounded fallback. Do not leave retry behavior implicit in the chat model. |
| [LlamaIndex Corrective RAG Workflow](https://docs.llamaindex.ai/en/stable/examples/workflow/corrective_rag_pack/) | Retrieve, evaluate relevance, extract relevant text, transform query, then search again when evidence is not relevant. | Add a relevance/readiness judge after initial retrieval. Replace external web fallback with one local second search because this project is local-note RAG. |
| [Haystack ConditionalRouter and pipelines](https://docs.haystack.deepset.ai/docs/pipelines) | Production pipelines use decision components, branches, and bounded validation loops. | Make readiness a first-class routing node. Keep each branch separately testable instead of adding nested prompt conditions inside `searchNotes`. |
| [OpenAI File Search](https://platform.openai.com/docs/assistants/tools/file-search) | Hosted file search rewrites queries, breaks complex questions into multiple searches, runs keyword plus semantic search, and reranks before generation. | Keep the current default of standalone rewrite, multi-query hybrid retrieval, RRF, rerank, and context expansion. The missing layer is evidence-gated fallback, not another baseline retriever. |
| [Azure AI Search agentic retrieval](https://learn.microsoft.com/en-us/azure/search/agentic-retrieval-overview) | Agentic retrieval exposes query planning, simultaneous subqueries, semantic ranking, grounding data, reference data, and an activity plan. | Record an `adaptiveTrace` with stages, decisions, fallback actions, retrieval traces, and final readiness. Do not implement full query planner in V1. |
| [Dify Knowledge Retrieval](https://docs.dify.ai/en/use-dify/nodes/knowledge-retrieval) | Productized RAG exposes retrieval settings, rerank model, Top K, score threshold, and metadata filtering. | Use configurable but code-owned thresholds and branch gates in eval. Do not build UI controls in this phase. |
| [RAGFlow](https://github.com/infiniflow/ragflow) | Product RAG emphasizes deep document understanding, grounded citations, and multiple recall with fused reranking. | Preserve grounded citation contract and current multiple-recall path. Avoid schema/index churn until evidence gating proves a need. |
| [Anthropic Contextual Retrieval](https://www.anthropic.com/research/contextual-retrieval) | Contextual embeddings and contextual BM25 address chunks losing document context, often paired with reranking. | This project already has heading-aware chunk text and runtime context expansion. V1 preserves runtime expansion and defers index-time contextual embeddings. |

The practical conclusion: mature systems do not just "do vector search." They increasingly treat RAG as a controllable workflow with grading, routing, retry, fallback, and trace. For this project, the right move is not to import a framework. The repo already has its own retrieval and eval stack. The right move is to add the control layer in native project style, with outcome gates that can falsify the feature.

## Current Project Context

The current RAG system is already beyond a basic demo.

Indexing:

- `src/rag/chunking/tiptapChunker.js` performs TipTap-aware structured chunking.
- `electron/embedding/ragVectorIndex.js` and `electron/embedding/indexProfile.js` enforce embedding model/schema compatibility.
- `electron/rag/chunkCache.js` supports content-hash-based incremental indexing.
- LanceDB table `rag_vectors` stores chunk metadata such as `noteId`, `chunkId`, `chunkIndex`, `headingPath`, `blockType`, `tokenEstimate`, and `contentHash`.

Retrieval:

- `electron/rag/retrieval/vectorRetriever.js`
- `electron/rag/retrieval/keywordRetriever.js`
- `electron/rag/retrieval/hybridRetriever.js`
- `electron/rag/retrieval/multiQueryRetriever.js`
- `electron/rag/retrieval/reranker.js`
- `electron/rag/retrieval/crossEncoderReranker.js`
- `electron/rag/retrieval/contextExpander.js`

Agentic tool and generation:

- `electron/aiGeneration/tools/searchNotes.js` does standalone query rewrite, query expansion, deterministic hint injection, RAG retrieval, evidence formatting, `mustPreserveTerms`, and no-evidence instructions.
- `electron/aiGeneration/agenticPrompt.js` enforces grounded answer behavior and citation format.
- `src/rag/citation/grounding.js` converts retrieved chunks into numbered evidence and validates citations.

Evaluation:

- `docs/rag/eval/baseline-questions.json` contains 72 questions with categories, relevance judgments, router expectations, and answer judge fields.
- `scripts/rag-eval-retrieval.js` and `scripts/rag-eval-retrieval-lib.js` evaluate retrievers.
- `scripts/rag-eval-agentic.js` and `scripts/rag-eval-agentic-lib.js` evaluate tool routing, abstention, answer quality, citation support, and optional LLM judge output.

Latest signal:

- Retrieval summary shows `hybrid` already at Hit@5 1.00, Recall@5 0.95, MRR 0.91.
- `multi-query` reaches MRR 0.95 with p95 around 46 ms on the local retrieval eval.
- Context expansion adds small local retrieval cost, but the latest I-class PointCov comparison does not show measurable lift. It should not become a new fallback branch without a stronger cross-block holdout.
- Cross-encoder variants improve some hard cases but add hundreds of milliseconds, and cold-start can add about one second when the reranker model has not been warmed.
- Agentic answer-quality holdout has deterministic pass 93.8%, assertion coverage 0.984, citation support 100%, with one known failure around a missing "跨块" assertion.

This points to a specific bottleneck: not first-stage recall in general, but deciding when evidence needs repair and whether the repair action improves final answers enough to justify latency and complexity.

## Non-Goals

This phase will not:

- Replace the current RAG stack with LangGraph, LlamaIndex, Haystack, Dify, or RAGFlow.
- Add GraphRAG, knowledge graph extraction, entity linking, or global community summaries.
- Add index-time contextual embeddings or change the LanceDB schema.
- Add new UI controls.
- Add broad metadata filtering, permissions, document version governance, or security hardening.
- Add external web search. This is local personal-note RAG.
- Add unlimited agent loops.
- Add a V1 `local_context_missing` / context-expansion fallback branch. Context expansion remains the current retrieval default and needs separate cross-block evidence before becoming an adaptive branch.
- Preserve every old runtime behavior behind many compatibility flags. The adaptive controller becomes the default `searchNotes` execution path, with one kill switch for A/B evaluation and emergency rollback. Low-level retrieval helpers remain reusable for eval and tests.

## Design Principles

1. **Preserve the strong baseline.** Initial retrieval should match the current agentic retrieval behavior unless there is evidence that changing it improves final answers.
2. **Fast path means no judge call.** Clearly sufficient evidence should return without a structured LLM readiness judge.
3. **Judge evidence, not vibes.** Ambiguous cases should branch on structured evidence readiness, using evidence previews and retrieval trace, not on a generic "question complexity" classifier alone.
4. **One primary fallback per user question.** V1 should run at most one targeted controller repair after the initial retrieval, and the agent prompt should not multiply that into repeated hidden retries.
5. **Expensive fallback only on uncertainty.** Cross-encoder is valuable but slow. It should be used only when ranking is uncertain.
6. **Abstain explicitly.** `no_evidence` is a first-class final readiness state, not merely "evidence length is zero."
7. **No schema churn.** The design uses existing metadata and runtime functions. No index rebuild is required.
8. **Trace every decision.** Every deterministic decision, judge output, and fallback action must be inspectable in `searchNotes` result and agentic eval reports.
9. **Outcome gates own the behavior.** Label accuracy helps diagnose branch quality, but final answer outcome against baseline decides whether V1 ships.

## Readiness Labels

V1 supports exactly four runtime readiness labels.

| Label | Meaning | Runtime action |
|---|---|---|
| `enough` | Evidence directly supports an answer to the user question. | Return evidence and grounded answer instruction. |
| `query_mismatch` | Retrieved evidence is off-topic, misses core entities/constraints, or reflects a poor query phrasing. | Run one second local search with rewritten follow-up queries. |
| `ranking_uncertain` | Candidate set contains plausible evidence but ordering is unreliable, hard negatives are close, or heuristic rerank confidence is weak. | Re-run with cross-encoder rerank. |
| `no_evidence` | Evidence is absent or insufficient after the applicable local-note search path, and answering from notes would require guessing. | Return no-evidence status and abstention instruction. |

Deferred V2 label:

- `local_context_missing` remains a useful concept, but it is not a V1 runtime label. Current retrieval already performs context expansion by default. A separate context-expansion branch should only be added after a dedicated cross-block holdout shows that disabling expansion on the initial path and re-enabling it adaptively improves final answers.

## Proposed Architecture

Add two focused modules and refactor `searchNotes` orchestration around them.

```text
electron/aiGeneration/tools/
  searchNotes.js
    - keeps tool schema and evidence instruction behavior
    - delegates retrieval orchestration to adaptiveRagController
    - keeps AIDOC_RAG_ADAPTIVE_DISABLE=1 path for baseline A/B comparison

  adaptiveRagController.js (new)
    - runEvidenceGatedSearch(...)
    - owns initial retrieval, deterministic readiness checks, optional judge call,
      fallback dispatch, final evidence assembly data
    - no direct prompt text for answer generation except final status/instruction fields

  evidenceReadiness.js (new)
    - buildEvidenceReadinessPrompt(...)
    - parseEvidenceReadiness(...)
    - classifyEvidenceDeterministically(...)
    - hasConfidentEnoughEvidence(...)
    - evaluateEvidenceReadiness(...)
    - pure parser and deterministic classifier tests

electron/RagVector.js
  - stays the low-level retrieval service
  - performRAG(queryOrQueries, k, noteId, options) remains the entry point
  - adaptive path passes explicit options only when changing the baseline:
      initial: omit expandContext so current context expansion default is preserved
      second search: omit expandContext so current context expansion default is preserved
      ranking fallback: { rerankStrategyName: 'cross-encoder' }

scripts/
  rag-eval-agentic-lib.js
    - adds adaptive branch and A/B outcome scoring helpers
  rag-eval-agentic.js
    - captures adaptiveTrace from tool output
    - can run adaptive ON/OFF on the same holdout
```

The controller sits in `electron/aiGeneration/tools` because it needs both retrieval access and `generate(...)` access for the readiness judge. The retrieval modules remain model-agnostic and do not depend on generation prompts.

## Data Flow

### Initial Search

`runEvidenceGatedSearch` starts by reusing the existing search preparation:

1. Run `standaloneQuery({ question, history, generate })`.
2. Run `expandQuery({ question: rewrittenQuery, generate })`.
3. Append deterministic query hints from `deriveDeterministicQueryHints(rewrittenQuery)`.
4. Call:

```js
ragVector.performRAG(expandedQueries, k, targetNoteId, {
  rerankStrategyName: 'heuristic',
})
```

Do not pass `expandContext: false` in V1. In the current implementation, `performRAG` expands context unless `options.expandContext === false` or `RAG_CONTEXT_EXPANSION_DISABLE=1`. Preserving that default keeps agentic and forced-RAG retrieval behavior aligned.

### Evidence Formatting Before Readiness

The controller converts retrieval results to evidence previews before judging:

```js
const evidence = toEvidenceList(results, { getNoteTitle })
```

The readiness layer receives:

- original user question
- rewritten query
- expanded queries
- `noteIdHint`
- evidence list with `citationId`, `noteId`, `chunkId`, `headingPath`, preview/content
- retrieval trace from the existing injected `getLastTrace()` path or the latest low-level retrieval trace held by `RagVector`
- fallback action already used, if any

### Deterministic Fast Path

Before any LLM readiness judge call, run deterministic checks in this order:

| Check | Result |
|---|---|
| `evidence.length === 0` | Final `no_evidence`; no judge call. |
| `hasConfidentEnoughEvidence(...) === true` | Final `enough`; no judge call. |
| concrete query/evidence term mismatch is detected | Candidate `query_mismatch`; judge may confirm or override. |
| concrete weak-ranking signal is detected | Candidate `ranking_uncertain`; judge may confirm or override. |
| no deterministic conclusion | Send to structured readiness judge. |

`hasConfidentEnoughEvidence` must be formulaic enough to test. V1 should start conservative:

```text
evidence count >= 2
AND top evidence contains at least one required named entity or strong query term
AND top 3 evidence cover >= 0.65 of required query terms
AND top candidate has combinedTermSignal >= CONFIDENT_TERM_SIGNAL_THRESHOLD
AND rank 2 does not exceed rank 1 combinedTermSignal by more than TERM_SIGNAL_MARGIN_TOLERANCE
AND either:
  - top rerank score >= CONFIDENT_SCORE_THRESHOLD, or
  - top score margin over rank 2 >= CONFIDENT_MARGIN_THRESHOLD
```

`combinedTermSignal` is computed from existing trace fields:

```text
combinedTermSignal =
  rerankSignals.tokenOverlap
  + rerankSignals.headingOverlap
  + rerankSignals.exactPhrase
```

The exact threshold constants should live in `evidenceReadiness.js`, be reported in `adaptiveTrace.policy`, and be tuneable in tests without exposing UI controls. If a trace lacks score fields, the function should fail closed and return `false`, not guess.

### Structured Readiness Judge Output

The judge returns strict JSON:

```json
{
  "label": "enough",
  "confidence": 0.0,
  "reason": "short reason",
  "missingAspects": [],
  "followUpQueries": []
}
```

Allowed `label` values are the four V1 labels above.

`answerPolicy` is not model-provided. It is derived deterministically from the final label:

| Final label / evidence | Derived answer policy |
|---|---|
| `enough` with evidence | `answer_from_evidence` |
| `query_mismatch` or `ranking_uncertain` with evidence | `answer_supported_parts_only` |
| `no_evidence` or empty evidence | `abstain_no_evidence` |

`followUpQueries` is only used for `query_mismatch`. It must contain 1-3 standalone queries in the user's language. The parser rejects more than 3 and trims empty values.

### Fallback Dispatch

The controller uses the first non-final readiness output to choose one fallback:

```text
enough
  -> final

no_evidence
  -> final abstention

query_mismatch
  -> use judge.followUpQueries if valid
  -> else run one more expandQuery/rewrite fallback from rewrittenQuery
  -> performRAG(followUpQueries, k, noteId, { rerankStrategyName: 'heuristic' })
  -> re-evaluate once
  -> final

ranking_uncertain
  -> same queries, same k, performRAG(..., { rerankStrategyName: 'cross-encoder' })
  -> re-evaluate once
  -> final
```

V1 does not chain multiple controller repair actions. If the second readiness pass still does not return `enough`, the final answer instruction must be conservative:

- If final label is `no_evidence`, abstain.
- If final label is any other non-enough label and evidence exists, answer only directly supported facts and state what evidence is missing.
- If final label is any other non-enough label and evidence is empty, abstain.

### Agent Retry Budget

Current agentic behavior allows the chat model to call `searchNotes` multiple times when evidence is insufficient. With an internal controller, V1 must avoid multiplying retries.

Change `agenticPrompt.js` so the model treats `readiness.finalLabel` and `readiness.answerPolicy` as authoritative:

- If `searchNotes` returns `readiness.finalLabel: "enough"`, answer from evidence instead of searching again.
- If it returns `readiness.answerPolicy: "answer_supported_parts_only"`, answer only supported parts and mention missing evidence instead of running another speculative search.
- If it returns `readiness.finalLabel: "no_evidence"`, abstain.
- A second tool call is only allowed when the user explicitly asks a new sub-question not covered by the previous tool call, not as an automatic repair loop.

Keep `maxSteps: 4` as a technical guard, but evaluate fallback budget per user question:

```text
max controller fallbacks per user question: 1
max readiness judge calls per searchNotes call: 2
expected normal path judge calls: 0
```

## Readiness Judge Implementation

The judge should use a hybrid strategy:

1. Deterministic final checks for obvious `enough` and `no_evidence`.
2. Deterministic candidate checks for `query_mismatch` and `ranking_uncertain`.
3. LLM structured classification only for ambiguous cases.
4. Deterministic parser and fallback when LLM output is malformed.

### Deterministic Signals

These are not the full judge, but they reduce avoidable LLM calls and make tests stable.

| Signal | Classification |
|---|---|
| `evidence.length === 0` | Final `no_evidence` |
| required named entities or strong query terms are absent from all evidence previews | `query_mismatch` candidate |
| `trace.retriever` is heuristic and top ranking margin is below `UNCERTAIN_MARGIN_THRESHOLD` | `ranking_uncertain` candidate |
| top candidate rerank score is below `LOW_SCORE_THRESHOLD` while candidates share plausible source overlap | `ranking_uncertain` candidate |
| `hasConfidentEnoughEvidence(...)` passes all thresholds | Final `enough` |

Ranking uncertainty must use existing trace fields instead of prose-only heuristics. Candidate formulas can use:

- `trace.candidates[].rerankScore`
- `trace.candidates[].rerankSignals.tokenOverlap`
- `trace.candidates[].rerankSignals.headingOverlap`
- `trace.candidates[].rerankSignals.exactPhrase`
- `trace.candidates[].sourceRanks`
- note/heading agreement among top candidates

The deterministic classifier may return a final label or a suggested label. Final `enough` and final `no_evidence` skip the LLM judge. Suggested non-final labels are included in the judge prompt as hints and can be confirmed or overridden.

### LLM Judge Prompt Contract

The LLM prompt must be short and operational. It should ask the model to classify evidence readiness, not answer the user.

The prompt must include:

- The four allowed V1 labels and exact definitions.
- The user question and rewritten query.
- Evidence previews with citation IDs.
- A compact retrieval trace summary.
- Deterministic candidate label, if any.
- The instruction that `ranking_uncertain` means "plausible candidates exist but order/confidence is weak, so cross-rerank may help."
- The instruction that `query_mismatch` requires follow-up queries.
- Strict JSON-only output.

The parser must:

- Accept only known labels.
- Clamp `confidence` to 0-1.
- Normalize `missingAspects` and `followUpQueries` to string arrays.
- Reject extra fallback labels.
- Derive `answerPolicy` from the final label; never trust a model-provided policy field.
- On malformed JSON, return deterministic fallback classification with `reason: "readiness judge parse failed"`.

## SearchNotes Return Contract

`searchNotes` should continue returning the fields current callers need, plus adaptive fields:

```js
{
  evidence,
  rewrittenQuery,
  expandedQueries,
  noteIdHint,
  count,
  status,
  instruction,
  mustPreserveTerms,
  trace,
  readiness: {
    initialLabel,
    finalLabel,
    finalConfidence,
    answerPolicy,
    fallbackAction,
    missingAspects,
    judgeCalls,
    fastPathReason,
  },
  adaptiveTrace: {
    policy: 'evidence-gated-v1',
    thresholds,
    maxFallbacksPerQuestion: 1,
    stages: [
      {
        name: 'initial',
        queries,
        retrievalOptions,
        evidenceCount,
        readiness,
        retrievalTrace,
        timings,
      },
      {
        name: 'second-search' | 'cross-rerank',
        triggeredBy,
        queries,
        retrievalOptions,
        evidenceCount,
        readiness,
        retrievalTrace,
        timings,
      }
    ],
    finalLabel,
    fallbackAction,
    totalMs,
  }
}
```

`trace` remains the latest retrieval trace for existing UI/debug consumers. `adaptiveTrace` is the full controller trace.

`status` values:

- `evidence_found` when final evidence exists and final label is not `no_evidence`.
- `no_evidence` when final label is `no_evidence` or final evidence is empty.

## Answer Instruction Changes

`buildEvidenceInstruction(mustPreserveTerms)` should be extended, not replaced.

For `enough`:

- Keep current direct-support citation rules.
- Keep exact-term preservation.

For non-enough labels with evidence:

- Add a short conservative prefix:

```text
当前证据未被判定为完全充分。只能回答证据直接支持的部分；对缺失部分必须明确说明证据不足，不要猜测。
```

For `no_evidence`:

- Keep current no-evidence instruction.
- Add `readiness.finalLabel = "no_evidence"` so eval and trace do not rely only on answer text.

The generated answer should not expose internal labels to end users unless the UI explicitly chooses to show trace.

## Decisions

| # | Decision | Choice | Reason |
|---|---|---|---|
| D1 | Default runtime | Evidence-gated controller becomes default `searchNotes` path | The project goal is to show production RAG control, but it must be falsifiable through A/B outcome gates. |
| D2 | Initial retrieval | Preserve current searchNotes baseline: standalone rewrite, generated expansion, deterministic hints, multi-query hybrid, heuristic rerank, current context expansion default | Avoids weakening the common path just to make a fallback branch meaningful. |
| D3 | Fast path | Deterministic confident-enough and no-evidence checks can return without LLM judge | Keeps the normal path cheap and reduces unnecessary note-content exposure to the judge model. |
| D4 | Fallback budget | One primary fallback per user question | Prevents controller fallback from multiplying with agent tool-call retries. |
| D5 | Readiness labels | Exactly four V1 labels | Keeps branch scoring tractable and removes the unproven context-expansion branch. |
| D6 | Cross-rerank | Fallback only for `ranking_uncertain` | Latest eval shows quality lift but high latency and possible cold-start tail. |
| D7 | Second search | Only for `query_mismatch`, max 1 run, max 3 queries | Avoids query drift and runaway token cost. |
| D8 | Context expansion | Preserve current default, no adaptive V1 branch | Latest eval does not justify disabling it initially and re-enabling it conditionally. |
| D9 | No evidence | First-class final state | Supports abstention gate and avoids answering from general knowledge. |
| D10 | Schema | No LanceDB schema/index profile change | This is a runtime control enhancement. |
| D11 | Framework | No external orchestration framework | Current repo already has custom retrieval, eval, and Electron constraints. |
| D12 | Trace | Add `adaptiveTrace`, keep latest retrieval `trace` | Avoids breaking existing trace consumers while exposing full controller behavior. |
| D13 | Eval | Add adaptive branch metrics and adaptive-vs-baseline outcome metrics to agentic eval | Retrieval-only metrics and label accuracy cannot prove this feature works. |

## Error Handling

| Scenario | Behavior |
|---|---|
| `standaloneQuery` fails | Use original query, record warning in adaptive trace. |
| `expandQuery` fails | Use `[rewrittenQuery]` plus deterministic hints, record warning. |
| Initial retrieval throws | Propagate error. This is infrastructure failure, not `no_evidence`. |
| Deterministic confident-enough cannot compute due to missing trace fields | Fail closed to ambiguous; do not mark `enough`. |
| Readiness judge LLM call fails | Use deterministic classifier. Record `judgeError`. |
| Readiness judge JSON malformed | Use deterministic classifier. Record parse error. |
| Fallback retrieval throws | Do not silently generate. Return existing initial evidence only if present with conservative instruction and record fallback failure. If no evidence exists, return `no_evidence`. |
| Cross-encoder model unavailable | Downgrade to conservative answer from heuristic evidence if present; otherwise abstain. Record `fallbackUnavailable: "cross-encoder"`. |
| Follow-up queries empty for `query_mismatch` | Use rewritten query plus deterministic hints. If still empty, abstain if evidence is empty or conservative answer if evidence exists. |
| Final label remains non-enough after fallback | Answer only supported parts or abstain, depending on final evidence count. |

## Evaluation Design

### Fixture Additions

Add optional `adaptiveExpectation` to selected questions:

```json
{
  "adaptiveExpectation": {
    "initialLabel": "ranking_uncertain",
    "fallbackAction": "cross-rerank",
    "finalLabel": "enough",
    "shouldAnswerFromNotes": true,
    "rationale": "Initial candidates include the right note and hard negatives, so cross-rerank should improve answer support."
  }
}
```

Allowed `fallbackAction` values:

- `none`
- `second-search`
- `cross-rerank`
- `abstain`

The fixture should include a balanced adaptive holdout large enough for branch metrics to mean something:

| Label | Minimum examples | Candidate source |
|---|---:|---|
| `enough` | 8 | Existing answer-quality positives that pass without fallback. |
| `query_mismatch` | 8 | F/G questions where rewrite or follow-up query is expected to recover missing evidence. |
| `ranking_uncertain` | 8 | F/C hard-negative questions where cross-rerank improves ranking or answer support. |
| `no_evidence` | 8 | X abstention questions and "my notes contain X?" negatives. |

If the current 72-question fixture cannot isolate 8 examples for a branch, mark the branch as a smoke-test branch and do not claim stable accuracy for it.

Create a separate deferred cross-block holdout for the future `local_context_missing` branch. That holdout should prove final answer improvement from an adaptive context-expansion branch before V2 changes the default expansion behavior.

### Agentic Eval Metrics

Extend `scripts/rag-eval-agentic-lib.js` with:

```js
evaluateAdaptiveReadiness({ question, modeResult })
aggregateAdaptiveReadiness(perQuestion)
evaluateAdaptiveOutcomeDelta({ adaptiveResult, baselineResult, question })
aggregateAdaptiveOutcomeDelta(perQuestion)
renderAdaptiveReadinessSummary(report)
renderAdaptiveOutcomeSummary(report)
```

Per-question readiness scoring:

```js
adaptiveReadiness = {
  scored: true,
  expectedInitialLabel,
  actualInitialLabel,
  initialLabelCorrect,
  expectedFallbackAction,
  actualFallbackAction,
  fallbackActionCorrect,
  expectedFinalLabel,
  actualFinalLabel,
  finalLabelCorrect,
  fallbackSucceeded,
  judgeCalls,
  fastPathReason,
}
```

Aggregate readiness metrics:

- initial label accuracy
- fallback action accuracy
- final label accuracy
- fallback success rate
- abstention accuracy on adaptive no-evidence questions
- answer deterministic pass by fallback action
- p50/p95 latency by fallback action
- judge call rate overall and by final label
- confident-enough fast-path rate

Readiness metrics are diagnostic. They are not sufficient acceptance gates by themselves.

### Adaptive-vs-Baseline Outcome Gate

Use `AIDOC_RAG_ADAPTIVE_DISABLE=1` to run the same holdout through the pre-adaptive `searchNotes` path. The eval runner should compare adaptive ON and OFF per question.

Primary outcome metrics:

- deterministic pass delta
- assertion coverage delta
- abstention correctness delta
- citation support delta
- positive evidence hit / tool-call behavior regression
- p50/p95 latency delta for fast-path questions
- p50/p95 latency by fallback action
- judge call rate and token cost estimate

Gate 0 is the main ship gate:

```text
adaptive outcome must be positive on at least one targeted weakness
AND must not regress deterministic pass, assertion coverage, citation support, or abstention correctness beyond defined tolerances
AND expected-enough fast-path judge call rate must stay <= 0.25
AND overall readiness judge calls per question must stay <= 0.60
```

Initial tolerances:

- deterministic pass: no regression in number of passing questions on the adaptive holdout
- assertion coverage: no regression greater than 0.01
- citation support: remains 100% on answer-quality questions with required citations
- abstention correctness: remains 100% on no-evidence holdout questions
- fast-path p95 latency: reported separately; no hard threshold until the first adaptive A/B run establishes baseline variance

### Retrieval Eval

Retrieval eval remains useful for baseline retriever quality, but adaptive success is an agentic/tool workflow metric. Do not force the retrieval runner to simulate readiness labels unless a later plan adds a retrieval-only adaptive harness.

### Acceptance Gates

V1 should pass these gates on the adaptive holdout:

- Gate 0: adaptive ON beats or ties adaptive OFF on final answer outcomes as defined above, with at least one targeted weakness improved.
- `confident-enough` fast path covers at least 50% of expected-enough positive questions and uses zero judge calls.
- Expected-enough fast-path judge call rate <= 0.25, and overall readiness judge calls per question <= 0.60.
- adaptive initial label accuracy >= 0.80 on branches with at least 8 scored examples; otherwise report as smoke-test only.
- adaptive fallback action accuracy >= 0.80 on branches with at least 8 scored examples; otherwise report as smoke-test only.
- adaptive final label accuracy >= 0.85 on branches with at least 8 scored examples; otherwise report as smoke-test only.
- citation support remains 100% on answer-quality questions with required citations.
- no-evidence abstention remains 100% on abstention questions.
- Cross-rerank fallback p95 and cold-start p95 are reported separately and do not hide inside fast-path p95.

## Testing

### Unit Tests

`electron/aiGeneration/tools/evidenceReadiness.test.js`

- Parses valid JSON for all four V1 labels.
- Rejects unknown labels, including deferred `local_context_missing`.
- Clamps confidence.
- Trims follow-up queries to max 3.
- Derives `answerPolicy` from final label.
- Falls back deterministically on malformed JSON.
- Classifies empty evidence as final `no_evidence`.
- Classifies confident evidence as final `enough` without judge.
- Classifies query/evidence term mismatch as `query_mismatch`.
- Classifies weak ranking signals as `ranking_uncertain` using trace score margin fields.
- Fails closed when confident-enough thresholds cannot be computed.

`electron/aiGeneration/tools/adaptiveRagController.test.js`

- Initial confident `enough` returns without fallback and without LLM judge.
- Initial empty evidence returns `no_evidence` without fallback and without LLM judge.
- Ambiguous evidence calls the readiness judge.
- `query_mismatch` calls `performRAG` again with follow-up queries.
- `ranking_uncertain` calls `performRAG` again with `rerankStrategyName: "cross-encoder"`.
- Initial and second-search calls do not pass `expandContext: false`.
- `no_evidence` returns no-evidence instruction and does not call fallback.
- Fallback budget is enforced per controller run.
- Final non-enough with evidence returns conservative instruction.
- Fallback failure records trace and does not hallucination-enable the answer.
- `adaptiveTrace.stages` records initial and fallback stages with timings.

`electron/aiGeneration/tools/searchNotes.test.js`

- Tool output includes `readiness` and `adaptiveTrace`.
- `AIDOC_RAG_ADAPTIVE_DISABLE=1` uses the pre-adaptive path for A/B comparison.
- Existing `mustPreserveTerms` behavior remains.
- Existing citation ID remapping remains stable across fallback evidence.
- No-evidence status remains compatible with existing prompt tests.

`electron/aiGeneration/agenticPrompt.test.js`

- Prompt tells the model to trust `readiness.finalLabel`.
- Prompt removes the generic "try up to 3 searches when evidence is insufficient" repair loop.
- Prompt still allows a second tool call for an explicit new sub-question.

`scripts/rag-eval-agentic-lib.test.js`

- Validates `adaptiveExpectation`.
- Scores matching and mismatching labels/actions.
- Aggregates branch metrics.
- Aggregates adaptive ON/OFF outcome deltas.
- Renders adaptive readiness and outcome summaries.
- Treats branches with fewer than 8 examples as smoke-test metrics.

### Integration / Eval

Run targeted unit tests:

```bash
npm run test:ai-generation
npm run test:rag-retrieval
```

Run agentic eval focused on adaptive holdout:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
AIDOC_AGENTIC_EVAL_OBJECTIVES=adaptive-readiness,adaptive-outcome,answer-quality,citation-support,abstention \
npm run eval:rag:agentic
```

Run baseline comparison on the same holdout:

```bash
AIDOC_RAG_ADAPTIVE_DISABLE=1 \
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
AIDOC_AGENTIC_EVAL_OBJECTIVES=adaptive-outcome,answer-quality,citation-support,abstention \
npm run eval:rag:agentic
```

If the current eval objective parser does not yet allow `adaptive-readiness` or `adaptive-outcome`, update the allowed objective list in agentic eval libs. This is schema validation for fixture metadata, not a retrieval schema migration.

## Migration And Rollout

- No data migration.
- No LanceDB schema change.
- No index profile bump.
- No UI change.
- `searchNotes` uses adaptive controller by default.
- Existing low-level `performRAG` remains available for retrieval eval, forced-RAG, and direct tests.
- Agentic and forced-RAG both preserve the current context expansion default.
- Keep a single environment kill switch for emergency rollback and A/B comparison:

```text
AIDOC_RAG_ADAPTIVE_DISABLE=1
```

When disabled, `searchNotes` should use the pre-adaptive path for eval comparison. Do not add UI toggles or multiple policy flags in V1.

## Risks And Mitigations

| Risk | Mitigation |
|---|---|
| Adaptive path adds controller complexity without improving answers | Gate 0 requires adaptive-vs-baseline final answer outcome comparison before shipping. |
| Readiness judge misclassifies and worsens good answers | Confident-enough fast path skips the judge for clear positives; adaptive holdout tracks label quality and final outcome. |
| Latency increases for normal questions | Normal path should use zero readiness judge calls. Report fast-path latency separately from fallback latency. |
| Query mismatch fallback drifts away from user intent | Max 3 follow-up queries, no external web search, re-evaluate after second search, conservative final instruction. |
| Cross-rerank cold start hurts UX | Trigger only on `ranking_uncertain`; report hot and cold p95 separately. Consider rerank warmup before enabling the branch broadly if A/B shows value. |
| Context expansion adds irrelevant neighboring text | V1 preserves the current default instead of adding a new adaptive branch. Future V2 must prove context-branch value on a cross-block holdout. |
| Agent calls `searchNotes` repeatedly despite controller fallback | Update agentic prompt to trust readiness fields and evaluate per-question fallback budget. |
| Existing prompt tests become brittle | Keep answer instruction extension small and branch-specific. Unit-test prompt substrings by behavior, not full string snapshots where possible. |
| Tool output grows too large | Keep `adaptiveTrace` compact: evidence previews are already in evidence; trace stores labels and retrieval trace summaries, not full duplicated content. |

## Deferred V2: Context-Expansion Branch

Only revisit `local_context_missing` after V1 outcome gates are in place.

Requirements before adding it:

- Build a cross-block holdout with at least 8 questions where current baseline misses answer assertions specifically because adjacent same-section context is absent.
- Show that an adaptive context-expansion branch improves final answer outcome over preserving expansion as the default.
- Define tie-breaking priority against `query_mismatch` and `ranking_uncertain`.
- Prove the branch does not weaken the common path by disabling expansion initially.

Possible V2 shape:

```text
local_context_missing
  -> same queries, same k, heuristic rerank, explicit expandContext true
  -> re-evaluate once
  -> final
```

This is intentionally not part of V1.

## Implementation Notes For The Future Plan

The implementation plan should be split into these tasks:

1. Add readiness parser, deterministic classifier, and confident-enough fast path.
2. Add adaptive controller with mocked retrieval and judge tests.
3. Refactor `searchNotes` to call the controller and keep the `AIDOC_RAG_ADAPTIVE_DISABLE=1` baseline path.
4. Add adaptive trace fields and prompt instruction branching.
5. Update `agenticPrompt` to align agent retry behavior with controller readiness.
6. Extend fixture schema and agentic eval scoring for readiness and adaptive-vs-baseline outcomes.
7. Run unit tests and adaptive ON/OFF eval before treating label metrics as meaningful.
