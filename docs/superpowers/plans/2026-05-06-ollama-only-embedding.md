# Ollama-Only Embedding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make all RAG/vector embeddings use Ollama only, with direct Ollama HTTP calls and no LangChain/HuggingFace/OpenAI embedding branches.

**Architecture:** Add a small Electron-side Ollama embedding adapter, migrate all vector modules and the worker to it, then constrain renderer embedding profile setup to Ollama. Generation remains on the existing Vercel AI SDK OpenAI-compatible / Anthropic path.

**Tech Stack:** Electron main process, worker_threads, LanceDB, Ollama `/api/embed`, Vue 3, Pinia, Node built-in test runner.

---

## Baseline Context

Spec: `docs/superpowers/specs/2026-05-06-ollama-only-embedding-design.md`

Current branch: `codex/ollama-only-embedding`

Baseline verified:

```bash
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run test:ai-generation
```

Expected baseline: 19 tests pass.

Important scope constraints:

- Do not change chat/generation providers.
- Do not reintroduce Ollama generation.
- Do not change chunking, hybrid retrieval, rerank, citation, or SQLite storage.
- Do not touch untracked `docs/reasearch/` from the main worktree.

## File Structure

Create:

- `electron/embedding/ollamaEmbeddings.js`: direct Ollama embedding adapter.
- `electron/embedding/ollamaEmbeddings.test.js`: focused adapter tests.

Modify:

- `package.json`: add `test:embedding` script.
- `electron/RagVector.js`: use Ollama adapter only.
- `electron/noteVector.js`: use Ollama adapter only.
- `electron/chatVector.js`: use Ollama adapter only.
- `electron/workers/vectorWorker.js`: use Ollama adapter only.
- `src/store/globalStore.js`: serialize only Ollama embedding config.
- `src/store/settingsStore.js`: disable non-Ollama embedding profiles.
- `src/components/SettingsComponents/AISettings.vue`: add Ollama-only embedding tab and form.
- `package-lock.json`: dependency removals after audit.

Remove dependencies if import audit confirms no remaining usage:

- `@langchain/openai`
- `@langchain/community`
- `@langchain/core`
- `@langchain/ollama`
- `langchain`
- `@xenova/transformers`

---

## Task 1: Add Ollama Embedding Adapter

**Files:**
- Create: `electron/embedding/ollamaEmbeddings.js`
- Test: `electron/embedding/ollamaEmbeddings.test.js`
- Modify: `package.json`

- [ ] **Step 1: Add the focused test script**

Edit `package.json` scripts to include:

```json
"test:embedding": "node --test electron/embedding/*.test.js"
```

The scripts block should keep existing scripts and include both:

```json
"test:ai-generation": "node --test electron/aiGeneration/*.test.js",
"test:embedding": "node --test electron/embedding/*.test.js"
```

- [ ] **Step 2: Write the failing adapter tests**

