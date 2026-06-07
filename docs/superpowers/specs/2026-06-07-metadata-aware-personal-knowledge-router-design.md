# Metadata-Aware Personal Knowledge Router Design

> Status: Proposed
> Date: 2026-06-07
> Scope: Upgrade UnpressNote RAG from chunk-level retrieval to personal-knowledge-aware retrieval planning, using the existing note tree, tags, headings, and ObBase real-corpus evidence. V1 must avoid `rag_vectors` schema churn and preserve the current evidence-gated adaptive RAG controller.

## Goal

Build a metadata-aware personal knowledge router in front of the existing RAG retrieval path.

The current system is already strong at chunk-level retrieval:

```text
standalone query rewrite
  -> multi-query expansion
  -> hybrid vector + BM25 keyword retrieval
  -> RRF fusion
  -> heuristic / cross-encoder rerank
  -> context expansion
  -> evidence readiness gate
  -> citation-grounded answer
```

The next upgrade should not be another generic reranker. It should use what makes this product different: the user has a structured local note system, not a flat document dump.

The target V1 flow:

```text
user question
  -> standalone rewrite
  -> personal knowledge router
       -> score note catalog from title / folder path / tags / heading terms / code terms
       -> produce candidate note priors and query augmentations
  -> planned retrieval
       -> current global multi-query hybrid lane
       -> optional metadata-guided note lanes for high-confidence candidates
       -> RRF merge + metadata-prior rerank
  -> existing evidence-gated adaptive RAG
  -> grounded answer with citations and planner trace
```

This should make the project story more differentiated:

- Not "I built RAG."
- Not "I added hybrid/rerank like everyone else."
- But "I built a personal knowledge routing layer that uses notebook structure to decide where and how to retrieve."

## Why This Is The Right Upgrade

This recommendation is based on current project structure and existing eval evidence.

### Project facts

The app already stores strong personal-knowledge structure:

| Source | Current data |
| --- | --- |
| `NotesDB.notes` | `id`, `title`, `content`, `created_at`, `updated_at`, `parent_id`, `is_trash`, `is_in_knowledge_base`, `is_favorite` |
| `note-tree-structure` localStorage mirror | active tree metadata for renderer-side navigation |
| `TagsDB.tags` / `TagsDB.noteTags` | tag names and note-tag associations |
| TipTap / ProseMirror JSON | headings, paragraphs, lists, code blocks, blockquotes, tables |
| RAG chunk metadata | `noteId`, `chunkId`, `chunkIndex`, `headingPath`, `blockType`, `tokenEstimate`, `contentHash`, `source`, `timestamp` |

The current `rag_vectors` table only persists chunk-level metadata:

```text
noteid
source
timestamp
chunkindex
chunkid
headingpath
blocktype
tokenestimate
contenthash
```

Retrieval only hard-filters by one `noteId`. There is no first-class query planner for:

- project / folder scope
- tag scope
- title-level note routing
- source type
- time range
- favorite / trash / knowledge-base boundary
- heading-aware note priors

### Existing eval signal

The ObBase real pipeline experiments already show that metadata routing is not theoretical.

Latest local reports show these top-k=5 results on 117 imported notes and 59 real questions:

| Mode | Full coverage | Mean coverage | SourceHit@5 |
| --- | ---: | ---: | ---: |
| `metadata-catalog` | 42.4% | 0.576 | 61.0% |
| `metadata-catalog-anchored` | 55.9% | 0.689 | 74.6% |
| `metadata-catalog-gated` | 61.0% | 0.729 | 81.4% |

This means structure helps when it is gated and applied as a routing prior. Ungated metadata can hurt; gated metadata can lift real-corpus coverage.

The recurring failure pattern is also clear: many misses are not because the retriever lacks embedding or rerank features. They happen because the system has not first decided which project, folder, or note cluster the question belongs to. Similar Agent / LangChain / Travel Agent / context-compression notes interfere with each other.

## Approaches Considered

