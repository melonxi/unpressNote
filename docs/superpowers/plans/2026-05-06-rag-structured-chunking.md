# RAG Structured Chunking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the inline RAG chunking logic with a deterministic TipTap structured chunker (browser-safe, hashed via `crypto-js`), add test coverage, and add a baseline evaluation scaffold without changing LanceDB schema.

**Architecture:** Add a pure chunker module under `src/rag/chunking/` (ESM, scoped via a local `package.json`), keep `src/store/ragStore.js` as orchestration, and keep Electron ingestion compatible with the existing `{ pageContent, metadata }` document shape. Hash chunks with `crypto-js` (already a dependency, browser-safe, used elsewhere) — never `node:crypto`, since the chunker runs in the renderer where `nodeIntegration: false`. Add a lightweight baseline fixture and CLI script that validates future eval data without calling real retrieval yet.

**Tech Stack:** Vue/Pinia renderer code, `crypto-js` (browser-safe SHA-256), Node built-in `node:test`, existing Electron/LanceDB ingestion contract.

---

## File Structure

- Create `src/rag/package.json`
  - `{ "type": "module" }` to scope the new RAG subtree as ESM regardless of Node auto-detect.
- Create `src/rag/chunking/tiptapChunker.js`
  - Pure ESM functions for TipTap JSON traversal, semantic unit rendering, chunk merging, token estimate, stable hash via `crypto-js`, and `chunkTipTapDocument()`.
- Create `src/rag/chunking/tiptapChunker.test.js`
  - Node tests (ESM) for heading path, skipped heading levels, paragraph/list/code/table/blockquote handling, empty input, atomic-flush behavior, stable ids, content hash changes, and shape contract.
- Modify `src/store/ragStore.js`
  - Remove inline chunking helpers from active path.
  - Import `chunkTipTapDocument()`.
  - Convert chunker output into existing Electron docs (no debug `console.log`).
- Create `docs/rag/eval/baseline-questions.json`
  - First fixture with one schema-valid question.
- Create `scripts/rag-eval-baseline.js`
  - Validates fixture shape and prints deterministic summary.
- Modify `package.json`
  - Add `test:rag` (with quoted glob for Node-side glob support) and `eval:rag:baseline`.

---

## Task 1: TipTap Structured Chunker

**Files:**
- Create: `src/rag/package.json`
- Create: `src/rag/chunking/tiptapChunker.js`
- Create: `src/rag/chunking/tiptapChunker.test.js`
- Modify: `package.json`

- [ ] **Step 1: Scope new RAG subtree as ESM**

Create `src/rag/package.json`:

```json
{
  "type": "module"
}
```

Why: makes new `.js` files in `src/rag/**` explicit ESM. Avoids relying on Node's auto-detect in the test runner; Vite already treats them as ESM.

- [ ] **Step 2: Add package script for RAG tests**

Add the `test:rag` entry to the `scripts` block in `package.json`. Keep all existing scripts intact:

```json
{
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "serve": "vite preview",
    "electron:dev": "concurrently \"vite\" \"wait-on http://localhost:5173 && cross-env NODE_ENV=development electron .\"",
    "electron:build": "cross-env ELECTRON=true vite build && electron-builder",
    "test:ai-generation": "node --test electron/aiGeneration/*.test.js",
    "test:embedding": "node --test electron/embedding/*.test.js",
    "test:rag": "node --test 'src/rag/**/*.test.js'"
  }
}
```

The single quotes around the glob are required — `npm run` invokes `/bin/sh` (POSIX, no `globstar`), so the unquoted form `**` would silently degrade to `*` and miss any future deeper test files. Quoting hands the glob to Node 22+'s built-in glob support.

- [ ] **Step 3: Write failing chunker tests**

Create `src/rag/chunking/tiptapChunker.test.js`:

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chunkTipTapDocument,
  estimateTokens,
  extractPlainText,
  stableContentHash,
} from './tiptapChunker.js'

const timestamp = 1778064000000

test('estimateTokens uses a lightweight character estimate', () => {
  assert.equal(estimateTokens('12345678'), 2)
  assert.equal(estimateTokens(''), 0)
})

