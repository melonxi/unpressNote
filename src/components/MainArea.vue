<template>
  <el-container class="main-area" ref="mainAreaRef">
    <el-header :height="noteHeaderHeight" class="main-header">
      <MainAreaTabBar />
    </el-header>
    <el-main class="main-content">
      <MainAreaNoteEditor class="editor" ref="editorRef" />
      <transition name="slide-fade">
        <div v-if="isInfoAreaVisible || isFlashcardsVisible" class="info-area">
          <NoteInfArea v-if="isInfoAreaVisible && !isFlashcardsVisible" />
          <FlashcardsSection v-if="isFlashcardsVisible" />
        </div>
      </transition>
    </el-main>
    <el-footer :height="noteFooterHeight" class="main-footer">
      <MainAreaStatusBar />
    </el-footer>
  </el-container>
</template>

<script setup>
import { inject, ref, provide } from 'vue'
import MainAreaTabBar from './MainAreaSubcomponents/MainAreaTabBar.vue'
import MainAreaNoteEditor from './MainAreaSubcomponents/MainAreaNoteEditor.vue'
import MainAreaStatusBar from './MainAreaSubcomponents/MainAreaStatusBar.vue'
import NoteInfArea from './NoteInfArea.vue'
import FlashcardsSection from './NoteInfAreaSubcomponents/FlashcardsSection.vue'
import { useResizeObserver } from '@vueuse/core'

const noteHeaderHeight = inject('noteHeaderHeight')
const noteFooterHeight = inject('noteFooterHeight')

const isInfoAreaVisible = ref(false)
const isFlashcardsVisible = ref(false)

const toggleInfoArea = () => {
  isInfoAreaVisible.value = !isInfoAreaVisible.value
  if (isInfoAreaVisible.value) {
    isFlashcardsVisible.value = false
  }
}

const toggleFlashcards = () => {
  isFlashcardsVisible.value = !isFlashcardsVisible.value
  if (isFlashcardsVisible.value) {
    isInfoAreaVisible.value = false
  }
}

// 注入搜索相关方法
const toggleSearch = inject('toggleSearch')

provide('isInfoAreaVisible', isInfoAreaVisible)
provide('toggleInfoArea', toggleInfoArea)
provide('isFlashcardsVisible', isFlashcardsVisible)
provide('toggleFlashcards', toggleFlashcards)

const mainAreaRef = ref(null)
const editorRef = ref(null)

// 监听主区域大小变化
useResizeObserver(mainAreaRef, (entries) => {
  const entry = entries[0]
  const { height } = entry.contentRect
  
  // 动态调整编辑器高度
  if (editorRef.value?.$el) {
    const headerHeight = parseFloat(noteHeaderHeight.value)
    const footerHeight = parseFloat(noteFooterHeight.value)
    const infoAreaHeight = isInfoAreaVisible.value || isFlashcardsVisible.value ? 200 : 0
    
    const availableHeight = height - headerHeight - footerHeight - infoAreaHeight
    editorRef.value.$el.style.height = `${availableHeight}px`
  }
})
</script>

<style scoped>
.main-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  height: 100%;
  background-color: var(--surface-color);
  z-index: 1;
}

.main-header {
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}

.main-content {
  display: flex;
  flex-direction: column;
  flex: 1;
  overflow: hidden;
  padding: var(--padding);
}

.editor {
  flex: 1;
  overflow: auto;
  margin-bottom: var(--padding);
  transition: flex 0.3s ease-out;
}

.editor-expanded {
  flex: 1;
}

.info-area {
  height: 220px;
  overflow: auto;
  transition: all 0.3s ease-out;
  margin-bottom: 16px;
}

.flashcards-area {
  height: 220px;
  overflow: auto;
  transition: all 0.3s ease-out;
  margin-bottom: 16px;
}

.slide-fade-enter-active,
.slide-fade-leave-active {
  transition: all 0.3s ease-out;
}

.slide-fade-enter-from,
.slide-fade-leave-to {
  transform: translateY(20px);
  opacity: 0;
}

.main-footer {
  display: flex;
  align-items: center;
  padding: 0 var(--padding);
}
</style>
