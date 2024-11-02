<template>
  <div class="status-bar main-status-bar">
    <!-- 左侧区域：笔记标题和补全状态 -->
    <div class="left-section">
      <span class="status-item title-item">
        <writing-fluently-icon theme="outline" v-if="noteStore.currentNote" />
        {{ statusMessage }}
      </span>
      <transition name="fade">
        <span class="status-item" v-if="autocompleteStatus">
          <loading-one-icon v-if="isLoading" theme="outline" class="loading-icon" />
          {{ autocompleteStatus }}
        </span>
      </transition>
    </div>
    
    <!-- 右侧区域：保存状态和按钮组 -->
    <div class="right-section">
      <span class="status-item">
        <save-icon theme="outline" />
        {{ lastSaved }}
      </span>
      <div class="button-group">
        <span class="status-item button" @click="toggleInfoArea" :class="{ 'active': isInfoAreaVisible }">
          <info-icon theme="outline" />
        </span>
        <span class="status-item button" @click="toggleFlashcards" :class="{ 'active': isFlashcardsVisible }">
          <flashlamp-icon theme="outline" />
        </span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, inject, ref, onMounted, onUnmounted } from 'vue'
import { useNoteStore } from '@/store'
import { Info as InfoIcon, Flashlamp as FlashlampIcon, Save as SaveIcon, WritingFluently as WritingFluentlyIcon, LoadingOne as LoadingOneIcon } from '@icon-park/vue-next'

const noteStore = useNoteStore()

const isInfoAreaVisible = inject('isInfoAreaVisible')
const toggleInfoArea = inject('toggleInfoArea')
const isFlashcardsVisible = inject('isFlashcardsVisible')
const toggleFlashcards = inject('toggleFlashcards')

const statusMessage = computed(() => {
  return noteStore.currentNote ? `${noteStore.currentNote.title}` : 'no note selected'
})

const lastSaved = computed(() => {
  if (noteStore.currentNote) {
    const date = new Date(noteStore.currentNote.updated_at)
    return date.toLocaleString('default', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).replace(/\//g, '.')
  }
  return 'N/A'
})

const autocompleteStatus = ref('')
const isLoading = ref(false)
let statusTimeout = null

const handleAutocompleteStatus = (event) => {
  const { message, loading } = event.detail
  autocompleteStatus.value = message
  isLoading.value = loading ?? false
  
  if (statusTimeout) clearTimeout(statusTimeout)
  if (!loading) {
    statusTimeout = setTimeout(() => {
      autocompleteStatus.value = ''
      isLoading.value = false
    }, 3000)
  }
}

onMounted(() => {
  window.addEventListener('autocomplete-status', handleAutocompleteStatus)
})

onUnmounted(() => {
  window.removeEventListener('autocomplete-status', handleAutocompleteStatus)
  if (statusTimeout) clearTimeout(statusTimeout)
})
</script>

<style scoped>
.main-status-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.left-section, .right-section {
  display: flex;
  align-items: center;
  gap: 8px;
}

.status-item {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: 15px;
  margin-right: 15px;
  color: #666;
}

.title-item {
  color: #333; /* 标题使用更深的颜色 */
}

.button-group {
  display: flex;
  gap: 1px;
}

.button {
  cursor: pointer;
  padding: 3px 5px;
  margin: 1px;
  border-radius: 4px;
  transition: all 0.3s ease;
}

.button:hover,
.button.active {
  background-color: #d0d0d0;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.15);
}

/* 添加渐隐动画 */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.5s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.fade-enter-to,
.fade-leave-from {
  opacity: 1;
}

.loading-icon {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
</style>
