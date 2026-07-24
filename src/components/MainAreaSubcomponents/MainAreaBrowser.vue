<template>
  <div v-if="globalStore.showBrowser" class="browser-area" :class="{ 'full-width': isFullWidth }">
    <div class="browser-toolbar">
      <div class="nav-buttons">
        <el-button 
          :disabled="!canGoBack"
          @click="goBack" 
          circle
        >
          <Left theme="outline" />
        </el-button>
        <el-button 
          :disabled="!canGoForward"
          @click="goForward" 
          circle
        >
          <Right theme="outline" />
        </el-button>
        <el-button 
          @click="refresh" 
          circle
        >
          <Loading v-if="globalStore.isBrowserLoading" theme="outline" class="loading-icon is-loading" spin/>
          <Refresh v-else theme="outline" />
        </el-button>
        <el-button
          @click="clipCurrentPage"
          circle
          :loading="isClipping"
        >
          <ScreenshotTwo theme="outline" />
        </el-button>
        <el-button
          @click="toggleWidth"
          circle
        >
          <FullScreen v-if="!isFullWidth" theme="outline" />
          <OffScreen v-else theme="outline" />
        </el-button>
      </div>

      <div class="url-bar">
        <el-input
          v-model="currentUrl"
          placeholder="输入网址"
          clearable
          @keyup.enter="navigateToUrl"
        >
          <template #prefix>
            <Lock v-if="isHttps" theme="outline" class="secure-icon" />
            <Info v-else theme="outline" class="insecure-icon" />
          </template>
        </el-input>
      </div>
    </div>

    <webview 
      ref="webviewRef"
      :src="globalStore.browserUrl" 
      class="browser-view"
      @dom-ready="handleDomReady"
      @new-window="handleNewWindow"
      @did-start-loading="handleStartLoading"
      @did-stop-loading="handleStopLoading"
      @did-navigate="handleNavigate"
      @did-navigate-in-page="handleNavigate"
      webpreferences="javascript=yes, nodeIntegration=no, contextIsolation=yes, sandbox=yes, webSecurity=yes, allowRunningInsecureContent=no"
      partition="persist:webview"
    ></webview>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { useGlobalStore } from '@/store'
import { Left, Right, Refresh, Lock, Info, Loading, ScreenshotTwo, FullScreen, OffScreen } from '@icon-park/vue-next'
import { ElMessage } from 'element-plus'
import { useNoteStore } from '@/store'
import { useRouter } from 'vue-router'
import { generateJSON } from '@tiptap/html'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import Heading from '@tiptap/extension-heading'
import BulletList from '@tiptap/extension-bullet-list'
import OrderedList from '@tiptap/extension-ordered-list'
import ListItem from '@tiptap/extension-list-item'
import Bold from '@tiptap/extension-bold'
import Italic from '@tiptap/extension-italic'
import Strike from '@tiptap/extension-strike'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import CodeBlock from '@tiptap/extension-code-block'
import Blockquote from '@tiptap/extension-blockquote'
import HorizontalRule from '@tiptap/extension-horizontal-rule'
import { Table } from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'

interface BrowserWebview {
  canGoBack: () => boolean
  canGoForward: () => boolean
  goBack: () => void
  goForward: () => void
  reload: () => void
}

interface BrowserNavigationEvent {
  url: string
}

const globalStore = useGlobalStore()
const webviewRef = ref<BrowserWebview | null>(null)
const isWebviewReady = ref(false)

// 导航状态
const canGoBack = ref(false)
const canGoForward = ref(false)
const currentUrl = ref(globalStore.browserUrl)

// 计算当前URL是否是HTTPS
const isHttps = computed(() => currentUrl.value.startsWith('https://'))

// 处理 webview 准备就绪
const handleDomReady = (): void => {
  isWebviewReady.value = true
  updateNavigationState()
  
  // 如果需要在dom-ready后执行其他操作，可以在这里添加
}

// 处理新窗口事件
const handleNewWindow = (e: BrowserNavigationEvent): void => {
  globalStore.setBrowserUrl(e.url)
}

// 处理加载状态
const handleStartLoading = (): void => {
  globalStore.setBrowserLoading(true)
}

