<template>
  <div class="ai-history">
    <div class="ai-history-inner">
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
  </div>
</template>

<script setup>
import { inject } from 'vue'
import AiHistoryToolBar from './AiHistorySubcomponents/AiHistoryToolBar.vue'
import AiHistoryList from './AiHistorySubcomponents/AiHistoryList.vue'
import AiHistoryStatusBar from './AiHistorySubcomponents/AiHistoryStatusBar.vue'

const noteHeaderHeight = inject('noteHeaderHeight')
const noteFooterHeight = inject('noteFooterHeight')
</script>

<style scoped>
.ai-history {
  z-index: 2;
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  
  transition: width 0.2s ease-out, background-color 0.3s ease;
  padding: 2px 2px 2px 1px;  /* 左侧padding稍小 */
  background-color: var(--background-color-light);
  border-top-right-radius: 6px;
  border-bottom-right-radius: 6px;
}



.ai-history-container {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-width: 100%;
  max-height: 100vh; 
  overflow: hidden; 
}

.ai-history-header .ai-history-footer {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  padding: 0 16px;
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

.ai-history-inner {
  flex: 1;
  background-color: var(--background-color-page-light);
  border-radius: 5px;
  box-shadow: 
    inset 1px 1px 2px rgba(0, 0, 0, 0.05),
    inset -1px -1px 2px rgba(255, 255, 255, 0.7);  /* 添加内部高光 */
  transition: box-shadow 0.3s ease, background-color 0.3s ease;
  position: relative;  /* 为伪元素定位 */
}

.ai-history-inner::before {
  content: '';
  position: absolute;
  top: 0;
  left: -1px;
  bottom: 0;
  width: 1px;
  background: linear-gradient(to bottom, 
    rgba(0, 0, 0, 0.05) 0%,
    rgba(0, 0, 0, 0.02) 50%,
    rgba(0, 0, 0, 0.05) 100%
  );
}

.ai-history-inner:hover {
  box-shadow: 
    inset 1px 1px 3px rgba(0, 0, 0, 0.08),
    inset -1px -1px 3px rgba(255, 255, 255, 0.8);  /* 增强内部高光 */
}

.el-header, .el-footer {
  padding: 0;
}
</style>
