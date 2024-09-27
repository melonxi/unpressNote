<template>
  <div class="ai-history">
    <el-container class="ai-history-container">
      <el-header :height="noteHeaderHeight" class="ai-history-header">
        <AiHistoryToolBar />
      </el-header>
      <el-main class="ai-history-main">
        <AiHistoryList />
      </el-main>
      <el-footer :height="noteFooterHeight" class="ai-history-footer">
        <AiHistoryStatusBar />
      </el-footer>
    </el-container>
  </div>
</template>

<script setup>
import { ref,inject,provide,onMounted } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import AiHistoryToolBar from './AiHistorySubcomponents/AiHistoryToolBar.vue'
import AiHistoryList from './AiHistorySubcomponents/AiHistoryList.vue'
import AiHistoryStatusBar from './AiHistorySubcomponents/AiHistoryStatusBar.vue'

const aiStore = useAIStore()

const dataLoaded = ref(false)

provide('dataLoaded', dataLoaded)

const showAiHistory = inject('showAiHistory')
const noteHeaderHeight = inject('noteHeaderHeight')
const noteFooterHeight = inject('noteFooterHeight')

onMounted(async () => {
  await fetchData()
})

async function fetchData() {
  if (!aiStore.isInitialized) {
    aiStore.isInitialized = true
  }
  dataLoaded.value = true
}
</script>

<style scoped>
.ai-history {
  height: 100%;
  overflow: hidden;
  z-index: 2;
  background-color: var(--background-color-page);
  display: flex;
  flex-direction: column;
  transition: width 0.3s ease;
}

.ai-history-container {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.ai-history-header {
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.ai-history-main {
  flex: 1;
  overflow: hidden;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.ai-history-footer {
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.slide-fade-enter-active,
.slide-fade-leave-active {
  transition: all 0.3s ease;
}

.slide-fade-enter-from,
.slide-fade-leave-to {
  transform: translateX(-100%);
}
</style>
