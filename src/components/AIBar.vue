<template>
  <el-aside v-show="showAIBar" :width="aiBarWidth + 'px'" class="ai-bar" style="height: 100%">
    <el-container class="ai-bar-container" style="height: 100%">
      <el-header :height="noteHeaderHeight" class="ai-bar-header">
        <AiZoneToolBar />
      </el-header>
      <el-main class="ai-bar-main">
        <div class="ai-bar-content-wrapper">
          <div class="chat-history-column" :style="{ width: chatHistoryVisible ? '33.33%' : '0%' }">
            <AiChatHistoryList />
          </div>
          <div class="content-column" :style="{ width: chatHistoryVisible ? '66.67%' : '100%' }">
            <AiZoneContent />
          </div>
        </div>
      </el-main>
      <el-footer :height="noteFooterHeight" class="ai-bar-footer">
        <AiZoneStatusBar />
      </el-footer>
    </el-container>
  </el-aside>
</template>

<script setup>
import { inject, provide, ref } from 'vue'
import AiZoneToolBar from './AiZoneSubcomponents/AiZoneToolBar.vue'
import AiZoneContent from './AiZoneSubcomponents/AiZoneContent.vue'
import AiZoneStatusBar from './AiZoneSubcomponents/AiZoneStatusBar.vue'
import AiChatHistoryList from './AiZoneSubcomponents/AiChatHistoryList.vue'

const showAIBar = inject('showAIBar')
const aiBarWidth = inject('aiBarWidth')
const noteHeaderHeight = inject('noteHeaderHeight')
const noteFooterHeight = inject('noteFooterHeight')

const chatHistoryVisible = ref(true)

const toggleChatHistory = () => {
  chatHistoryVisible.value = !chatHistoryVisible.value
}

provide('chatHistoryVisible', chatHistoryVisible)
provide('toggleChatHistory', toggleChatHistory)
</script>

<style scoped>
.ai-bar {
  background-color: var(--surface-color);
  box-shadow: var(--box-shadow);
  z-index: 2;
  display: flex;
  flex-direction: column;
  transition: none; /* 移除所有过渡效果 */
  height: 100%;
}

.ai-bar-container {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.ai-bar-header {
  background-color: rgba(255, 255, 255, 0);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.ai-bar-main {
  flex: 1;
  overflow-y: auto;
  padding: 0;
  display: flex;
  flex-direction: column;
  background-color: var(--el-bg-color);
}

.ai-bar-footer {
  background-color: rgba(255, 255, 255, 0);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.ai-bar-content-wrapper {
  display: flex;
  height: 100%;
  overflow: hidden;
  transition: all 0.3s ease; /* 添加过渡效果 */
}

.chat-history-column {
  background-color: var(--el-bg-color-page);
  box-shadow: 2px 0 5px rgba(0, 0, 0, 0.1);
  transition: width 0.3s ease;
  overflow: hidden;
}

.content-column {
  transition: width 0.3s ease;
  overflow: hidden;
}

.ai-bar-main {
  padding: 0;
  overflow: hidden;
}
</style>
