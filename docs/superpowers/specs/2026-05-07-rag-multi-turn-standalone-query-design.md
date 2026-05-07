# RAG Multi-Turn Standalone Query Design

> Status: Draft
> Date: 2026-05-07
> Scope: Add an LLM-based "standalone query" rewriter that resolves coreference and ellipsis from recent dialog history before the RAG retrieval call, so multi-turn conversations don't lose source attribution on follow-up questions like "and how about it under condition X".

## Goal

Build the next dialog-quality slice: a `standaloneQuery({ question, history, generate, ... })` function that takes the user's current message plus the last few turns of the active doc-chat conversation, calls the project's existing chat LLM (via the same Vercel AI SDK adapter used by `generateChatCompletion`), and returns a self-contained query suitable for retrieval. The retrieval call (`ragStore.performRAG`) consumes the rewritten query; the answer-generation call (`buildGroundedMessages`) keeps the **original** user question.

The deliverable should let us answer:

- For follow-up questions that contain coreference ("它", "那个", "再具体一点"), does retrieval still hit the expected chunks?
- Does the rewriter avoid over-rewriting questions that are already self-contained?
- Does the rewrite stay invisible to the user (UI shows their original question; retrieval and citations behind the scenes use the rewrite)?
- Does the system fail gracefully when the rewrite LLM call times out, errors, or returns garbage?

All of the above without changing the existing renderer-facing chat flow, without adding new LLM providers, without persisting state across conversations, and without touching the eval CLI fixture in this phase.

## Current Context

After `d3210a6 merge: rag cross-encoder rerank phase 1` the RAG conversation flow is:

1. User types a message; `useRag` is a per-message boolean flag (UI toggle).
2. `src/store/docChatStore.js#sendMessage` (line ~240) appends the message to `currentDocChat.messages`, then if `useRag === true`:
   - `await ragStore.performRAG(content, 5, noteId)` — note: passes the **raw current-turn content** as the only retrieval signal. No history. No rewrite.
   - `toEvidenceList(results)` builds citations.
   - `buildGroundedMessages({ history: historyMessages, question: content, evidence: citations })` builds the prompt.
   - `streamChatCompletion({ profile: currentChatProfile, messages: messagesForAI, ... })` streams the answer.
3. The assistant message is saved with `ragInfo` and `citations` arrays attached; later `summarizeAndUpdateDocChat` writes a chat-level summary to `chatVectorStore`.

The retrieval call's blind spot: any follow-up that depends on prior turns ("它和 e5 的区别", "再举一个本地部署的", "为什么不行") gets embedded as a one-line, context-free query. The hybrid + rerank pipeline (now with optional cross-encoder) does its best with what it gets, but if the embedding can't find a chunk that lexically or semantically matches the truncated query, no rerank can save it.

The `generateChatCompletion` and `streamChatCompletion` functions are already in `electron/aiGeneration/generationClient.js` and exposed via the `aiGeneration` IPC bridge. The renderer uses `src/services/aiGeneration` to call them. The chat profile is `settingsStore.currentChatProfile` (Vercel AI SDK + OpenAI / Anthropic / OpenAI-compatible).

There is no existing query rewriter, query expander, HyDE, or step-back module in the project today.

## Non-Goals

This phase will **not**:

- Add a separate "lightweight" LLM profile or any new provider. The rewrite reuses `currentChatProfile`.
- Cache rewrites (in-memory or persistent). Same dialog + same question may incur the rewrite cost again; performance optimization is a later phase.
- Change `ragStore.performRAG` signature, `RagVector.performRAG` signature, the IPC bridge, or `buildGroundedMessages`. The rewrite is purely a renderer-side preprocessing of the retrieval query; everything downstream sees the rewritten string but doesn't need to know it came from a rewrite.
- Use the rewritten query in answer generation. `buildGroundedMessages({ question: <original> })` stays — the user wants the LLM to answer the question they asked, not a paraphrased one.
- Add CLI eval coverage. `baseline-questions.json` has no `dialogHistory` field; extending it (and the eval runner) is a separate, dedicated task.
- Add UI affordances for showing the rewrite. The data is captured on the message object so a future debug panel can render it, but no UI work in this phase.
- Add a "should we rewrite?" classifier. Every `useRag === true` turn with non-empty history goes through the rewriter; the prompt itself instructs the LLM to return the input unchanged when it's already self-contained.
- Touch `chatVectorStore`, `noteVectorStore`, summary generation, or follow-up-question generation paths. They keep using the original message stream.
- Remove or refactor the legacy `sendRagChatMessage` path in `docChatStore.js` (around line 606). That path is a separate "RAG chat" surface and not in scope.

