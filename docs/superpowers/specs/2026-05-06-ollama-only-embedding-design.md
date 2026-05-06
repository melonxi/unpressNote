# Ollama-Only Embedding Design

## Goal

Make the RAG embedding layer fully Ollama-only so the project demonstrates a clear local RAG architecture: Ollama embeddings, LanceDB storage, custom retrieval, and Vercel AI SDK generation.

This change only affects embeddings and vector indexing. Chat and generation stay on the existing Vercel AI SDK path with OpenAI-compatible and Anthropic providers.

## Motivation

The project is not trying to be a product-grade notes app with every provider option. It is a RAG capability demo. A single local embedding backend makes the system easier to explain, test, and reproduce.

Current embedding code supports OpenAI, Ollama, and HuggingFace through LangChain wrappers. That adds provider branching without improving the RAG demo story. The target architecture should show one deliberate embedding path:

```text
TipTap note content
  -> chunking
  -> Ollama embedding
  -> LanceDB
  -> retrieval / rerank / citation later
  -> Vercel AI SDK generation
```

## Scope

In scope:

- Replace all RAG, note-summary, and chat-summary embedding creation with an Ollama-only adapter.
- Remove OpenAI and HuggingFace embedding branches from Electron vector modules.
- Remove `@xenova/transformers` environment setup from embedding paths.
- Make missing embedding config fall back to default Ollama settings.
- Reject non-Ollama embedding configs with a clear error.
- Update renderer settings flow so embedding profiles are Ollama-only.
- Disable legacy non-Ollama embedding profiles on load.
- Remove no-longer-used embedding dependencies after import audit.
- Add focused tests for the Ollama embedding adapter and profile normalization.

Out of scope:

- Changing chat/generation providers.
- Reintroducing Ollama generation.
- Reworking chunking, hybrid search, rerank, citation, or evaluation.
- Migrating storage to SQLite.
- Rebuilding LanceDB indexes automatically after this change.

## Architecture

### Embedding Adapter

Create `electron/embedding/ollamaEmbeddings.js`.

The adapter exposes a small LangChain-compatible surface used by existing vector code:

```js
{
  config,
  embedQuery(text),
  embedDocuments(texts),
}
```

The implementation calls Ollama's HTTP embedding API directly. It should not use LangChain.

Default config:

```js
{
  interfaceType: 'ollama',
  model: 'bge-m3',
  baseUrl: 'http://localhost:11434',
}
```

The adapter should support both Ollama response shapes where practical:

- `/api/embed`: `{ embeddings: [[...]] }`
- `/api/embeddings`: `{ embedding: [...] }`

If Ollama is unavailable, the thrown error should mention the base URL and model so the user can diagnose setup quickly.

### Electron Vector Modules

Update these files to use the adapter:

- `electron/RagVector.js`
- `electron/noteVector.js`
- `electron/chatVector.js`
- `electron/workers/vectorWorker.js`

All four modules should remove:

- `OpenAIEmbeddings`
- `HuggingFaceTransformersEmbeddings`
- `@xenova/transformers` setup
- provider switch statements for `openai` and `huggingface`

`createEmbeddings()` should become deterministic:

```js
createOllamaEmbeddings(embeddingConfig)
```

If `embeddingConfig` is missing, use the default config. If it exists but `interfaceType !== 'ollama'`, throw `Only Ollama embeddings are supported for RAG indexing`.

### Renderer Settings

`src/store/globalStore.js` should serialize only Ollama embedding config:

```js
{
  interfaceType: 'ollama',
  model: profile.ollama.model,
  baseUrl: profile.ollama.baseUrl,
}
```

If no current embedding profile exists, pass `null` and let Electron use the default Ollama config.

`src/store/settingsStore.js` should normalize legacy embedding profiles:

- `embedding + openai`: disabled and `legacyUnsupported = true`
- `embedding + huggingface`: disabled and `legacyUnsupported = true`
- `embedding + ollama`: allowed

Generation profile normalization remains unchanged.

`src/components/SettingsComponents/AISettings.vue` should only allow Ollama when adding or editing embedding profiles. Chat and autocomplete forms remain OpenAI-compatible / Anthropic only.

## Dependency Policy

After code migration and import audit:

- Remove `@langchain/openai` if no longer imported.
- Remove `@langchain/community` if no longer imported.
- Remove `@xenova/transformers` if no longer imported.
- Remove `langchain` if no longer imported.
- Remove `@langchain/ollama` if direct Ollama HTTP embedding replaces it everywhere.
- Keep LanceDB dependencies.

Do not remove packages still needed by unrelated code.

## Error Handling

Embedding initialization should fail fast with actionable messages:

- Non-Ollama profile: `Only Ollama embeddings are supported for RAG indexing`
- Missing model after normalization: use `bge-m3`
- Missing base URL after normalization: use `http://localhost:11434`
- Ollama HTTP failure: include status code or network error message

The UI should make the setup requirement visible: users must run Ollama and pull the embedding model, for example:

```bash
ollama pull bge-m3
```

## Testing

Add focused Node tests:

- `electron/embedding/ollamaEmbeddings.test.js`
  - default config uses `bge-m3` and `http://localhost:11434`
  - non-Ollama config is rejected
  - `embedQuery()` returns a vector from a fake fetch response
  - `embedDocuments()` batches multiple inputs and preserves order
  - Ollama HTTP errors include model/base URL context

Add renderer/store tests only if the project already has a practical test harness for Vue/Pinia stores. If not, keep verification to import audits and build.

Verification commands:

```bash
npm run test:embedding
npm run test:ai-generation
npm run build
```

## Acceptance Criteria

- RAG, note vector, chat vector, and vector worker embeddings all use the new Ollama-only adapter.
- No Electron vector module imports OpenAI, HuggingFace transformers, or LangChain embedding classes.
- New embedding profiles can only be Ollama.
- Legacy OpenAI/HuggingFace embedding profiles cannot be selected.
- Generation remains OpenAI-compatible / Anthropic through Vercel AI SDK.
- Focused embedding tests pass.
- Existing AI generation tests pass.
- Production build passes.
