<template>
  <div class="ai-bar">
    <el-container class="ai-bar-container">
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
  </div>
</template>

<script setup>
import { inject } from 'vue'
import AiZoneToolBar from './AiZoneSubcomponents/AiZoneToolBar.vue'
import AiZoneContent from './AiZoneSubcomponents/AiZoneContent.vue'
import AiZoneStatusBar from './AiZoneSubcomponents/AiZoneStatusBar.vue'

// 移除 width prop
// const props = defineProps({
//   width: {
//     type: String,
//     required: true
//   }
// })

const noteHeaderHeight = inject('noteHeaderHeight')
const noteFooterHeight = inject('noteFooterHeight')
</script>

<style scoped>
.ai-bar {
  height: 100%;
  overflow: hidden;
}
/* ... */
</style>