## Proposed Architecture

```text
┌──────────────────────────── Renderer (Vue 3) ───────────────────────────┐
│ docChatStore.sendMessage(content, useRag=true, noteId)                  │
│                                                                         │
│ if (useRag) {                                                           │
│   1. standalone = await standaloneQuery({                               │
│        question: content,                                               │
│        history: currentDocChat.messages.slice(0, -1),                   │
│        generate: ({ messages }) => generateChatCompletion({             │
│          profile: settingsStore.currentChatProfile,                     │
│          messages,                                                      │
│        }),                                                              │
│      })                                                                 │
│   2. assistantMessage.standaloneQuery = standalone                      │
│   3. results = await ragStore.performRAG(standalone.rewritten, 5, ...)  │
│   4. citations = toEvidenceList(results, ...)                           │
│   5. messagesForAI = buildGroundedMessages({                            │
│        history, question: content, /* ORIGINAL */ evidence: citations,  │
│      })                                                                 │
│   6. streamChatCompletion(...)  // unchanged                            │
│ }                                                                       │
└─────────────────────────────────────────────────────────────────────────┘
                                 │
                                 ▼
┌──────────────────── src/rag/query/standalone.js (new) ──────────────────┐
│ standaloneQuery({                                                       │
│   question, history, generate,                                          │
│   maxHistoryTurns = 4,                                                  │
│   maxHistoryChars = 1500,                                               │
│   now = Date.now,                                                       │
│ }) → {                                                                  │
│   rewritten: string,    // === question on skip / fail                  │
│   original: string,     // === question                                 │
│   ms: number,                                                           │
│   skipped: boolean,                                                     │
│   error: string | null,                                                 │
│ }                                                                       │
│                                                                         │
│ 1. recent = filter user/assistant from history, take last               │
│    maxHistoryTurns * 2 messages, then char-cap to maxHistoryChars       │
│    (truncate the OLDEST messages first if over the cap).                │
│ 2. if recent is empty → return { skipped: true, rewritten: question }   │
│ 3. build messages = [system prompt, user prompt with history+question]  │
│ 4. try {                                                                │
│      result = await generate({ messages })                              │
│      text = result.text.trim()                                          │
│      return { rewritten: text || question, ... }                        │
│    } catch (e) {                                                        │
│      return { rewritten: question, error: e.message, ... }              │
│    }                                                                    │
└─────────────────────────────────────────────────────────────────────────┘
```

## Function Contract (the load-bearing interface)

```javascript
// src/rag/query/standalone.js
export async function standaloneQuery({
  question,            // string (required) — current user message
  history,             // Array<{ role, content }> — full message list MINUS current turn
  generate,            // async ({ messages }) => { text } — injected LLM client
  maxHistoryTurns = 4, // number of (user, assistant) pairs to keep at most
  maxHistoryChars = 1500, // hard char cap on the rendered history block
  now = Date.now,      // injected clock for deterministic tests
}): Promise<{
  rewritten: string,   // safe to embed; always a non-empty string
  original: string,    // === question
  ms: number,          // total elapsed ms
  skipped: boolean,    // true when no LLM call was made (empty history, empty question)
  error: string | null,// non-null when generate() threw or returned garbage
}>
```

Invariants:

- `rewritten.length > 0` always (fallback to `question` on every error path).
- `original === question` always.
- `skipped === true` ⇒ `error === null`, `ms` ≈ 0.
- `error !== null` ⇒ `rewritten === question`.
- `generate` is the only side-effect entry point. The function does no I/O, no logging beyond optional `console.warn` on error, no global state.

