# Vercel AI SDK Chat Generation Migration Design

## Status

Approved for spec writing on 2026-05-06.

## Goal

Migrate the application's chat and text generation infrastructure to Vercel AI SDK while narrowing supported generation providers to OpenAI-compatible APIs and Anthropic.

This design intentionally does not migrate embeddings, vector indexing, LanceDB retrieval, reranking, or RAG chunking. Those areas remain separate work so generation infrastructure can stabilize before RAG quality work begins.

## Current State

The current generation code is spread across Pinia stores:

- `src/store/aiChatStore.js` imports `openai`, `ollama/browser`, and `AzureOpenAI`, then branches manually by `interfaceType`.
- `src/store/docChatStore.js` repeats similar OpenAI, Azure OpenAI, and Ollama streaming logic, and also uses LangChain chat models for one RAG chat path.
- `src/store/noteOverviewStore.js` and `src/store/tagStore.js` generate summaries, flashcards, and tags indirectly through `aiChatStore.singleTurnConversation()`.
- `src/components/SettingsComponents/AISettings.vue` exposes OpenAI, Azure OpenAI, and Ollama profile forms.
- `src/store/settingsStore.js` persists profile shapes that include `openai`, `azureOpenai`, `ollama`, and `huggingface` sections.

The result is duplicated streaming code, duplicated provider validation, and old provider branches in the generation path.

## Non-Goals

- Do not migrate `electron/RagVector.js`, `electron/noteVector.js`, `electron/chatVector.js`, or `electron/workers/vectorWorker.js`.
- Do not remove Ollama support from embedding profiles in this migration.
- Do not rewrite RAG retrieval, chunking, reranking, citation, or evaluation logic.
- Do not introduce Vercel AI Gateway as a required dependency.
- Do not add LangGraph or agent orchestration.
- Do not change the persisted chat history schema unless needed for provider profile migration.

## Supported Generation Providers

The migrated generation layer supports exactly two provider families:

1. `openaiCompatible`
   - Used for OpenAI and OpenAI-compatible endpoints.
   - Covers common domestic model providers that expose OpenAI-compatible Chat Completions style APIs.
   - Config fields: `model`, `baseURL`, `apiKey`.

2. `anthropic`
   - Used for Anthropic Claude through the official AI SDK Anthropic provider.
   - Config fields: `model`, `apiKey`, optional `baseURL`.

Azure OpenAI and Ollama are removed from the chat/generation profile UI and generation dispatch. Existing saved Azure/Ollama chat and autocomplete profiles should be treated as unsupported legacy profiles after migration.

## Dependencies

Add these runtime dependencies using the current npm registry versions checked on 2026-05-06:

```json
{
  "ai": "^6.0.175",
  "@ai-sdk/openai-compatible": "^2.0.46",
  "@ai-sdk/anthropic": "^3.0.75"
}
```

Remove generation-only dependencies after no generation code imports them:

```json
{
  "openai": "remove only if embeddings and non-generation code no longer require it",
  "ollama": "remove only if embeddings and non-generation code no longer require it",
  "@langchain/openai": "keep for embedding code until a separate embedding migration",
  "@langchain/ollama": "keep for embedding code until a separate embedding migration"
}
```

Because the vector modules still import LangChain embedding classes, LangChain packages are not removed in this migration.

## Proposed Architecture

Create the provider execution service in Electron main process and expose a small renderer adapter through preload IPC.

Suggested files:

- `electron/aiGeneration/profileAdapters.js`
- `electron/aiGeneration/modelOptions.js`
- `electron/aiGeneration/generationClient.js`
- `electron/aiGeneration/index.js`
- `src/services/aiGeneration/ipcClient.js`
- `src/services/aiGeneration/index.js`

The stores should no longer know how to construct provider clients. They should call the renderer adapter with:

- a profile object
- normalized chat messages
- optional generation settings
- an `AbortSignal`
- an optional `onToken` callback

The service returns one normalized result shape:

```js
{
  text: string,
  usage: {
    promptTokens: number | null,
    completionTokens: number | null,
    totalTokens: number | null,
    raw: object | null
  },
  finishReason: string | null,
  provider: 'openaiCompatible' | 'anthropic',
  model: string
}
```

For backward compatibility with existing stores, a thin compatibility wrapper may return:

```js
{
  fullContent: result.text,
  usageInfo: {
    prompt_tokens: result.usage.promptTokens,
    completion_tokens: result.usage.completionTokens,
    total_tokens: result.usage.totalTokens
  }
}
```

This keeps the first implementation small while allowing the stores to move to the normalized result in a separate cleanup task.

## Provider Construction

For OpenAI-compatible profiles, use Vercel AI SDK's OpenAI-compatible provider:

```js
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'

const provider = createOpenAICompatible({
  name: profile.provider || 'openai-compatible',
  apiKey: profile.openaiCompatible.apiKey,
  baseURL: profile.openaiCompatible.baseURL
})

const model = provider.chatModel(profile.openaiCompatible.model)
```

For Anthropic profiles, use the official Anthropic provider:

```js
import { createAnthropic } from '@ai-sdk/anthropic'

const provider = createAnthropic({
  apiKey: profile.anthropic.apiKey,
  baseURL: profile.anthropic.baseURL || undefined
})

const model = provider(profile.anthropic.model)
```

The design follows Vercel AI SDK's documented provider model:

- OpenAI-compatible providers use `createOpenAICompatible`.
- Anthropic can be used through `@ai-sdk/anthropic`.
- Text generation uses `generateText`.
- Interactive streaming uses `streamText`.

Reference links:

- https://ai-sdk.dev/providers/openai-compatible-providers
- https://ai-sdk.dev/docs/ai-sdk-core/generating-text
- https://ai-sdk.dev/providers/ai-sdk-providers/anthropic

## Generation API

The renderer adapter should expose two core functions.

```js
export async function streamChatCompletion({
  profile,
  messages,
  options = {},
  signal,
  onToken
}) {
  // Uses Electron IPC internally. Electron main uses streamText.
}
```

```js
export async function generateChatCompletion({
  profile,
  messages,
  options = {},
  signal
}) {
  // Uses Electron IPC internally. Electron main uses generateText.
}
```

`streamChatCompletion()` is used for visible chat and document chat responses.

`generateChatCompletion()` is used for non-interactive generation such as titles, summaries, tags, flashcards, and autocomplete when streaming is not required.

## Model Options Mapping

Map current `modelOptions` conservatively:

- `max_tokens` -> `maxOutputTokens`
- `temperature` -> `temperature`
- `top_p` -> `topP`
- `presence_penalty` -> `presencePenalty` when supported
- `frequency_penalty` -> `frequencyPenalty` when supported
- `stop` -> `stopSequences`
- `response_format.type === 'json_object'` -> keep prompt-based JSON in this migration; move to AI SDK structured output in a separate structured-output spec.
- `n` -> unsupported in first migration; force one generation.
- `stream` -> ignored by service callers, since callers choose streaming or non-streaming function explicitly.

Unsupported options should be dropped with a development warning rather than passed blindly to providers.

## Profile Shape

Introduce generation profile fields:

```js
{
  interfaceType: 'openaiCompatible',
  provider: 'DeepSeek',
  type: 'chat',
  openaiCompatible: {
    model: 'deepseek-chat',
    baseURL: 'https://api.deepseek.com/v1',
    apiKey: ''
  },
  modelOptions: {}
}
```

```js
{
  interfaceType: 'anthropic',
  provider: 'Anthropic',
  type: 'chat',
  anthropic: {
    model: 'claude-sonnet-4-5',
    apiKey: '',
    baseURL: ''
  },
  modelOptions: {}
}
```

Autocomplete profiles use the same provider fields and `type: 'autocomplete'`.

Embedding and ranker profiles are out of scope and keep their existing fields.

## Legacy Profile Handling

On load, `settingsStore` should classify existing profiles:

- `interfaceType === 'openai'` becomes `openaiCompatible` by copying `openai.model`, `openai.baseURL`, and `openai.apiKey`.
- `interfaceType === 'azureOpenai'` is marked `status: 'disabled'` and gets `legacyUnsupported: true`.
- `interfaceType === 'ollama'` is marked `status: 'disabled'` and gets `legacyUnsupported: true`.
- Existing `embedding` profiles are not migrated by this chat generation spec.

The UI should not allow selecting disabled unsupported legacy chat or autocomplete profiles. It should allow deleting them.

## UI Changes

`src/components/SettingsComponents/AISettings.vue` should:

- Replace interface type radios with `OpenAI Compatible` and `Anthropic`.
- Remove Azure OpenAI form fields.
- Remove Ollama form fields.
- Add Anthropic model, API key, and optional base URL fields.
- Rename OpenAI form copy to OpenAI Compatible where appropriate.
- Keep `baseURL` visible and required for OpenAI-compatible profiles.
- Keep `apiKey` required for both supported provider types.
- Keep existing model option controls, with labels adjusted only where option support is known.

Status and profile selection behavior should remain the same, except unsupported legacy profiles cannot be selected.

## Store Changes

`src/store/aiChatStore.js` should:

- Remove direct imports of `openai`, `AzureOpenAI`, and `ollama/browser`.
- Remove provider-specific request functions.
- Keep `sendChatRequest(messages, onChunk, signal, options)` as a store-level API for existing consumers.
- Implement `sendChatRequest()` by delegating to `streamChatCompletion()`.
- Implement `singleTurnConversation()` by delegating to `generateChatCompletion()` unless a caller supplies `onChunk`.
- Implement `getFIMCompletion()` through `generateChatCompletion()` using `currentAutocompleteProfile`.

`src/store/docChatStore.js` should:

- Remove direct imports of `openai`, `AzureOpenAI`, `ollama/browser`, `ChatOpenAI`, and `ChatOllama`.
- Remove provider-specific request functions.
- Keep the existing RAG retrieval step unchanged.
- Keep `sendChatRequest(messages, onChunk, signal, options)` as a local API and delegate to the generation service.
- Replace `sendRagChatMessage()` LangChain model construction with the generation service.

