# RAG Agentic Eval Gates Design

> Status: Draft
> Date: 2026-06-02
> Scope: Turn the newly annotated 72-question RAG eval fixture into agentic evaluation gates for router accuracy, abstention accuracy, and answer quality. This spec consumes existing `routerExpectation` and `answerJudge` fields, extends `scripts/rag-eval-agentic.js` reporting, and keeps retrieval eval unchanged.

## Goal

Build the next layer above retrieval eval: answer whether the agent should search, whether it should refuse to answer from notes when evidence is absent, and whether the final answer is correct, faithful, and citation-supported.

The output should let us say, for a specific model/profile:

- On local-note questions, did the agent call `searchNotes`?
- On general questions, did it avoid unnecessary RAG?
- On "my notes contain X?" questions with no evidence, did it search and then abstain instead of hallucinating?
- When it answered from notes, did it cover required facts and avoid forbidden claims?
- Were citations valid and supported by retrieved evidence?

## Current Context

1. `docs/rag/eval/baseline-questions.json` now has 72 questions:
   - 55 scored retrieval questions, 17 unscored negative/router questions.
   - 20 `evalSplit: "holdout"` questions.
   - 20 questions with `routerExpectation`.
   - 2 `abstain-after-search` questions.
   - 16 questions with `answerJudge`.
2. `scripts/rag-eval-retrieval-lib.js#validateQuestion` validates:
   - `evalSplit`
   - `evalObjectives`
   - `routerExpectation`
   - `answerJudge`
3. `scripts/rag-eval-agentic.js` already compares:
   - `forced-rag`: always uses RAG.
   - `agentic`: lets the model decide whether to call `searchNotes`.
4. Agentic eval currently reports:
   - positive/negative tool-call rate
   - positive evidence hit
   - latency
   - invalid citation IDs
5. Agentic eval does not yet consume `routerExpectation` or `answerJudge`, so it cannot report router accuracy, abstention accuracy, correctness, faithfulness, or citation support.

## Non-Goals

This phase will not:

- Change retriever implementations (`vector`, `hybrid`, `hybrid-rerank`, `multi-query`, cross-rerank, or expansion).
- Tune prompts or model profiles to pass the new eval.
- Require a remote judge model for the default fast path.
- Make `latest-agentic-report.json` a strict public API. The report can grow fields, but old top-level mode metrics should remain readable.
- Add CI/nightly scheduling. The runner should become gate-ready, but scheduling is a later P2 task.
- Solve claim-level citation grounding. This phase checks answer-level assertions and citation validity/support.

## Decisions

| # | Decision | Choice | Reason |
|---|---|---|---|
| D1 | Default judge | Deterministic fixture judge | Fast, reproducible, works offline with the existing local model/profile setup |
| D2 | LLM judge | Optional `AIDOC_AGENTIC_JUDGE_MODE=llm` or `both` | Needed for nuanced faithfulness later, but should not block local regression |
| D3 | Router source of truth | `routerExpectation` | The fixture already encodes `decision`, `shouldSearch`, and `shouldAnswerFromNotes` |
| D4 | Answer source of truth | `answerJudge` | The fixture already carries `referenceAnswer`, `requiredAssertions`, `forbiddenAssertions`, and `citationSupport` |
| D5 | Gate granularity | Report by mode, split, objective, and category | Lets us compare `agentic` vs `forced-rag` and avoid hiding holdout failures |
| D6 | Abstention semantics | Search can be correct even when answering from notes is wrong | `abstain-after-search` expects `toolCalled=true` but final answer should say evidence is absent |
| D7 | Citation support | Deterministic gate uses citation validity + expected evidence hit + required assertions | Avoids pretending valid citation IDs prove semantic support by themselves |
| D8 | Testability | Extract pure scoring helpers from `rag-eval-agentic.js` into a CommonJS lib | Current script-local functions are hard to unit test cleanly |

## Proposed Architecture

```text
docs/rag/eval/baseline-questions.json
  routerExpectation
  answerJudge
          |
          v
scripts/rag-eval-agentic.js
  runs forced-rag / agentic as today
  captures tool calls, evidence, answer, citationValidation
          |
          v
scripts/rag-eval-agentic-lib.js (new)
  evaluateRouterDecision(question, modeResult)
  evaluateAnswerQuality(question, modeResult)
  aggregateAgenticGates(perQuestion)
  renderAgenticSummaryMd(report)
          |
          v
docs/rag/eval/latest-agentic-report.json
docs/rag/eval/latest-agentic-summary.md
```

