import assert from 'node:assert/strict'
import test from 'node:test'

import { createPinia, setActivePinia } from 'pinia'

import { CHAT_MAX_WIDTH, CHAT_MIN_WIDTH, CONTEXT_MIN_WIDTH, LIST_MAX_WIDTH, LIST_MIN_WIDTH, useLayoutStore } from './layoutStore'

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
  assert.equal(store.listWidth, 280)
  assert.equal(store.contextWidth, 280)
  assert.equal(store.chatWidth, 400)
  assert.equal(store.showList, true)
  assert.equal(store.showContext, false)
  assert.equal(store.showChat, false)
})

test('读取已持久化的宽度与折叠态', () => {
  const { store } = setupStore(JSON.stringify({
    listWidth: 360,
    contextWidth: 320,
    chatWidth: 520,
    showList: false,
    showContext: true,
  }))
  assert.equal(store.listWidth, 360)
  assert.equal(store.contextWidth, 320)
  assert.equal(store.chatWidth, 520)
  assert.equal(store.showList, false)
  assert.equal(store.showContext, true)
  // 未持久化的字段仍取默认值
  assert.equal(store.aiHistoryWidth, 200)
})

test('持久化内容损坏时不抛异常，回落到默认值', () => {
  const { store } = setupStore('{ 这不是 JSON')
  assert.equal(store.listWidth, 280)
  assert.equal(store.showList, true)
})

test('字段类型不符时逐个回落，不污染其他字段', () => {
  const { store } = setupStore(JSON.stringify({ listWidth: '宽一点', chatWidth: 512 }))
  assert.equal(store.listWidth, 280)
  assert.equal(store.chatWidth, 512)
})

