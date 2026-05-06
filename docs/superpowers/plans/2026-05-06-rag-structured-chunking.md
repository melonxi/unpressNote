# RAG Structured Chunking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the inline RAG chunking logic with a deterministic TipTap structured chunker, add test coverage, and add a baseline evaluation scaffold without changing LanceDB schema.

**Architecture:** Add a pure chunker module under `src/rag/chunking/`, keep `src/store/ragStore.js` as orchestration, and keep Electron ingestion compatible with the existing `{ pageContent, metadata }` document shape. Add a lightweight baseline fixture and CLI script that validates future eval data without calling real retrieval yet.

**Tech Stack:** Vue/Pinia renderer code, Node built-in `node:test`, Node built-in `crypto`, existing `node --test`, existing Electron/LanceDB ingestion contract.

---

## File Structure

- Create `src/rag/chunking/tiptapChunker.js`
  - Pure functions for TipTap JSON traversal, semantic unit rendering, chunk merging, token estimate, stable hash, and `chunkTipTapDocument()`.
- Create `src/rag/chunking/tiptapChunker.test.js`
  - Node tests for heading path, paragraph/list/code/table handling, empty input, stable ids, and content hash changes.
- Modify `src/store/ragStore.js`
  - Remove inline chunking helpers from active path.
  - Import `chunkTipTapDocument()`.
  - Convert chunker output into existing Electron docs.
- Create `docs/rag/eval/baseline-questions.json`
  - First fixture with one schema-valid question.
- Create `scripts/rag-eval-baseline.js`
  - Validates fixture shape and prints deterministic summary.
- Modify `package.json`
  - Add `test:rag` and `eval:rag:baseline`.

---

## Task 1: TipTap Structured Chunker

**Files:**
- Create: `src/rag/chunking/tiptapChunker.js`
- Create: `src/rag/chunking/tiptapChunker.test.js`
- Modify: `package.json`

- [ ] **Step 1: Add package script for RAG tests**

Update `package.json` scripts:

```json
{
  "test:rag": "node --test src/rag/**/*.test.js"
}
```

Keep existing scripts unchanged.

- [ ] **Step 2: Write failing chunker tests**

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
  assert.match(chunks[0].pageContent, /Name \\| Value/)
  assert.match(chunks[0].pageContent, /Embedding \\| bge-m3/)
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
```

- [ ] **Step 3: Run RAG tests and verify they fail**

Run:

```bash
npm run test:rag
```

Expected:

```text
ERR_MODULE_NOT_FOUND
```

or an equivalent failure because `src/rag/chunking/tiptapChunker.js` does not exist yet.

- [ ] **Step 4: Implement the chunker**

Create `src/rag/chunking/tiptapChunker.js`:

```js
import { createHash } from 'node:crypto'

const DEFAULT_OPTIONS = {
  maxTokens: 500,
  overlapTokens: 60,
  source: 'note',
}

export function estimateTokens(text) {
  if (!text) {
    return 0
  }

  return Math.ceil(String(text).length / 4)
}

export function stableContentHash(text) {
  return createHash('sha256')
    .update(String(text))
    .digest('hex')
    .slice(0, 8)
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
    return node.content.map(extractPlainText).filter(Boolean).join(' ').replace(/ *\n */g, '\n').trim()
  }

  return ''
}

