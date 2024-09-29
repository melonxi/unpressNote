<template>
    <el-aside class="ai-area" :style="{ width: `${aiAreaWidth}px` }">
      <el-container class="ai-area-container">
        <AiHistory v-if="showAiHistory" :style="{ width: `${aiHistoryWidth}px` }" class="ai-history" />
        <div v-if="showAiHistory" class="resizer ai-history-resizer" @mousedown="startResizing"></div>
        <AIBar :style="{ width: `${aiBarWidth}px` }" class="ai-bar" />
      </el-container>
    </el-aside>
</template>

<script setup>
import { ref } from 'vue'
import AiHistory from './AiHistory.vue'
import AIBar from './AIBar.vue'

const props = defineProps({
  aiAreaWidth: {
    type: Number,
    required: true
  },
  aiHistoryWidth: {
    type: Number,
    required: true
  },
  aiBarWidth: {
    type: Number,
    required: true
  },
  showAiHistory: {
    type: Boolean,
    required: true
  }
})

const emit = defineEmits(['aiHistoryWidthChange'])

const startResizing = (event) => {
  event.preventDefault()
  const startX = event.clientX
  const startHistoryWidth = props.aiHistoryWidth

  const resize = (mouseMoveEvent) => {
    const deltaX = mouseMoveEvent.clientX - startX
    const newHistoryWidth = Math.max(50, Math.min(props.aiAreaWidth - 50, startHistoryWidth + deltaX))
    emit('aiHistoryWidthChange', newHistoryWidth)
  }

  const stopResizing = () => {
    window.removeEventListener('mousemove', resize)
    window.removeEventListener('mouseup', stopResizing)
    document.body.style.cursor = 'default'
  }

  window.addEventListener('mousemove', resize)
  window.addEventListener('mouseup', stopResizing)
  document.body.style.cursor = 'col-resize'
}
</script>

<style scoped>
.ai-area {
  z-index: 2;
  display: flex;
  flex-direction: row;
  height: 100%;
  overflow: hidden;
  transition: width 0.2s ease-out;
  background-color: var(--background-color-page);
  border-top-left-radius: 8px;
  border-bottom-left-radius: 8px;
  box-shadow: -1px 0 0 rgba(0, 0, 0, 0.05);  /* 添加左侧细微阴影 */
}

.ai-area-container {
  display: flex;
  flex-direction: row;
  width: 100%;
  height: 100%;
}

.ai-history-resizer {
  width: 5px;
  background-color: transparent;
  cursor: col-resize;
  transition: background-color 0.2s ease;
}

.ai-history-resizer:hover,
.ai-history-resizer:active {
  background-color: var(--gray-3);
}

.ai-bar {
  transition: width 0.2s ease-out;
}
</style>