### Option A: Add source metadata into BM25 text

This is already partially explored through `RAG_SOURCE_METADATA_RETRIEVAL_ENABLE`.

Pros:

- Very small implementation.
- No IPC or planner changes.
- Helps keyword retrieval see note titles and headings.

Cons:

- It mixes document identity signals into every chunk.
- It cannot explain "why this note scope was selected."
- It can over-boost noisy path/title terms.
- It does not become an Agent routing capability.

Verdict: useful as a supporting signal, not the main upgrade.

### Option B: Expand `rag_vectors` schema with folder/tag/time columns

Pros:

- Enables direct LanceDB filters.
- Closer to product RAG systems with metadata filtering.
- Useful for future scale.

Cons:

- Requires schema version bump and index rebuild.
- Adds migration risk before the value is fully proven.
- Tags and tree paths live in renderer-side Dexie/localStorage, so main-process indexing must receive more metadata.
- Hard filtering can silently miss if the planner is wrong.

Verdict: good V2. Too much schema churn for the next resume-critical upgrade.

### Option C: Build a note catalog sidecar and use it as a retrieval planner

Pros:

- Uses existing note tree, tags, headings, title, and code terms.
- No `rag_vectors` schema rebuild in V1.
- Can be tested with existing ObBase catalog eval logic.
- Can produce planner trace for interviews and debugging.
- Can combine global retrieval with metadata-guided lanes instead of risky hard filtering.

Cons:

- Needs a new IPC payload path because main-process `searchNotes` cannot directly read renderer Dexie.
- Needs careful gating to avoid noisy metadata matches.
- Needs bounded retrieval lanes to control latency.

Verdict: recommended.

## Design Principles

1. **Use structure as a prior, not a blind filter.** V1 should preserve global retrieval unless the user explicitly scopes to one note.
2. **No index rebuild required.** V1 must not require changing the LanceDB schema.
3. **Keep evidence gate intact.** The new planner decides where to search; the existing evidence-readiness controller still decides whether evidence is enough.
4. **Bound latency.** Metadata-guided lanes run only for high-confidence candidates and only for a small number of notes.
5. **Trace every routing decision.** The user and evaluator should see matched title/path/tag/heading terms, candidate notes, lane counts, and applied boosts.
6. **Fail open to current RAG.** Missing/stale catalog data must fall back to current global retrieval.
7. **Optimize for personal notes, not generic document QA.** This is about project/folder/tag/title routing over a local notebook.

## Non-Goals

V1 will not:

- Replace the evidence-gated adaptive controller.
- Add GraphRAG, entity graph extraction, or community summaries.
- Add PDF/OCR/web ingestion.
- Add LLM-generated note summaries as a required dependency.
- Add new UI filter controls.
- Add permission/security trimming beyond the existing `is_trash` and `is_in_knowledge_base` boundaries.
- Change embedding model, pooling, chunk size, or reranker model.
- Require a `rag_vectors` schema version bump.
- Hard-filter all retrieval to predicted folders or tags.
- Add unlimited agent retries.

## Current Architecture Boundary

The important process boundary:

```text
Renderer
  - Pinia stores
  - NotesDB Dexie
  - TagsDB Dexie
  - note-tree-structure localStorage
  - docChatStore creates aiGeneration:stream payload

Electron main
  - searchNotes tool
  - adaptiveRagController
  - RagVector / LanceDB
  - inference runtime
```

`searchNotes` runs in Electron main. It currently receives:

- `ragVector`
- `standaloneQuery`
- `expandQuery`
- `toEvidenceList`
- optional `noteIdHint`
- optional `getNoteTitle`

It does not directly have access to `noteStore.noteTreeMap` or `TagsDB`.

Therefore V1 should pass a compact catalog snapshot from renderer to main in `aiGeneration:stream` options:

```js
{
  tools: ['searchNotes'],
  maxSteps: 4,
  noteId,
  noteCatalogSnapshot
}
```