Create `electron/embedding/ollamaEmbeddings.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  createOllamaEmbeddings,
  normalizeOllamaEmbeddingConfig,
} = require('./ollamaEmbeddings')

test('normalizeOllamaEmbeddingConfig returns default Ollama config when missing', () => {
  assert.deepEqual(normalizeOllamaEmbeddingConfig(), {
    interfaceType: 'ollama',
    model: 'bge-m3',
    baseUrl: 'http://localhost:11434',
  })
})

test('normalizeOllamaEmbeddingConfig rejects non-Ollama providers', () => {
  assert.throws(
    () => normalizeOllamaEmbeddingConfig({ interfaceType: 'openai', model: 'text-embedding-3-small' }),
    /Only Ollama embeddings are supported for RAG indexing/,
  )
})

test('normalizeOllamaEmbeddingConfig accepts nested Ollama profile shape', () => {
  assert.deepEqual(normalizeOllamaEmbeddingConfig({
    interfaceType: 'ollama',
    ollama: {
      model: 'nomic-embed-text',
      baseUrl: 'http://127.0.0.1:11434',
    },
  }), {
    interfaceType: 'ollama',
    model: 'nomic-embed-text',
    baseUrl: 'http://127.0.0.1:11434',
  })
})

test('embedQuery returns the first vector from /api/embed response', async () => {
  const calls = []
  const embeddings = createOllamaEmbeddings({
    interfaceType: 'ollama',
    model: 'bge-m3',
    baseUrl: 'http://localhost:11434',
  }, {
    fetch: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) })
      return {
        ok: true,
        json: async () => ({ embeddings: [[0.1, 0.2, 0.3]] }),
      }
    },
  })

  const vector = await embeddings.embedQuery('测试文本')

  assert.deepEqual(vector, [0.1, 0.2, 0.3])
  assert.deepEqual(calls, [{
    url: 'http://localhost:11434/api/embed',
    body: { model: 'bge-m3', input: '测试文本' },
  }])
})

test('embedDocuments returns vectors in input order', async () => {
  const embeddings = createOllamaEmbeddings(null, {
    fetch: async () => ({
      ok: true,
      json: async () => ({ embeddings: [[1, 2], [3, 4]] }),
    }),
  })

  const vectors = await embeddings.embedDocuments(['a', 'b'])

  assert.deepEqual(vectors, [[1, 2], [3, 4]])
})

test('embedQuery supports legacy /api/embeddings response shape', async () => {
  const embeddings = createOllamaEmbeddings(null, {
    fetch: async () => ({
      ok: true,
      json: async () => ({ embedding: [7, 8, 9] }),
    }),
  })

  assert.deepEqual(await embeddings.embedQuery('hello'), [7, 8, 9])
})

test('Ollama HTTP errors include model and base URL context', async () => {
  const embeddings = createOllamaEmbeddings({
    interfaceType: 'ollama',
    model: 'missing-model',
    baseUrl: 'http://localhost:11434',
  }, {
    fetch: async () => ({
      ok: false,
      status: 404,
      text: async () => 'model not found',
    }),
  })

  await assert.rejects(
    () => embeddings.embedQuery('hello'),
    /Ollama embedding request failed.*missing-model.*http:\/\/localhost:11434.*404.*model not found/,
  )
})
```

- [ ] **Step 3: Run tests to verify RED**

Run:

```bash
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run test:embedding
```

Expected: FAIL because `electron/embedding/ollamaEmbeddings.js` does not exist.

- [ ] **Step 4: Implement the Ollama adapter**

Create `electron/embedding/ollamaEmbeddings.js`:

```js
const DEFAULT_OLLAMA_EMBEDDING_CONFIG = {
  interfaceType: 'ollama',
  model: 'bge-m3',
  baseUrl: 'http://localhost:11434',
}

function trimTrailingSlash(value) {
  return value.replace(/\/+$/, '')
}

function normalizeOllamaEmbeddingConfig(config = null) {
  if (config?.interfaceType && config.interfaceType !== 'ollama') {
    throw new Error('Only Ollama embeddings are supported for RAG indexing')
  }

  const nested = config?.ollama || {}
  const model = config?.model || nested.model || DEFAULT_OLLAMA_EMBEDDING_CONFIG.model
  const baseUrl = config?.baseUrl || nested.baseUrl || DEFAULT_OLLAMA_EMBEDDING_CONFIG.baseUrl

  return {
    interfaceType: 'ollama',
    model,
    baseUrl,
  }
}

function parseEmbeddingResponse(data, expectedCount) {
  if (Array.isArray(data.embeddings)) {
    if (expectedCount === 1 && Array.isArray(data.embeddings[0])) {
      return data.embeddings
    }
    return data.embeddings
  }

  if (Array.isArray(data.embedding)) {
    return [data.embedding]
  }

  throw new Error('Ollama embedding response did not include embeddings')
}

function createOllamaEmbeddings(config = null, dependencies = {}) {
  const normalized = normalizeOllamaEmbeddingConfig(config)
  const fetchImpl = dependencies.fetch || globalThis.fetch

  if (!fetchImpl) {
    throw new Error('Global fetch is unavailable for Ollama embeddings')
  }

  async function embed(input) {
    const inputs = Array.isArray(input) ? input : [input]
    const url = `${trimTrailingSlash(normalized.baseUrl)}/api/embed`
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: normalized.model,
        input: Array.isArray(input) ? inputs : input,
      }),
    })

    if (!response.ok) {
      const body = await response.text().catch(() => '')
      throw new Error(
        `Ollama embedding request failed for model ${normalized.model} at ${normalized.baseUrl}: ${response.status} ${body}`.trim()
      )
    }

    const data = await response.json()
    const vectors = parseEmbeddingResponse(data, inputs.length)

    if (vectors.length < inputs.length) {
      throw new Error(`Ollama returned ${vectors.length} embeddings for ${inputs.length} inputs`)
    }

    return vectors
  }

  return {
    config: normalized,
    async embedQuery(text) {
      const vectors = await embed(text)
      return vectors[0]
    },
    async embedDocuments(texts) {
      if (!Array.isArray(texts)) {
        throw new Error('embedDocuments expects an array of strings')
      }
      return embed(texts)
    },
  }
}

module.exports = {
  DEFAULT_OLLAMA_EMBEDDING_CONFIG,
  createOllamaEmbeddings,
  normalizeOllamaEmbeddingConfig,
}
```

- [ ] **Step 5: Run tests to verify GREEN**

Run:

```bash
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run test:embedding
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add package.json electron/embedding/ollamaEmbeddings.js electron/embedding/ollamaEmbeddings.test.js
git commit -m "test: add ollama embedding adapter"
```

---

## Task 2: Migrate Electron Vector Modules To Ollama Adapter

**Files:**
- Modify: `electron/RagVector.js`
- Modify: `electron/noteVector.js`
- Modify: `electron/chatVector.js`
- Modify: `electron/workers/vectorWorker.js`

- [ ] **Step 1: Replace embedding imports**

In `electron/RagVector.js`, `electron/noteVector.js`, and `electron/chatVector.js`, remove these imports:

```js
const { OpenAIEmbeddings } = require("@langchain/openai");
const { OllamaEmbeddings } = require("@langchain/ollama");
const { HuggingFaceTransformersEmbeddings } = require("@langchain/community/embeddings/hf_transformers");
```

Add:

```js
const { createOllamaEmbeddings } = require('./embedding/ollamaEmbeddings');
```

In `electron/workers/vectorWorker.js`, remove:

```js
const { OpenAIEmbeddings } = require("@langchain/openai");
const { OllamaEmbeddings } = require("@langchain/ollama");
const { HuggingFaceTransformersEmbeddings } = require("@langchain/community/embeddings/hf_transformers");
```

Add:

```js
const { createOllamaEmbeddings } = require("../embedding/ollamaEmbeddings");
```

- [ ] **Step 2: Remove transformers environment setup**

In `electron/RagVector.js`, `electron/noteVector.js`, and `electron/chatVector.js`, delete the dynamic `@xenova/transformers` environment setup block inside `initialize()`.

Delete this shape from each file:

```js
const { env } = await import('@xenova/transformers');
const transformersPath = app.isPackaged
  ? path.join(process.resourcesPath, 'transformers')
  : path.join(app.getPath('userData'), 'transformers');

env.localModelPath = transformersPath;
env.cacheDir = transformersPath;
env.allowRemoteModels = false;
env.useFSCache = true;
env.allowLocalModels = true;
```

In `electron/workers/vectorWorker.js`, delete `initializeEnvironment()` entirely and remove the call:

```js
await initializeEnvironment(transformersPath);
```

- [ ] **Step 3: Replace createEmbeddings implementations**