## Prompt Template

System message:

```
你是 query 重写助手。把用户的最新问题改写成一个独立的、能脱离上下文检索的完整问题。
- 只输出改写后的问题，不要解释，不要加引号、序号、Markdown 标记。
- 把指代（"它/那个/这种"）替换为它实际指向的事物。
- 把省略补全（"再举一个例子" → "再举一个 X 的例子"）。
- 若最新问题已经独立（无指代、无省略），原样输出。
```

User message:

```
对话历史：
用户：<msg1>
助手：<msg2>
用户：<msg3>
助手：<msg4>

最新问题：<question>

独立问题：
```

Notes on the prompt:

- Chinese-first because the project is Chinese-leaning. The prompt itself is permissive: any model that follows instructions in English will also follow it in Chinese for this task; the few-shot is implicit in the rule list.
- `独立问题：` as the trailing user prompt, not a separate assistant turn, so the model continues the line. Vercel AI SDK's `generateText` returns the entire model response in `result.text`; we trim and use as-is.
- No few-shot examples in v1. The instruction is short enough that GPT-class and Claude-class models comply reliably. If real-world failures show a pattern, add 1-2 examples in v2.

## History Truncation

```text
history = [
  { role: 'user',      content: '...' },  // turn 1 user
  { role: 'assistant', content: '...' },  // turn 1 assistant
  ...
]

1. Filter to messages where role ∈ {user, assistant}.
   (Skips system messages, function-call messages, etc.)
2. Take the last (maxHistoryTurns * 2) messages = up to 8 messages.
3. Render each: `${role === 'user' ? '用户' : '助手'}：${content}` joined by '\n'.
4. If the rendered total > maxHistoryChars, drop messages from the FRONT
   (oldest first) one at a time until under the cap. This preserves the
   most recent context, which is where coreference comes from.
5. If after truncation the rendered history is empty → skip the LLM call,
   return { skipped: true, rewritten: question }.
```

The `1500` cap is conservative: 4 turns of typical Chinese chat ≈ 1000-2000 chars; this rarely triggers in practice but bounds worst-case. Tunable.

## Failure Modes & Fallbacks

| Failure | Behavior | Rationale |
|---|---|---|
| `history` is empty / first turn of the conversation | Skip LLM call; return `{ skipped: true, rewritten: question }` | No coreference possible. Saves the user 0.5-2s on the first turn of every chat. |
| `question` is empty / whitespace-only | Return `{ skipped: true, rewritten: question, error: 'empty question' }` | Can't rewrite nothing; downstream `performRAG('')` would no-op anyway. |
| `generate()` throws (network error, abort, model error) | Return `{ rewritten: question, error: e.message }` | Don't block the user's message. Fall back to the same behavior as today (raw question to retrieval). `console.warn` for debug. |
| `generate()` returns `{ text: '' }` or `{ text: '   \n  ' }` | Return `{ rewritten: question, error: 'empty rewrite' }` | Same — don't pass empty string to embedding. |
| `generate()` returns text that's wildly long (>500 chars) | Return as-is anyway | Embed will tokenize/truncate. Logging this would be noisy; if it becomes a problem we add a length cap later. |
| `generate` argument is missing | Throw immediately at call time | Programming error, not a runtime fallback case. |

## Renderer Integration Points

`src/store/docChatStore.js#sendMessage` is the single integration point. Pseudocode:

```javascript
import { standaloneQuery } from '@/rag/query/standalone'

// inside sendMessage, useRag === true branch:
let standalone = null
if (useRag) {
  standalone = await standaloneQuery({
    question: content,
    history: toRaw(currentDocChat.value.messages).slice(0, -1),
    generate: async ({ messages }) => {
      const result = await generateChatCompletion({
        profile: currentChatProfile.value,
        messages,
      })
      return { text: result.fullContent ?? result.text }
    },
  })
  assistantMessage.standaloneQuery = standalone

  const results = await ragStore.performRAG(standalone.rewritten, 5, noteId)
  // citations + buildGroundedMessages unchanged; question stays === content
}
```

