<template>
  <router-view></router-view>
</template>

<script setup>
import { onMounted } from 'vue'
import { useNoteStore, useAIStore } from '@/store'

const noteStore = useNoteStore()
const aiStore = useAIStore()

onMounted(async () => {
  await Promise.all([
    noteStore.initializeNoteTree(),
    aiStore.initializeAIChatHistory()
  ])
})
</script>

<style>
#app {
  height: 100vh;
  overflow: hidden;
}

:root {
  --primary-color: #3f51b5;
  --primary-light: #757de8;
  --primary-dark: #002984;
  --secondary-color: #ff4081;
  --background-color: #ffffff;
  --background-color-light: #f5f5f5;
  --background-color-dark: #212121;
  --background-color-page: #f5f5f5;
  --background-color-page-dark: #212121;
  --background-color-page-light: #ffffff;
  --surface-color: #ffffff;
  --text-primary: #212121;
  --text-secondary: #757575;
  --border-color: #e0e0e0;
  --error-color: #f44336;
  --success-color: #4caf50;
  --warning-color: #ff9800;
  
  --padding: 16px;
  --border-radius: 4px;
  --font-size-xxxsmall: 8px;
  --font-size-xxsmall: 12px;
  --font-size-xsmall: 16px;
  --font-size-small: 20px;
  --font-size-medium: 24px;
  --font-size-large: 28px;
  --font-size-xlarge: 32px;
  --font-size-xxlarge: 36px;
  --font-size-xxxlarge: 40px;
  --font-family: 'Roboto', 'Helvetica', 'Arial', sans-serif;
  --transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  --box-shadow: 0 2px 4px rgba(0,0,0,0.1);
}

html, body {
  margin: 0;
  padding: 0;
  height: 100%;
  font-family: var(--font-family);
  color: var(--text-primary);
  background-color: var(--background-color);
}

/* 全局滚动条样式 */
::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

::-webkit-scrollbar-thumb {
  background-color: rgba(144, 147, 153, 0.3);
  border-radius: 3px;
}

::-webkit-scrollbar-thumb:hover {
  background-color: rgba(144, 147, 153, 0.5);
}

::-webkit-scrollbar-track {
  background-color: transparent;
}

/* 添加以下全局样式 */
* {
  box-sizing: border-box;
}

.el-aside,
.el-main,
.el-header,
.el-footer {
  transition: none !important;
}

/* 可以考虑添加以下样式来优化拖动时的性能 */
body.resizing {
  cursor: col-resize !important;
  user-select: none;
}

body.resizing * {
  pointer-events: none;
}
</style>