<template>
  <div v-if="globalStore.showBrowser" class="browser-area">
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
    ></webview>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useGlobalStore } from '@/store'
import { Left, Right, Refresh, Lock, Info, Loading } from '@icon-park/vue-next'

const globalStore = useGlobalStore()
const webviewRef = ref(null)
const isWebviewReady = ref(false)

// 导航状态
const canGoBack = ref(false)
const canGoForward = ref(false)
const currentUrl = ref(globalStore.browserUrl)

// 计算当前URL是否是HTTPS
const isHttps = computed(() => currentUrl.value.startsWith('https://'))

// 处理 webview 准备就绪
const handleDomReady = () => {
  isWebviewReady.value = true
  updateNavigationState()
}

// 处理新窗口事件
const handleNewWindow = (e) => {
  globalStore.setBrowserUrl(e.url)
}

// 处理加载状态
const handleStartLoading = () => {
  globalStore.setBrowserLoading(true)
}

const handleStopLoading = () => {
  globalStore.setBrowserLoading(false)
  updateNavigationState()
}

// 处理导航事件
const handleNavigate = (e) => {
  currentUrl.value = e.url
  updateNavigationState()
}

// 更新导航状态
const updateNavigationState = () => {
  if (webviewRef.value && isWebviewReady.value) {
    canGoBack.value = webviewRef.value.canGoBack()
    canGoForward.value = webviewRef.value.canGoForward()
  }
}

// 导航方法
const goBack = () => {
  if (webviewRef.value && isWebviewReady.value && canGoBack.value) {
    webviewRef.value.goBack()
  }
}

const goForward = () => {
  if (webviewRef.value && isWebviewReady.value && canGoForward.value) {
    webviewRef.value.goForward()
  }
}

const refresh = () => {
  if (webviewRef.value && isWebviewReady.value) {
    webviewRef.value.reload()
  }
}

// 处理URL导航
const navigateToUrl = () => {
  let url = currentUrl.value.trim()
  
  // 如果URL没有协议前缀，添加https://
  if (!/^https?:\/\//i.test(url)) {
    url = 'https://' + url
  }
  
  globalStore.setBrowserUrl(url)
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