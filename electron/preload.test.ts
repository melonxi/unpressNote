const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const typescript = require('typescript')
const vm = require('node:vm')

function loadPreload() {
  const subscriptions = []
  const removedListeners = []
  const invocations = []
  let exposedApi = null

  const contextBridge = {
    exposeInMainWorld(name, value) {
      assert.equal(name, 'electronAPI')
      exposedApi = value
    },
  }

  const ipcRenderer = {
    invoke(channel, ...args) {
      invocations.push({ channel, args })
      return Promise.resolve({ requestId: args[0]?.requestId ?? null })
    },
    on(channel, listener) {
      subscriptions.push({ channel, listener })
      return ipcRenderer
    },
    removeListener(channel, listener) {
      removedListeners.push({ channel, listener })
      return ipcRenderer
    },
  }

  const source = fs.readFileSync(path.join(__dirname, 'preload.ts'), 'utf8')
  const compiled = typescript.transpileModule(source, {
    compilerOptions: {
      module: typescript.ModuleKind.CommonJS,
      target: typescript.ScriptTarget.ES2022,
    },
  }).outputText
  vm.runInNewContext(compiled, {
    console,
    contextBridge,
    document: {
      getElementById() {
        return null
      },
    },
    process: { versions: { chrome: '1', node: '1', electron: '1' } },
    exports: {},
    module: { exports: {} },
    require(moduleName) {
      assert.equal(moduleName, 'electron')
      return { contextBridge, ipcRenderer }
    },
    window: {
      addEventListener() {},
    },
  }, { filename: path.join(__dirname, 'preload.ts') })

  return { exposedApi, invocations, removedListeners, subscriptions }
}

test('preload forwards AI stream events and unsubscribes the original Electron listener', async () => {
  const { exposedApi, invocations, removedListeners, subscriptions } = loadPreload()
  const received = []

  const unsubscribe = exposedApi.aiGeneration.onChunk((payload) => received.push(payload))
  assert.equal(subscriptions.length, 1)
  assert.equal(subscriptions[0].channel, 'aiGeneration:chunk')

  const chunk = { requestId: 'ai_1', token: 'hello' }
  subscriptions[0].listener({}, chunk)
  assert.deepEqual(received, [chunk])

  unsubscribe()
  assert.deepEqual(removedListeners, [{
    channel: 'aiGeneration:chunk',
    listener: subscriptions[0].listener,
  }])

  await exposedApi.aiGeneration.stream({
    requestId: 'ai_1',
    messages: [{ role: 'user', content: 'Hello' }],
  })
  assert.deepEqual(invocations, [{
    channel: 'aiGeneration:stream',
    args: [{
      requestId: 'ai_1',
      messages: [{ role: 'user', content: 'Hello' }],
    }],
  }])
})

test('preload ignores a null web-clip progress listener', () => {
  const { exposedApi, subscriptions } = loadPreload()

  exposedApi.onClipProgress(null)

  assert.equal(subscriptions.some(({ channel }) => channel === 'clip-progress'), false)
})

test('preload replaces and clears the vector processing status listener', () => {
  const { exposedApi, removedListeners, subscriptions } = loadPreload()
  const first = () => {}
  const second = () => {}

  exposedApi.onVectorProcessingStatus(first)
  assert.deepEqual(subscriptions, [{
    channel: 'vectorProcessingStatus',
    listener: first,
  }])

  exposedApi.onVectorProcessingStatus(second)
  assert.deepEqual(removedListeners, [{
    channel: 'vectorProcessingStatus',
    listener: first,
  }])
  assert.deepEqual(subscriptions[1], {
    channel: 'vectorProcessingStatus',
    listener: second,
  })

  exposedApi.onVectorProcessingStatus(null)
  assert.deepEqual(removedListeners[1], {
    channel: 'vectorProcessingStatus',
    listener: second,
  })
})
