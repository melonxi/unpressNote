<template>
  <el-aside v-show="showAIBar" :width="aiBarWidth + 'px'" class="ai-bar" style="height: 100%">
    <el-container class="ai-bar-container" style="height: 100%">
      <el-header :height="noteHeaderHeight" class="ai-bar-header">
        <AiZoneToolBar />
      </el-header>
      <el-main class="ai-bar-main">
        <AiZoneContent />
      </el-main>
      <el-footer :height="noteFooterHeight" class="ai-bar-footer">
        <AiZoneStatusBar />
      </el-footer>
    </el-container>
  </el-aside>
</template>

<script setup>
import { ref, inject } from 'vue'
import AiZoneToolBar from './AiZoneSubcomponents/AiZoneToolBar.vue'
import AiZoneContent from './AiZoneSubcomponents/AiZoneContent.vue'
import AiZoneStatusBar from './AiZoneSubcomponents/AiZoneStatusBar.vue'

const showAIBar = inject('showAIBar')
const aiBarWidth = inject('aiBarWidth')
const noteHeaderHeight = inject('noteHeaderHeight')
const noteFooterHeight = inject('noteFooterHeight')
</script>

<style scoped>
.ai-bar {
  background-color: var(--surface-color);
  box-shadow: var(--box-shadow);
  z-index: 2;
  display: flex;
  flex-direction: column;
  transition: width 0.3s;
  height: 100%; /* 确保高度占满父容器 */
}

.ai-bar-container {
  height: 100%; /* 确保高度占满 el-aside */
  display: flex;
  flex-direction: column;
}

.ai-bar-header {
  border-bottom: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.ai-bar-main {
  flex: 1;
  overflow-y: auto; /* 使内容栏可以滚动 */
  padding: 0;
  display: flex;
  flex-direction: column;
}

.ai-bar-footer {
  border-top: 1px solid var(--border-color);
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}
</style>