This keeps ownership clean: renderer owns the note system; main owns retrieval.

## Proposed Modules

### Renderer modules

```text
src/rag/planning/noteCatalog.js
```

Pure helpers:

- `buildNoteCatalogSnapshot({ noteTreeMap, tags, noteTags, getNoteContent? })`
- `buildNotePath(noteId, noteTreeMap)`
- `extractCatalogHeadingTermsFromTipTap(content, limit)`
- `extractCatalogCodeTermsFromTipTap(content, limit)`
- `hashNoteCatalogInputs(...)`
- `normalizeNoteCatalogSnapshot(snapshot)`

```text
src/store/ragPlanningStore.js
```

Pinia cache:

- builds snapshot lazily before an agentic request
- memoizes by note tree updated timestamp + tag association count
- excludes trash and non-knowledge-base notes by default
- can include the current `noteId` even if the global knowledge-base filter is narrow, only when the chat is explicitly scoped to that note

### Main-process modules

```text
electron/aiGeneration/tools/personalKnowledgeRouter.js
```

Pure planner:

- `scoreNoteCatalog({ query, snapshot })`
- `planPersonalKnowledgeScope({ question, rewrittenQuery, expandedQueries, snapshot, explicitNoteId, noteIdHint })`
- `deriveCatalogQueryAugmentations(plan)`
- `applyMetadataPriorToCandidates({ candidates, plan })`
- `renderPersonalKnowledgePlanTrace(plan)`

```text
electron/aiGeneration/tools/plannedRagRetrieval.js
```

Retrieval orchestration:

- `runPlannedRetrievalStage(...)`
- executes current global retrieval lane
- optionally executes note-specific lanes for high-confidence candidates
- merges results by `chunkId`
- applies metadata-prior rerank
- returns results, trace, and stages in the same shape expected by `adaptiveRagController`

The planner should reuse logic proven in `src/eval/obbase-real-pipeline-lib.js`, but move it into product modules with smaller, testable boundaries. The eval code should become a consumer of the same planner, not the only place where catalog logic exists.

## Catalog Snapshot Shape

V1 snapshot:

```js
{
  schemaVersion: 1,
  builtAt: '2026-06-07T00:00:00.000Z',
  noteCount: 117,
  source: 'renderer-note-store',
  notes: [
    {
      noteId: 'uuid',
      title: 'context-aware-compaction-implementation',
      parentId: 'uuid-or-0',
      folderPath: ['01_项目', '旅行Agent'],
      folderPathText: '01_项目 / 旅行Agent',
      tagIds: [1, 2],
      tagNames: ['Agent', 'Context Engineering'],
      createdAt: '...',
      updatedAt: '...',
      isFavorite: false,
      isInKnowledgeBase: true,
      sourceType: 'note',
      headingTerms: ['Goal', 'Implementation', 'web_search result compression'],
      codeTerms: ['web_search', 'title', 'url', 'score'],
      tokens: ['context', 'aware', 'compaction', '旅行agent', 'web_search']
    }
  ]
}
```

Rules:

- Exclude `is_trash=true`.
- Exclude `is_in_knowledge_base=false`, unless explicitly scoped to the current note.
- Cap `headingTerms` and `codeTerms` per note to avoid large IPC payloads.
- Never include full note content in the snapshot.
- Tokenization must handle Chinese, English, code-like terms, numeric structure terms, and folder names.

## Planner Output Shape

```js
{
  policy: 'personal-knowledge-router-v1',
  mode: 'explicit-note' | 'metadata-lanes' | 'metadata-prior' | 'global',
  confidence: 0.82,
  rewrittenQuery: '...',
  candidateNotes: [
    {
      noteId: 'uuid',
      title: 'context-aware-compaction-implementation',
      folderPath: ['01_项目', '旅行Agent'],
      score: 31.4,
      confidence: 0.9,
      matchedSourceTypes: ['title', 'path', 'heading', 'code'],
      matchedTerms: ['compaction', 'web_search', '旅行Agent'],
      reason: 'title and code terms matched'
    }
  ],
  queryAugmentations: [
    'context-aware-compaction-implementation web_search title url score'
  ],
  lanePlan: {
    global: true,
    noteLanes: [
      { noteId: 'uuid', k: 5, reason: 'high-confidence title/code match' }
    ],
    maxNoteLanes: 3
  },
  filters: {
    explicitNoteId: null,
    hardFilterApplied: false
  },
  warnings: []
}
```