test('extractPlainText reads nested text and hard breaks', () => {
  const node = {
    type: 'paragraph',
    content: [
      { type: 'text', text: 'hello' },
      { type: 'hardBreak' },
      { type: 'text', text: 'world' },
    ],
  }

  assert.equal(extractPlainText(node), 'hello\nworld')
})

test('chunkTipTapDocument preserves heading path and heading context', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Project' }] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'RAG' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'The pipeline uses structured chunks.' }] },
    ],
  }

  const chunks = chunkTipTapDocument(doc, {
    noteId: 'note-1',
    timestamp,
    maxTokens: 500,
  })

  assert.equal(chunks.length, 1)
  assert.deepEqual(chunks[0].metadata.headingPath, ['Project', 'RAG'])
  assert.match(chunks[0].pageContent, /^# Project\n## RAG\n\nThe pipeline/)
  assert.equal(chunks[0].metadata.blockType, 'paragraph')
})

test('chunkTipTapDocument fills skipped heading levels with empty placeholders', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Project' }] },
      { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Details' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'body text' }] },
    ],
  }

  const chunks = chunkTipTapDocument(doc, { noteId: 'skip', timestamp })

  assert.equal(chunks.length, 1)
  assert.deepEqual(chunks[0].metadata.headingPath, ['Project', '', 'Details'])
  assert.match(chunks[0].pageContent, /^# Project\n### Details\n\nbody text/)
})

test('chunkTipTapDocument renders bullet and ordered lists', () => {
  const doc = {
    type: 'doc',
    content: [
      {
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'first' }] }] },
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'second' }] }] },
        ],
      },
      {
        type: 'orderedList',
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'alpha' }] }] },
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'beta' }] }] },
        ],
      },
    ],
  }

  const chunks = chunkTipTapDocument(doc, { noteId: 'note-2', timestamp })

  assert.equal(chunks.length, 1)
  assert.match(chunks[0].pageContent, /- first\n- second/)
  assert.match(chunks[0].pageContent, /1\. alpha\n2\. beta/)
})

test('chunkTipTapDocument keeps code blocks intact', () => {
  const doc = {
    type: 'doc',
    content: [
      {
        type: 'codeBlock',
        content: [{ type: 'text', text: 'function hello() { return true }' }],
      },
    ],
  }

  const chunks = chunkTipTapDocument(doc, {
    noteId: 'note-code',
    timestamp,
    maxTokens: 2,
  })

  assert.equal(chunks.length, 1)
  assert.equal(chunks[0].metadata.blockType, 'code')
  assert.match(chunks[0].pageContent, /```/)
  assert.match(chunks[0].pageContent, /function hello/)
})

test('chunkTipTapDocument flushes oversized predecessor before code block', () => {
  const longText = 'word '.repeat(40).trim() // ~199 chars => ~50 tokens
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: longText }] },
      { type: 'codeBlock', content: [{ type: 'text', text: 'function f() { return 1 }' }] },
    ],
  }

  const chunks = chunkTipTapDocument(doc, { noteId: 'mix', timestamp, maxTokens: 30 })

  assert.equal(chunks.length, 2)
  assert.equal(chunks[0].metadata.blockType, 'paragraph')
  assert.equal(chunks[1].metadata.blockType, 'code')
  assert.match(chunks[1].pageContent, /```/)
})

test('chunkTipTapDocument renders blockquotes with leading > marker', () => {
  const doc = {
    type: 'doc',
    content: [
      {
        type: 'blockquote',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'wisdom here' }] }],
      },
    ],
  }

  const chunks = chunkTipTapDocument(doc, { noteId: 'note-q', timestamp })

  assert.equal(chunks.length, 1)
  assert.equal(chunks[0].metadata.blockType, 'blockquote')
  assert.match(chunks[0].pageContent, /^> wisdom here/)
})

