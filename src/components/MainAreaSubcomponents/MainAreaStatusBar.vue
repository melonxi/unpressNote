<template>
  <div class="status-bar main-status-bar">
    <!-- 左侧区域：笔记标题和补全状态 -->
    <div class="left-section">
      <span class="status-item title-item">
        <Pencil v-if="noteStore.currentNote" />
        {{ statusMessage }}
      </span>
      <transition name="fade">
        <span class="status-item" v-if="autocompleteStatus">
          <LoaderCircle v-if="isLoading" class="loading-icon" />
          {{ autocompleteStatus }}
        </span>
      </transition>
    </div>
    
    <!-- 右侧区域：字数统计。
         原先这里还有一个开合信息面板的按钮，已随入口收敛撤掉 ——
         上下文抽屉的唯一开关现在在窗口头 AppTitleBar 上。 -->
    <div class="right-section">
      <span class="status-item">
        {{ characterStats }}
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { LoaderCircle, Pencil } from 'lucide-vue-next'
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { useNoteStore, useGlobalStore } from '@/store'
const noteStore = useNoteStore()
const globalStore = useGlobalStore()

const statusMessage = computed(() => {
  return noteStore.currentNote ? `${noteStore.currentNote.title}` : ''
})

const autocompleteStatus = ref('')
const isLoading = ref(false)
let statusTimeout: ReturnType<typeof setTimeout> | null = null

interface AutocompleteStatusDetail {
  message?: string
  loading?: boolean
}

const handleAutocompleteStatus = (event: Event): void => {
  const detail = (event as CustomEvent<AutocompleteStatusDetail>).detail
  autocompleteStatus.value = detail?.message || ''
  isLoading.value = detail?.loading ?? false

  if (statusTimeout) clearTimeout(statusTimeout)
  if (!detail?.loading) {
    statusTimeout = setTimeout(() => {
      autocompleteStatus.value = ''
      isLoading.value = false
    }, 3000)
  }
}

const characterStats = computed(() => {
  return `${globalStore.characterCount} 字符`
})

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
  font-size: var(--app-text-xs);
  color: var(--el-text-color-secondary);
}

.title-item {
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
