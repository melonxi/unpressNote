# Vercel AI SDK Chat Generation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move chat and text generation to Vercel AI SDK with only OpenAI-compatible and Anthropic generation providers.

**Architecture:** Provider SDK calls live in Electron main process under `electron/aiGeneration/`; renderer stores call a narrow preload IPC wrapper under `src/services/aiGeneration/`. Existing chat stores keep their public APIs while delegating generation to the new service, and settings only allow OpenAI-compatible and Anthropic generation profiles.

**Tech Stack:** Electron IPC, Vue 3, Pinia, Vercel AI SDK Core, `@ai-sdk/openai-compatible`, `@ai-sdk/anthropic`, Node built-in test runner.

---

## Baseline Context

Spec: `docs/superpowers/specs/2026-05-06-vercel-ai-sdk-chat-generation-design.md`

Current branch: `codex/vercel-ai-sdk-spec`

Known environment issue: this macOS worktree cannot currently run `npm install` because the shell has no `npm` command, and reusing the main checkout's `node_modules` fails `vite build` because Rollup's macOS arm64 optional dependency is missing. Do not treat that Rollup error as a source failure. Once `npm` is available on macOS, run `npm install` before build verification.

## File Structure

Create:

- `electron/aiGeneration/modelOptions.js`: maps stored model options to AI SDK settings and normalizes usage.
- `electron/aiGeneration/profileAdapters.js`: validates generation profiles and creates AI SDK language models.
- `electron/aiGeneration/generationClient.js`: wraps `generateText` and `streamText`.
- `electron/aiGeneration/ipcHandlers.js`: registers Electron IPC handlers and stream event forwarding.
- `electron/aiGeneration/index.js`: exports registration and generation helpers.
- `src/services/aiGeneration/ipcClient.js`: renderer-side request wrapper around `window.electronAPI.aiGeneration`.
- `src/services/aiGeneration/index.js`: renderer service public API.
- `electron/aiGeneration/*.test.js`: Node unit tests for the Electron-side pure modules.

Modify:

- `package.json`: add AI SDK dependencies and `test:ai-generation` script.
- `electron/main.js`: register AI generation IPC handlers.
- `electron/preload.js`: expose a narrow AI generation API.
- `src/store/settingsStore.js`: normalize profile shapes and disable legacy Azure/Ollama generation profiles.
- `src/components/SettingsComponents/AISettings.vue`: expose only OpenAI-compatible and Anthropic generation profile forms.
- `src/components/AiAreaSubcomponents/AiBarSubcomponents/AiZoneStatusBar.vue`: update model-name display for supported provider types.
- `src/store/aiChatStore.js`: remove generation provider SDK imports and delegate to renderer service.
- `src/store/docChatStore.js`: remove generation provider SDK and LangChain chat imports, keep retrieval unchanged, delegate generation.

Leave unchanged:

- `electron/RagVector.js`
- `electron/noteVector.js`
- `electron/chatVector.js`
- `electron/workers/vectorWorker.js`
- Embedding and vector store behavior

## Task 1: Add Dependencies And Test Script

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Add the AI SDK dependencies**

Edit `package.json` dependencies to include:

```json
"@ai-sdk/anthropic": "^3.0.75",
"@ai-sdk/openai-compatible": "^2.0.46",
"ai": "^6.0.175"
```

Keep `openai`, `ollama`, `@langchain/openai`, and `@langchain/ollama` for now. Later tasks remove generation imports, but vector modules still use LangChain embedding packages.

- [ ] **Step 2: Add a focused test script**

Edit `package.json` scripts to include:

```json
"test:ai-generation": "node --test electron/aiGeneration/*.test.js"
```

The resulting scripts block should include:

```json
"scripts": {
  "dev": "vite",
  "build": "vite build",
  "serve": "vite preview",
  "electron:dev": "concurrently \"vite\" \"wait-on http://localhost:5173 && cross-env NODE_ENV=development electron .\"",
  "electron:build": "cross-env ELECTRON=true vite build && electron-builder",
  "test:ai-generation": "node --test electron/aiGeneration/*.test.js"
}
```

- [ ] **Step 3: Verify dependency installation when npm is available**

Run:

```bash
npm install
```

Expected: `package-lock.json` updates and installs `ai`, `@ai-sdk/openai-compatible`, and `@ai-sdk/anthropic`.

If the shell still reports `npm: command not found`, record the blocker and continue with code edits only after the user provides a working Node/npm environment.

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: add ai sdk generation dependencies"
```

## Task 2: Implement Model Option Mapping

**Files:**
- Create: `electron/aiGeneration/modelOptions.js`
- Test: `electron/aiGeneration/modelOptions.test.js`

- [ ] **Step 1: Write the failing tests**

Create `electron/aiGeneration/modelOptions.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  mapModelOptions,
  normalizeUsage,
} = require('./modelOptions')

test('mapModelOptions converts stored modelOptions to AI SDK settings', () => {
  const result = mapModelOptions({
    max_tokens: 1200,
    temperature: 0.3,
    top_p: 0.9,
    presence_penalty: 0.2,
    frequency_penalty: 0.1,
    stop: ['END'],
    n: 4,
    stream: true,
    response_format: { type: 'json_object' },
  })

  assert.deepEqual(result, {
    maxOutputTokens: 1200,
    temperature: 0.3,
    topP: 0.9,
    presencePenalty: 0.2,
    frequencyPenalty: 0.1,
    stopSequences: ['END'],
  })
})

test('mapModelOptions omits empty values', () => {
  const result = mapModelOptions({
    max_tokens: null,
    temperature: undefined,
    top_p: '',
    stop: [],
  })

  assert.deepEqual(result, {})
})

