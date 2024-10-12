<template>
  <div class="ai-bar">
    <el-container class="ai-bar-container">
      <el-header :height="noteHeaderHeight" class="ai-bar-header">
        <AiZoneToolBar />
      </el-header>
      <el-main class="ai-bar-main">
        <component :is="currentContent" />
      </el-main>
      <el-footer :height="noteFooterHeight" class="ai-bar-footer">
        <AiZoneStatusBar />
      </el-footer>
    </el-container>
  </div>
</template>

<script setup>
import { computed, ref, watch, inject } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import AiZoneToolBar from './AiZoneSubcomponents/AiZoneToolBar.vue'
import AiZoneStatusBar from './AiZoneSubcomponents/AiZoneStatusBar.vue'
import AiChatContent from './AiZoneSubcomponents/AiChatContent.vue'
import DocChatContent from './AiZoneSubcomponents/DocChatContent.vue'
import NoteOverviewContent from './AiZoneSubcomponents/NoteOverviewContent.vue'

const aiStore = useAIStore()

const noteHeaderHeight = inject('noteHeaderHeight')
const noteFooterHeight = inject('noteFooterHeight')

const activeTab = computed(() => aiStore.activeTab)

const currentContent = computed(() => {
  let content
  switch (activeTab.value) {
    case 'aiChat':
      content = AiChatContent
      break
    case 'docChat':
      content = DocChatContent
      break
    case 'noteOverview':
      content = NoteOverviewContent
      break
    default:
      content = AiChatContent
  }
  //console.log(`Switching to ${activeTab.value} content`)
  return content
})

// Update the watch to use the store's activeTab
watch(() => aiStore.activeTab, (newTab, oldTab) => {
  //console.log(`Tab changed from ${oldTab} to ${newTab}`)
})
</script>

<style scoped>
.ai-bar {
  height: 100%;
  overflow: hidden;
  z-index: 2;
  display: flex;
  flex-direction: column;
  transition: width 0.2s ease-out;
  will-change: width;
  flex-grow: 1;
  width: 100%;
}

.ai-bar-container {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.ai-bar-header {
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.ai-bar-main {
  flex: 1;
  overflow: hidden;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.ai-bar-footer {
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}
</style>