In all four files, replace the existing provider switch implementation with:

```js
function createEmbeddings(embeddingConfig) {
  return createOllamaEmbeddings(embeddingConfig)
}
```

For class methods in `RagVector.js`, `noteVector.js`, and `chatVector.js`, use:

```js
createEmbeddings(embeddingConfig) {
  return createOllamaEmbeddings(embeddingConfig)
}
```

- [ ] **Step 4: Stop passing transformersPath to the worker**

In `electron/RagVector.js`, update worker data from:

```js
const workerData = {
  docs,
  embeddingConfig: this.embeddings.config,
  vectorStoreDirectory: this.vectorStoreDirectory,
  transformersPath: app.isPackaged
    ? path.join(process.resourcesPath, 'transformers')
    : path.join(app.getPath('userData'), 'transformers')
};
```

to:

```js
const workerData = {
  docs,
  embeddingConfig: this.embeddings.config,
  vectorStoreDirectory: this.vectorStoreDirectory,
};
```

In `electron/workers/vectorWorker.js`, update:

```js
const { docs, embeddingConfig, vectorStoreDirectory, transformersPath } = data;
```

to:

```js
const { docs, embeddingConfig, vectorStoreDirectory } = data;
```

- [ ] **Step 5: Run focused tests and import audit**

Run:

```bash
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run test:embedding
rg -n "OpenAIEmbeddings|HuggingFaceTransformersEmbeddings|@xenova/transformers|@langchain/(openai|ollama|community)" electron/RagVector.js electron/noteVector.js electron/chatVector.js electron/workers/vectorWorker.js
```

Expected:

- `test:embedding` passes.
- `rg` returns no matches.

- [ ] **Step 6: Commit**

```bash
git add electron/RagVector.js electron/noteVector.js electron/chatVector.js electron/workers/vectorWorker.js
git commit -m "feat: migrate vector embeddings to ollama"
```

---

## Task 3: Normalize Embedding Profiles To Ollama Only

**Files:**
- Modify: `src/store/globalStore.js`
- Modify: `src/store/settingsStore.js`

- [ ] **Step 1: Update vector store config serialization**

In `src/store/globalStore.js`, replace the `initializeVectorStores()` config construction with:

```js
  async function initializeVectorStores() {
    if (!isVectorStoreInitialized.value) {
      try {
        let serializableConfig = null

        if (currentEmbeddingProfile.value?.interfaceType === 'ollama') {
          serializableConfig = {
            interfaceType: 'ollama',
            model: currentEmbeddingProfile.value.ollama?.model || 'bge-m3',
            baseUrl: currentEmbeddingProfile.value.ollama?.baseUrl || 'http://localhost:11434',
          }
        }

        await window.electronAPI.initializeVectorStores(serializableConfig)
        isVectorStoreInitialized.value = true
      } catch (error) {
        console.error('Vector store initialization failed:', error)
        throw new Error(`Failed to initialize vector stores: ${error.message}`)
      }
    }
  }
```

This intentionally passes `null` when no embedding profile is selected, so Electron uses default Ollama `bge-m3`.

- [ ] **Step 2: Disable legacy non-Ollama embedding profiles**

In `src/store/settingsStore.js`, inside `normalizeProfile(profile)`, after the generation legacy block, add:

```js
    if (
      merged.type === 'embedding' &&
      merged.interfaceType &&
      merged.interfaceType !== 'ollama'
    ) {
      merged.status = 'disabled'
      merged.legacyUnsupported = true
    }
```

- [ ] **Step 3: Prevent selecting unsupported embedding profiles**

In `src/store/settingsStore.js`, update `setCurrentEmbeddingProfile(id)` from:

```js
    if (profile && profile.status === 'enabled') {
```

to:

```js
    if (profile && profile.status === 'enabled' && !profile.legacyUnsupported && profile.interfaceType === 'ollama') {
```

- [ ] **Step 4: Run focused tests**

