# RAG `searchNotes` Tool Design (Agentic RAG)

> Status: Draft
> Date: 2026-05-08
> Scope: Replace the manual `useRag` toggle in chat with a Vercel-AI-SDK `searchNotes` tool that the LLM calls autonomously when it judges the question requires looking at user notes. Composes on top of the existing standalone-query / multi-query / hybrid-cross-rerank stack — does **not** change the retrieval pipeline.

## Goal

Build the agent-native entry into the existing RAG stack: an `searchNotes({ query, k?, noteId? })` tool registered with `streamText` so the chat LLM can decide, per turn, whether to call it, how many times, and with what query. The tool's `execute` runs in the main process and reuses `ragVector.performRAG` exactly as it is today (with multi-query expansion + hybrid + cross-encoder rerank, configurable by retrieval profile). Tool results are returned to the model as structured evidence; the model continues generation and emits `[N]` citations the same way it does today.

The deliverable should let us answer:

- When `useRag` becomes "tool available" instead of "always retrieve," does the model still call `searchNotes` on questions that need notes? (recall side)
- Does it stop calling on chit-chat / generic-knowledge questions where retrieval was wasted before? (precision side)
- What's the additional latency budget for the tool-loop step (one extra LLM round-trip even when the model decides not to call)?
- All without breaking the existing always-on path, without changing the LanceDB schema, and without altering the citation contract on the answer side.

## Current Context

After `7e0c3ee feat(rag): multi-query expansion ...` and `eval delta` from 2026-05-08 the RAG conversation flow is:

