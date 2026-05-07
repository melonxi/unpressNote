# RAG Index Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add app-visible RAG index status, manual rebuild, simple chunk cache, and startup isolation.

**Architecture:** The main process exposes RAG index status and cached document writes. The renderer reads notes from Dexie, chunks them with the existing chunker, and drives rebuild progress in the Storage Settings UI. App bootstrap no longer blocks note loading on vector initialization.

**Tech Stack:** Electron IPC, Vue 3, Pinia, Dexie, LanceDB, existing RAG chunker and vector worker.

---

### Task 1: Startup Isolation

**Files:**
- Modify: `src/App.vue`
- Modify: `src/store/globalStore.js`

- [ ] Add `vectorStoreInitializationError` to `globalStore`.
- [ ] In `initializeVectorStores`, set that error on failure before throwing.
- [ ] In `App.vue`, run note/tag/chat initialization independently from vector initialization so notes load even if RAG fails.
- [ ] Verify app starts with notes visible when `currentEmbeddingProfileId` is missing.

### Task 2: RAG Index Status API

**Files:**
- Create: `electron/rag/indexStatus.js`
- Modify: `electron/RagVector.js`
- Modify: `electron/main.js`
- Modify: `electron/preload.js`
- Test: `electron/rag/indexStatus.test.js`

- [ ] Implement `getRagIndexStatus({ db, vectorStoreDirectory })`.
- [ ] Report `exists`, `profile`, `tableExists`, `noteCount`, `chunkCount`, `vectorStoreDirectory`, and `lastError`.
- [ ] Expose `getRagIndexStatus` through IPC and preload.
- [ ] Unit-test missing directory, missing table, and populated table cases.

### Task 3: Cached RAG Writes

**Files:**
- Create: `electron/rag/chunkCache.js`
- Modify: `electron/RagVector.js`
- Test: `electron/rag/chunkCache.test.js`

- [ ] Implement existing chunk lookup by `noteid` and `contenthash`.
- [ ] Add `addDocumentsCached(docs)` that skips existing chunks and embeds only changed chunks.
- [ ] Return `{ noteId, totalChunks, cachedChunks, indexedChunks }`.
- [ ] Unit-test full cache hit, partial cache hit, and empty cache.

### Task 4: Renderer Rebuild Flow

**Files:**
- Modify: `src/store/ragStore.js`
- Modify: `src/store/noteStore.js`
- Modify: `electron/main.js`
- Modify: `electron/preload.js`

- [ ] Add `getKnowledgeBaseNotesWithContent()` to `noteStore`.
- [ ] Add `rebuildRagIndex({ clearFirst, onProgress })` to `ragStore`.
- [ ] Rebuild from notes where `is_in_knowledge_base === true`.
- [ ] Use cached add IPC by default; use delete + initialize when `clearFirst` is true.
- [ ] Track processed, indexed, cached, failed, and current note.

### Task 5: Storage Settings UI

**Files:**
- Modify: `src/components/SettingsComponents/StorageSettings.vue`

- [ ] Show RAG index status in the existing vector index card.
- [ ] Add Refresh and Rebuild buttons.
- [ ] Show rebuild progress and per-note failure count.
- [ ] Refresh status after rebuild/delete.

### Task 6: Verification

**Commands:**
- `npm run test:rag-retrieval`
- `ELECTRON=true npm run build`
- Start Electron and verify Storage Settings displays RAG status and notes still load.
- Run rebuild once and confirm eval still passes:
  `AIDOC_RAG_VECTOR_STORE="$HOME/Library/Application Support/unpressnote/LanceDB/ragVectorStore" npm run eval:rag:retrieval`