test('normalizeUsage supports AI SDK usage names', () => {
  const usage = normalizeUsage({
    inputTokens: 10,
    outputTokens: 20,
    totalTokens: 30,
    raw: { provider: 'example' },
  })

  assert.deepEqual(usage, {
    promptTokens: 10,
    completionTokens: 20,
    totalTokens: 30,
    raw: { provider: 'example' },
  })
})

test('normalizeUsage supports OpenAI-style usage names', () => {
  const usage = normalizeUsage({
    prompt_tokens: 11,
    completion_tokens: 22,
    total_tokens: 33,
  })

  assert.deepEqual(usage, {
    promptTokens: 11,
    completionTokens: 22,
    totalTokens: 33,
    raw: {
      prompt_tokens: 11,
      completion_tokens: 22,
      total_tokens: 33,
    },
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```bash
npm run test:ai-generation
```

Expected: FAIL because `electron/aiGeneration/modelOptions.js` does not exist.

- [ ] **Step 3: Implement model option mapping**

Create `electron/aiGeneration/modelOptions.js`:

```js
function hasValue(value) {
  return value !== undefined && value !== null && value !== ''
}

function mapModelOptions(modelOptions = {}, overrides = {}) {
  const mapped = {}

  if (hasValue(modelOptions.max_tokens)) {
    mapped.maxOutputTokens = modelOptions.max_tokens
  }
  if (hasValue(modelOptions.temperature)) {
    mapped.temperature = modelOptions.temperature
  }
  if (hasValue(modelOptions.top_p)) {
    mapped.topP = modelOptions.top_p
  }
  if (hasValue(modelOptions.presence_penalty)) {
    mapped.presencePenalty = modelOptions.presence_penalty
  }
  if (hasValue(modelOptions.frequency_penalty)) {
    mapped.frequencyPenalty = modelOptions.frequency_penalty
  }
  if (Array.isArray(modelOptions.stop) && modelOptions.stop.length > 0) {
    mapped.stopSequences = modelOptions.stop
  }

  return {
    ...mapped,
    ...overrides,
  }
}

function normalizeUsage(usage) {
  if (!usage) {
    return {
      promptTokens: null,
      completionTokens: null,
      totalTokens: null,
      raw: null,
    }
  }

  return {
    promptTokens: usage.inputTokens ?? usage.prompt_tokens ?? null,
    completionTokens: usage.outputTokens ?? usage.completion_tokens ?? null,
    totalTokens: usage.totalTokens ?? usage.total_tokens ?? null,
    raw: usage.raw ?? usage,
  }
}

function toOpenAIUsageInfo(usage) {
  const normalized = normalizeUsage(usage)

  return {
    prompt_tokens: normalized.promptTokens,
    completion_tokens: normalized.completionTokens,
    total_tokens: normalized.totalTokens,
  }
}

module.exports = {
  mapModelOptions,
  normalizeUsage,
  toOpenAIUsageInfo,
}
```

- [ ] **Step 4: Run tests**

Run:

```bash
npm run test:ai-generation
```

Expected: PASS for `modelOptions.test.js`.

- [ ] **Step 5: Commit**

```bash
git add electron/aiGeneration/modelOptions.js electron/aiGeneration/modelOptions.test.js
git commit -m "test: add ai generation option mapping"
```

## Task 3: Implement Profile Adapters

**Files:**
- Create: `electron/aiGeneration/profileAdapters.js`
- Test: `electron/aiGeneration/profileAdapters.test.js`

- [ ] **Step 1: Write the failing tests**

Create `electron/aiGeneration/profileAdapters.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  getGenerationProfileConfig,
  validateGenerationProfile,
} = require('./profileAdapters')

test('validateGenerationProfile accepts openaiCompatible profiles', () => {
  const profile = {
    interfaceType: 'openaiCompatible',
    provider: 'DeepSeek',
    openaiCompatible: {
      model: 'deepseek-chat',
      baseURL: 'https://api.deepseek.com/v1',
      apiKey: 'key',
    },
  }

  assert.doesNotThrow(() => validateGenerationProfile(profile))
})

test('validateGenerationProfile accepts legacy openai profiles as openaiCompatible', () => {
  const profile = {
    interfaceType: 'openai',
    provider: 'OpenAI',
    openai: {
      model: 'gpt-4.1',
      baseURL: 'https://api.openai.com/v1',
      apiKey: 'key',
    },
  }

  assert.equal(getGenerationProfileConfig(profile).interfaceType, 'openaiCompatible')
})

test('validateGenerationProfile accepts anthropic profiles', () => {
  const profile = {
    interfaceType: 'anthropic',
    provider: 'Anthropic',
    anthropic: {
      model: 'claude-sonnet-4-5',
      apiKey: 'key',
      baseURL: '',
    },
  }

  assert.doesNotThrow(() => validateGenerationProfile(profile))
})

test('validateGenerationProfile rejects azureOpenai profiles', () => {
  const profile = {
    interfaceType: 'azureOpenai',
    azureOpenai: {
      deployment: 'deployment',
      endpoint: 'https://example.openai.azure.com',
      apiKey: 'key',
    },
  }

  assert.throws(
    () => validateGenerationProfile(profile),
    /Unsupported generation provider/
  )
})

test('validateGenerationProfile rejects ollama profiles', () => {
  const profile = {
    interfaceType: 'ollama',
    ollama: {
      model: 'llama3',
      baseUrl: 'http://localhost:11434',
    },
  }

  assert.throws(
    () => validateGenerationProfile(profile),
    /Unsupported generation provider/
  )
})

test('validateGenerationProfile rejects incomplete openaiCompatible profiles', () => {
  const profile = {
    interfaceType: 'openaiCompatible',
    openaiCompatible: {
      model: '',
      baseURL: '',
      apiKey: '',
    },
  }

  assert.throws(
    () => validateGenerationProfile(profile),
    /model is required/
  )
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```bash
npm run test:ai-generation
```

Expected: FAIL because `profileAdapters.js` does not exist.

- [ ] **Step 3: Implement profile validation and normalization**

Create `electron/aiGeneration/profileAdapters.js`:

```js
function requireField(value, message) {
  if (value === undefined || value === null || value === '') {
    throw new Error(message)
  }
}

function getGenerationProfileConfig(profile) {
  if (!profile) {
    throw new Error('Generation profile is required')
  }

  if (profile.interfaceType === 'openai') {
    return {
      interfaceType: 'openaiCompatible',
      provider: profile.provider || 'OpenAI',
      model: profile.openai?.model,
      baseURL: profile.openai?.baseURL,
      apiKey: profile.openai?.apiKey,
    }
  }

  if (profile.interfaceType === 'openaiCompatible') {
    return {
      interfaceType: 'openaiCompatible',
      provider: profile.provider || 'OpenAI Compatible',
      model: profile.openaiCompatible?.model,
      baseURL: profile.openaiCompatible?.baseURL,
      apiKey: profile.openaiCompatible?.apiKey,
    }
  }

  if (profile.interfaceType === 'anthropic') {
    return {
      interfaceType: 'anthropic',
      provider: profile.provider || 'Anthropic',
      model: profile.anthropic?.model,
      baseURL: profile.anthropic?.baseURL,
      apiKey: profile.anthropic?.apiKey,
    }
  }

  throw new Error(`Unsupported generation provider: ${profile.interfaceType || 'unknown'}`)
}

function validateGenerationProfile(profile) {
  const config = getGenerationProfileConfig(profile)

  requireField(config.model, `${config.interfaceType} model is required`)
  requireField(config.apiKey, `${config.interfaceType} API key is required`)

  if (config.interfaceType === 'openaiCompatible') {
    requireField(config.baseURL, 'openaiCompatible baseURL is required')
  }

  return config
}

async function createLanguageModel(profile, providers = {}) {
  const config = validateGenerationProfile(profile)

  if (config.interfaceType === 'openaiCompatible') {
    const createOpenAICompatible = providers.createOpenAICompatible
      ?? (await import('@ai-sdk/openai-compatible')).createOpenAICompatible

    const provider = createOpenAICompatible({
      name: config.provider || 'openai-compatible',
      apiKey: config.apiKey,
      baseURL: config.baseURL,
    })

    return {
      model: provider.chatModel(config.model),
      config,
    }
  }

  const createAnthropic = providers.createAnthropic
    ?? (await import('@ai-sdk/anthropic')).createAnthropic

  const provider = createAnthropic({
    apiKey: config.apiKey,
    baseURL: config.baseURL || undefined,
  })

  return {
    model: provider(config.model),
    config,
  }
}

module.exports = {
  getGenerationProfileConfig,
  validateGenerationProfile,
  createLanguageModel,
}
```

- [ ] **Step 4: Run tests**

Run:

```bash
npm run test:ai-generation
```

Expected: PASS for `profileAdapters.test.js` and `modelOptions.test.js`.

- [ ] **Step 5: Commit**

```bash
git add electron/aiGeneration/profileAdapters.js electron/aiGeneration/profileAdapters.test.js
git commit -m "test: add ai generation profile adapters"
```

## Task 4: Implement Electron Generation Client

**Files:**
- Create: `electron/aiGeneration/generationClient.js`
- Test: `electron/aiGeneration/generationClient.test.js`

- [ ] **Step 1: Write the failing tests**

Create `electron/aiGeneration/generationClient.test.js`:

```js
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  generateChatCompletion,
  streamChatCompletion,
} = require('./generationClient')

const profile = {
  interfaceType: 'openaiCompatible',
  provider: 'Example',
  openaiCompatible: {
    model: 'example-chat',
    baseURL: 'https://api.example.com/v1',
    apiKey: 'key',
  },
  modelOptions: {
    temperature: 0.2,
  },
}

test('generateChatCompletion normalizes generated text result', async () => {
  const result = await generateChatCompletion({
    profile,
    messages: [{ role: 'user', content: 'hello' }],
    ai: {
      generateText: async (params) => {
        assert.equal(params.messages[0].content, 'hello')
        assert.equal(params.temperature, 0.2)
        return {
          text: 'hi',
          usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
          finishReason: 'stop',
        }
      },
    },
    providers: {
      createOpenAICompatible: () => ({
        chatModel: (modelId) => ({ provider: 'example', modelId }),
      }),
    },
  })

  assert.deepEqual(result, {
    text: 'hi',
    usage: {
      promptTokens: 1,
      completionTokens: 2,
      totalTokens: 3,
      raw: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
    },
    finishReason: 'stop',
    provider: 'openaiCompatible',
    model: 'example-chat',
  })
})

test('streamChatCompletion streams tokens and returns final text', async () => {
  const tokens = []
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: 'hello' }],
    onToken: (token) => tokens.push(token),
    ai: {
      streamText: () => ({
        textStream: ['a', 'b', 'c'],
        usage: Promise.resolve({ inputTokens: 4, outputTokens: 5, totalTokens: 9 }),
        finishReason: Promise.resolve('stop'),
      }),
    },
    providers: {
      createOpenAICompatible: () => ({
        chatModel: (modelId) => ({ provider: 'example', modelId }),
      }),
    },
  })

  assert.deepEqual(tokens, ['a', 'b', 'c'])
  assert.equal(result.text, 'abc')
  assert.equal(result.usage.totalTokens, 9)
})

