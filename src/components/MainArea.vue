<template>
  <el-container class="main-area" ref="mainAreaRef">
    <el-header :height="noteHeaderHeight" class="main-header">
      <MainAreaTabBar />
    </el-header>
    <el-main class="main-content">
      <div class="content-wrapper">
        <MainAreaNoteEditor class="editor" ref="editorRef" />
        <div v-if="showLinkPreview" class="link-preview-area">
          <Text :text="linkContent" />
        </div>
        <MainAreaBrowser />
      </div>
      <transition name="slide-fade">
        <div v-if="isInfoAreaVisible" class="info-area">
          <NoteInfArea />
        </div>
      </transition>
    </el-main>
    <el-footer :height="noteFooterHeight" class="main-footer">
      <MainAreaStatusBar />
    </el-footer>
  </el-container>
</template>

<script setup lang="ts">
import { inject, ref, provide, type ComponentPublicInstance, type Ref } from 'vue'
import MainAreaTabBar from './MainAreaSubcomponents/MainAreaTabBar.vue'
import MainAreaNoteEditor from './MainAreaSubcomponents/MainAreaNoteEditor.vue'
import MainAreaStatusBar from './MainAreaSubcomponents/MainAreaStatusBar.vue'
import MainAreaBrowser from './MainAreaSubcomponents/MainAreaBrowser.vue'
import NoteInfArea from './NoteInfArea.vue'
import { useResizeObserver } from '@vueuse/core'
import Text from './Text.vue'

const noteHeaderHeight = inject<Ref<string>>('noteHeaderHeight', ref('50px'))
const noteFooterHeight = inject<Ref<string>>('noteFooterHeight', ref('30px'))

const isInfoAreaVisible = ref(false)

const toggleInfoArea = (): void => {
  isInfoAreaVisible.value = !isInfoAreaVisible.value
}

// 注入搜索相关方法
provide('isInfoAreaVisible', isInfoAreaVisible)
provide('toggleInfoArea', toggleInfoArea)

const mainAreaRef = ref<HTMLElement | null>(null)
const editorRef = ref<(ComponentPublicInstance & { $el: HTMLElement }) | null>(null)

// 监听主区域大小变化
useResizeObserver(mainAreaRef, (entries) => {
  const entry = entries[0]
  const { height } = entry.contentRect
  
  // 动态调整编辑器高度
  if (editorRef.value?.$el) {
    const headerHeight = parseFloat(noteHeaderHeight.value)
    const footerHeight = parseFloat(noteFooterHeight.value)
    const infoAreaHeight = isInfoAreaVisible.value ? 200 : 0
    
    const availableHeight = height - headerHeight - footerHeight - infoAreaHeight
    editorRef.value.$el.style.height = `${availableHeight}px`
  }
})

// 将 isFullWidth 改为 editorWidth
const editorWidth = ref('default') // 可选值: 'default', 'medium', 'full'

// 修改 provide 的内容
provide('editorWidth', editorWidth)
provide('toggleEditorWidth', (): void => {
  // 循环切换三种宽度
  if (editorWidth.value === 'default') {
    editorWidth.value = 'medium'
  } else if (editorWidth.value === 'medium') {
    editorWidth.value = 'full'
  } else {
    editorWidth.value = 'default'
  }
})

// 添加缺失的变量
const showLinkPreview = ref(false)
const linkContent = ref('')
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
  transition: all 0.3s ease-out;
  margin-left: auto;
  margin-right: auto;
  width: 100%;
  max-width: v-bind("editorWidth === 'full' ? '100%' : editorWidth === 'medium' ? '1200px' : '842px'");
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

.content-wrapper {
  display: flex;
  height: 100%;
  width: 100%;
  gap: var(--padding);
}

.editor {
  flex: 1;
  min-width: 0;
}

.link-preview-area {
  width: 50%;
  padding: 16px;
  border-left: 1px solid var(--el-border-color-light);
  overflow-y: auto;
}
</style>