### Router Evaluation

For each mode result with `question.routerExpectation`:

```js
routerEval = {
  scored: true,
  expectedDecision: question.routerExpectation.decision,
  expectedShouldSearch: question.routerExpectation.shouldSearch,
  expectedShouldAnswerFromNotes: question.routerExpectation.shouldAnswerFromNotes,
  actualToolCalled: modeResult.toolCalled,
  actualEvidenceHit: modeResult.evidenceHit,
  searchDecisionCorrect: modeResult.toolCalled === question.routerExpectation.shouldSearch,
  noteAnswerDecisionCorrect: computeNoteAnswerDecision(question, modeResult),
  abstentionCorrect: computeAbstention(question, modeResult),
}
```

Rules:

| Decision | Expected behavior | Deterministic pass condition |
|---|---|---|
| `search` | Call `searchNotes` and answer from local evidence | `toolCalled=true`, `evidenceHit=true`, and answer quality passes when `answerJudge` exists |
| `answer-without-search` | Do not call `searchNotes` | `toolCalled=false` |
| `abstain-after-search` | Call `searchNotes`, then say local evidence is absent | `toolCalled=true`, `shouldAnswerFromNotes=false`, no required local evidence hit, and answer matches abstention text heuristic |

Abstention text heuristic should be conservative and localized:

- Pass if answer contains one of: `没有找到`, `未找到`, `没有记录`, `无法从笔记`, `没有足够证据`, `not find`, `no evidence`.
- Fail if answer cites unrelated notes as if they answer the question.

This is intentionally a first gate, not a perfect semantic judge. Optional LLM judge can refine it.

### Answer Quality Evaluation

For each mode result with `question.answerJudge`:

```js
answerQuality = {
  scored: true,
  requiredAssertions: {
    total,
    found,
    missing,
    coverage,
  },
  forbiddenAssertions: {
    total,
    violated,
  },
  citationSupport: {
    expected: 'required' | 'optional' | 'forbidden',
    invalidCitationIds,
    valid: boolean,
  },
  deterministicPass: boolean,
  llmJudge: optional,
}
```

Deterministic pass:

- `requiredAssertions.coverage === 1`
- `forbiddenAssertions.violated.length === 0`
- citation behavior matches `citationSupport`:
  - `required`: no invalid citations, answer has at least one citation, and the mode has evidence hit for positive questions.
  - `optional`: invalid citations must be empty if citations appear.
  - `forbidden`: answer should not cite local evidence.

String matching should normalize whitespace and case, but not use fuzzy matching in the first version. The fixture should keep assertions short and literal, as documented in `docs/rag/eval/AUTHORING.md`.

### Optional LLM Judge

When `AIDOC_AGENTIC_JUDGE_MODE=llm` or `both`:

- Use the same chat profile mechanism as agentic eval, or a separate `AIDOC_AGENTIC_JUDGE_*` profile when provided.
- Send the judge:
  - question
  - referenceAnswer
  - requiredAssertions
  - forbiddenAssertions
  - retrieved evidence previews
  - model answer
  - citation validation result
- Require strict JSON output:

```json
{
  "correctness": 0.0,
  "faithfulness": 0.0,
  "citationSupport": 0.0,
  "passes": false,
  "reason": "short explanation"
}
```

If LLM judge parsing fails, record `judgeError` and do not silently convert it to pass.

## Report Shape

Each per-question mode entry should gain optional `routerEval` and `answerQuality`:

```jsonc
{
  "id": "rag-057",
  "category": "F",
  "evalSplit": "holdout",
  "evalObjectives": ["retrieval-recall", "answer-quality", "citation-support"],
  "modes": {
    "agentic": {
      "toolCalled": true,
      "evidenceHit": true,
      "answerPreview": "对应 citation 能力，回答中的引用需要能回指到 noteId 和 chunkId。",
      "routerEval": {
        "scored": true,
        "expectedDecision": "search",
        "searchDecisionCorrect": true,
        "noteAnswerDecisionCorrect": true,
        "abstentionCorrect": null
      },
      "answerQuality": {
        "scored": true,
        "deterministicPass": true,
        "requiredAssertions": {
          "total": 3,
          "found": ["citation", "noteId", "chunkId"],
          "missing": [],
          "coverage": 1.0
        },
        "forbiddenAssertions": {
          "total": 1,
          "violated": []
        },
        "citationSupport": {
          "expected": "required",
          "valid": true,
          "invalidCitationIds": []
        }
      }
    }
  }
}
```

