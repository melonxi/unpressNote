import assert from 'node:assert/strict'
import test from 'node:test'

import { createPinia, setActivePinia } from 'pinia'

import { CHAT_MAX_WIDTH, CHAT_MIN_WIDTH, CONTEXT_MIN_WIDTH, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH, useLayoutStore } from './layoutStore'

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
  assert.equal(store.sidebarWidth, 280)
  assert.equal(store.contextWidth, 280)
  assert.equal(store.chatWidth, 400)
  assert.equal(store.showSidebar, true)
  assert.equal(store.showContext, false)
  assert.equal(store.showChat, false)
})

test('读取已持久化的宽度与折叠态', () => {
  const { store } = setupStore(JSON.stringify({
    sidebarWidth: 360,
    contextWidth: 320,
    chatWidth: 520,
    showSidebar: false,
    showContext: true,
  }))
  assert.equal(store.sidebarWidth, 360)
  assert.equal(store.contextWidth, 320)
  assert.equal(store.chatWidth, 520)
  assert.equal(store.showSidebar, false)
  assert.equal(store.showContext, true)
  // 未持久化的字段仍取默认值
  assert.equal(store.aiHistoryWidth, 200)
})

test('持久化内容损坏时不抛异常，回落到默认值', () => {
  const { store } = setupStore('{ 这不是 JSON')
  assert.equal(store.sidebarWidth, 280)
  assert.equal(store.showSidebar, true)
})

test('字段类型不符时逐个回落，不污染其他字段', () => {
  const { store } = setupStore(JSON.stringify({ sidebarWidth: '宽一点', chatWidth: 512 }))
  assert.equal(store.sidebarWidth, 280)
  assert.equal(store.chatWidth, 512)
})

test('设置宽度时被夹在各自的上下限之间', () => {
  const { store } = setupStore()

  store.setSidebarWidth(50)
  assert.equal(store.sidebarWidth, SIDEBAR_MIN_WIDTH)

  store.setSidebarWidth(5000)
  assert.equal(store.sidebarWidth, SIDEBAR_MAX_WIDTH)

  store.setContextWidth(10)
  assert.equal(store.contextWidth, CONTEXT_MIN_WIDTH)

  store.setChatWidth(10)
  assert.equal(store.chatWidth, CHAT_MIN_WIDTH)

  store.setChatWidth(9999)
  assert.equal(store.chatWidth, CHAT_MAX_WIDTH)
})

test('收起对话栏时一并收起 AI 历史', () => {
  const { store } = setupStore()

  store.openChat()
  store.toggleAiHistory()
  assert.equal(store.showChat, true)
  assert.equal(store.showAiHistory, true)

  store.toggleChat()
  assert.equal(store.showChat, false)
  assert.equal(store.showAiHistory, false)
})

test('上下文栏与对话栏互相独立，可同屏', () => {
  const { store } = setupStore()

  store.toggleContext()
  store.toggleChat()
  assert.equal(store.showContext, true)
  assert.equal(store.showChat, true)

  // 关掉其中一个不影响另一个 —— 这正是改造前三选一互斥要解决的问题
  store.toggleChat()
  assert.equal(store.showContext, true)
  assert.equal(store.showChat, false)
})

test('迁移旧格式：插件栏开在 AI 时归给对话栏，宽度一并继承', () => {
  const { store } = setupStore(JSON.stringify({
    sidebarWidth: 300,
    pluginBarWidth: 560,
    showPluginBar: true,
    currentPlugin: 'aiArea',
  }))
  assert.equal(store.showChat, true)
  assert.equal(store.showContext, false)
  assert.equal(store.chatWidth, 560)
})

test('迁移旧格式：插件栏开在非 AI 插件时归给上下文栏', () => {
  const { store } = setupStore(JSON.stringify({
    showPluginBar: true,
    currentPlugin: 'flashcardsSection',
  }))
  assert.equal(store.showContext, true)
  assert.equal(store.showChat, false)
})

test('迁移旧格式：插件栏本来就是关的，两侧都不展开', () => {
  const { store } = setupStore(JSON.stringify({
    showPluginBar: false,
    currentPlugin: 'aiArea',
  }))
  assert.equal(store.showContext, false)
  assert.equal(store.showChat, false)
})