Run:

```bash
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run test:embedding
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run test:ai-generation
```

Expected: both pass.

- [ ] **Step 5: Commit**

```bash
git add src/store/globalStore.js src/store/settingsStore.js
git commit -m "feat: normalize embedding profiles to ollama"
```

---

## Task 4: Add Ollama-Only Embedding Settings UI

**Files:**
- Modify: `src/components/SettingsComponents/AISettings.vue`

- [ ] **Step 1: Add embedding refs and actions**

In the `storeToRefs(settingsStore)` destructuring, add:

```js
  currentEmbeddingProfileId,
```

In the `settingsStore` action destructuring, add:

```js
  setCurrentEmbeddingProfile,
```

- [ ] **Step 2: Add embedding profile filters and pagination**

After `filteredAutocompleteProfiles`, add:

```js
const filteredEmbeddingProfiles = computed(() => {
  return settingsStore.aiProfiles.filter(profile =>
    profile.type === 'embedding' &&
    Object.values(profile).some(value =>
      String(value).toLowerCase().includes(searchQuery.value.toLowerCase())
    )
  )
})
```

After `paginatedAutocompleteProfiles`, add:

```js
const paginatedEmbeddingProfiles = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  const end = start + pageSize.value
  return filteredEmbeddingProfiles.value.slice(start, end)
})
```

Update `totalProfiles`:

```js
const totalProfiles = computed(() => {
  switch (activeTab.value) {
    case 'chat':
      return filteredChatProfiles.value.length
    case 'autocomplete':
      return filteredAutocompleteProfiles.value.length
    case 'embedding':
      return filteredEmbeddingProfiles.value.length
    default:
      return 0
  }
})
```

- [ ] **Step 3: Add an embedding tab**

Add a third tab after the Autocomplete tab:

```vue
<el-tab-pane label="Embedding模型" name="embedding">
  <div class="search-and-add">
    <el-button
      type="primary"
      circle
      @click="showAddDialog(activeTab)"
      class="add-icon-button"
    >
      <el-icon><Plus /></el-icon>
    </el-button>
    <el-input
      v-model="searchQuery"
      placeholder="搜索Embedding配置"
      prefix-icon="el-icon-search"
      clearable
      class="search-input"
    />
  </div>

  <el-empty
    v-if="filteredEmbeddingProfiles.length === 0"
    description="暂无Embedding配置"
  >
    <el-button type="primary" @click="showAddDialog('embedding')">添加Ollama Embedding配置</el-button>
  </el-empty>

  <el-table
    v-else
    :data="paginatedEmbeddingProfiles"
    style="width: 100%"
    :max-height="tableMaxHeight"
    :header-cell-style="{ background: '#ffffff', color: '#37352f', fontWeight: 'bold' }"
  >
    <el-table-column prop="interfaceType" label="接口类型" />
    <el-table-column prop="provider" label="提供商" />
    <el-table-column label="模型">
      <template #default="{ row }">
        {{ getModelName(row) }}
      </template>
    </el-table-column>
    <el-table-column prop="status" label="状态">
      <template #default="{ row }">
        <el-tag :type="row.status === 'enabled' ? 'success' : 'info'">
          {{ row.status === 'enabled' ? '已启用' : '已禁用' }}
        </el-tag>
      </template>
    </el-table-column>
    <el-table-column label="当前使用">
      <template #default="{ row }">
        <div class="radio-wrapper">
          <el-radio
            v-model="currentEmbeddingProfileId"
            :label="row.id"
            :disabled="row.status !== 'enabled' || row.legacyUnsupported"
            @change="() => setCurrentEmbeddingProfileWrapper(row.id)"
          >
            {{ currentEmbeddingProfileId === row.id ? '使用中' : '选择' }}
          </el-radio>
        </div>
      </template>
    </el-table-column>
    <el-table-column label="操作" width="240">
      <template #default="{ row }">
        <div class="action-buttons">
          <el-button plain size="small" @click="editProfile(row)" class="action-button edit-button">
            编辑
          </el-button>
          <el-button
            plain
            size="small"
            @click="toggleProfileStatus(row)"
            :disabled="currentEmbeddingProfileId === row.id || row.legacyUnsupported"
            class="action-button toggle-button"
          >
            {{ row.status === 'enabled' ? '禁用' : '启用' }}
          </el-button>
          <el-button
            plain
            size="small"
            @click="deleteProfile(row.id)"
            :disabled="currentEmbeddingProfileId === row.id"
            class="action-button delete-button"
          >
            删除
          </el-button>
        </div>
      </template>
    </el-table-column>
  </el-table>
</el-tab-pane>
```