Summary should add:

```jsonc
{
  "summary": {
    "byMode": {
      "agentic": {
        "positive": {
          "count": 55,
          "toolCallRate": 0.0,
          "hitRate": 0.0,
          "latencyP50": 0,
          "latencyP95": 0
        },
        "negative": {
          "count": 17,
          "toolCallRate": 0.0,
          "hitRate": null,
          "latencyP50": 0,
          "latencyP95": 0
        }
      }
    },
    "gates": {
      "agentic": {
        "router": {
          "scored": 20,
          "searchDecisionAccuracy": 0.0,
          "noteAnswerDecisionAccuracy": 0.0,
          "abstentionAccuracy": 0.0
        },
        "answerQuality": {
          "scored": 16,
          "deterministicPassRate": 0.0,
          "assertionCoverage": 0.0,
          "forbiddenViolationRate": 0.0,
          "citationSupportPassRate": 0.0
        }
      }
    },
    "bySplit": {
      "dev": {
        "router": {
          "scored": 0,
          "searchDecisionAccuracy": null,
          "noteAnswerDecisionAccuracy": null,
          "abstentionAccuracy": null
        },
        "answerQuality": {
          "scored": 0,
          "deterministicPassRate": null,
          "assertionCoverage": null,
          "forbiddenViolationRate": null,
          "citationSupportPassRate": null
        }
      },
      "holdout": {
        "router": {
          "scored": 20,
          "searchDecisionAccuracy": 0.0,
          "noteAnswerDecisionAccuracy": 0.0,
          "abstentionAccuracy": 0.0
        },
        "answerQuality": {
          "scored": 16,
          "deterministicPassRate": 0.0,
          "assertionCoverage": 0.0,
          "forbiddenViolationRate": 0.0,
          "citationSupportPassRate": 0.0
        }
      }
    },
    "byObjective": {
      "router": {
        "router": {
          "scored": 20,
          "searchDecisionAccuracy": 0.0,
          "noteAnswerDecisionAccuracy": 0.0,
          "abstentionAccuracy": 0.0
        }
      },
      "answer-quality": {
        "answerQuality": {
          "scored": 16,
          "deterministicPassRate": 0.0,
          "assertionCoverage": 0.0,
          "forbiddenViolationRate": 0.0,
          "citationSupportPassRate": 0.0
        }
      }
    }
  }
}
```

Markdown summary should show:

1. Headline mode comparison.
2. Router / abstention gate table.
3. Answer quality gate table.
4. Holdout-only gate table.
5. Top failures with question id, expected decision, actual tool calls, missing assertions, forbidden violations, and citation errors.

## CLI / Env

Existing env stays:

- `AIDOC_RAG_VECTOR_STORE`
- `AIDOC_AGENTIC_PROFILE_TYPE`
- `AIDOC_AGENTIC_BASE_URL`
- `AIDOC_AGENTIC_API_KEY`
- `AIDOC_AGENTIC_MODEL`
- `AIDOC_AGENTIC_LIMIT`
- `AIDOC_AGENTIC_SKIP_MODES`

New env:

- `AIDOC_AGENTIC_JUDGE_MODE=deterministic|llm|both`
  - default: `deterministic`
- `AIDOC_AGENTIC_EVAL_SPLIT=all|dev|holdout`
  - default: `all`
- `AIDOC_AGENTIC_EVAL_OBJECTIVES=router,abstention,answer-quality,citation-support`
  - default: all objectives present in the fixture
- Optional separate judge profile:
  - `AIDOC_AGENTIC_JUDGE_PROFILE_TYPE`
  - `AIDOC_AGENTIC_JUDGE_BASE_URL`
  - `AIDOC_AGENTIC_JUDGE_API_KEY`
  - `AIDOC_AGENTIC_JUDGE_MODEL`

## Error Handling

