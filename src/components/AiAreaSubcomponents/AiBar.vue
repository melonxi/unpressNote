<template>
  <div class="ai-bar">
    <el-container class="ai-bar-container">
      <el-header :height="noteHeaderHeight" class="ai-bar-header">
        <AiZoneToolBar />
      </el-header>
      <el-main class="ai-bar-main">
        <DocChatContent />
      </el-main>
      <el-footer :height="noteFooterHeight" class="ai-bar-footer">
        <AiZoneStatusBar />
      </el-footer>
    </el-container>
  </div>
</template>

<script setup lang="ts">
import { inject, ref, type Ref } from 'vue'
import AiZoneToolBar from './AiBarSubcomponents/AiZoneToolBar.vue'
import DocChatContent from './AiBarSubcomponents/DocChatContent.vue'
import AiZoneStatusBar from './AiBarSubcomponents/AiZoneStatusBar.vue'

const noteHeaderHeight = inject<Ref<string>>('noteHeaderHeight', ref('50px'))
const noteFooterHeight = inject<Ref<string>>('noteFooterHeight', ref('30px'))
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