## Routing Policy

V1 supports four modes.

| Mode | When | Retrieval behavior |
| --- | --- | --- |
| `explicit-note` | User chat already passes `noteId`, or tool call explicitly includes `noteId` | Preserve current single-note hard filter |
| `metadata-lanes` | Top catalog matches are high confidence | Run global lane plus up to 3 note-specific lanes, then merge |
| `metadata-prior` | Catalog signal is medium confidence | Run global lane only, then apply metadata-prior rerank |
| `global` | No useful metadata signal or catalog unavailable | Current behavior |

Hard filters are only allowed for explicit-note mode.

High-confidence examples:

- exact note title / path tail match
- code-like term match in title/heading/code terms, such as `TravelPlanState`, `web_search`, `embeddingDim`
- Chinese numbered project structure terms, such as `Phase 3`, `决策1`
- tag + title/path agreement

Medium-confidence examples:

- folder-level match only
- generic Agent / RAG / LangChain terms with no specific title or code signal
- heading-only matches that appear in many notes

No useful signal:

- generic conversational questions
- broad terms like "项目", "系统", "工具", "Agent" with no specific anchor
- catalog match score below threshold

## Planned Retrieval

The initial retrieval stage becomes:

```text
1. Build rewritten query and expanded queries.
2. Build personal knowledge plan.
3. Run global retrieval with current multi-query hybrid path.
4. If mode=metadata-lanes:
     run up to 3 additional note-scoped retrieval lanes using existing noteId filter.
5. Merge all lane candidates by chunkId using RRF.
6. Apply metadata-prior rerank:
     note prior boost
     heading overlap boost
     content token overlap boost
7. Pass merged evidence to existing evidence readiness gate.
```

This preserves recall because global retrieval is always present unless the user explicitly asks within one note.

The metadata-prior boost should be bounded. It can move a plausible candidate up, but it should not make a metadata-only note win when the retrieved chunk has no content/heading overlap.

## Trace Contract

Every `searchNotes` result should include:

```js
{
  personalKnowledgePlan: {
    policy: 'personal-knowledge-router-v1',
    mode,
    confidence,
    snapshotStats: {
      noteCount,
      tokenCount,
      tagCount
    },
    candidateNotes: [
      {
        noteId,
        title,
        folderPath,
        score,
        confidence,
        matchedSourceTypes,
        matchedTerms,
        reason
      }
    ],
    queryAugmentations,
    lanePlan,
    warnings
  },
  trace: {
    retriever: 'planned-rag',
    lanes: [
      { name: 'global', retriever: 'multi-query', candidateCount, timings },
      { name: 'note-lane', noteId, candidateCount, timings }
    ],
    fusion: {
      method: 'rrf',
      uniqueCount,
      metadataPriorAppliedCount
    }
  }
}
```

Front-end trace display can stay basic in V1:

- show planner mode
- show top candidate notes
- show matched title/path/tag/heading/code terms
- show retrieval lanes
- show whether metadata prior changed ranks

## Error Handling

| Situation | Behavior |
| --- | --- |
| `noteCatalogSnapshot` missing | Fall back to current global RAG |
| Snapshot schema version unknown | Ignore snapshot, add trace warning |
| Tag loading failed | Build catalog from note tree/title/path only |
| Heading extraction too slow | Use cached title/path/tag only |
| Candidate note no longer exists | Drop that candidate |
| All metadata lanes return no candidates | Keep global lane results |
| Catalog produces only generic matches | Use `global` mode |
| Planner throws | Log warning and keep current RAG behavior |