1. User types message; `useRag` boolean from a UI checkbox in `DocChatContent.vue`.
2. `src/store/docChatStore.js#sendMessage(content, useRag, isEdit, noteId)`:
   - If `useRag`:
     - `standaloneQuery(...)` — coreference resolution (LLM round-trip #1).
     - `expandQuery(...)` — paraphrase to 3 queries (LLM round-trip #2).
     - `ragStore.performRAG(queries, 5, noteId)` — IPC to main → `retrieveMultiQuery` → vector+keyword+RRF+rerank.
     - `toEvidenceList(results)` → `buildGroundedMessages({ history, question, evidence })`.
   - Stream answer (LLM round-trip #3).
3. If `!useRag`: history + user content directly to `streamChatCompletion`.

Generation lives in main (`electron/aiGeneration/generationClient.js`) using Vercel AI SDK `streamText`. Tokens stream back to renderer through IPC `chunk`/`done`/`error` events keyed by `requestId`.

Today's blind spot: the user has to remember to flip `useRag` for each question. Two failure modes:
- **False negative**: user forgets to enable RAG on a notes-grounded question → answer hallucinates.
- **False positive**: user leaves RAG on for chit-chat ("帮我写个 Python 排序") → 3 LLM round-trips and one retrieval for nothing, plus the prompt is bloated with irrelevant evidence.

There is no tool-call infrastructure in `generationClient.js` today — `streamText` is called without `tools` or `maxSteps`.

## Non-Goals

This phase will **not**:

- Add multiple tools (`getNote`, `listRecentNotes`, `searchByTag`). One tool, `searchNotes`. More tools is a separate spec.
- Replace standalone-query / multi-query rewriting. Both still run **inside** the tool's execute, after the model has decided to call `searchNotes`. The tool is the gate; the retrieval stack stays.
- Switch chat profiles to a "tool-calling-first" model. We use the user's existing chat profile and assume Vercel AI SDK adapts the tool call to the provider (OpenAI / Anthropic / OpenAI-compatible).
- Add a routing classifier separate from the LLM. The LLM is the router via tool call.
- Add a faithfulness check. Citation validation stays as `validateCitations`.
- Touch the Eval CLI fixture. (Eval extension comes after the tool runs end-to-end.)

## Design Sketch

### Pipeline (renderer + main)

```
renderer (docChatStore.sendMessage, agentic mode)
  ─ build user/history messages (no pre-retrieval)
  ─ call streamChatCompletion({ profile, messages, options: { tools: ['searchNotes'], maxSteps: 4 } })
     ─ IPC ──> main
        ─ generationClient.streamChatCompletion
           ─ load tools from electron/aiGeneration/tools/searchNotes.js
           ─ ai.streamText({ model, messages, tools, maxSteps, onStepFinish, abortSignal })
              ─ step 1: model emits tool-call(searchNotes, { query, k?, noteId? })
              ─ ai-sdk runs tool.execute(args)
                 ─ standaloneQuery(args.query, history)        ← unchanged
                 ─ expandQuery(standalone.rewritten)            ← unchanged
                 ─ ragVector.performRAG(queries, k, noteId)     ← unchanged
                 ─ toEvidenceListMain(results)                  ← thin main-side helper
                 ─ return { evidence: [...], traceId }
              ─ step 2: model continues with tool result, emits answer with [N] citations
           ─ stream tokens + tool-call/tool-result events
        ─ IPC stream events back to renderer
  ─ on tool-result event: renderer captures evidence list for citation display
  ─ on done: validateCitations(text, evidence)
```

### `searchNotes` tool definition (main)

`electron/aiGeneration/tools/searchNotes.js` exports a factory that closes over the live `ragVector` instance and history accessor:

```js
function buildSearchNotesTool({ ragVector, getHistory, generate, noteIdHint }) {
  return {
    description:
      'Search the user’s personal notes (TipTap-stored). Call when the question requires recalling, ' +
      'summarizing, comparing, or quoting the user’s own writing. Do not call for chit-chat or ' +
      'general programming knowledge unrelated to the user’s notes. You may call multiple times ' +
      'with different queries when the first call returns insufficient evidence.',
    parameters: z.object({
      query: z.string().min(1).describe('Standalone search query in user-language.'),
      k: z.number().int().min(1).max(10).optional().default(5),
      noteId: z.string().optional().describe('Restrict to a single note (rare; usually omit).'),
    }),
    async execute({ query, k, noteId }) {
      const standalone = await standaloneQuery({ question: query, history: getHistory(), generate })
      const expansion = await expandQuery({ question: standalone.rewritten, generate })
      const results = await ragVector.performRAG(expansion.queries, k, noteId ?? noteIdHint)
      const evidence = toEvidenceListMain(results)
      return {
        evidence,
        rewrittenQuery: standalone.rewritten,
        expandedQueries: expansion.queries,
        traceId: results.traceId ?? null,
      }
    },
  }
}
```

### `streamChatCompletion` extension (main)

Add an opt-in `tools` channel:

```js
async function streamChatCompletion({
  profile, messages, options = {}, signal, onToken, onToolCall, onToolResult, ai, providers,
  toolContext,           // { ragVector, getHistory, generate, noteIdHint } | null
}) {
  // ...
  const tools = toolContext
    ? { searchNotes: buildSearchNotesTool(toolContext) }
    : undefined
  const stream = streamText({
    model,
    messages,
    tools,
    maxSteps: tools ? (options.maxSteps ?? 4) : 1,
    abortSignal: signal,
    onStepFinish: ({ toolCalls, toolResults }) => {
      toolCalls?.forEach(c => onToolCall?.(c))
      toolResults?.forEach(r => onToolResult?.(r))
    },
    ...mapModelOptions(profile.modelOptions, options),
  })
  // tokens loop unchanged
}
```

`maxSteps=4` allows the model to chain at most three tool calls before the final answer. Empirically, well-tuned RAG agents usually converge in 1-2 calls; 4 is a generous ceiling.

### IPC contract changes

`electron/main.js` IPC handler for `aiGeneration.stream` adds two additional event channels keyed on `requestId`:

- `aiGeneration:tool-call` — `{ requestId, toolName, args, callId }`
- `aiGeneration:tool-result` — `{ requestId, callId, result }`

`electron/preload.js` exposes `onToolCall`, `onToolResult` listeners alongside existing `onChunk`/`onDone`/`onError`.

`src/services/aiGeneration/ipcClient.js` extends `streamChatCompletion` to accept `onToolCall`, `onToolResult` and resolve them in the same `requestId`-cleanup pattern.

### Renderer changes (`docChatStore.js`)

Add an `agentic` branch alongside `useRag`:

```js
// new path
if (mode === 'agentic') {
  await streamChatCompletion({
    profile: currentChatProfile.value,
    messages: [...history, { role: 'user', content }],
    options: { tools: ['searchNotes'], maxSteps: 4, noteId },
    onToken: (t) => buffer += t,
    onToolCall: (call) => assistantMessage.toolCalls.push({ ...call, status: 'running' }),
    onToolResult: (r) => {
      // associate result with last running tool call
      const slot = assistantMessage.toolCalls.find(c => c.callId === r.callId)
      Object.assign(slot, { status: 'done', evidence: r.result.evidence })
      // accumulate citations
      assistantMessage.citations.push(...r.result.evidence)
    },
  })
  // after done:
  assistantMessage.citationValidation = validateCitations(fullContent, assistantMessage.citations)
}
```

`mode` becomes one of: `agentic` (default), `forced-rag` (current always-on path, kept for power users / debugging), `no-rag`.

### UI changes (`DocChatContent.vue`)

The `useRag` checkbox becomes a three-state mode selector with tooltip:

- 🤖 Agent (default): "AI 自决是否搜索笔记"
- 📚 Force RAG: "无论问题类型都先搜索笔记"
- 💬 Plain chat: "只用对话上下文，不搜索笔记"

Tool-call progress is shown inline in the assistant bubble:

```
🔍 正在搜索笔记 … query="bge-m3 vs e5"  (200ms)
   ↳ 5 条证据已检索
[answer streaming...]
[N] 引用列表
```

### Trace persistence

Per-request trace becomes a list of tool-call traces:

```ts
{
  requestId,
  mode: 'agentic',
  steps: [
    { kind: 'tool-call', toolName, args, ts },
    { kind: 'tool-result', traceId: '...', evidence: [...], ts },
    { kind: 'final-text', text, ts },
  ],
  finalCitations: [...],
}
```

Initially logged to `console.log` as today; structured log is a separate concern.

## Decision Points (need answer before implementation)

1. **Default mode**: `agentic` as default new behavior, with `useRag` checkbox repurposed to mode picker → recommended. Alternative: keep `useRag` legacy default, add agentic only as an opt-in. Cost of recommended path: behavior change for existing users; benefit: makes the demo immediate.
2. **Multi-tool now or single?** Single (`searchNotes`) is enough to demonstrate agentic RAG; adding `getNote(noteId)` would let the model dive deeper into a specific note. Recommend single for the interview window; defer `getNote` to a follow-up.
3. **`maxSteps` ceiling**: 4 is recommended (≤ 3 tool calls + 1 final). 2 is too tight (no second-shot recovery); 6+ inflates latency variance.
4. **Force-RAG kept as "Force RAG" mode**: useful as a debug toggle and as the apples-to-apples eval baseline. Recommend keep.
5. **Provider compatibility**: Anthropic / OpenAI / OpenAI-compatible all support tool calls in Vercel AI SDK. We assume the user's chat profile points at a tool-capable model. Local Ollama models with weak tool-calling may regress — flag it in UI when the active profile is Ollama-only and lacks tool support metadata.

## Eval Plan

Add a single new comparison after the implementation lands:

- Re-run `npm run eval:rag:retrieval` to verify the retrieval stack is unaffected (it shouldn't be — `searchNotes.execute` calls the same code path).
- Add a separate `eval:rag:agentic` script (not in this spec; follow-up) that runs the 22-question fixture through the chat path with `mode='agentic'` and measures:
  - tool-call rate per question (should be ~100% on retrieval-needing questions, ~0% on the unscored chit-chat one)
  - end-to-end latency p50/p95
  - hit@k / answer-readiness when comparing tool-call evidence vs. always-on evidence
- Interview narrative: "agentic mode preserves recall while skipping retrieval on N out of 22 questions where it was unnecessary."

## Risks

| Risk | Mitigation |
|---|---|
| Model doesn't call tool when it should (silent hallucination) | Log tool-call rate per chat session; build a small skeptic prompt "Was a notes search needed?" as a fallback eval. |
| Provider mismatch (e.g., Ollama profile w/o tool support) | Detect at profile-load and disable tool registration with a UI hint to switch profile. |
| Tool-loop runs away (model keeps calling) | `maxSteps=4` hard cap. Per-call abort honored via existing `abortSignal`. |
| Eval breaks because `searchNotes` adds an extra LLM round trip even when retrieval succeeds in step 1 | The retrieval pipeline itself is unchanged; eval CLI doesn't go through chat path. |
| Streaming UX regression: tool-call freezes UI for the duration of `execute` | Emit `tool-call-start` event immediately on `onStepFinish` callback; UI shows spinner so the dead air is explained. |

## Implementation Steps (rough)

1. `electron/aiGeneration/tools/searchNotes.js` + unit test (mock `ragVector` and `generate`).
2. `electron/aiGeneration/generationClient.js` — accept `toolContext`, `onToolCall`, `onToolResult`; pass through to `streamText`.
3. `electron/main.js` — IPC handler accepts `tools` flag; constructs `toolContext` from `ragVector` singleton + history accessor + a generate-fn bound to the same profile.
4. `electron/preload.js` + `src/services/aiGeneration/ipcClient.js` — wire two new event channels.
5. `src/store/docChatStore.js` — add `agentic` branch in `sendMessage`; track `toolCalls` on assistant message; accumulate `citations` from tool results.
6. `src/components/.../DocChatContent.vue` — replace checkbox with three-state mode selector; render tool-call inline blocks.
7. Manual chat smoke (one notes-grounded question, one chit-chat question, one ambiguous).
8. Re-run `npm run eval:rag:retrieval` (no-op verification — stack unchanged).
9. Update `docs/reasearch/2026-05-08-rag-interview-readiness-gaps.md` G2 → ✅ closed; update infra doc.

Estimate: 2-3 days end-to-end. Largest unknowns: provider tool-call edge cases (Ollama) and the renderer streaming wiring.

---

*Document version: v1.0*