function normalizeWhitespace(text) {
  return String(text || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
}

function headingPrefix(level) {
  return '#'.repeat(Math.max(1, Math.min(Number(level) || 1, 6)))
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
      return cells.map(cell => normalizeWhitespace(extractPlainText(cell))).filter(Boolean).join(' | ')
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

      state.headingPath = state.headingPath.slice(0, level - 1)
      state.headingPath[level - 1] = text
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
        units.push({ blockType: 'code', text: `\`\`\`\n${text}\n\`\`\``, headingPath: [...state.headingPath] })
      }
      return
    }
    case 'blockquote': {
      const text = normalizeWhitespace(extractPlainText(node))
      if (text) {
        units.push({ blockType: 'blockquote', text: `> ${text}`, headingPath: [...state.headingPath] })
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
    .map((heading, index) => `${headingPrefix(index + 1)} ${heading}`)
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
  const {
    noteId,
    maxTokens,
    source,
    timestamp,
  } = { ...DEFAULT_OPTIONS, ...options }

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
    chunks.push(createChunk({
      noteId,
      chunkIndex: chunks.length,
      headingPath: currentHeadingPath,
      blockType: currentBlockType || 'paragraph',
      text,
      source,
      timestamp,
    }))

    currentUnitTexts = []
    currentBlockType = ''
  }

  for (const unit of units) {
    const nextTexts = [...currentUnitTexts, unit.text]
    const sameHeading = JSON.stringify(currentHeadingPath) === JSON.stringify(unit.headingPath)
    const nextText = renderChunkContent(unit.headingPath, sameHeading ? nextTexts : [unit.text])
    const shouldFlushForHeading = currentUnitTexts.length > 0 && !sameHeading
    const shouldFlushForSize = currentUnitTexts.length > 0 && estimateTokens(nextText) > maxTokens
    const shouldKeepAtomic = unit.blockType === 'code' || unit.blockType === 'table'

    if ((shouldFlushForHeading || shouldFlushForSize) && !shouldKeepAtomic) {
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

- [ ] **Step 5: Run RAG tests and verify they pass**

Run:

```bash
npm run test:rag
```

Expected:

```text
pass 9
fail 0
```

- [ ] **Step 6: Commit Task 1**

Run:

```bash
git add package.json src/rag/chunking/tiptapChunker.js src/rag/chunking/tiptapChunker.test.js
git commit -m "test: add structured rag chunker"
```

---

## Task 2: Integrate Chunker With RAG Store

**Files:**
- Modify: `src/store/ragStore.js`

- [ ] **Step 1: Verify no external consumer uses old chunking helpers**

Run:

```bash
rg -n "extractAllTextContent|splitDocumentIntoChunks" src electron
```

Expected before changes:

```text
src/store/ragStore.js
```

Only `ragStore.js` should match.

- [ ] **Step 2: Replace inline chunking with chunker import**

In `src/store/ragStore.js`, add:

```js
import { chunkTipTapDocument } from '@/rag/chunking/tiptapChunker'
```

Delete the local `extractAllTextContent()` and `splitDocumentIntoChunks()` functions.

- [ ] **Step 3: Update `addDocumentToVectorStore()` mapping**

Replace the extraction/chunking block in `addDocumentToVectorStore(noteId)` with:

```js
    const chunks = chunkTipTapDocument(noteContent, {
      noteId,
      source: 'note',
      timestamp: Date.now(),
    })
    console.log('创建的结构化文档块:', chunks)

    if (!chunks.length) {
      console.warn(`No indexable chunks found for noteId: ${noteId}`)
      return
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
      }
    }))
```

- [ ] **Step 4: Remove old helper export**

In the returned object from `useRagStore`, remove:

```js
extractAllTextContent,
```

- [ ] **Step 5: Run focused checks**

Run:

```bash
node --check src/store/ragStore.js src/rag/chunking/tiptapChunker.js
npm run test:rag
```

Expected:

```text
test:rag passes
```

- [ ] **Step 6: Run existing AI tests**

Run:

```bash
npm run test:embedding
npm run test:ai-generation
```

Expected:

```text
embedding: pass 12, fail 0
ai-generation: pass 19, fail 0
```

- [ ] **Step 7: Commit Task 2**

Run:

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

- [ ] **Step 2: Add failing eval script test by running missing command**

Add this script to `package.json`:

```json
{
  "eval:rag:baseline": "node scripts/rag-eval-baseline.js"
}
```

Run:

```bash
npm run eval:rag:baseline
```

Expected:

```text
Cannot find module
```

or equivalent missing script file error.

- [ ] **Step 3: Implement baseline script**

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

- [ ] **Step 4: Run baseline eval**

Run:

```bash
npm run eval:rag:baseline
```

Expected:

```text
RAG baseline questions: 1
Ready for retrieval evaluation: 1
```

- [ ] **Step 5: Run package JSON check and RAG tests**

Run:

```bash
node -e "JSON.parse(require('node:fs').readFileSync('package.json', 'utf8')); console.log('package.json ok')"
npm run test:rag
```

Expected:

```text
package.json ok
test:rag passes
```

- [ ] **Step 6: Commit Task 3**

Run:

```bash
git add package.json docs/rag/eval/baseline-questions.json scripts/rag-eval-baseline.js
git commit -m "chore: add rag baseline eval scaffold"
```

---

## Task 4: Final Verification And Audit

**Files:**
- No new files expected.
- Verify all changed files from Tasks 1-3.

- [ ] **Step 1: Run final syntax checks**

Run:

```bash
node --check src/rag/chunking/tiptapChunker.js src/store/ragStore.js scripts/rag-eval-baseline.js
git diff --check
```

Expected:

```text
exit 0
```

- [ ] **Step 2: Run final tests**

Run:

```bash
npm run test:rag
npm run eval:rag:baseline
npm run test:embedding
npm run test:ai-generation
npm run build
```

Expected:

```text
test:rag passes
eval:rag:baseline prints 1 question
test:embedding passes 12/12
test:ai-generation passes 19/19
build passes
```

Vite/Sass deprecation warnings may appear during build and are not part of this feature.

- [ ] **Step 3: Audit scope**

Run:

```bash
git diff --name-only main...HEAD
rg -n "extractAllTextContent|splitDocumentIntoChunks" src electron
```

Expected changed files:

```text
docs/superpowers/plans/2026-05-06-rag-structured-chunking.md
docs/rag/eval/baseline-questions.json
package.json
scripts/rag-eval-baseline.js
src/rag/chunking/tiptapChunker.js
src/rag/chunking/tiptapChunker.test.js
src/store/ragStore.js
```

Expected `rg` result:

```text
no matches
```

- [ ] **Step 4: Commit plan document if not already committed**

If this plan file is still uncommitted, run:

```bash
git add docs/superpowers/plans/2026-05-06-rag-structured-chunking.md
git commit -m "docs: plan rag structured chunking foundation"
```

If already committed, skip this step.

---

## Self-Review Checklist

- Spec coverage:
  - Structured chunker: Task 1.
  - `ragStore` integration: Task 2.
  - Baseline fixture and runner: Task 3.
  - No LanceDB schema change: Tasks only modify renderer/package/script/doc files.
  - Verification: Task 4.
- Placeholder scan:
  - No incomplete placeholder instructions.
  - Code blocks include exact implementation content.
- Type consistency:
  - `chunkTipTapDocument()`, `estimateTokens()`, `extractPlainText()`, and `stableContentHash()` are defined in Task 1 and used consistently.
  - Metadata field names match the approved spec.