- [ ] **Step 4: Make provider radio options type-aware**

Replace the interface type radio group with:

```vue
<el-radio-group v-model="currentProfile.interfaceType">
  <template v-if="currentProfile.type === 'embedding'">
    <el-radio :value="'ollama'">Ollama</el-radio>
  </template>
  <template v-else>
    <el-radio :value="'openaiCompatible'">OpenAI Compatible</el-radio>
    <el-radio :value="'anthropic'">Anthropic</el-radio>
  </template>
</el-radio-group>
```

- [ ] **Step 5: Add Ollama embedding required form**

Inside the required section, after the Anthropic template, add:

```vue
<template v-if="currentProfile.interfaceType === 'ollama'">
  <el-form-item label="Embedding模型" prop="ollama.model" required>
    <el-input
      v-model="currentProfile.ollama.model"
      placeholder="例如: bge-m3, nomic-embed-text"
    />
    <div class="form-item-tip">请先运行：ollama pull bge-m3</div>
  </el-form-item>
  <el-form-item label="Ollama URL" prop="ollama.baseUrl" required>
    <el-input
      v-model="currentProfile.ollama.baseUrl"
      placeholder="例如: http://localhost:11434"
    />
  </el-form-item>
</template>
```

Update optional generation settings wrapper from:

```vue
<div class="optional-section" v-if="currentProfile.interfaceType">
```

to:

```vue
<div class="optional-section" v-if="currentProfile.interfaceType && currentProfile.type !== 'embedding'">
```

- [ ] **Step 6: Add form rules and defaults**

In `formRules`, add:

```js
'ollama.model': [{ required: true, message: '请输入Ollama Embedding模型', trigger: 'blur' }],
'ollama.baseUrl': [{ required: true, message: '请输入Ollama URL', trigger: 'blur' }],
```

In `showAddDialog(type)`, initialize embedding profiles with Ollama defaults:

```js
const isEmbedding = type === 'embedding'

currentProfile.value = reactive({
  type,
  interfaceType: isEmbedding ? 'ollama' : '',
  provider: isEmbedding ? 'bge-m3' : '',
  status: 'enabled',
  ...
  ollama: {
    model: isEmbedding ? 'bge-m3' : '',
    baseUrl: 'http://localhost:11434'
  }
})
```

- [ ] **Step 7: Update save and display logic**

In `saveProfile()`, add provider default:

```js
case 'ollama':
  profileToSave.provider = profileToSave.ollama.model
  break
```

In `getModelName(profile)`, add:

```js
case 'ollama':
  return profile.ollama?.model || '未设置'
```

Add a wrapper for selecting embedding profiles:

```js
const setCurrentEmbeddingProfileWrapper = async (id) => {
  const profile = aiProfiles.value.find(p => p.id === id && p.type === 'embedding')
  if (!profile || profile.status !== 'enabled' || profile.legacyUnsupported || profile.interfaceType !== 'ollama') {
    ElMessage.warning('只能选择启用的Ollama Embedding配置')
    return
  }

  setCurrentEmbeddingProfile(id)
  ElMessage.success('当前使用的Embedding配置已更新')
}
```

