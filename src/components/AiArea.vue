<template>
  <el-container class="ai-area-container" ref="aiAreaRef">
    <transition name="slide">
      <AiHistory v-show="showAiHistory" :style="{ width: `${aiHistoryWidth}px` }" class="ai-history" />
    </transition>
    <div v-show="showAiHistory" class="resizer ai-history-resizer" @mousedown="startResizing"></div>
    <AiBar :style="{ width: `${computedAiBarWidth}px` }" class="ai-bar" />
  </el-container>
</template>

<script setup>
import { computed, ref } from 'vue'
import AiHistory from './AiAreaSubcomponents/AiHistory.vue'
import AiBar from './AiAreaSubcomponents/AiBar.vue'
import { useResizeObserver } from '@vueuse/core'

const props = defineProps({
  aiAreaWidth: {
    type: Number,
    required: true
  },
  aiHistoryWidth: {
    type: Number,
    required: true
  },
  showAiHistory: {
    type: Boolean,
    required: true
  }
})

const emit = defineEmits(['updateAiHistoryWidth'])

// 添加初始比例存储
const initialRatio = ref(null)

// 添加常量
const MIN_AI_BAR_WIDTH = 200
const MIN_AI_HISTORY_WIDTH = 100

const startResizing = (event) => {
  event.preventDefault()
  const startX = event.clientX
  const startHistoryWidth = props.aiHistoryWidth

  const resize = (mouseMoveEvent) => {
    const deltaX = mouseMoveEvent.clientX - startX
    const newHistoryWidth = Math.max(
      MIN_AI_HISTORY_WIDTH, 
      Math.min(props.aiAreaWidth - MIN_AI_BAR_WIDTH, startHistoryWidth + deltaX)
    )
    emit('updateAiHistoryWidth', newHistoryWidth)
  }

  const stopResizing = () => {
    window.removeEventListener('mousemove', resize)
    window.removeEventListener('mouseup', stopResizing)
    document.body.style.cursor = 'default'
    // 更新初始比例
    initialRatio.value = props.aiHistoryWidth / props.aiAreaWidth
  }

  window.addEventListener('mousemove', resize)
  window.addEventListener('mouseup', stopResizing)
  document.body.style.cursor = 'col-resize'
}

const computedAiBarWidth = computed(() => {
  return props.showAiHistory ? props.aiAreaWidth - props.aiHistoryWidth : props.aiAreaWidth
})

const aiAreaRef = ref(null)

// 修改 ResizeObserver 的处理逻辑
useResizeObserver(aiAreaRef, (entries) => {
  const entry = entries[0]
  const { width } = entry.contentRect
  
  if (props.showAiHistory) {
    // 首次计算比例
    if (initialRatio.value === null) {
      initialRatio.value = props.aiHistoryWidth / props.aiAreaWidth
    }

    // 按比例计算新的宽度
    const newHistoryWidth = Math.round(width * initialRatio.value)
    
    // 确保最小和最大宽度限制
    const constrainedWidth = Math.max(
      MIN_AI_HISTORY_WIDTH, 
      Math.min(width - MIN_AI_BAR_WIDTH, newHistoryWidth)
    )
    
    if (constrainedWidth !== props.aiHistoryWidth) {
      emit('updateAiHistoryWidth', constrainedWidth)
    }
  }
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
  height: 100%;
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
