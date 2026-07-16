# RAG Agentic Eval Rollup

> Generated on 2026-06-03T07:26:22.214Z.
> Reports: 8.

## Current Signals

| signal | source | generated | coverage | value |
| --- | --- | --- | --- | --- |
| full agentic | latest-agentic-report.deepseek-v4-flash.json | 2026-06-02T04:01:20.924Z | 72 questions | positive hit 98.2%, deterministic 62.5% |
| router | latest-agentic-report.deepseek-v4-flash.holdout-router.after-abstention-fix.json | 2026-06-02T05:08:45.034Z | 4 scored | search 100.0%, note answer 100.0% |
| abstention | latest-agentic-report.deepseek-v4-flash.holdout-router.after-abstention-fix.json | 2026-06-02T05:08:45.034Z | 4 router scored | abstention 100.0%, negative tool 50.0% |
| deterministic answer | latest-agentic-report.deepseek-v4-flash.holdout-answer-quality.after-priority-1-fix.json | 2026-06-02T08:03:22.541Z | 16 scored | pass 93.8%, coverage 0.984, citations 100.0% |
| LLM judge | latest-agentic-report.deepseek-v4-flash.agentic-only.pro-judge.answer-quality.after-citation-format-fix.json | 2026-06-02T05:34:12.609Z | 16 scored | LLM pass 93.8%, correctness 0.969, faithfulness 0.975, citation support 0.981 |

## Report Matrix

| report | kind | generated | split | objectives | judge | fixture | agentic +/- | search | abstain | det pass | LLM scored | LLM pass |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| latest-agentic-report.deepseek-v4-flash.holdout-answer-quality.after-priority-1-fix.json | answer-quality deterministic | 2026-06-02T08:03:22.541Z | holdout | answer-quality, citation-support | deterministic | 16 | 16/0 | 100.0% | n/a | 93.8% | 0 | n/a |
| latest-agentic-report.deepseek-v4-flash.agentic-only.pro-judge.answer-quality.after-citation-format-fix.json | answer-quality + LLM judge | 2026-06-02T05:34:12.609Z | all | answer-quality, citation-support | both | 16 | 16/0 | 100.0% | n/a | 56.3% | 16 | 93.8% |
| latest-agentic-report.deepseek-v4-flash.agentic-only.pro-judge.answer-quality.after-citation-grounding.json | answer-quality + LLM judge | 2026-06-02T05:24:11.014Z | all | answer-quality, citation-support | both | 16 | 16/0 | 100.0% | n/a | 50.0% | 16 | 75.0% |
| latest-agentic-report.deepseek-v4-flash.holdout-router.after-abstention-fix.json | router / abstention | 2026-06-02T05:08:45.034Z | holdout | router, abstention | deterministic | 4 | 0/4 | 100.0% | 100.0% | n/a | 0 | n/a |
| latest-agentic-report.deepseek-v4-flash.holdout-router.after-no-evidence-fix.json | router / abstention | 2026-06-02T05:06:32.929Z | holdout | router, abstention | deterministic | 4 | 0/4 | 100.0% | 0.0% | n/a | 0 | n/a |
| latest-agentic-report.deepseek-v4-flash.agentic-only.pro-judge.answer-quality.json | answer-quality + LLM judge | 2026-06-02T04:23:01.891Z | all | answer-quality, citation-support | both | 16 | 16/0 | 100.0% | n/a | 68.8% | 16 | 87.5% |
| latest-agentic-report.deepseek-v4-flash.holdout-router.json | router / abstention | 2026-06-02T04:08:15.815Z | holdout | router, abstention | deterministic | 4 | 0/4 | 100.0% | 50.0% | n/a | 0 | n/a |
| latest-agentic-report.deepseek-v4-flash.json | full agentic | 2026-06-02T04:01:20.924Z | all | all | deterministic | 72 | 55/17 | 100.0% | 0.0% | 62.5% | 0 | n/a |