test('chunkTipTapDocument renders tables as compact rows', () => {
  const doc = {
    type: 'doc',
    content: [
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Name' }] }] },
              { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Value' }] }] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Embedding' }] }] },
              { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'bge-m3' }] }] },
            ],
          },
        ],
      },
    ],
  }

  const chunks = chunkTipTapDocument(doc, { noteId: 'note-table', timestamp })

  assert.equal(chunks.length, 1)
  assert.equal(chunks[0].metadata.blockType, 'table')
  assert.match(chunks[0].pageContent, /Name \| Value/)
  assert.match(chunks[0].pageContent, /Embedding \| bge-m3/)
})

test('chunkTipTapDocument returns an empty array for empty documents', () => {
  assert.deepEqual(chunkTipTapDocument({ type: 'doc', content: [] }, { noteId: 'empty', timestamp }), [])
  assert.deepEqual(chunkTipTapDocument(null, { noteId: 'empty', timestamp }), [])
})

test('chunk ids and hashes are stable for the same input', () => {
  const doc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'stable content' }] }],
  }

  const first = chunkTipTapDocument(doc, { noteId: 'stable', timestamp })
  const second = chunkTipTapDocument(doc, { noteId: 'stable', timestamp })

  assert.equal(first[0].chunkId, second[0].chunkId)
  assert.equal(first[0].metadata.contentHash, second[0].metadata.contentHash)
})

test('content hash changes when content changes', () => {
  assert.notEqual(stableContentHash('alpha'), stableContentHash('beta'))
})

test('chunk shape matches docs contract for ragStore mapping', () => {
  const doc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }],
  }

  const chunks = chunkTipTapDocument(doc, { noteId: 'shape', timestamp })

  assert.equal(chunks.length, 1)
  const chunk = chunks[0]
  assert.equal(typeof chunk.pageContent, 'string')
  assert.equal(typeof chunk.chunkId, 'string')
  assert.equal(typeof chunk.chunkIndex, 'number')

  assert.deepEqual(
    Object.keys(chunk.metadata).sort(),
    [
      'blockType',
      'chunkId',
      'chunkIndex',
      'contentHash',
      'headingPath',
      'noteId',
      'source',
      'timestamp',
      'tokenEstimate',
    ],
  )
})
```

- [ ] **Step 4: Run RAG tests and verify they fail**

```bash
npm run test:rag
```

Expected: `ERR_MODULE_NOT_FOUND` (or equivalent failure) because `src/rag/chunking/tiptapChunker.js` does not exist yet.

- [ ] **Step 5: Implement the chunker**

Create `src/rag/chunking/tiptapChunker.js`:

```js
import CryptoJS from 'crypto-js'

const DEFAULT_OPTIONS = {
  maxTokens: 500,
  source: 'note',
}

export function estimateTokens(text) {
  if (!text) {
    return 0
  }

  return Math.ceil(String(text).length / 4)
}

export function stableContentHash(text) {
  return CryptoJS.SHA256(String(text)).toString().slice(0, 8)
}

export function extractPlainText(node) {
  if (!node) {
    return ''
  }

  if (Array.isArray(node)) {
    return node.map(extractPlainText).filter(Boolean).join(' ')
  }

  if (node.type === 'text') {
    return node.text || ''
  }

  if (node.type === 'hardBreak') {
    return '\n'
  }

  if (Array.isArray(node.content)) {
    return node.content
      .map(extractPlainText)
      .filter(Boolean)
      .join(' ')
      .replace(/ *\n */g, '\n')
      .trim()
  }

  return ''
}