`src/store/noteOverviewStore.js` and `src/store/tagStore.js` should not need direct changes beyond behavior inherited from `aiChatStore.singleTurnConversation()`.

## Electron IPC

The existing Electron proxy exists mainly to route browser-side OpenAI SDK requests through a local server and custom `x-target-url` header.

The migrated generation layer should not rely on that proxy for new generation calls. Provider calls should happen in Electron main process, where AI SDK providers can call OpenAI-compatible and Anthropic endpoints without browser CORS issues and without exposing provider API keys to renderer code beyond the existing profile data flow.

IPC shape:

- `aiGeneration:generate`: request/response for non-streaming generation.
- `aiGeneration:stream`: starts a streaming request and returns a `requestId`.
- `aiGeneration:abort`: aborts an active streaming request by `requestId`.
- `aiGeneration:chunk`: main-to-renderer event for token deltas.
- `aiGeneration:done`: main-to-renderer event with final result and usage.
- `aiGeneration:error`: main-to-renderer event with normalized error details.

`electron/preload.js` should expose a narrow `aiGeneration` API instead of exposing generic IPC primitives.

## Error Handling

The generation service should normalize errors into messages suitable for store-level UI handling:

- Missing profile
- Unsupported legacy profile
- Missing API key
- Missing model
- Missing OpenAI-compatible base URL
- Network or provider error
- User abort

Abort should return the partial text accumulated so far when possible.

## Streaming And Pause

`docChatStore` currently has an `isPaused` loop around streaming chunks. Preserve pause behavior in `docChatStore` by buffering service tokens in the store while paused. The generation service should stay simple and only honor `AbortSignal`.

`aiChatStore` does not currently expose pause behavior and only needs abort handling.

## Testing Strategy

Add focused tests around the new generation service before wiring all stores:

1. Profile adapter test: OpenAI-compatible profile builds the right provider model and validates required fields.
2. Profile adapter test: Anthropic profile builds the right provider model and validates required fields.
3. Option mapping test: current `modelOptions` map to AI SDK option names and unsupported options are dropped.
4. Streaming test: mocked `streamText().textStream` emits tokens and `onToken` receives them in order.
5. Abort test: abort stops token accumulation and returns partial text.
6. Store compatibility test: `sendChatRequest()` returns `{ fullContent, usageInfo }`.
7. Legacy profile test: Azure and Ollama chat/autocomplete profiles are disabled and cannot be selected.

Manual verification should cover:

- Normal AI chat streaming.
- Document chat streaming.
- RAG-enabled document chat where retrieval still runs before generation.
- Chat summary and title generation.
- Note summary generation.
- Flashcard generation.
- Suggested tag generation.
- Autocomplete generation.
- Anthropic profile generation.
- OpenAI-compatible profile generation with a non-OpenAI base URL.
- Aborting an in-progress generation.

## Build Baseline Note

The isolated worktree could not establish a clean `vite build` baseline because this macOS environment lacks a usable `npm` command, and the reused dependency directory is missing Rollup's macOS arm64 optional native package `@rollup/rollup-darwin-arm64`.

This is consistent with a repository whose dependencies were installed on a different platform such as Windows. Before implementation verification, run a clean macOS dependency install from the worktree or main checkout.

Suggested command once `npm` is available:

```bash
npm install
npm run build
```

Do not treat the current Rollup optional dependency error as a source-level failure in this migration spec.

## Rollout Plan

The implementation should be staged:

1. Add AI SDK dependencies and Electron generation service tests.
2. Implement profile normalization and option mapping.
3. Migrate `aiChatStore.js`.
4. Migrate `docChatStore.js`.
5. Update settings UI and profile persistence.
6. Add preload IPC adapter and renderer service wrapper.
7. Remove generation-only provider imports.
8. Run build and manual generation checks on macOS after clean dependency installation.

## Acceptance Criteria

- New chat and autocomplete profiles can only be created for OpenAI-compatible or Anthropic generation providers.
- Existing OpenAI chat/autocomplete profiles migrate to OpenAI-compatible profiles.
- Existing Azure and Ollama chat/autocomplete profiles are disabled as unsupported legacy profiles.
- Normal chat generation streams through Vercel AI SDK.
- Document chat generation streams through Vercel AI SDK.
- RAG-enabled document chat still retrieves existing LanceDB context and uses Vercel AI SDK for the final answer generation.
- Summary, title, flashcard, tag, and autocomplete generation continue to work through the unified generation service.
- No generation path imports `openai`, `AzureOpenAI`, `ollama/browser`, `ChatOpenAI`, or `ChatOllama`.
- Provider network calls for generation run through Electron main process IPC, not through renderer-side provider SDK construction.
- Embedding and vector modules remain unchanged by this migration.
- A clean macOS dependency install followed by `npm run build` passes before implementation is considered complete.

## Open Questions Resolved

- Azure OpenAI generation support is removed from this migration.
- Ollama generation support is removed from this migration.
- Anthropic is supported as a first-class provider.
- OpenAI-compatible APIs are the primary path for OpenAI and domestic model providers.
- Embeddings are explicitly out of scope.
