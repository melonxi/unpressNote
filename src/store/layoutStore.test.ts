import assert from 'node:assert/strict'
import test from 'node:test'

import { createPinia, setActivePinia } from 'pinia'

import { PLUGIN_BAR_MIN_WIDTH, SIDEBAR_MIN_WIDTH, useLayoutStore } from './layoutStore'

function createMemoryStorage(): Storage {
  const entries = new Map<string, string>()
  return {
    get length() { return entries.size },
    clear() { entries.clear() },
    getItem(key) { return entries.get(key) ?? null },
    key(index) { return [...entries.keys()][index] ?? null },
    removeItem(key) { entries.delete(key) },
    setItem(key, value) { entries.set(key, String(value)) },
  }
}

function setupStore(seed?: string) {
  const storage = createMemoryStorage()
  if (seed !== undefined) storage.setItem('layoutState', seed)
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  setActivePinia(createPinia())
  return { storage, store: useLayoutStore() }
}

test('缺少持久化数据时回落到默认布局', () => {
  const { store } = setupStore()
  assert.equal(store.sidebarWidth, 300)
  assert.equal(store.pluginBarWidth, 600)
  assert.equal(store.showSidebar, true)
  assert.equal(store.showPluginBar, false)
  assert.equal(store.currentPlugin, 'aiArea')
})

test('读取已持久化的宽度与折叠态', () => {
  const { store } = setupStore(JSON.stringify({
    sidebarWidth: 420,
    pluginBarWidth: 700,
    showSidebar: false,
    currentPlugin: 'noteInfArea',
  }))
  assert.equal(store.sidebarWidth, 420)
  assert.equal(store.pluginBarWidth, 700)
  assert.equal(store.showSidebar, false)
  assert.equal(store.currentPlugin, 'noteInfArea')
  // 未持久化的字段仍取默认值
  assert.equal(store.aiHistoryWidth, 200)
})

test('持久化内容损坏时不抛异常，回落到默认值', () => {
  const { store } = setupStore('{ 这不是 JSON')
  assert.equal(store.sidebarWidth, 300)
  assert.equal(store.showSidebar, true)
})

test('字段类型不符时逐个回落，不污染其他字段', () => {
  const { store } = setupStore(JSON.stringify({ sidebarWidth: '宽一点', pluginBarWidth: 512 }))
  assert.equal(store.sidebarWidth, 300)
  assert.equal(store.pluginBarWidth, 512)
})

test('设置宽度时受最小值与传入上限约束', () => {
  const { store } = setupStore()

  store.setSidebarWidth(50, 1000)
  assert.equal(store.sidebarWidth, SIDEBAR_MIN_WIDTH)

  store.setSidebarWidth(5000, 480)
  assert.equal(store.sidebarWidth, 480)

  store.setPluginBarWidth(10, 1000)
  assert.equal(store.pluginBarWidth, PLUGIN_BAR_MIN_WIDTH)
})

test('收起插件栏时一并收起 AI 历史', () => {
  const { store } = setupStore()

  store.openPluginBar()
  store.toggleAiHistory()
  assert.equal(store.showPluginBar, true)
  assert.equal(store.showAiHistory, true)

  store.togglePluginBar()
  assert.equal(store.showPluginBar, false)
  assert.equal(store.showAiHistory, false)
})

test('openPluginBar 总是切到 AI 面板', () => {
  const { store } = setupStore()
  store.switchPlugin('flashcardsSection')
  store.openPluginBar()
  assert.equal(store.currentPlugin, 'aiArea')
  assert.equal(store.showPluginBar, true)
})

test('容器变窄时把面板宽度收敛到上限内', () => {
  const { store } = setupStore(JSON.stringify({ sidebarWidth: 400, pluginBarWidth: 800 }))
  store.clampToContainer(900)
  assert.equal(store.sidebarWidth, 300)   // 900 / 3
  assert.equal(store.pluginBarWidth, 600) // 900 * 2/3
})
