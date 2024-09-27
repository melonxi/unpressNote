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
import { ref, watch } from 'vue'
import AiHistory from './AiHistory.vue'
import AIBar from './AIBar.vue'

const props = defineProps({
  aiAreaWidth: {
    type: Number,
    required: true
  },
  showAiHistory: {
    type: Boolean,
    required: true
  }
})

const emit = defineEmits(['aiHistoryWidthChange'])

const aiHistoryWidth = ref(250)
const aiBarWidth = ref(props.aiAreaWidth - 250)

const startResizing = (event) => {
  event.preventDefault()
  const startX = event.clientX
  const startHistoryWidth = aiHistoryWidth.value

  const resize = (mouseMoveEvent) => {
    const deltaX = mouseMoveEvent.clientX - startX
    const newHistoryWidth = Math.max(50, Math.min(props.aiAreaWidth - 50, startHistoryWidth + deltaX))
    aiHistoryWidth.value = newHistoryWidth
    aiBarWidth.value = props.aiAreaWidth - newHistoryWidth
  }

  const stopResizing = () => {
    window.removeEventListener('mousemove', resize)
    window.removeEventListener('mouseup', stopResizing)
    document.body.style.cursor = 'default'
    emit('aiHistoryWidthChange', aiHistoryWidth.value)
  }

  window.addEventListener('mousemove', resize)
  window.addEventListener('mouseup', stopResizing)
  document.body.style.cursor = 'col-resize'
}

// 监听 aiAreaWidth 的变化
watch(() => props.aiAreaWidth, (newWidth) => {
  if (props.showAiHistory) {
    const ratio = aiHistoryWidth.value / (aiHistoryWidth.value + aiBarWidth.value)
    aiHistoryWidth.value = Math.round(newWidth * ratio)
    aiBarWidth.value = newWidth - aiHistoryWidth.value
  } else {
    aiBarWidth.value = newWidth
  }
})

watch(() => props.showAiHistory, (newValue) => {
  if (!newValue) {
    aiHistoryWidth.value = 0
  } else if (aiHistoryWidth.value === 0) {
    aiHistoryWidth.value = 250 // 或者其他默认值
  }
  aiBarWidth.value = props.aiAreaWidth - aiHistoryWidth.value
  emit('aiHistoryWidthChange', aiHistoryWidth.value)
})

</script>

<style scoped>
.ai-area {
   z-index: 2;
  display: flex;
  flex-direction: row;
  height: 100%;
  overflow: hidden;
}

.ai-area-container {
  display: flex;
  flex-direction: row;
  width: 100%;
  height: 100%;
}

.ai-history-resizer {
  width: 5px;
  background-color: var(--background-color-page);
  box-shadow: -2px 0 4px var(--shadow-color);
  cursor: col-resize;
}

.ai-history-resizer:hover {
  background-color: var(--primary-light);
}

.ai-history-resizer:active {
  background-color: var(--primary-color);
}

.ai-bar {
  box-shadow: -2px 0 4px var(--shadow-color);
}
</style>