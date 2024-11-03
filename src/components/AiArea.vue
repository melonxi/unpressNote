<template>
  <el-container class="ai-area-container">
    <transition name="slide">
      <AiHistory v-show="showAiHistory" :style="{ width: `${aiHistoryWidth}px` }" class="ai-history" />
    </transition>
    <div v-show="showAiHistory" class="resizer ai-history-resizer" @mousedown="startResizing"></div>
    <AiBar :style="{ width: `${computedAiBarWidth}px` }" class="ai-bar" />
  </el-container>
</template>

<script setup>
import { computed } from 'vue'
import AiHistory from './AiAreaSubcomponents/AiHistory.vue'
import AiBar from './AiAreaSubcomponents/AiBar.vue'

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
.slide-enter-active,
.slide-leave-active {
  transition: all 0.2s ease-out;
}

.slide-enter-from,
.slide-leave-to {
  transform: translateX(-100%);
  opacity: 0;
}

.ai-area-container {
  display: flex;
  flex-direction: row;
  width: 100%;
  height: 100vh;
  position: relative;
}

.ai-bar {
  transition: width 0.2s ease-out;
  will-change: width;
}

.ai-history {
  transition: width 0.2s ease-out;
  will-change: width;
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
</style>
