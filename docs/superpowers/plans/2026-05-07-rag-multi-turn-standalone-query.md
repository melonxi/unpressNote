# RAG Multi-Turn Standalone Query Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land a renderer-side `standaloneQuery` rewriter that resolves coreference and ellipsis from recent dialog history before the RAG retrieval call. Generation keeps the original user question. Failures fall back silently to the original question. No new LLM provider, no caching, no eval CLI changes.

**Architecture:** see `docs/superpowers/specs/2026-05-07-rag-multi-turn-standalone-query-design.md`. TL;DR: new `src/rag/query/standalone.js` (ESM, sibling-tested with `node:test`), called from `src/store/docChatStore.js#sendMessage` only when `useRag === true`, using injected `generate` that wraps `generateChatCompletion`. Result is persisted on the assistant message as `standaloneQuery` for debugging.

**Tech Stack:** existing — Vue 3 / Pinia / Vercel AI SDK / `node:test` + `node:assert/strict` (ESM). No new deps.

**Worktree:** `.worktrees/rag-multi-turn-standalone/` on branch `feature/rag-multi-turn-standalone` (already prepared, baseline tests 22 + 99 pass).

---

## Conventions

- All commands run from worktree root: `.worktrees/rag-multi-turn-standalone/`.
- New code in `src/rag/query/` uses **ESM** (`import` / `export`), matching `src/rag/citation/` and `src/rag/chunking/`. Sibling `*.test.js` also ESM.
- Tests use `node:test` + `node:assert/strict`. The `npm run test:rag` script glob covers `src/rag/**/*.test.js`.
- Commit messages: conventional commits (`feat:` / `refactor:` / `test:` / `docs:`). Match `git log --oneline -20`.
- Each task ends with a commit. New commit on hook failure (no `--amend`).
- Stop on first verification failure.

---

## Task 2.1: Standalone query module — happy path & skip cases

**Files:**
- Create: `src/rag/query/standalone.js`
- Test: `src/rag/query/standalone.test.js`

This task lands the function plus its skip-path behavior (empty history, empty question). LLM-call shape and failure paths come in Task 2.2.

- [ ] **Step 1: Write the failing tests**

```javascript
// src/rag/query/standalone.test.js
import test from 'node:test'
import assert from 'node:assert/strict'

import { standaloneQuery } from './standalone.js'

function neverGenerate() {
  throw new Error('generate must not be called in this scenario')
}

test('skips LLM and returns original when history is empty', async () => {
  const result = await standaloneQuery({
    question: 'what is bge-m3?',
    history: [],
    generate: neverGenerate,
    now: () => 100,
  })
  assert.equal(result.skipped, true)
  assert.equal(result.rewritten, 'what is bge-m3?')
  assert.equal(result.original, 'what is bge-m3?')
  assert.equal(result.error, null)
  assert.equal(result.ms, 0)
})

test('skips LLM when history contains only non-user/assistant messages', async () => {
  const result = await standaloneQuery({
    question: 'q',
    history: [
      { role: 'system', content: 'hi' },
      { role: 'tool', content: 'x' },
    ],
    generate: neverGenerate,
    now: () => 0,
  })
  assert.equal(result.skipped, true)
  assert.equal(result.rewritten, 'q')
})

test('skips LLM when question is empty or whitespace', async () => {
  for (const q of ['', '   ', '\n\t']) {
    const result = await standaloneQuery({
      question: q,
      history: [{ role: 'user', content: 'prev' }],
      generate: neverGenerate,
      now: () => 0,
    })
    assert.equal(result.skipped, true)
    assert.equal(result.rewritten, q)
    assert.equal(result.error, 'empty question')
  }
})

test('returns rewritten text from generate on a single-turn case', async () => {
  let receivedMessages = null
  const generate = async ({ messages }) => {
    receivedMessages = messages
    return { text: 'standalone form of the question' }
  }
  let t = 100
  const result = await standaloneQuery({
    question: '它和 e5 比怎么样？',
    history: [
      { role: 'user', content: 'bge-m3 在中文场景下表现如何？' },
      { role: 'assistant', content: 'bge-m3 是 BAAI 的多语言模型...' },
    ],
    generate,
    now: () => (t += 5),
  })
  assert.equal(result.skipped, false)
  assert.equal(result.error, null)
  assert.equal(result.rewritten, 'standalone form of the question')
  assert.equal(result.original, '它和 e5 比怎么样？')
  assert.equal(typeof result.ms, 'number')
  assert.ok(result.ms >= 0)
  assert.equal(receivedMessages.length, 2)
  assert.equal(receivedMessages[0].role, 'system')
  assert.equal(receivedMessages[1].role, 'user')
})
```