function normalizeWhitespace(text) {
  return String(text || '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function headingPrefix(level) {
  return '#'.repeat(Math.max(1, Math.min(Number(level) || 1, 6)))
}

function setHeadingAtLevel(headingPath, level, text) {
  const targetIndex = level - 1

  // Trim deeper headings; padding ensures no sparse holes.
  if (headingPath.length > targetIndex) {
    headingPath.length = targetIndex
  }
  while (headingPath.length < targetIndex) {
    headingPath.push('')
  }
  headingPath.push(text)
}

function renderList(node, ordered = false) {
  const items = Array.isArray(node.content) ? node.content : []
  return items
    .map((item, index) => {
      const text = normalizeWhitespace(extractPlainText(item))
      if (!text) {
        return ''
      }

      return ordered ? `${index + 1}. ${text}` : `- ${text}`
    })
    .filter(Boolean)
    .join('\n')
}

function renderTable(node) {
  const rows = Array.isArray(node.content) ? node.content : []
  return rows
    .map(row => {
      const cells = Array.isArray(row.content) ? row.content : []
      return cells
        .map(cell => normalizeWhitespace(extractPlainText(cell)))
        .filter(Boolean)
        .join(' | ')
    })
    .filter(Boolean)
    .join('\n')
}

function collectUnits(node, state, units) {
  if (!node) {
    return
  }

  if (Array.isArray(node)) {
    for (const child of node) {
      collectUnits(child, state, units)
    }
    return
  }

  switch (node.type) {
    case 'doc':
      collectUnits(node.content, state, units)
      return
    case 'heading': {
      const level = Math.max(1, Math.min(Number(node.attrs?.level) || 1, 6))
      const text = normalizeWhitespace(extractPlainText(node))
      if (!text) {
        return
      }

      setHeadingAtLevel(state.headingPath, level, text)
      return
    }
    case 'paragraph': {
      const text = normalizeWhitespace(extractPlainText(node))
      if (text) {
        units.push({ blockType: 'paragraph', text, headingPath: [...state.headingPath] })
      }
      return
    }
    case 'bulletList': {
      const text = normalizeWhitespace(renderList(node, false))
      if (text) {
        units.push({ blockType: 'list', text, headingPath: [...state.headingPath] })
      }
      return
    }
    case 'orderedList': {
      const text = normalizeWhitespace(renderList(node, true))
      if (text) {
        units.push({ blockType: 'list', text, headingPath: [...state.headingPath] })
      }
      return
    }
    case 'codeBlock': {
      const text = extractPlainText(node).trim()
      if (text) {
        units.push({
          blockType: 'code',
          text: `\`\`\`\n${text}\n\`\`\``,
          headingPath: [...state.headingPath],
        })
      }
      return
    }
    case 'blockquote': {
      const text = normalizeWhitespace(extractPlainText(node))
      if (text) {
        units.push({
          blockType: 'blockquote',
          text: `> ${text}`,
          headingPath: [...state.headingPath],
        })
      }
      return
    }
    case 'table': {
      const text = normalizeWhitespace(renderTable(node))
      if (text) {
        units.push({ blockType: 'table', text, headingPath: [...state.headingPath] })
      }
      return
    }
    default:
      if (Array.isArray(node.content)) {
        collectUnits(node.content, state, units)
      }
  }
}

function renderHeadingContext(headingPath) {
  return headingPath
    .map((heading, index) => (heading ? `${headingPrefix(index + 1)} ${heading}` : null))
    .filter(Boolean)
    .join('\n')
}

function renderChunkContent(headingPath, unitTexts) {
  const headingContext = renderHeadingContext(headingPath)
  const body = unitTexts.join('\n\n').trim()
  return headingContext ? `${headingContext}\n\n${body}` : body
}

function createChunk({ noteId, chunkIndex, headingPath, blockType, text, source, timestamp }) {
  const pageContent = text.trim()
  const contentHash = stableContentHash(pageContent)
  const chunkId = `${noteId}:${String(chunkIndex).padStart(4, '0')}:${contentHash}`

  return {
    chunkId,
    chunkIndex,
    pageContent,
    metadata: {
      noteId,
      chunkId,
      chunkIndex,
      headingPath,
      blockType,
      tokenEstimate: estimateTokens(pageContent),
      contentHash,
      source,
      timestamp,
    },
  }
}

export function chunkTipTapDocument(document, options = {}) {
  const { noteId, maxTokens, source, timestamp } = { ...DEFAULT_OPTIONS, ...options }

  if (!noteId) {
    throw new Error('chunkTipTapDocument requires noteId')
  }

  const units = []
  collectUnits(document, { headingPath: [] }, units)

  if (!units.length) {
    return []
  }

  const chunks = []
  let currentHeadingPath = []
  let currentBlockType = ''
  let currentUnitTexts = []

  function flush() {
    if (!currentUnitTexts.length) {
      return
    }

    const text = renderChunkContent(currentHeadingPath, currentUnitTexts)
    chunks.push(
      createChunk({
        noteId,
        chunkIndex: chunks.length,
        headingPath: currentHeadingPath,
        blockType: currentBlockType || 'paragraph',
        text,
        source,
        timestamp,
      }),
    )

    currentUnitTexts = []
    currentBlockType = ''
  }

  for (const unit of units) {
    const sameHeading = JSON.stringify(currentHeadingPath) === JSON.stringify(unit.headingPath)
    const projectedTexts = sameHeading ? [...currentUnitTexts, unit.text] : [unit.text]
    const projectedText = renderChunkContent(unit.headingPath, projectedTexts)

    const shouldFlushForHeading = currentUnitTexts.length > 0 && !sameHeading
    const shouldFlushForSize =
      currentUnitTexts.length > 0 && estimateTokens(projectedText) > maxTokens

    // Atomic blocks (code, table) are never split internally; they ARE allowed to
    // trigger a flush of accumulated content so they land in their own chunk.
    if (shouldFlushForHeading || shouldFlushForSize) {
      flush()
    }

    if (currentUnitTexts.length === 0) {
      currentHeadingPath = [...unit.headingPath]
      currentBlockType = unit.blockType
    }

    currentUnitTexts.push(unit.text)
  }

  flush()

  return chunks
}
```

Notes on what changed vs the original 2026-05-06 draft (per code review):
- Replaced `import { createHash } from 'node:crypto'` with `import CryptoJS from 'crypto-js'` (browser-safe; project already uses it in `src/store/settingsStore.js:3`). Required because the chunker is consumed by renderer code where `nodeIntegration: false` (`electron/main.js:13-19`).
- Removed dead `overlapTokens` from `DEFAULT_OPTIONS` (was destructured-out and never used).
- Replaced the sparse-array heading-path mutation with `setHeadingAtLevel()`; skipped levels are stored as empty strings, and `renderHeadingContext` skips them so the rendered prefix (`#`, `##`, `###`) still corresponds to the actual heading level.
- Removed the `shouldKeepAtomic` clause that was suppressing the flush when the *next* unit was code/table; "atomic" means "don't split this unit internally", not "merge regardless of size".

- [ ] **Step 6: Run RAG tests and verify they pass**

```bash
npm run test:rag
```

Expected: exit code 0, with all tests passing (the suite contains 13 tests; the requirement is no failures, regardless of how the reporter prints the count).

- [ ] **Step 7: Commit Task 1**

```bash
git add src/rag/package.json src/rag/chunking/tiptapChunker.js src/rag/chunking/tiptapChunker.test.js package.json
git commit -m "test: add structured rag chunker"
```

---

## Task 2: Integrate Chunker With RAG Store

**Files:**
- Modify: `src/store/ragStore.js`

- [ ] **Step 1: Verify which call sites import from ragStore**

The function name `extractAllTextContent` is also defined locally inside three Vue SFCs (`TagsSection.vue`, `SummarySection.vue`, `FlashcardsSection.vue`) — those are independent local copies, not imports of the helper exported from `ragStore`. Filter the search to import-style callers only:

```bash
rg -n "from.*ragStore.*extractAllTextContent|useRagStore\(\)\.extractAllTextContent|ragStore\.extractAllTextContent" src electron
```

Expected:

```text
no matches
```

If anything matches, stop and surface it before removing the export. (A bare `rg "extractAllTextContent" src electron` would also surface the unrelated local Vue copies; the filtered query above is intentional.)

- [ ] **Step 2: Replace inline chunking with chunker import**

Open `src/store/ragStore.js`. Add this import line at the top of the file, immediately after the existing imports (Vite's `@` alias resolves to `src/` per `vite.config.js:21-23`):

```js
import { chunkTipTapDocument } from '@/rag/chunking/tiptapChunker'
```

Then delete the local `extractAllTextContent()` and `splitDocumentIntoChunks()` function definitions inside `useRagStore` (current `ragStore.js:12-32` and `ragStore.js:34-77`).

- [ ] **Step 3: Update `addDocumentToVectorStore()` body**

Replace the entire body of `addDocumentToVectorStore(noteId)` (current `ragStore.js:79-107`) with:

```js
  async function addDocumentToVectorStore(noteId) {
    if (!globalStore.isVectorStoreInitialized) {
      await globalStore.initializeVectorStores();
    }

    const noteContent = await noteStore.getNoteContent(noteId);
    if (!noteContent) {
      console.error(`Note content not found for noteId: ${noteId}`);
      return;
    }

    const chunks = chunkTipTapDocument(noteContent, {
      noteId,
      source: 'note',
      timestamp: Date.now(),
    });

    if (!chunks.length) {
      console.warn(`No indexable chunks found for noteId: ${noteId}`);
      return;
    }

    const docs = chunks.map(chunk => ({
      pageContent: chunk.pageContent,
      metadata: {
        noteId: chunk.metadata.noteId,
        chunkId: chunk.metadata.chunkId,
        chunkIndex: chunk.metadata.chunkIndex,
        headingPath: chunk.metadata.headingPath,
        blockType: chunk.metadata.blockType,
        tokenEstimate: chunk.metadata.tokenEstimate,
        contentHash: chunk.metadata.contentHash,
        source: chunk.metadata.source,
        timestamp: chunk.metadata.timestamp,
      },
    }));

    await window.electronAPI.addDocumentToVectorStore(docs);
  }
```

Notes:
- The pre-existing debug `console.log` calls (`'从noteStore.getNoteContent获取的noteContent'`, `'前处理机制提取的文本'`, `'创建的文档块'`) are removed; they ship to renderer devtools on every indexing call and add no production value.
- `source` value changes from `'your_app_name'` to `'note'`. Existing LanceDB rows keep the old value; we accept this drift since the spec's non-goal explicitly excludes auto-rebuild. Re-indexing a note overwrites that note's rows with the new value.

- [ ] **Step 4: Remove old helper export**

In the returned object from `useRagStore` (current `ragStore.js:172-180`), remove the `extractAllTextContent` line:

```js
  return {
    addDocumentToVectorStore,
    removeDocumentFromVectorStore,
    updateDocumentInVectorStore,
    performRAG,
    deleteSavedIndex,
  }
```

- [ ] **Step 5: Syntax + RAG tests**

```bash
node --check src/store/ragStore.js
npm run test:rag
```

Expected: both commands exit 0.

(`node --check` on Node 22.7+ auto-detects ESM from `import` syntax and validates only the syntax; bare specifiers like `pinia`, `vue`, and `@/...` are not resolved by `--check`, so this passes.)

- [ ] **Step 6: Run existing AI tests to confirm no regression**

```bash
npm run test:embedding
npm run test:ai-generation
```

Expected: both exit 0 with no test failures. (The embedding and aiGeneration suites are CommonJS and unaffected by the new ESM-scoped `src/rag/` subtree.)

- [ ] **Step 7: Commit Task 2**

```bash
git add src/store/ragStore.js
git commit -m "feat: use structured chunks for rag indexing"
```

---

## Task 3: Baseline Evaluation Scaffold

**Files:**
- Create: `docs/rag/eval/baseline-questions.json`
- Create: `scripts/rag-eval-baseline.js`
- Modify: `package.json`

- [ ] **Step 1: Add baseline fixture**

Create `docs/rag/eval/baseline-questions.json`:

```json
[
  {
    "id": "rag-001",
    "question": "当前项目的 RAG embedding 使用什么接入方式？",
    "expectedNoteIds": [],
    "expectedChunkIds": [],
    "mustCite": true
  }
]
```

- [ ] **Step 2: Add the eval script entry and verify the command fails before implementation**

Add the new `eval:rag:baseline` script to `package.json` (in addition to the entries from Task 1). The combined `scripts` block becomes:

```json
{
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "serve": "vite preview",
    "electron:dev": "concurrently \"vite\" \"wait-on http://localhost:5173 && cross-env NODE_ENV=development electron .\"",
    "electron:build": "cross-env ELECTRON=true vite build && electron-builder",
    "test:ai-generation": "node --test electron/aiGeneration/*.test.js",
    "test:embedding": "node --test electron/embedding/*.test.js",
    "test:rag": "node --test 'src/rag/**/*.test.js'",
    "eval:rag:baseline": "node scripts/rag-eval-baseline.js"
  }
}
```

Run:

```bash
npm run eval:rag:baseline
```

Expected: `Cannot find module` (or equivalent) because `scripts/rag-eval-baseline.js` does not exist yet.

- [ ] **Step 3: Implement the baseline script**

Create `scripts/rag-eval-baseline.js`:

```js
#!/usr/bin/env node

const fs = require('node:fs')
const path = require('node:path')

const baselinePath = path.join(__dirname, '..', 'docs', 'rag', 'eval', 'baseline-questions.json')

function readQuestions(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8')
  const parsed = JSON.parse(raw)

  if (!Array.isArray(parsed)) {
    throw new Error('baseline-questions.json must contain an array')
  }

  return parsed
}

function validateQuestion(question, index) {
  const prefix = `Question at index ${index}`

  if (!question || typeof question !== 'object') {
    throw new Error(`${prefix} must be an object`)
  }

  if (!question.id || typeof question.id !== 'string') {
    throw new Error(`${prefix} must have string id`)
  }

  if (!question.question || typeof question.question !== 'string') {
    throw new Error(`${prefix} must have string question`)
  }

  if (!Array.isArray(question.expectedNoteIds)) {
    throw new Error(`${prefix} must have expectedNoteIds array`)
  }

  if (!Array.isArray(question.expectedChunkIds)) {
    throw new Error(`${prefix} must have expectedChunkIds array`)
  }

  if (typeof question.mustCite !== 'boolean') {
    throw new Error(`${prefix} must have boolean mustCite`)
  }
}

function main() {
  const questions = readQuestions(baselinePath)
  questions.forEach(validateQuestion)

  console.log(`RAG baseline questions: ${questions.length}`)
  console.log(`Ready for retrieval evaluation: ${questions.length}`)
}

try {
  main()
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
```

This script is intentionally CommonJS — it sits at the project root (where the root `package.json` is CommonJS) and uses `__dirname`. It is *not* affected by the ESM-scoped `src/rag/package.json`.

- [ ] **Step 4: Run the baseline eval and verify output**

```bash
npm run eval:rag:baseline
```

Expected:

```text
RAG baseline questions: 1
Ready for retrieval evaluation: 1
```

- [ ] **Step 5: Re-run RAG tests and JSON sanity check**

```bash
node -e "JSON.parse(require('node:fs').readFileSync('package.json', 'utf8')); console.log('package.json ok')"
node -e "JSON.parse(require('node:fs').readFileSync('docs/rag/eval/baseline-questions.json', 'utf8')); console.log('baseline json ok')"
npm run test:rag
```

Expected: all three commands exit 0.

- [ ] **Step 6: Commit Task 3**

```bash
git add package.json docs/rag/eval/baseline-questions.json scripts/rag-eval-baseline.js
git commit -m "chore: add rag baseline eval scaffold"
```

---

## Task 4: Final Verification And Audit

**Files:**
- No new files expected.
- Verify all changed files from Tasks 1–3.

- [ ] **Step 1: Run final syntax checks**

```bash
node --check src/rag/chunking/tiptapChunker.js src/store/ragStore.js scripts/rag-eval-baseline.js
git diff --check
```

Expected: exit 0.

- [ ] **Step 2: Run the full verification suite (tests + build smoke)**

```bash
npm run test:rag
npm run eval:rag:baseline
npm run test:embedding
npm run test:ai-generation
npm run build
```

Expected: every command exits 0; all tests pass; the build completes.

Notes:
- Vite/Sass deprecation warnings during `npm run build` are unrelated to this feature; do not treat them as failures.
- The `npm run build` step is the smoke test that confirms `crypto-js` (not `node:crypto`) reaches the renderer bundle without errors. If this step fails with a `node:`-prefix module resolution error, double-check Task 1 Step 5 — the chunker must not import `node:crypto`.

- [ ] **Step 3: Audit scope**

```bash
git diff --name-only main...HEAD
rg -n "extractAllTextContent|splitDocumentIntoChunks" src/store electron
rg -n "node:crypto" src
```

Expected changed files (set; order is not significant):

```text
docs/rag/eval/baseline-questions.json
docs/superpowers/plans/2026-05-06-rag-structured-chunking.md
docs/superpowers/specs/2026-05-06-rag-structured-chunking-design.md
package.json
scripts/rag-eval-baseline.js
src/rag/package.json
src/rag/chunking/tiptapChunker.js
src/rag/chunking/tiptapChunker.test.js
src/store/ragStore.js
```

(The first `rg` is intentionally scoped to `src/store electron` so it excludes the unrelated local `extractAllTextContent` definitions inside `src/components/NoteInfAreaSubcomponents/*.vue` — those Vue copies are independent and out of scope for this phase.)

Expected `rg` results:

```text
src/store/ragStore.js: no matches
src: no matches for node:crypto
```

- [ ] **Step 4: Note the source-field migration in commit/PR**

The pre-existing `source: 'your_app_name'` rows in LanceDB are not auto-migrated. New ingestion writes `source: 'note'`. Re-indexing a note overwrites that note's rows with the new value. Document this in the PR description so reviewers know existing rows still carry the old value until the user manually re-indexes.

- [ ] **Step 5: Commit plan document if not already committed**

If this plan file is still uncommitted, run:

```bash
git add docs/superpowers/plans/2026-05-06-rag-structured-chunking.md
git commit -m "docs: plan rag structured chunking foundation"
```

If already committed, skip.

---

## Self-Review Checklist

**Spec coverage**
- Structured chunker module → Task 1.
- Pure module + tests → Task 1.
- `ragStore` integration (chunker output → Electron docs) → Task 2.
- Baseline fixture and runner → Task 3.
- No LanceDB schema change → only renderer/package/script/doc files modified; no `electron/` worker or schema changes.
- Final verification + audit → Task 4.

**Placeholder scan**
- No "TBD/TODO/handle edge cases" patterns.
- Every step provides exact commands, exact code, or exact file paths.

**Type / API consistency**
- `chunkTipTapDocument()`, `estimateTokens()`, `extractPlainText()`, `stableContentHash()` are defined in Task 1 and used consistently in Tasks 2–4.
- Metadata keys (`noteId`, `chunkId`, `chunkIndex`, `headingPath`, `blockType`, `tokenEstimate`, `contentHash`, `source`, `timestamp`) match the design spec table at `2026-05-06-rag-structured-chunking-design.md:118-130` exactly. The "chunk shape matches docs contract" test (Task 1 Step 3) locks this contract.

**Reviewer-driven fixes embedded in this revision (vs original 2026-05-06 draft)**
- P0: replaced `node:crypto` with `crypto-js` (browser-safe; project already uses it in `settingsStore.js`). Required because the chunker is consumed by renderer code where `nodeIntegration: false`.
- P0: scoped `src/rag/` as ESM via local `package.json` rather than relying on Node 22.7+ auto-detect.
- P0: rewrote the Task 2 Step 1 `rg` query to filter to import-style consumers, since `extractAllTextContent` is independently defined in three Vue SFCs.
- P1: removed `shouldKeepAtomic` block-flush suppression so an atomic block (code/table) following oversized content correctly starts a new chunk. Locked in by the "flushes oversized predecessor before code block" test.
- P1: replaced sparse-array heading-path mutation with placeholder-padded `setHeadingAtLevel()`. Locked in by the "fills skipped heading levels with empty placeholders" test.
- P1: added `blockquote` test (previously implemented without coverage).
- P1: added shape-contract test to lock the chunker output keys consumed by `ragStore`.
- P2: removed dead `overlapTokens` default.
- P2: changed brittle exact-test-count expectations to "exit 0 / all pass".
- P2: quoted the `test:rag` glob so Node 22+ globstar is used regardless of shell.
- P2: fixed the table-test regex (`\\|` → `\|`) so it actually matches the rendered pipe character.
- P3: removed renderer-side debug `console.log` calls in `ragStore.addDocumentToVectorStore`.
- P3: documented the `source: 'your_app_name' → 'note'` migration drift in audit (Task 4 Step 4).