`assistantMessage.standaloneQuery` shape (matches the `standaloneQuery` return value) is persisted on the message in IndexedDB via the existing Dexie save flow. Old messages from previous sessions don't have this field; that's fine — readers should treat it as optional.

## Testing Strategy

`src/rag/query/standalone.test.js` covers:

| Test | What it asserts |
|---|---|
| Empty history skips the LLM | `generate` is never called; result `skipped === true`, `rewritten === question` |
| Empty question skips the LLM | Same; `error === 'empty question'` |
| Single-turn rewrite works | Mock `generate` returns `{ text: 'rewritten Q' }` → result `rewritten === 'rewritten Q'`, `skipped === false`, `error === null` |
| Multi-turn rewrite passes correct history to prompt | Spy on `generate` argument; assert messages array contains expected user prompt with last 4 turns |
| Long history is char-capped | Build history > 1500 chars, assert prompt content length stays under 1500 (after rendering) |
| Long history drops from oldest first | Verify the most recent messages survive the cap |
| `generate` throws → fallback to original | `rewritten === question`, `error` set |
| `generate` returns empty text → fallback to original | `rewritten === question`, `error === 'empty rewrite'` |
| `generate` returns whitespace-only text → fallback | Same |
| Default `maxHistoryTurns = 4` | History longer than 4 pairs is truncated at the message-count level |
| Custom `maxHistoryTurns / maxHistoryChars` honored | Pass overrides; verify behavior |
| `now` is injected and `ms` is computed from it | Deterministic timing test |
| Generate is called with `{ messages: [{ role: 'system', ... }, { role: 'user', ... }] }` | Locks down prompt structure |

`generate` is always a stub in unit tests — never the real LLM. No network calls in CI.

`docChatStore.js` integration is **not** tested in this phase (the store doesn't have an existing test harness; bolting one on is out of scope). The integration is small and exercised by manual chat-driven verification.

## Acceptance

Phase 2 is done when:

1. `npm run test:rag` passes (existing 22 + new tests, no regressions).
2. The full `node --test 'src/**/*.test.js'` invocation includes the new file and is green.
3. `docChatStore.sendMessage` with `useRag === true` and a non-empty history calls the rewriter; `assistantMessage.standaloneQuery` is populated.
4. Manual e2e: in the running app, ask a coreference question after a setup turn — verify in the message metadata (or `console.log` trace) that `standaloneQuery.rewritten` actually rewrote the question, and that retrieval results changed compared to the no-rewrite baseline.
5. `docs/reasearch/rag-infrastructure-optimization.md` updated with the A2 progress entry.

## Out-of-Scope Risks (Acknowledged, Deferred)

- **First-turn cold start.** Each chat's second user turn pays the rewrite latency for the first time. Acceptable. If users complain, add a "warm" call on first chat focus in v2.
- **LLM rewrite drift.** The prompt may over-rewrite, under-rewrite, or invent. The fallback path (original question) bounds the worst case to "as good as today, no worse". Real-world tuning is the v2 job.
- **No eval signal.** Until the eval CLI gains a `dialogHistory` schema field and a multi-turn fixture, the rewrite quality is judged subjectively. Building that is a separate, dedicated task.
- **Memory growth on the message object.** `standaloneQuery` adds ~5 small fields per assistant message in IndexedDB. Not measurable for normal use.

## File Inventory (Phase 2)

| File | Action |
|---|---|
| `src/rag/query/standalone.js` | new |
| `src/rag/query/standalone.test.js` | new |
| `src/store/docChatStore.js` | modify (sendMessage useRag branch) |
| `docs/superpowers/specs/2026-05-07-rag-multi-turn-standalone-query-design.md` | new (this file) |
| `docs/superpowers/plans/2026-05-07-rag-multi-turn-standalone-query.md` | new (next step) |
| `docs/reasearch/rag-infrastructure-optimization.md` | modify (progress entry + decision) |
