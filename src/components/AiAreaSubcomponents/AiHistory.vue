<template>
  <div class="ai-history">
    <el-container class="ai-history-container">
      <el-header :height="noteHeaderHeight" class="ai-history-header">
        <AiHistoryToolBar />
      </el-header>
      <el-main class="ai-history-main">
        <AiHistoryList class="ai-history-list" />
      </el-main>
      <el-footer :height="noteFooterHeight" class="ai-history-footer">
        <AiHistoryStatusBar />
      </el-footer>
    </el-container>
  </div>
</template>

<script setup lang="ts">
import { inject, ref, type Ref } from 'vue'
import AiHistoryToolBar from './AiHistorySubcomponents/AiHistoryToolBar.vue'
import AiHistoryList from './AiHistorySubcomponents/AiHistoryList.vue'
import AiHistoryStatusBar from './AiHistorySubcomponents/AiHistoryStatusBar.vue'
import { storeToRefs } from 'pinia'
import { useLayoutStore } from '@/store'

const layoutStore = useLayoutStore()
const { noteFooterHeight, noteHeaderHeight } = storeToRefs(layoutStore)

</script>

<style scoped>
.ai-history {
  z-index: var(--z-local);
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background-color: var(--background);
  padding: 0;
  position: relative;
}

.ai-history-container {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-width: 100%;
  max-height: 100vh; 
  overflow: hidden; 
}

.ai-history-header, .ai-history-footer {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.ai-history-header {
  padding: 0;
  border-bottom: 1px solid var(--foreground-5);
}

.ai-history-footer {
  padding: 0 0.9rem;
  border-top: 1px solid var(--foreground-5);
  background: var(--foreground-2);
}

.ai-history-main {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
}

.ai-history-list {
  flex-grow: 1;
  overflow-y: auto;
}

</style>