const handleStopLoading = (): void => {
  globalStore.setBrowserLoading(false)
  updateNavigationState()
}

// 处理导航事件
const handleNavigate = (e: BrowserNavigationEvent): void => {
  currentUrl.value = e.url
  updateNavigationState()
}

// 更新导航状态
const updateNavigationState = (): void => {
  if (webviewRef.value && isWebviewReady.value) {
    canGoBack.value = webviewRef.value.canGoBack()
    canGoForward.value = webviewRef.value.canGoForward()
  }
}

// 导航方法
const goBack = (): void => {
  if (webviewRef.value && isWebviewReady.value && canGoBack.value) {
    webviewRef.value.goBack()
  }
}

const goForward = (): void => {
  if (webviewRef.value && isWebviewReady.value && canGoForward.value) {
    webviewRef.value.goForward()
  }
}

const refresh = (): void => {
  if (webviewRef.value && isWebviewReady.value) {
    webviewRef.value.reload()
  }
}

// 处理URL导航
const navigateToUrl = (): void => {
  let url = currentUrl.value.trim()
  
  // 如果URL没有协议前缀，添加https://
  if (!/^https?:\/\//i.test(url)) {
    url = 'https://' + url
  }
  
  globalStore.setBrowserUrl(url)
}

// 添加新的状态
const noteStore = useNoteStore()
const router = useRouter()
const isClipping = ref(false)

// 添加剪藏方法
const clipCurrentPage = async (): Promise<void> => {
  try {
    if (!currentUrl.value) {
      ElMessage.warning('当前页面无法剪藏')
      return
    }
    
    isClipping.value = true
    const { title, content } = await window.electronAPI.clipWebContent(currentUrl.value)
    
    const tiptapJson = generateJSON(content, [
      Document, Paragraph, Text, Heading, BulletList, OrderedList, ListItem,
      Bold, Italic, Strike, Link, Image, CodeBlock, Blockquote,
      HorizontalRule, Table, TableRow, TableCell, TableHeader,
    ])

    const newNoteId = await noteStore.createNote('0', title || '未命名剪藏')
    await noteStore.updateNoteInEditor(newNoteId, 'title', title || '未命名剪藏')
    await noteStore.updateNoteInEditor(newNoteId, 'content', tiptapJson)
    await noteStore.openNoteById(newNoteId)
    router.push(`/note/${newNoteId}`)
    
    ElMessage.success('网页内容已成功剪藏')
  } catch (error) {
    console.error('剪藏失败:', error)
    ElMessage.error(`剪藏失败: ${error instanceof Error ? error.message : '未知错误'}`)
  } finally {
    isClipping.value = false
  }
}

// 添加宽度控制
const isFullWidth = ref(false)
const toggleWidth = (): void => {
  isFullWidth.value = !isFullWidth.value
}
</script>

<style scoped>
.browser-area {
  width: 50%;  
  flex-shrink: 0;
  overflow: hidden;
  background: var(--background-color);
  border-radius: 8px;
  border: 1px solid var(--border-color);
  border-left: 1px solid var(--el-border-color-light);
  display: flex;
  flex-direction: column;
  transition: width 0.3s ease;
}

.browser-area.full-width {
  width: 100%;
}

.browser-toolbar {
  display: flex;
  align-items: center;
  padding: 8px;
  gap: 8px;
  border-bottom: 1px solid var(--el-border-color-light);
  background: var(--el-bg-color);
}

.nav-buttons {
  display: flex;
  gap: 4px;
}

.url-bar {
  flex: 1;
}

.browser-view {
  flex: 1;
  width: 100%;
  border: none;
}

:deep(.el-input__wrapper) {
  padding-left: 8px;
}

:deep(.el-input__prefix) {
  display: flex;
  align-items: center;
}

.secure-icon {
  color: var(--el-color-success);
  font-size: 16px;
}

.insecure-icon {
  color: var(--el-color-warning);
  font-size: 16px;
}

/* 调整按钮大小 */
.nav-buttons .el-button {
  width: 32px;
  height: 32px;
  padding: 6px;
}

:deep(.i-icon) {
  font-size: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* 更新加载图标样式 */
.loading-icon.is-loading {
  animation: rotate 1s linear infinite;
}

@keyframes rotate {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
</style>