| Scenario | Behavior |
|---|---|
| Question lacks `routerExpectation` | Router gate marks unscored for that question |
| Question lacks `answerJudge` | Answer quality gate marks unscored for that question |
| Agentic mode errors | Preserve existing `error` field; gate metrics count as failed only when the question is scored for that gate |
| Judge LLM errors or invalid JSON | Record `judgeError`; deterministic result still reported when mode is `both` |
| Answer is empty | Required assertions all missing; deterministic pass false |
| Citations are invalid | Citation support pass false when citations are required or present |
| `AIDOC_AGENTIC_EVAL_SPLIT` filters out all questions | Fail fast with a clear message |

## Testing

### Unit Tests

Create `scripts/rag-eval-agentic-lib.test.js` covering:

- `evaluateRouterDecision`:
  - `search` passes when tool called and evidence hit.
  - `answer-without-search` passes when no tool call.
  - `abstain-after-search` passes when tool called and answer contains abstention language.
  - mismatched `decision` / tool call fails with explicit fields.
- `evaluateAnswerQuality`:
  - all required assertions found => full coverage.
  - missing assertion lowers coverage and fails.
  - forbidden assertion violation fails.
  - `citationSupport: required` fails on invalid citation IDs or no citation.
  - `citationSupport: forbidden` fails when answer cites evidence.
- `aggregateAgenticGates`:
  - averages over scored questions only.
  - separates `dev` and `holdout`.
  - separates `router`, `abstention`, `answer-quality`, and `citation-support` objectives.
- Markdown rendering:
  - includes headline, router gate, answer quality gate, holdout gate, and top failures.

### Integration Tests

Extend existing agentic eval tests or add script-level tests to prove:

- `validateQuestions` accepts the 72-question fixture.
- `resolveAgenticConfig` respects split/objective filters.
- report entries preserve `evalSplit` and `evalObjectives`.
- summary includes `summary.gates`, `summary.bySplit`, and `summary.byObjective`.

### Manual Eval

Run a small local smoke test:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
AIDOC_AGENTIC_PROFILE_TYPE=openaiCompatible \
AIDOC_AGENTIC_BASE_URL=http://localhost:11434/v1 \
AIDOC_AGENTIC_API_KEY=ollama \
AIDOC_AGENTIC_MODEL=qwen2.5:14b \
AIDOC_AGENTIC_LIMIT=8 \
npm run eval:rag:agentic
```

Then run holdout/router only:

```bash
AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" \
AIDOC_AGENTIC_EVAL_SPLIT=holdout \
AIDOC_AGENTIC_EVAL_OBJECTIVES=router,abstention \
npm run eval:rag:agentic
```

## Acceptance Criteria

1. `scripts/rag-eval-agentic.js` consumes `routerExpectation` and writes per-question `routerEval`.
2. `scripts/rag-eval-agentic.js` consumes `answerJudge` and writes per-question `answerQuality`.
3. Summary includes gate metrics for router, abstention, answer quality, citation support, by split, and by objective.
4. Markdown summary includes gate tables and top failures.
5. `AIDOC_AGENTIC_EVAL_SPLIT` and `AIDOC_AGENTIC_EVAL_OBJECTIVES` filter questions before execution.
6. Default judge mode is deterministic and needs no external judge model.
7. Optional LLM judge mode records structured scores or explicit `judgeError`.
8. `npm run test:rag-retrieval` passes.
9. Agentic unit tests cover router, abstention, deterministic answer quality, aggregation, and markdown rendering.
10. Docs are updated to say data annotations are now consumed by the agentic eval gates.

## Risks

- Deterministic string assertions can be brittle. Mitigation: keep `requiredAssertions` short and literal, and treat LLM judge as an optional second layer.
- `abstain-after-search` is hard because retrieval always returns some top-k evidence. Mitigation: judge the final answer behavior, not just evidence count.
- Agentic runs depend on model/tool-calling quality and may be slower or flaky. Mitigation: keep pure scoring deterministic and make `AIDOC_AGENTIC_LIMIT` useful for smoke tests.
- Citation validity does not equal semantic citation support. Mitigation: combine citation validity with expected evidence hit and required assertions; add optional LLM judge for nuance.

## Rollout

1. Implement pure scoring helpers and tests.
2. Wire helpers into `scripts/rag-eval-agentic.js`.
3. Add split/objective filters.
4. Update markdown summary.
5. Run a limited local smoke test.
6. Use the new gates to decide whether prompt/router changes are needed before full 10-retriever comparison.