test('设置宽度时被夹在各自的上下限之间', () => {
  const { store } = setupStore()

  store.setListWidth(50)
  assert.equal(store.listWidth, LIST_MIN_WIDTH)

  store.setListWidth(5000)
  assert.equal(store.listWidth, LIST_MAX_WIDTH)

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
  // 第二代的 sidebarWidth 要落到 v0.2 的 listWidth 上
  assert.equal(store.listWidth, 300)
  // 上次停在对话栏 → v0.2 的会话模式
  assert.equal(store.activeMode, 'chat')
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

test('视口够宽时不施加任何自动降级', () => {
  const { store } = setupStore(JSON.stringify({ showContext: true, showChat: true }))
  store.applyViewportWidth(1440)
  assert.equal(store.showContext, true)
  assert.equal(store.showChat, true)
})

test('视口收窄按固定优先级逐档收起：先上下文，再对话', () => {
  const { store } = setupStore(JSON.stringify({ showContext: true, showChat: true }))

  store.applyViewportWidth(1100)
  assert.equal(store.showContext, false, '1000–1270 档应收起上下文栏')
  assert.equal(store.showChat, true, '此档对话栏仍保留')

  store.applyViewportWidth(900)
  assert.equal(store.showContext, false)
  assert.equal(store.showChat, false, '<1000 档两栏都收起')
})

test('视口恢复后还原自动收起的面板', () => {
  const { store } = setupStore(JSON.stringify({ showContext: true, showChat: true }))
  store.applyViewportWidth(900)
  store.applyViewportWidth(1440)
  assert.equal(store.showContext, true)
  assert.equal(store.showChat, true)
})

test('自动降级不覆盖用户的手动折叠', () => {
  // 用户主动收起了对话栏，只开着上下文栏
  const { store } = setupStore(JSON.stringify({ showContext: true, showChat: false }))

  store.applyViewportWidth(900)   // 两栏都被自动收起
  store.applyViewportWidth(1440)  // 视口恢复

  assert.equal(store.showContext, true, '自动收起的应当还原')
  assert.equal(store.showChat, false, '用户手动收起的不应被自动还原')
})

test('窄视口下用户手动展开后，同档内的后续 resize 不再把它收回去', () => {
  const { store } = setupStore(JSON.stringify({ showContext: true }))

  store.applyViewportWidth(1100)
  assert.equal(store.showContext, false)

  store.toggleContext()           // 用户在窄窗口下坚持要看上下文
  assert.equal(store.showContext, true)

  store.applyViewportWidth(1080)  // 同一档内的抖动
  assert.equal(store.showContext, true, '档位未变时不应重复施加降级')
})

test('持久化的是用户意图而非当前可见性', async () => {
  const { storage, store } = setupStore(JSON.stringify({ showContext: true, chatWidth: 400 }))

  store.applyViewportWidth(900)   // 自动收起，但这不是用户的选择
  assert.equal(store.showContext, false)
  // 触发一次真实写入，否则读到的还是种子值 —— 持久化是 debounce 300ms 的
  store.setChatWidth(480)
  await new Promise((resolve) => setTimeout(resolve, 400))

  const persisted = JSON.parse(String(storage.getItem('layoutState'))) as {
    showContext: boolean
    chatWidth: number
  }
  assert.equal(persisted.chatWidth, 480, '确认这次读到的是新写入的内容')
  assert.equal(persisted.showContext, true, '窗口太窄导致的收起不应被记成用户偏好')
})

// ===== v0.2 布局：模式（docs/next/frontend-layout-redesign.md §5） =====

test('默认落在笔记模式', () => {
  const { store } = setupStore()
  assert.equal(store.activeMode, 'notes')
})

test('读取已持久化的模式', () => {
  const { store } = setupStore(JSON.stringify({ activeMode: 'proposals' }))
  assert.equal(store.activeMode, 'proposals')
})

test('模式值不在枚举内时回落到笔记模式', () => {
  const { store } = setupStore(JSON.stringify({ activeMode: 'kanban' }))
  assert.equal(store.activeMode, 'notes')
})

test('迁移四栏格式：上次开着对话栏则落到会话模式', () => {
  const { store } = setupStore(JSON.stringify({ showSidebar: true, showChat: true }))
  assert.equal(store.activeMode, 'chat')
})

test('迁移四栏格式：上次没开对话栏则落到笔记模式', () => {
  const { store } = setupStore(JSON.stringify({ showChat: false, showContext: true }))
  assert.equal(store.activeMode, 'notes')
  // 上下文的折叠态本身要保留，不因迁移丢失
  assert.equal(store.showContext, true)
})

test('迁移四栏格式：sidebarWidth / showSidebar 改名到 listWidth / showList', () => {
  const { store } = setupStore(JSON.stringify({ sidebarWidth: 340, showSidebar: false }))
  assert.equal(store.listWidth, 340)
  assert.equal(store.showList, false)
})

test('新名优先于旧名', () => {
  const { store } = setupStore(JSON.stringify({ listWidth: 300, sidebarWidth: 400 }))
  assert.equal(store.listWidth, 300)
})

test('切换模式不改动任何面板的折叠态', () => {
  const { store } = setupStore(JSON.stringify({ showContext: true, showList: true }))

  store.setMode('chat')
  assert.equal(store.showContext, true, '去会话模式转一圈，抽屉的折叠态应原样保留')
  assert.equal(store.showList, true)

  store.setMode('notes')
  assert.equal(store.showContext, true)
})

test('模式被持久化', async () => {
  const { storage, store } = setupStore()
  store.setMode('proposals')
  await new Promise((resolve) => setTimeout(resolve, 400))

  const persisted = JSON.parse(String(storage.getItem('layoutState'))) as { activeMode: string }
  assert.equal(persisted.activeMode, 'proposals')
})

// ===== v0.2 布局：剪藏分屏与上下文抽屉互斥（§1.4-3） =====

test('开启剪藏分屏时收起抽屉，关闭后自动还原', () => {
  const { store } = setupStore(JSON.stringify({ showContext: true }))

  store.syncBrowserSplit(true)
  assert.equal(store.showContext, false, '第三栏内同时只允许一个副面板')

  store.syncBrowserSplit(false)
  assert.equal(store.showContext, true, '分屏关闭后抽屉应还原')
})

test('分屏期间用户显式收起抽屉，关闭分屏后不该被还原', () => {
  const { store } = setupStore(JSON.stringify({ showContext: true }))

  store.syncBrowserSplit(true)
  store.toggleContext()   // 抽屉已不可见，这一下是「打开」
  assert.equal(store.showContext, true, '用户要抽屉，分屏让位')

  store.toggleContext()   // 再点一次显式收起
  store.syncBrowserSplit(false)
  assert.equal(store.showContext, false, '用户手动收起的意图不被分屏状态覆盖')
})

test('分屏导致的收起与视口降级各记一个标志，互不清除', () => {
  const { store } = setupStore(JSON.stringify({ showContext: true }))

  store.syncBrowserSplit(true)
  store.applyViewportWidth(900)    // 视口也收起它
  store.applyViewportWidth(1440)   // 视口恢复，只该清掉视口那一路

  assert.equal(store.showContext, false, '分屏还开着，抽屉不能挤回来')

  store.syncBrowserSplit(false)
  assert.equal(store.showContext, true, '两个原因都消失后才还原')
})