- [ ] **Step 2: Run tests, expect failure**

```
node --test src/rag/query/standalone.test.js
```
Expected: FAIL with `Cannot find module './standalone.js'`.

- [ ] **Step 3: Implement the module (skip paths + happy path)**

```javascript
// src/rag/query/standalone.js
const SYSTEM_PROMPT = [
  '你是 query 重写助手。把用户的最新问题改写成一个独立的、能脱离上下文检索的完整问题。',
  '- 只输出改写后的问题，不要解释，不要加引号、序号、Markdown 标记。',
  '- 把指代（"它/那个/这种"）替换为它实际指向的事物。',
  '- 把省略补全（"再举一个例子" → "再举一个 X 的例子"）。',
  '- 若最新问题已经独立（无指代、无省略），原样输出。',
].join('\n')

const DIALOG_ROLES = new Set(['user', 'assistant'])

function isDialogMessage(message) {
  return message
    && typeof message === 'object'
    && DIALOG_ROLES.has(message.role)
    && typeof message.content === 'string'
}

function renderHistoryMessage(message) {
  const speaker = message.role === 'user' ? '用户' : '助手'
  return `${speaker}：${message.content}`
}

function takeRecentTurns(history, maxHistoryTurns) {
  const dialog = history.filter(isDialogMessage)
  const max = Math.max(0, maxHistoryTurns * 2)
  return dialog.slice(-max)
}

function capByChars(rendered, maxHistoryChars) {
  if (rendered.length === 0) return rendered
  const lines = [...rendered]
  let total = lines.reduce((sum, line) => sum + line.length + 1, -1)
  while (lines.length > 0 && total > maxHistoryChars) {
    const dropped = lines.shift()
    total -= dropped.length + 1
  }
  return lines
}

function buildUserPrompt(historyLines, question) {
  if (historyLines.length === 0) return null
  return [
    '对话历史：',
    historyLines.join('\n'),
    '',
    `最新问题：${question}`,
    '',
    '独立问题：',
  ].join('\n')
}

function buildResult({ original, rewritten, ms, skipped, error }) {
  return {
    rewritten,
    original,
    ms,
    skipped,
    error: error ?? null,
  }
}

export async function standaloneQuery({
  question,
  history = [],
  generate,
  maxHistoryTurns = 4,
  maxHistoryChars = 1500,
  now = Date.now,
}) {
  if (typeof generate !== 'function') {
    throw new Error('standaloneQuery requires a generate({ messages }) => { text } function')
  }

  const original = typeof question === 'string' ? question : ''
  const trimmedQ = original.trim()

  if (trimmedQ.length === 0) {
    return buildResult({
      original,
      rewritten: original,
      ms: 0,
      skipped: true,
      error: 'empty question',
    })
  }

  const recent = takeRecentTurns(Array.isArray(history) ? history : [], maxHistoryTurns)
  if (recent.length === 0) {
    return buildResult({
      original,
      rewritten: original,
      ms: 0,
      skipped: true,
    })
  }

  const renderedLines = capByChars(recent.map(renderHistoryMessage), maxHistoryChars)
  const userPrompt = buildUserPrompt(renderedLines, original)
  if (!userPrompt) {
    return buildResult({
      original,
      rewritten: original,
      ms: 0,
      skipped: true,
    })
  }

  const t0 = now()
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: userPrompt },
  ]
  const result = await generate({ messages })
  const t1 = now()
  const text = (result?.text ?? '').trim()
  return buildResult({
    original,
    rewritten: text || original,
    ms: t1 - t0,
    skipped: false,
    error: text ? null : 'empty rewrite',
  })
}
```

- [ ] **Step 4: Run tests, expect pass**

```
node --test src/rag/query/standalone.test.js
```
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```
git add src/rag/query/standalone.js src/rag/query/standalone.test.js
git commit -m "feat: standalone query rewriter — skip and happy paths"
```