- [ ] **Step 8: Run build verification**

Run:

```bash
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run test:embedding
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run test:ai-generation
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run build
```

Expected: all pass.

- [ ] **Step 9: Commit**

```bash
git add src/components/SettingsComponents/AISettings.vue
git commit -m "feat: add ollama embedding settings"
```

---

## Task 5: Remove Legacy Embedding Dependencies

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`

- [ ] **Step 1: Run import audit**

Run:

```bash
rg -n "@langchain/openai|@langchain/community|@langchain/core|@langchain/ollama|from ['\\\"]langchain|require\\(['\\\"]langchain|@xenova/transformers|OpenAIEmbeddings|OllamaEmbeddings|HuggingFaceTransformersEmbeddings" src electron package.json
```

Expected: matches only in `package.json` before dependency removal.

- [ ] **Step 2: Remove unused dependencies**

Run:

```bash
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm uninstall @langchain/openai @langchain/community @langchain/core @langchain/ollama langchain @xenova/transformers
```

Expected: `package.json` and `package-lock.json` update.

- [ ] **Step 3: Run tests and build**

Run:

```bash
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run test:embedding
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run test:ai-generation
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run build
```

Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: remove legacy embedding dependencies"
```

---

## Task 6: Final Verification And Import Audit

**Files:**
- No file changes expected unless verification exposes defects.

- [ ] **Step 1: Run all focused tests**

Run:

```bash
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run test:embedding
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run test:ai-generation
```

Expected: all tests pass.

- [ ] **Step 2: Run production build**

Run:

```bash
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run build
```

Expected: build passes.

- [ ] **Step 3: Run final import audit**

Run:

```bash
rg -n "@langchain|langchain|@xenova/transformers|OpenAIEmbeddings|OllamaEmbeddings|HuggingFaceTransformersEmbeddings" src electron package.json
```

Expected: no matches.

Run:

```bash
rg -n "interfaceType === 'openai'|interfaceType === 'huggingface'|case 'openai'|case 'huggingface'" src/store src/components electron
```

Expected: no matches in embedding paths. Generation legacy handling for `openai -> openaiCompatible` may remain in `electron/aiGeneration/profileAdapters.js` and `src/store/settingsStore.js`.

- [ ] **Step 4: Optional manual verification with local Ollama**

If Ollama is available locally, run:

```bash
ollama pull bge-m3
```

Then start the app and verify:

```bash
/Users/zhaoxiwei/.nvm/versions/node/v23.6.0/bin/npm run electron:dev
```

Manual checks:

- Create an Embedding profile with `model=bge-m3` and `baseUrl=http://localhost:11434`.
- Select it as current embedding profile.
- Add a note to the RAG vector store.
- Run a RAG query against that note.

Expected: vector indexing and query retrieval complete without OpenAI/HuggingFace configuration.

- [ ] **Step 5: Commit verification fixes if required**

If verification required code fixes:

```bash
git add electron/embedding electron/RagVector.js electron/noteVector.js electron/chatVector.js electron/workers/vectorWorker.js src/store/globalStore.js src/store/settingsStore.js src/components/SettingsComponents/AISettings.vue package.json package-lock.json
git commit -m "fix: complete ollama embedding migration verification"
```

If no fixes were required, do not create an empty commit.

## Self-Review Checklist

- [ ] Electron vector modules use only `createOllamaEmbeddings`.
- [ ] The worker uses only `createOllamaEmbeddings`.
- [ ] Missing embedding config defaults to Ollama `bge-m3`.
- [ ] Non-Ollama embedding config fails fast.
- [ ] New embedding profile UI only creates Ollama profiles.
- [ ] Legacy non-Ollama embedding profiles are disabled.
- [ ] Generation remains OpenAI-compatible / Anthropic.
- [ ] LangChain and `@xenova/transformers` imports are gone.
- [ ] `test:embedding`, `test:ai-generation`, and `build` pass.