test('streamChatCompletion returns partial text after abort', async () => {
  const controller = new AbortController()
  const result = await streamChatCompletion({
    profile,
    messages: [{ role: 'user', content: 'hello' }],
    signal: controller.signal,
    onToken: (token) => {
      if (token === 'a') {
        controller.abort()
      }
    },
    ai: {
      streamText: () => ({
        textStream: ['a', 'b'],
        usage: Promise.resolve(null),
        finishReason: Promise.resolve('abort'),
      }),
    },
    providers: {
      createOpenAICompatible: () => ({
        chatModel: (modelId) => ({ provider: 'example', modelId }),
      }),
    },
  })

  assert.equal(result.text, 'a')
  assert.equal(result.finishReason, 'abort')
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run:

```bash
npm run test:ai-generation
```

Expected: FAIL because `generationClient.js` does not exist.

- [ ] **Step 3: Implement generation client**

Create `electron/aiGeneration/generationClient.js`:

```js
const { mapModelOptions, normalizeUsage } = require('./modelOptions')
const { createLanguageModel } = require('./profileAdapters')

async function loadAi(ai) {
  if (ai) {
    return ai
  }
  return import('ai')
}

function buildResult({ text, usage, finishReason, config }) {
  return {
    text,
    usage: normalizeUsage(usage),
    finishReason: finishReason ?? null,
    provider: config.interfaceType,
    model: config.model,
  }
}

async function generateChatCompletion({
  profile,
  messages,
  options = {},
  signal,
  ai,
  providers,
}) {
  const { generateText } = await loadAi(ai)
  const { model, config } = await createLanguageModel(profile, providers)

  const result = await generateText({
    model,
    messages,
    abortSignal: signal,
    ...mapModelOptions(profile.modelOptions, options),
  })

  return buildResult({
    text: result.text || '',
    usage: result.usage,
    finishReason: result.finishReason,
    config,
  })
}

async function streamChatCompletion({
  profile,
  messages,
  options = {},
  signal,
  onToken,
  ai,
  providers,
}) {
  const { streamText } = await loadAi(ai)
  const { model, config } = await createLanguageModel(profile, providers)

  const stream = streamText({
    model,
    messages,
    abortSignal: signal,
    ...mapModelOptions(profile.modelOptions, options),
  })

  let text = ''
  let aborted = false

  for await (const token of stream.textStream) {
    if (signal?.aborted) {
      aborted = true
      break
    }
    text += token
    onToken?.(token)
  }

  const usage = await Promise.resolve(stream.usage).catch(() => null)
  const finishReason = aborted
    ? 'abort'
    : await Promise.resolve(stream.finishReason).catch(() => null)

  return buildResult({
    text,
    usage,
    finishReason,
    config,
  })
}

module.exports = {
  generateChatCompletion,
  streamChatCompletion,
}
```

- [ ] **Step 4: Run tests**

Run:

```bash
npm run test:ai-generation
```

Expected: PASS for generation client, profile adapter, and model option tests.

- [ ] **Step 5: Commit**

```bash
git add electron/aiGeneration/generationClient.js electron/aiGeneration/generationClient.test.js
git commit -m "test: add ai generation client"
```

## Task 5: Add Electron IPC Handlers

**Files:**
- Create: `electron/aiGeneration/ipcHandlers.js`
- Create: `electron/aiGeneration/index.js`
- Modify: `electron/main.js`

- [ ] **Step 1: Create IPC handler module**

Create `electron/aiGeneration/ipcHandlers.js`:

```js
const { generateChatCompletion, streamChatCompletion } = require('./generationClient')

function serializeError(error) {
  return {
    message: error?.message || 'AI generation failed',
    name: error?.name || 'Error',
    stack: error?.stack,
  }
}

function registerAiGenerationIpc(ipcMain) {
  const activeRequests = new Map()

  ipcMain.handle('aiGeneration:generate', async (event, payload) => {
    return generateChatCompletion(payload)
  })

  ipcMain.handle('aiGeneration:stream', async (event, payload) => {
    const requestId = payload.requestId
    const controller = new AbortController()
    activeRequests.set(requestId, controller)

    streamChatCompletion({
      ...payload,
      signal: controller.signal,
      onToken: (token) => {
        event.sender.send('aiGeneration:chunk', { requestId, token })
      },
    })
      .then((result) => {
        event.sender.send('aiGeneration:done', { requestId, result })
      })
      .catch((error) => {
        event.sender.send('aiGeneration:error', {
          requestId,
          error: serializeError(error),
        })
      })
      .finally(() => {
        activeRequests.delete(requestId)
      })

    return { requestId }
  })

  ipcMain.handle('aiGeneration:abort', async (event, requestId) => {
    const controller = activeRequests.get(requestId)
    if (controller) {
      controller.abort()
      activeRequests.delete(requestId)
    }
    return true
  })
}

module.exports = {
  registerAiGenerationIpc,
}
```

- [ ] **Step 2: Create module index**

Create `electron/aiGeneration/index.js`:

```js
const { registerAiGenerationIpc } = require('./ipcHandlers')
const { generateChatCompletion, streamChatCompletion } = require('./generationClient')

module.exports = {
  registerAiGenerationIpc,
  generateChatCompletion,
  streamChatCompletion,
}
```

- [ ] **Step 3: Wire IPC in Electron main**

Modify `electron/main.js` near the other requires:

```js
const { registerAiGenerationIpc } = require('./aiGeneration');
```

Inside `app.whenReady().then(() => { ... })`, after `createWindow();`, add:

```js
  registerAiGenerationIpc(ipcMain);
```

- [ ] **Step 4: Run focused tests**

Run:

```bash
npm run test:ai-generation
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add electron/main.js electron/aiGeneration/ipcHandlers.js electron/aiGeneration/index.js
git commit -m "feat: add ai generation ipc handlers"
```

## Task 6: Add Preload And Renderer IPC Client

**Files:**
- Modify: `electron/preload.js`
- Create: `src/services/aiGeneration/ipcClient.js`
- Create: `src/services/aiGeneration/index.js`

- [ ] **Step 1: Expose narrow preload API**

Modify `electron/preload.js` by adding these methods inside `electronAPI`:

```js
  aiGeneration: {
    generate: (payload) => ipcRenderer.invoke('aiGeneration:generate', payload),
    stream: (payload) => ipcRenderer.invoke('aiGeneration:stream', payload),
    abort: (requestId) => ipcRenderer.invoke('aiGeneration:abort', requestId),
    onChunk: (callback) => {
      const listener = (event, payload) => callback(payload)
      ipcRenderer.on('aiGeneration:chunk', listener)
      return () => ipcRenderer.removeListener('aiGeneration:chunk', listener)
    },
    onDone: (callback) => {
      const listener = (event, payload) => callback(payload)
      ipcRenderer.on('aiGeneration:done', listener)
      return () => ipcRenderer.removeListener('aiGeneration:done', listener)
    },
    onError: (callback) => {
      const listener = (event, payload) => callback(payload)
      ipcRenderer.on('aiGeneration:error', listener)
      return () => ipcRenderer.removeListener('aiGeneration:error', listener)
    },
  },
```

- [ ] **Step 2: Create renderer IPC client**

Create `src/services/aiGeneration/ipcClient.js`:

```js
function createRequestId() {
  return `ai_${Date.now()}_${Math.random().toString(36).slice(2)}`
}

function ensureApi() {
  if (!window.electronAPI?.aiGeneration) {
    throw new Error('AI generation IPC API is unavailable')
  }
  return window.electronAPI.aiGeneration
}

function toUsageInfo(usage) {
  if (!usage) {
    return null
  }

  return {
    prompt_tokens: usage.promptTokens,
    completion_tokens: usage.completionTokens,
    total_tokens: usage.totalTokens,
  }
}

export async function generateChatCompletion(payload) {
  const api = ensureApi()
  const result = await api.generate(payload)

  return {
    ...result,
    fullContent: result.text,
    usageInfo: toUsageInfo(result.usage),
  }
}

export async function streamChatCompletion({
  profile,
  messages,
  options = {},
  signal,
  onToken,
}) {
  const api = ensureApi()
  const requestId = createRequestId()

  return new Promise((resolve, reject) => {
    const cleanupFns = []

    const cleanup = () => {
      cleanupFns.forEach((fn) => fn())
    }

    cleanupFns.push(api.onChunk((payload) => {
      if (payload.requestId === requestId) {
        onToken?.(payload.token)
      }
    }))

    cleanupFns.push(api.onDone((payload) => {
      if (payload.requestId !== requestId) return
      cleanup()
      resolve({
        ...payload.result,
        fullContent: payload.result.text,
        usageInfo: toUsageInfo(payload.result.usage),
      })
    }))

    cleanupFns.push(api.onError((payload) => {
      if (payload.requestId !== requestId) return
      cleanup()
      reject(new Error(payload.error?.message || 'AI generation failed'))
    }))

    if (signal) {
      signal.addEventListener('abort', () => {
        api.abort(requestId)
      }, { once: true })
    }

    api.stream({
      requestId,
      profile,
      messages,
      options,
    }).catch((error) => {
      cleanup()
      reject(error)
    })
  })
}
```

- [ ] **Step 3: Create renderer service index**

Create `src/services/aiGeneration/index.js`:

```js
export {
  generateChatCompletion,
  streamChatCompletion,
} from './ipcClient'
```

- [ ] **Step 4: Run focused tests**

Run:

```bash
npm run test:ai-generation
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add electron/preload.js src/services/aiGeneration
git commit -m "feat: expose ai generation ipc client"
```

## Task 7: Normalize Settings Profiles And Legacy Providers

**Files:**
- Modify: `src/store/settingsStore.js`

- [ ] **Step 1: Add profile template fields**

Modify `profileTemplate` in `src/store/settingsStore.js` to include:

```js
    openaiCompatible: {
      model: '',
      baseURL: '',
      apiKey: '',
    },
    anthropic: {
      model: '',
      apiKey: '',
      baseURL: '',
    },
```

Keep existing `openai`, `azureOpenai`, `ollama`, and `huggingface` fields so older profiles and embedding profiles can still load.

- [ ] **Step 2: Add profile normalization helper**

Add this function above `loadProfiles()`:

```js
  function normalizeProfile(profile) {
    const merged = {
      ...profileTemplate,
      ...profile,
    }

    if ((merged.type === 'chat' || merged.type === 'autocomplete') && merged.interfaceType === 'openai') {
      merged.interfaceType = 'openaiCompatible'
      merged.openaiCompatible = {
        model: merged.openai?.model || '',
        baseURL: merged.openai?.baseURL || '',
        apiKey: merged.openai?.apiKey || '',
      }
    }

    if (
      (merged.type === 'chat' || merged.type === 'autocomplete') &&
      (merged.interfaceType === 'azureOpenai' || merged.interfaceType === 'ollama')
    ) {
      merged.status = 'disabled'
      merged.legacyUnsupported = true
    }

    return merged
  }
```

- [ ] **Step 3: Use normalization when loading profiles**

Replace the `loadProfiles()` map body:

```js
      aiProfiles.value = JSON.parse(storedProfiles).map(profile => ({
        ...profileTemplate,
        ...profile,
        apiKey: profile.apiKey ? decryptApiKey(profile.apiKey) : ''
      }))
```

with:

```js
      aiProfiles.value = JSON.parse(storedProfiles).map(profile => normalizeProfile(profile))
```

Do not change embedding profile selection behavior.

- [ ] **Step 4: Prevent selecting legacy unsupported profiles**

Modify `setCurrentChatProfile(id)`:

```js
    if (profile && profile.status === 'enabled' && !profile.legacyUnsupported) {
```

Modify `setCurrentAutocompleteProfile(id)`:

```js
    if (profile && profile.status === 'enabled' && !profile.legacyUnsupported) {
```

- [ ] **Step 5: Run focused tests**

Run:

```bash
npm run test:ai-generation
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/store/settingsStore.js
git commit -m "feat: normalize generation provider profiles"
```

## Task 8: Update AI Settings UI

**Files:**
- Modify: `src/components/SettingsComponents/AISettings.vue`
- Modify: `src/components/AiAreaSubcomponents/AiBarSubcomponents/AiZoneStatusBar.vue`

- [ ] **Step 1: Replace provider radio options**

In `AISettings.vue`, replace:

```vue
<el-radio :value="'openai'">OpenAI</el-radio>
<el-radio :value="'azureOpenai'">Azure OpenAI</el-radio>
<el-radio :value="'ollama'">Ollama</el-radio>
```

with:

```vue
<el-radio :value="'openaiCompatible'">OpenAI Compatible</el-radio>
<el-radio :value="'anthropic'">Anthropic</el-radio>
```

- [ ] **Step 2: Replace OpenAI form block**

Replace the `currentProfile.interfaceType === 'openai'` required config block with:

```vue
<template v-if="currentProfile.interfaceType === 'openaiCompatible'">
  <el-form-item label="模型" prop="openaiCompatible.model" required>
    <el-input
      v-model="currentProfile.openaiCompatible.model"
      placeholder="例如: gpt-4.1, deepseek-chat, qwen-plus"
    />
  </el-form-item>
  <el-form-item label="基础URL" prop="openaiCompatible.baseURL" required>
    <el-input
      v-model="currentProfile.openaiCompatible.baseURL"
      placeholder="例如: https://api.openai.com/v1"
    />
  </el-form-item>
  <el-form-item label="API密钥" prop="openaiCompatible.apiKey" required>
    <el-input
      v-model="currentProfile.openaiCompatible.apiKey"
      type="password"
      show-password
      placeholder="请输入API密钥"
    />
  </el-form-item>
</template>
```

- [ ] **Step 3: Add Anthropic form block**

Add after the OpenAI-compatible block:

```vue
<template v-if="currentProfile.interfaceType === 'anthropic'">
  <el-form-item label="模型" prop="anthropic.model" required>
    <el-input
      v-model="currentProfile.anthropic.model"
      placeholder="例如: claude-sonnet-4-5"
    />
  </el-form-item>
  <el-form-item label="API密钥" prop="anthropic.apiKey" required>
    <el-input
      v-model="currentProfile.anthropic.apiKey"
      type="password"
      show-password
      placeholder="请输入Anthropic API密钥"
    />
  </el-form-item>
  <el-form-item label="基础URL" prop="anthropic.baseURL">
    <el-input
      v-model="currentProfile.anthropic.baseURL"
      placeholder="选填，用于代理或兼容网关"
    />
  </el-form-item>
</template>
```

- [ ] **Step 4: Remove Azure and Ollama form blocks**

Delete the `currentProfile.interfaceType === 'azureOpenai'` and `currentProfile.interfaceType === 'ollama'` template blocks from `AISettings.vue`.

- [ ] **Step 5: Update form rules**

Replace generation rules:

```js
'ollama.model': [{ required: true, message: '请输入Ollama模型', trigger: 'blur' }],
'ollama.baseUrl': [{ required: true, message: '请输入Ollama基础URL', trigger: 'blur' }],
'openai.model': [{ required: true, message: '请输入OpenAI模型', trigger: 'blur' }],
'openai.baseURL': [{ required: true, message: '请输入OpenAI基础URL', trigger: 'blur' }],
'openai.apiKey': [{ required: true, message: '请输入API密钥', trigger: 'blur' }],
'azureOpenai.deployment': [{ required: true, message: '请输入部署名称', trigger: 'blur' }],
'azureOpenai.endpoint': [{ required: true, message: '请输入终端点', trigger: 'blur' }],
'azureOpenai.apiKey': [{ required: true, message: '请输入API密钥', trigger: 'blur' }],
```

with:

```js
'openaiCompatible.model': [{ required: true, message: '请输入模型', trigger: 'blur' }],
'openaiCompatible.baseURL': [{ required: true, message: '请输入基础URL', trigger: 'blur' }],
'openaiCompatible.apiKey': [{ required: true, message: '请输入API密钥', trigger: 'blur' }],
'anthropic.model': [{ required: true, message: '请输入Anthropic模型', trigger: 'blur' }],
'anthropic.apiKey': [{ required: true, message: '请输入Anthropic API密钥', trigger: 'blur' }],
```

- [ ] **Step 6: Update new profile template in `showAddDialog`**

Add:

```js
    openaiCompatible: {
      model: '',
      baseURL: '',
      apiKey: '',
    },
    anthropic: {
      model: '',
      apiKey: '',
      baseURL: '',
    },
```

Keep old fields only if the same object is shared with embedding profiles; otherwise do not display them.

- [ ] **Step 7: Update provider display logic**

In `saveProfile()`, replace provider default switch cases for generation with:

```js
          case 'openaiCompatible':
            profileToSave.provider = profileToSave.openaiCompatible.model
            break
          case 'anthropic':
            profileToSave.provider = profileToSave.anthropic.model
            break
```

In `getModelName(profile)`, replace generation cases with:

```js
    case 'openaiCompatible':
      return profile.openaiCompatible?.model || '未设置'
    case 'anthropic':
      return profile.anthropic?.model || '未设置'
```

- [ ] **Step 8: Update status bar model display**

In `src/components/AiAreaSubcomponents/AiBarSubcomponents/AiZoneStatusBar.vue`, update the provider switch to handle:

```js
    case 'openaiCompatible':
      return profile.openaiCompatible?.model || '未设置'
    case 'anthropic':
      return profile.anthropic?.model || '未设置'
```

- [ ] **Step 9: Run focused tests**

Run:

```bash
npm run test:ai-generation
```

Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add src/components/SettingsComponents/AISettings.vue src/components/AiAreaSubcomponents/AiBarSubcomponents/AiZoneStatusBar.vue
git commit -m "feat: support openai compatible and anthropic profile UI"
```

## Task 9: Migrate `aiChatStore.js`

**Files:**
- Modify: `src/store/aiChatStore.js`

- [ ] **Step 1: Replace provider SDK imports**

Remove:

```js
import OpenAI from "openai"
import ollama from 'ollama/browser'
import { AzureOpenAI } from "openai"
```

Add:

```js
import { generateChatCompletion, streamChatCompletion } from '@/services/aiGeneration'
```

- [ ] **Step 2: Replace `sendChatRequest` implementation**

Replace the switch-based `sendChatRequest` with:

```js
  const sendChatRequest = async (messages, onChunk, signal, options = {}) => {
    if (!currentChatProfile.value) {
      throw new Error('未选择 AI 配置文件。请在设置中选择一个Chat配置文件')
    }

    const result = await streamChatCompletion({
      profile: currentChatProfile.value,
      messages,
      options,
      signal,
      onToken: (content) => {
        onChunk?.({ choices: [{ delta: { content } }] })
      },
    })

    return {
      fullContent: result.fullContent ?? result.text,
      usageInfo: result.usageInfo,
    }
  }
```

- [ ] **Step 3: Delete provider-specific request functions**

Delete:

- `sendOllamaChatRequest`
- `sendOpenaiChatRequest`
- `sendAzureOpenAIChatRequest`

- [ ] **Step 4: Update `singleTurnConversation` to use non-streaming when no chunk callback is provided**

Inside `singleTurnConversation`, replace the call to `sendChatRequest()` with:

```js
      const result = onChunk
        ? await sendChatRequest(
            messages,
            (chunk) => {
              const content = chunk.choices[0]?.delta?.content || ''
              assistantMessage.content += content
              onChunk(content)
            },
            abortController.value.signal,
            options
          )
        : await generateChatCompletion({
            profile: currentChatProfile.value,
            messages,
            options,
            signal: abortController.value.signal,
          })

      const fullContent = result.fullContent ?? result.text
      const usageInfo = result.usageInfo

      if (!onChunk) {
        assistantMessage.content = fullContent
      }
```

Keep the existing return shape:

```js
      return {
        response: assistantMessage.content,
        usage: usageInfo,
        isComplete: !isInterrupted.value
      }
```

- [ ] **Step 5: Replace `getFIMCompletion` provider switch**

Inside `getFIMCompletion`, remove the switch over `currentAutocompleteProfile.value.interfaceType` and use:

```js
    const result = await generateChatCompletion({
      profile: currentAutocompleteProfile.value,
      messages: [systemPrompt, userPrompt],
      options,
    })

    return {
      choices: [{
        text: result.fullContent ?? result.text,
        index: 0,
        finish_reason: result.finishReason || 'stop'
      }],
      usage: result.usageInfo
    }
```

- [ ] **Step 6: Search for removed imports**

Run:

```bash
rg -n "OpenAI|AzureOpenAI|ollama/browser|sendOllamaChatRequest|sendOpenaiChatRequest|sendAzureOpenAIChatRequest" src/store/aiChatStore.js
```

Expected: no matches.

- [ ] **Step 7: Run focused tests**

Run:

```bash
npm run test:ai-generation
```

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/store/aiChatStore.js
git commit -m "feat: migrate ai chat store to ai sdk generation"
```

## Task 10: Migrate `docChatStore.js`

**Files:**
- Modify: `src/store/docChatStore.js`

- [ ] **Step 1: Replace provider SDK and LangChain chat imports**

Remove:

```js
import { OpenAI, AzureOpenAI } from "openai"
import ollama from 'ollama/browser'
import { ChatOpenAI } from "@langchain/openai"
import { ChatOllama } from "@langchain/ollama"
import { StringOutputParser } from "@langchain/core/output_parsers"
import { ChatPromptTemplate } from "@langchain/core/prompts"
import { RunnableSequence } from "@langchain/core/runnables"
```

Add:

```js
import { generateChatCompletion, streamChatCompletion } from '@/services/aiGeneration'
```

- [ ] **Step 2: Replace `sendChatRequest` implementation**

Replace the switch-based `sendChatRequest` and delete provider-specific functions. New implementation:

```js
  const sendChatRequest = async (messages, onChunk, signal, options = {}) => {
    if (!currentChatProfile.value) {
      throw new Error('未选择 AI 配置文件。请在设置中选择一个配置文件。')
    }

    const result = await streamChatCompletion({
      profile: currentChatProfile.value,
      messages,
      options,
      signal,
      onToken: async (content) => {
        while (isPaused.value && !signal.aborted) {
          await new Promise(resolve => setTimeout(resolve, 100))
        }
        onChunk?.({ choices: [{ delta: { content } }] })
      },
    })

    return {
      fullContent: result.fullContent ?? result.text,
      usageInfo: result.usageInfo,
    }
  }
```

- [ ] **Step 3: Replace `sendRagChatMessage` LangChain chain**

Replace the model construction and `RunnableSequence` code inside `sendRagChatMessage` with:

```js
      const contextResults = await ragStore.performRAG(message)
      const context = Array.isArray(contextResults)
        ? contextResults.map(([doc]) => doc.pageContent).join('\n\n')
        : String(contextResults || '')

      const result = await generateChatCompletion({
        profile: currentChatProfile,
        messages: [
          {
            role: 'system',
            content: '你是一个RAG输出专用的助手，你的目标是融合问题和检索到内容。请根据检索到的上下文回答问题。如果你不知道答案，直接说你不知道。'
          },
          {
            role: 'user',
            content: `Question: ${message}\n\nContext:\n${context}`
          }
        ],
      })

      const response = result.fullContent ?? result.text
```

Keep the existing `ragChatMessages` push behavior.

- [ ] **Step 4: Search for removed imports and functions**

Run:

```bash
rg -n "OpenAI|AzureOpenAI|ollama/browser|ChatOpenAI|ChatOllama|StringOutputParser|ChatPromptTemplate|RunnableSequence|sendOllamaChatRequest|sendAzureOpenAIChatRequest|sendOpenAIChatRequest" src/store/docChatStore.js
```

Expected: no matches.

- [ ] **Step 5: Run focused tests**

Run:

```bash
npm run test:ai-generation
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/store/docChatStore.js
git commit -m "feat: migrate document chat generation to ai sdk"
```

## Task 11: Remove Generation-Only Dependencies And Dead Proxy Usage

**Files:**
- Modify: `package.json`
- Modify: `electron/main.js`
- Possibly modify: `package-lock.json`

- [ ] **Step 1: Check remaining generation imports**

Run:

```bash
rg -n "from \"openai\"|from 'openai'|require\\(['\\\"]openai['\\\"]\\)|ollama/browser|ChatOpenAI|ChatOllama" src electron
```

Expected: matches only in vector embedding modules for LangChain embedding packages, not generation stores.

- [ ] **Step 2: Decide whether `openai` and `ollama` packages can be removed**

Run:

```bash
rg -n "from \"openai\"|from 'openai'|require\\(['\\\"]openai['\\\"]\\)|from \"ollama\"|from 'ollama'|require\\(['\\\"]ollama['\\\"]\\)" src electron backend
```

Expected: no matches after Tasks 9 and 10.

If no matches, remove from `package.json` dependencies:

```json
"openai": "^4.63.0",
"ollama": "^0.5.9"
```

Keep `@langchain/openai` and `@langchain/ollama` because embedding modules still import them.

- [ ] **Step 3: Keep the old proxy only if still used**

Run:

```bash
rg -n "getProxyPort|x-target-url|createProxyServer" src electron
```

If only `electron/main.js` and `electron/preload.js` reference the proxy, remove:

- `express`
- `http-proxy-middleware`
- `cors`
- `createProxyServer()`
- `get-proxy-port` IPC handler
- `getProxyPort` preload API

If other browser features still use the proxy, leave it and add a comment in the commit message explaining why it remains.

- [ ] **Step 4: Run focused tests**

Run:

```bash
npm run test:ai-generation
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json electron/main.js electron/preload.js
git commit -m "chore: remove legacy generation dependencies"
```

## Task 12: Build And Manual Verification

**Files:**
- No required file changes unless verification exposes defects.

- [ ] **Step 1: Install dependencies cleanly on macOS**

Run:

```bash
npm install
```

Expected: `node_modules/@rollup/rollup-darwin-arm64` exists after install.

- [ ] **Step 2: Run focused tests**

Run:

```bash
npm run test:ai-generation
```

Expected: PASS.

- [ ] **Step 3: Run production build**

Run:

```bash
npm run build
```

Expected: PASS.

- [ ] **Step 4: Run Electron development app**

Run:

```bash
npm run electron:dev
```

Expected: Electron opens the app after Vite is ready.

- [ ] **Step 5: Manually verify OpenAI-compatible chat**

Create or select an OpenAI-compatible chat profile with:

```text
interfaceType: openaiCompatible
model: provider-specific chat model
baseURL: provider /v1 endpoint
apiKey: valid key
```

Send a normal AI chat message.

Expected: assistant response streams into the existing chat UI and can be aborted.

- [ ] **Step 6: Manually verify Anthropic chat**

Create or select an Anthropic chat profile with:

```text
interfaceType: anthropic
model: claude-sonnet-4-5
apiKey: valid key
```

Send a normal AI chat message.

Expected: assistant response streams into the existing chat UI and can be aborted.

- [ ] **Step 7: Manually verify document chat and RAG generation**

Open document chat and send:

```text
Summarize the active note in three bullets.
```

Then enable RAG for a note that is already in the knowledge base and send:

```text
What does this note say about the main decision?
```

Expected: document chat streams normally; RAG-enabled chat still retrieves existing LanceDB context and uses the new generation layer for the answer.

- [ ] **Step 8: Manually verify generated helpers**

Verify these flows:

- Chat summary/title generation when switching chats.
- Document chat summary/title generation.
- Note summary generation.
- Flashcard generation.
- Suggested tag generation.
- Autocomplete/FIM generation.

Expected: each flow returns content and preserves the existing UI behavior.

- [ ] **Step 9: Final import audit**

Run:

```bash
rg -n "AzureOpenAI|ollama/browser|ChatOpenAI|ChatOllama|StringOutputParser|ChatPromptTemplate|RunnableSequence" src electron
```

Expected: no matches in generation paths.

Run:

```bash
rg -n "interfaceType === 'azureOpenai'|interfaceType === 'ollama'|case 'azureOpenai'|case 'ollama'" src/store src/components
```

Expected: no matches in chat/autocomplete generation UI or dispatch. Matches in embedding-specific code are acceptable only if they are not used for generation.

- [ ] **Step 10: Commit verification fixes if needed**

If manual verification required code fixes:

```bash
git add package.json package-lock.json electron/main.js electron/preload.js electron/aiGeneration src/services/aiGeneration src/store/aiChatStore.js src/store/docChatStore.js src/store/settingsStore.js src/components/SettingsComponents/AISettings.vue src/components/AiAreaSubcomponents/AiBarSubcomponents/AiZoneStatusBar.vue
git commit -m "fix: complete ai sdk generation migration verification"
```

If no fixes were required, do not create an empty commit.

## Self-Review Checklist

- [ ] Every acceptance criterion in the spec maps to at least one task above.
- [ ] Azure OpenAI and Ollama are removed only from chat/generation, not from embedding internals.
- [ ] Anthropic and OpenAI-compatible providers are both implemented through Vercel AI SDK.
- [ ] Provider network calls run in Electron main process through IPC.
- [ ] Existing store public APIs remain available to UI callers.
- [ ] Manual verification includes RAG final-answer generation without changing retrieval.