---

## Task 2.2: Failure paths, history truncation, prompt structure

**Files:**
- Modify: `src/rag/query/standalone.test.js` (add tests)

This task locks down the rest of the spec's testing matrix: prompt structure, history capping, fallback behavior. The implementation from Task 2.1 should already pass these without additional code changes; if it doesn't, fix the implementation under TDD.

- [ ] **Step 1: Append the failing tests**

Append to `src/rag/query/standalone.test.js`:

```javascript
test('falls back to original question when generate throws', async () => {
  const result = await standaloneQuery({
    question: 'q',
    history: [{ role: 'user', content: 'prev' }],
    generate: async () => { throw new Error('network down') },
    now: () => 0,
  }).catch((e) => e)
  // The function should NOT throw; it should resolve with the fallback shape
  assert.ok(!(result instanceof Error), 'standaloneQuery must not propagate generate() errors')
  assert.equal(result.rewritten, 'q')
  assert.equal(result.original, 'q')
  assert.equal(result.skipped, false)
  assert.equal(result.error, 'network down')
})

test('falls back to original question when generate returns empty text', async () => {
  for (const text of ['', '   ', '\n\t  ']) {
    const result = await standaloneQuery({
      question: 'q',
      history: [{ role: 'user', content: 'prev' }],
      generate: async () => ({ text }),
      now: () => 0,
    })
    assert.equal(result.rewritten, 'q')
    assert.equal(result.error, 'empty rewrite')
    assert.equal(result.skipped, false)
  }
})

test('falls back to original question when generate returns null/undefined text', async () => {
  for (const result of [null, undefined, {}, { text: null }, { text: undefined }]) {
    const out = await standaloneQuery({
      question: 'q',
      history: [{ role: 'user', content: 'prev' }],
      generate: async () => result,
      now: () => 0,
    })
    assert.equal(out.rewritten, 'q')
    assert.equal(out.error, 'empty rewrite')
  }
})

test('keeps only the last 4 user/assistant turns by default', async () => {
  let captured = null
  const history = []
  for (let i = 0; i < 12; i++) {
    history.push({ role: i % 2 === 0 ? 'user' : 'assistant', content: `turn-${i}` })
  }
  await standaloneQuery({
    question: 'q',
    history,
    generate: async ({ messages }) => {
      captured = messages
      return { text: 'rewritten' }
    },
    now: () => 0,
  })
  const userPrompt = captured[1].content
  // last 4 pairs = last 8 messages = turn-4..turn-11
  assert.ok(userPrompt.includes('turn-4'), 'expected turn-4 to survive truncation')
  assert.ok(userPrompt.includes('turn-11'), 'expected turn-11 (most recent) to survive')
  assert.ok(!userPrompt.includes('turn-3'), 'expected turn-3 to be dropped')
  assert.ok(!userPrompt.includes('turn-0'), 'expected turn-0 to be dropped')
})

test('honors a custom maxHistoryTurns override', async () => {
  let captured = null
  const history = []
  for (let i = 0; i < 8; i++) {
    history.push({ role: i % 2 === 0 ? 'user' : 'assistant', content: `m-${i}` })
  }
  await standaloneQuery({
    question: 'q',
    history,
    generate: async ({ messages }) => { captured = messages; return { text: 'r' } },
    maxHistoryTurns: 2,
    now: () => 0,
  })
  const userPrompt = captured[1].content
  // last 2 pairs = last 4 messages = m-4..m-7
  assert.ok(userPrompt.includes('m-4'))
  assert.ok(userPrompt.includes('m-7'))
  assert.ok(!userPrompt.includes('m-3'))
})

test('drops oldest messages first when over maxHistoryChars', async () => {
  let captured = null
  const big = (label) => ({ role: 'user', content: `${label} ` + 'x'.repeat(400) })
  const history = [
    big('OLDEST'),
    big('mid1'),
    big('mid2'),
    big('NEWEST'),
  ]
  await standaloneQuery({
    question: 'q',
    history,
    generate: async ({ messages }) => { captured = messages; return { text: 'r' } },
    maxHistoryChars: 850, // ~2 messages worth (each ~410 chars rendered)
    now: () => 0,
  })
  const userPrompt = captured[1].content
  assert.ok(userPrompt.includes('NEWEST'), 'most recent must survive')
  assert.ok(!userPrompt.includes('OLDEST'), 'oldest must be dropped')
})

test('skips when char cap drops everything (single oversized message)', async () => {
  // A single message rendered > maxHistoryChars: cap loop drops it, history empties → skip
  const result = await standaloneQuery({
    question: 'q',
    history: [{ role: 'user', content: 'x'.repeat(2000) }],
    generate: async () => { throw new Error('should not call') },
    maxHistoryChars: 100,
    now: () => 0,
  })
  assert.equal(result.skipped, true)
  assert.equal(result.rewritten, 'q')
})

test('prompt structure: system message plus user prompt with history block', async () => {
  let captured = null
  await standaloneQuery({
    question: '它和 e5 怎么比？',
    history: [
      { role: 'user', content: 'bge-m3 中文表现？' },
      { role: 'assistant', content: 'bge-m3 是多语言模型...' },
    ],
    generate: async ({ messages }) => { captured = messages; return { text: 'r' } },
    now: () => 0,
  })
  assert.equal(captured.length, 2)
  assert.equal(captured[0].role, 'system')
  assert.ok(captured[0].content.includes('独立的'))
  assert.equal(captured[1].role, 'user')
  assert.ok(captured[1].content.startsWith('对话历史：'))
  assert.ok(captured[1].content.includes('用户：bge-m3 中文表现？'))
  assert.ok(captured[1].content.includes('助手：bge-m3 是多语言模型...'))
  assert.ok(captured[1].content.includes('最新问题：它和 e5 怎么比？'))
  assert.ok(captured[1].content.endsWith('独立问题：'))
})

test('throws synchronously when generate is missing', () => {
  assert.throws(
    () => standaloneQuery({ question: 'q', history: [], generate: undefined }),
    /generate/,
  )
})

test('ms is computed from injected now()', async () => {
  let calls = 0
  const result = await standaloneQuery({
    question: 'q',
    history: [{ role: 'user', content: 'prev' }],
    generate: async () => ({ text: 'r' }),
    now: () => {
      calls += 1
      return calls === 1 ? 1000 : 1042
    },
  })
  assert.equal(result.ms, 42)
})
```