## Eval Plan

### Unit tests

Add focused tests for:

- note path construction from `parent_id`
- tag association normalization
- catalog tokenization for Chinese, English, code terms, numeric project terms
- score ordering for title/path/tag/heading/code matches
- generic-term suppression
- planner mode selection
- bounded candidate note lanes
- stale/missing snapshot fallback
- metadata-prior rerank does not promote content-unrelated candidates above all relevant candidates

### Integration tests

Mocked tests for `searchNotes` / controller:

- no snapshot preserves existing calls
- explicit note still uses hard `noteId`
- high-confidence title match creates note lanes
- medium-confidence path match applies soft prior only
- planner trace survives into tool result
- evidence-gated fallback still runs after planned retrieval

### Real corpus gate

Use the existing ObBase real pipeline because it already contains realistic personal notebook structure.

Baseline references from current reports:

| Report | Full@5 | Mean cov@5 | SourceHit@5 |
| --- | ---: | ---: | ---: |
| current real pipeline anchored | 55.9% | 0.689 | 74.6% |
| metadata-catalog-gated eval prototype | 61.0% | 0.729 | 81.4% |

V1 acceptance gates:

1. Planned router Full@5 must be at least **60.0%** on the 59-question ObBase real set.
2. Mean coverage@5 must be at least **0.72**.
3. SourceHit@5 must be at least **80.0%**.
4. No more than **2 additional cov=0 misses** compared with the current anchored baseline.
5. p95 retrieval latency should not exceed current global baseline by more than **35%** when metadata lanes are enabled.
6. Trace must record planner mode and candidate notes for at least **95%** of positive tool calls.

If gate 1-3 fail but per-category diagnostics show wins on project/path/title-specific queries, V1 can still be kept behind an env flag while thresholds are calibrated.

### Agentic eval gate

After real-corpus retrieval passes, run agentic eval with planner on/off:

```text
AIDOC_RAG_PERSONAL_ROUTER_DISABLE=1 npm run eval:rag:agentic
npm run eval:rag:agentic
```

Required:

- router / abstention accuracy must not regress.
- deterministic answer pass must not regress.
- citation support must not regress.
- tool-call count per question must not increase above current max.

## Implementation Sequence

1. Extract reusable catalog/tokenization logic from `src/eval/obbase-real-pipeline-lib.js` into product modules.
2. Add renderer-side note catalog snapshot builder.
3. Pass `noteCatalogSnapshot` through `docChatStore -> aiGeneration:stream -> ipcHandlers -> buildSearchNotesTool`.
4. Add `personalKnowledgeRouter` planner in main.
5. Add planned retrieval lanes and metadata-prior rerank.
6. Add planner trace to `searchNotes` result and front-end tool trace payload.
7. Add tests.
8. Add ObBase real pipeline mode that uses the product planner, not eval-only logic.
9. Run retrieval and agentic gates.
10. Update resume bullet only after gates produce stable numbers.

## Resume Story After Completion

The final project line should become:

> Upgraded a local-first personal knowledge RAG from chunk-level similarity search to metadata-aware retrieval planning: built a note catalog from tree path, tags, titles, headings, and code terms; routed queries through global and note-scoped retrieval lanes; fused results with metadata priors and evidence gates; validated on a 117-note real personal corpus with planner trace and coverage gates.

This is stronger than saying "used hybrid retrieval" because it shows:

- product-specific reasoning
- Agent tool planning
- retrieval policy design
- eval-driven iteration
- explainable failure analysis

## Self-Review

- 占位内容扫描：没有未填需求。
- Internal consistency: V1 uses a sidecar catalog and does not require LanceDB schema changes.
- Scope check: the spec is focused on retrieval planning only; it does not include ingestion, GraphRAG, UI filters, or model changes.
- Ambiguity check: hard filtering is explicitly limited to explicit-note mode; metadata matches otherwise act as lanes and priors.
