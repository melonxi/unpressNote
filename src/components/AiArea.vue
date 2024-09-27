<template>
    <el-aside class="ai-area" :style="{ width: `${aiAreaWidth}px` }">
      <el-container class="ai-area-container">
        <transition name="slide-fade">
          <AiHistory v-if="showAiHistory" :style="{ width: `${aiHistoryWidth}px` }" />
        </transition>
        <div v-if="showAiHistory" class="resizer ai-history-resizer" @mousedown="startResizing($event)"></div>
        <AIBar :style="{ width: aiBarWidth }" />
      </el-container>
    </el-aside>
</template>

<script setup>
import { ref, watch, computed } from 'vue'
import AiHistory from './AiHistory.vue'
import AIBar from './AIBar.vue'
import AiZoneToolBar from './AiZoneSubcomponents/AiZoneToolBar.vue'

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

const emit = defineEmits(['toggleAiHistory', 'aiHistoryWidthChange'])

const aiHistoryWidth = ref(250)
const aiBarWidth = computed(() => {
  const width = props.aiAreaWidth - (props.showAiHistory ? aiHistoryWidth.value : 0)
  return `${width}px`  // 返回一个字符串，包含 'px' 单位
})

const startResizing = (event) => {
  event.preventDefault()
  const startX = event.clientX
  const startHistoryWidth = aiHistoryWidth.value

  const resize = (mouseMoveEvent) => {
    const deltaX = mouseMoveEvent.clientX - startX
    aiHistoryWidth.value = Math.max(50, Math.min(props.aiAreaWidth - 50, startHistoryWidth + deltaX))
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

// 监听 aiAreaWidth 的变化
watch(() => props.aiAreaWidth, (newWidth) => {
  if (props.showAiHistory) {
    const currentAiBarWidth = newWidth - aiHistoryWidth.value
    const ratio = aiHistoryWidth.value / (aiHistoryWidth.value + currentAiBarWidth)
    aiHistoryWidth.value = Math.round(newWidth * ratio)
  }
})

watch(aiHistoryWidth, (newWidth) => {
  emit('aiHistoryWidthChange', newWidth)
})

watch(() => props.showAiHistory, (newValue) => {
  if (!newValue) {
    aiHistoryWidth.value = 0
  } else if (aiHistoryWidth.value === 0) {
    aiHistoryWidth.value = 250 // 或者其他默认值
  }
  emit('aiHistoryWidthChange', aiHistoryWidth.value)
})

const toggleAiHistory = () => {
  showAiHistory.value = !showAiHistory.value
}



</script>

<style scoped>
.ai-area {
   z-index: 2;
  display: flex;
  flex-direction: row;
  height: 100%;
  overflow: hidden;
  transition: width 0.3s ease;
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
  cursor: col-resize;
  transition: background-color 0.3s ease;
}

.ai-history-resizer:hover {
  background-color: var(--primary-light);
}

.ai-history-resizer:active {
  background-color: var(--primary-color);
}

.slide-fade-enter-active,
.slide-fade-leave-active {
  transition: all 0.3s ease;
}

.slide-fade-enter-from,
.slide-fade-leave-to {
  transform: translateX(-100%);
}
</style>