- [ ] **Step 2: Run tests**

```
node --test src/rag/query/standalone.test.js
```
Expected: PASS (now 14 tests). The Task 2.1 implementation should cover all these. **If any fail**: fix the implementation in `standalone.js` under TDD until green; do NOT relax the tests.

- [ ] **Step 3: Run the full src/rag suite to confirm no regressions**

```
npm run test:rag
```
Expected: PASS (existing 22 + new 14 = 36 tests in `src/rag/**`).

- [ ] **Step 4: Commit**

```
git add src/rag/query/standalone.test.js
git commit -m "test: standalone query coverage for fallback, truncation, prompt"
```

> If you also had to modify `standalone.js` during Step 2, include it in the commit:
> `git add src/rag/query/standalone.js src/rag/query/standalone.test.js`
> and use `feat:` instead of `test:` to reflect the behaviour change.

---

## Task 2.3: Wire `standaloneQuery` into `docChatStore.sendMessage`

**Files:**
- Modify: `src/store/docChatStore.js`

This is the integration point. Renderer-only change. No new IPC, no new preload bindings.

- [ ] **Step 1: Read the current `sendMessage` body**

Open `src/store/docChatStore.js` and locate `sendMessage`. Confirm it matches the structure at line ~240 of the spec:

```
const sendMessage = async (content, useRag = false, isEdit = false, noteId = null) => {
  ...
  if (useRag) {
    const results = await ragStore.performRAG(content, 5, noteId)
    citations = toEvidenceList(results, ...)
    ragInfo = ...
    if (ragInfo.length) {
      assistantMessage.ragInfo = ragInfo
      assistantMessage.citations = citations
    }
  }
  ...
}
```

If the file has drifted (different argument order, additional flags), adjust the edit below to match what's actually there. The plan assumes the spec snapshot is current.

- [ ] **Step 2: Add the import**

In `src/store/docChatStore.js`, add to the imports near `buildGroundedMessages`:

```javascript
import { standaloneQuery } from '@/rag/query/standalone'
```

- [ ] **Step 3: Insert the rewrite call before `performRAG`**

