<template>
    <el-aside class="ai-area" :style="{ width: `${aiAreaWidth}px` }">
      <el-container class="ai-area-container">
        <AiHistory v-if="showAiHistory" :style="{ width: `${aiHistoryWidth}px` }" class="ai-history" />
        <div v-if="showAiHistory" class="resizer ai-history-resizer" @mousedown="startResizing"></div>
        <AIBar :style="{ width: `${computedAiBarWidth}px`, flexGrow: 1 }" class="ai-bar" />
      </el-container>
    </el-aside>
</template>

<script setup>
import { computed } from 'vue'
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

const emit = defineEmits(['updateAiHistoryRatio'])

const startResizing = (event) => {
  event.preventDefault()
  const startX = event.clientX
  const startHistoryWidth = props.aiHistoryWidth

  const resize = (mouseMoveEvent) => {
    const deltaX = mouseMoveEvent.clientX - startX
    const newHistoryWidth = Math.max(50, Math.min(props.aiAreaWidth - 50, startHistoryWidth + deltaX))
    const newRatio = newHistoryWidth / props.aiAreaWidth
    emit('updateAiHistoryRatio', newRatio)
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

// 修改 aiBarWidth 的计算方式
const computedAiBarWidth = computed(() => {
  return props.showAiHistory ? props.aiAreaWidth - props.aiHistoryWidth : props.aiAreaWidth
})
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
  will-change: width;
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
  will-change: width;
}

.ai-history {
  transition: width 0.2s ease-out;
  will-change: width;
}
</style>