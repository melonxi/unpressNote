# ObBase RAG Architecture Evidence

Generated around 2026-06-04 to 2026-06-05. These reports are kept as design evidence for the current RAG architecture, not as app runtime assets.

## Evidence Map

| Evidence | Files | Architecture conclusion |
| --- | --- | --- |
| Phase 1 vector lower-bound probe | `obbase-recall-report.md`, `obbase-recall-report.json` | Pure vector recall has a real miss tail, so app-compatible hybrid retrieval and generation-context validation are necessary. |
| Real app pipeline baseline | `obbase-real-pipeline-report.normalized-baseline.md`, `.json` | Current hybrid + rerank + context expansion reaches 46/59 full coverage, mean 0.822, materially above the vector lower bound. |
| Stage diagnostics | `obbase-phase3-top5-diagnosis.md`, `.json`; stage sections inside `obbase-real-pipeline-report*.md/.json` | The bottleneck is visible by stage: vector/keyword/hybrid/rerank can be inspected separately instead of guessing whether rerank dropped good hits. |
| Context expansion variants | `obbase-real-pipeline-report.note-local*.md`, `.json` | Note-local expansion gives only marginal lift, so it should remain experimental rather than default. |
| Deterministic query and metadata experiments | `obbase-real-pipeline-report.deterministic*`, `query-only*`, `metadata-catalog*`, `metadata-prior*`, `source-metadata*` | Broad metadata/title/path retrieval did not produce a stable default improvement; keep these as negative evidence and future comparison baselines. |
| Agentic answer/router reports | `latest-agentic-report.deepseek-v4-flash*.json`, matching summary `.md`, `latest-agentic-rollup.md` | Supports router, abstention, citation, and answer-quality decisions around the RAG layer. |

## Excluded Artifacts

The following are intentionally not versioned here:

- `obbase-recall-embed-cache.json`: large, model/chunk-config cache; useful locally but regenerable.
- `obbase-recall-run-*`: resumable generation checkpoints; useful for reruns but not needed to read the final evidence.
- `*.log`: execution logs; the reports contain the stable outputs.

If an architecture decision depends on a rerun, regenerate the reports with the committed eval scripts rather than treating local cache files as source of truth.