Locate the `if (useRag) {` branch inside `sendMessage`. Replace the `await ragStore.performRAG(content, 5, noteId)` line with the rewrite-then-retrieve sequence. The full revised block should look like:

```javascript
if (useRag) {
  const standalone = await standaloneQuery({
    question: content,
    history: toRaw(currentDocChat.value.messages).slice(0, -1),
    generate: async ({ messages }) => {
      const result = await generateChatCompletion({
        profile: currentChatProfile.value,
        messages,
      })
      return { text: result.fullContent ?? result.text ?? '' }
    },
  })
  assistantMessage.standaloneQuery = standalone

  const queryForRetrieval = standalone.rewritten
  const results = await ragStore.performRAG(queryForRetrieval, 5, noteId)
  citations = toEvidenceList(results, {
    getNoteTitle: (retrievedNoteId) => noteStore.noteTreeMap[retrievedNoteId]?.title || 'Unknown Note',
  })
  ragInfo = citations.map((item) => ({
    ...item,
    score: item.score,
    preview: item.preview,
    content: item.content,
    noteId: item.noteId,
    noteTitle: item.noteTitle,
  }))
  if (ragInfo.length) {
    assistantMessage.ragInfo = ragInfo
    assistantMessage.citations = citations
  }
}
```

> Note: `buildGroundedMessages({ history, question: content, evidence: citations })` later in the function stays untouched. The original `content` is what reaches generation; only retrieval sees `standalone.rewritten`.

- [ ] **Step 4: Verify the file parses**

```
node --check src/store/docChatStore.js
```
Expected: no output (success) — Vue files won't parse with `node --check`, but `docChatStore.js` is plain JS.

If `node --check` complains about ESM/JSX or import resolution: `node --check` only validates syntax, not module resolution. A successful exit code is enough.

- [ ] **Step 5: Run all retrieval-adjacent tests for safety**

```
npm run test:rag && npm run test:rag-retrieval && npm run test:ai-generation
```
Expected: PASS (no regressions; we did not touch retrieval or generation modules).

- [ ] **Step 6: Commit**

```
git add src/store/docChatStore.js
git commit -m "feat: docChat sendMessage rewrites query before RAG retrieval"
```

---

## Task 2.4: Documentation

**Files:**
- Modify: `docs/reasearch/rag-infrastructure-optimization.md`

- [ ] **Step 1: Add a progress entry**

In `docs/reasearch/rag-infrastructure-optimization.md`, after the "0.A Cross-encoder rerank（A1 实施已落地）" section, append:

```
### 0.B 多轮 standalone query 重写（A2 实施已落地）

- `src/rag/query/standalone.js` 提供 `standaloneQuery({ question, history, generate, maxHistoryTurns?, maxHistoryChars?, now? })`，把"代词/省略"问题改写成独立 query 后再喂检索；返回 `{ rewritten, original, ms, skipped, error }`。
- 重写发生在 `src/store/docChatStore.js#sendMessage` 的 `useRag === true` 分支，调用现有 `generateChatCompletion(profile=currentChatProfile)`，复用用户已配置的聊天 model；首轮（历史为空）直接跳过，节省一次 LLM 调用。
- 重写失败 / 返回空回复时 silent fallback 到原 question；错误信息保留在 `assistantMessage.standaloneQuery.error` 便于排查。
- 历史窗口默认最近 4 轮（user+assistant 各 4 条），1500 字符上限，超长时丢最旧消息保留最新指代上下文。
- 生成阶段（`buildGroundedMessages`）仍用**原始用户问题**，UI 看到的也是原文；重写只对检索 query 起作用，对用户透明。
- 不引入 cache、不引入 lightweight model profile、不改 CLI eval（题集需要先增加 `dialogHistory` 字段，单独任务处理）。
- 单元测试 14 个，覆盖 happy path / 跳过条件 / fallback / 历史截断 / prompt 结构。`docChatStore` 的集成靠 manual e2e 验证。
```

- [ ] **Step 2: Commit**

```
git add docs/reasearch/rag-infrastructure-optimization.md
git commit -m "docs: standalone query rewriter (A2) progress note"
```

---

## Task 2.5: Manual e2e verification

**Files:** none (read-only verification of the running app).

This task is the human gate. The plan's automated tests prove the rewriter works in isolation; this confirms it integrates with the running app and produces sensible rewrites against the real chat model.

- [ ] **Step 1: Build conditions**

Make sure:

- The local app builds and runs (`npm run electron:dev` from the worktree, or from the main repo if you'd rather not rebuild — both share the same source after merge).
- A chat profile is configured in settings (any provider; needs to actually be reachable).
- The notes index has at least one note and the LanceDB profile is up to date (`getRagIndexStatus` from devtools or the storage settings UI).

If the worktree path's symlinked `node_modules` makes the dev server unhappy, run from the main worktree post-merge instead. The behaviour to verify is identical.

- [ ] **Step 2: Run the rewrite manually in DevTools**

Open the running app, then open DevTools console (Cmd+Opt+I on macOS). Paste:

```javascript
const { useDocChatStore } = await import('/src/store/docChatStore.js')
const store = useDocChatStore()
console.log('latest message:', store.currentDocChat?.messages?.at(-1))
```

After sending a follow-up RAG question (e.g. send "bge-m3 是什么？" with useRag, then send "它和 e5 比怎么样？" with useRag), inspect the assistant message; it should have a `standaloneQuery` field with `rewritten`, `original`, `ms`, `skipped: false`, `error: null`.

- [ ] **Step 3: Capture observations into the research doc**

In `docs/reasearch/rag-infrastructure-optimization.md`, under the 0.B section added in Task 2.4, append a sub-block:

```
**Manual e2e (2026-05-07)：**

| 场景 | 原 question | rewritten | 预期效果 | 实测 |
|---|---|---|---|---|
| 首轮 | bge-m3 是什么？ | （skipped） | skipped=true，无 LLM 调用 | <fill> |
| 指代追问 | 它和 e5 比怎么样？ | <实测填> | 把"它"消解为"bge-m3" | <fill> |
| 已独立问题 | bge-m3 适合中文吗？ | <实测填> | 原样输出或近似 | <fill> |

ms 平均：<填> ms（取决于 chat profile 模型）。
```

- [ ] **Step 4: Commit observations**

```
git add docs/reasearch/rag-infrastructure-optimization.md
git commit -m "docs: A2 manual e2e observations against real chat model"
```

> If e2e cannot be run locally (no notes indexed, no LLM credentials, etc.), record that limitation in the doc and mark this task as deferred. The unit tests are sufficient to merge; e2e is a quality gate, not a release gate.

---

## Self-Review

Per superpowers/writing-plans self-review checklist:

**1. Spec coverage** — Every section maps to a task:

| Spec section | Task |
|---|---|
| Function contract / invariants | 2.1 (happy + skip), 2.2 (everything else) |
| Prompt template | 2.1 (system const), 2.2 (structure assertion) |
| History truncation algorithm | 2.2 (default + custom + char cap + edge case) |
| Failure modes & fallbacks | 2.2 (throws, empty, null, garbage) |
| Renderer integration | 2.3 |
| Testing strategy (13 cases) | 2.1 (4) + 2.2 (10) = 14 (covers all 13 in spec) |
| Acceptance criterion 1-3 | 2.1, 2.2, 2.3 |
| Acceptance criterion 4 (manual e2e) | 2.5 |
| Acceptance criterion 5 (research doc) | 2.4 |

**2. Placeholder scan** — No "TBD", "implement later", or unfilled code. The Task 2.5 e2e table has `<fill>` placeholders intentionally — they are runtime observations the executor records.

**3. Type consistency** —

- `standaloneQuery` parameter shape and return shape consistent in 2.1, 2.2, 2.3.
- `generate` argument shape (`async ({ messages }) => { text }`) consistent.
- `assistantMessage.standaloneQuery` shape consistent between 2.1 (defines), 2.3 (writes), 2.5 (reads).

**4. Project conventions** —

- ESM (`import` / `export`) for `src/rag/**`, matching `src/rag/citation/` and `src/rag/chunking/`: ✅
- `node:test` + `node:assert/strict`, sibling `.test.js`: ✅
- Conventional commits: ✅
- Glob covered by `npm run test:rag` (`src/rag/**/*.test.js`): ✅

---

## Execution

Inline execution begins immediately after this plan commit, on branch `feature/rag-multi-turn-standalone`.
