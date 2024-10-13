<template>
  <router-view></router-view>
</template>

<script setup>
import { onMounted } from 'vue'
import { useNoteStore, useAIStore, useNoteOverviewStore, useTagStore } from '@/store'

const noteStore = useNoteStore()
const aiStore = useAIStore()
const noteOverviewStore = useNoteOverviewStore()
const tagStore = useTagStore()

onMounted(async () => {
  await Promise.all([
    noteStore.initializeNoteTree(),
    aiStore.initializeAIChatHistory(),
    noteOverviewStore.initializeNoteOverviews(),
    tagStore.fetchTags()
  ])
})
</script>

<style>
#app {
  height: 100vh;
  overflow: hidden;
}

:root {
  --font-size-xxxsmall: 10px;
  --font-size-xxsmall: 12px;
  --font-size-xsmall: 14px;
  --font-size-small: 16px;
  --font-size-medium: 18px;
  --font-size-large: 20px;
  --font-size-xlarge: 24px;
  --font-size-xxlarge: 28px;
  --font-size-xxxlarge: 32px;

  /* 基础字体大小 */
  --font-size-base: var(--font-size-small);
  /* 基础颜色 */
  --black: #000000;
  --white: #FFFFFF;
  --gray-1: #F8F9FA;
  --gray-2: #E9ECEF;
  --gray-3: #DEE2E6;
  --gray-4: #CED4DA;
  --gray-4-footer: #5a5e62;
  --gray-5: #373232;


  /* 主题颜色 */
  --primary-color: #6667AB; /* Very Peri */
  --primary-light: #9091CE;
  --primary-dark: #444472;
  
  --secondary-color: #9BC4E2; /* 浅蓝色 */
  --secondary-light: #CADEF0;
  --secondary-dark: #649AC4;

  /* 背景颜色 */
  --background-color: #F0F2FF;
  --background-color-light: #CACDFF;
  --background-color-middle: #DCDCDC;
  --background-color-dark: #32323C;
  --background-color-page: #CADEF0;
  --background-color-page-dark: #2D2D37;
  --background-color-page-light: #FFFFFF;

  /* 表面颜色 */
  --surface-color: #FFFFFF;
  --surface-light: #F5F7FF;
  --surface-dark: #E1E3F0;

  /* 文本颜色 */
  --text-primary: #32323C;
  --text-secondary: #78787E;
  --text-inverted: #FFFFFF;

  /* 边框颜色 */
  --border-color: #C8C8DC;
  --border-color-dark: #78787E;

  /* 悬停颜色 */
  --hover-primary: #7B7CBE;
  --hover-secondary: #A8CDEC;
  --hover-background: #F0F0FF;

  /* 状态颜色 */
  --error-color: #E81123;
  --error-light: #FF8080;
  --error-dark: #BF0000;

  --success-color: #4CAF50;
  --success-light: #81C784;
  --success-dark: #388E3C;

  --warning-color: #FFB74D;
  --warning-light: #FFF3B0;
  --warning-dark: #FF8E4E;

  --info-color: #00BCD4;
  --info-light: #80DEEA;
  --info-dark: #0097A7;

  /* 按钮颜色 */
  --button-primary-bg: #6667AB;
  --button-primary-text: #FFFFFF;
  --button-secondary-bg: #9BC4E2;
  --button-secondary-text: #FFFFFF;

  /* 阴影颜色 */
  --shadow-color: rgba(0, 0, 0, 0.1);
  --shadow-dark: rgba(0, 0, 0, 0.2);
  --shadow-light: rgba(0, 0, 0, 0.05);

  /* ... 其他变量保持不变 ... */
}

html, body {
  margin: 0;
  padding: 0;
  height: 100%;
  font-family: var(--font-family);
  color: var(--text-primary);
  background-color: transparent;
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


/* 全局按钮样式 */
.el-button {
  background-color: transparent;
  border: none;
  color: var(--gray-5);
  transition: all 0.3s;
  padding: 0; /* 移除内边距 */
  border-radius: 4px; /* 默认圆角 */
}

.el-button:hover {
  background-color: var(--gray-3);
  color: var(--gray-5);
}

.el-button:active,
.el-button.is-active {
  background-color: var(--gray-3);
  color: var(--gray-5);
}

.el-button.is-disabled {
  background-color: transparent;
  color: var(--text-disabled);
  opacity: 0.5;
}

/* 圆角方形按钮样式 */
.el-button.is-circle {
  border-radius: 4px; /* 与普通按钮保持一致的圆角 */
  padding: 0; /* 移除内边距 */
  min-width: 32px; /* 确保按钮为正方形 */
  min-height: 32px;
}

/* 工具栏按钮组样式 */
.toolbar-buttons.button-group {
  display: flex;
  gap: 8px;
}

/* Add this new style for status bars */
.status-bar {
  height: 100%;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 0 16px;
  overflow: hidden; /* Hide overflowing content */
}

.status-item {
  color: var(--text-secondary);
  font-size: var(--font-size-xxsmall);
  margin-left: 16px; /* Consistent spacing between items */
  white-space: nowrap; /* Prevent wrapping of text */
  overflow: hidden; /* Hide overflowing content */
  text-overflow: ellipsis; /* Show ellipsis for overflowing text */
  flex-shrink: 1; /* Allow items to shrink if necessary */
  min-width: 0; /* Allow flexbox to shrink items below their minimum content size */
}

/* Ensure the first item doesn't have a left margin and takes available space */
.status-bar > :first-child {
  margin-left: auto;
  flex-grow: 1; /* Allow the first item to grow and take available space */
}

/* 添加以下全局 el-tree 样式 */
:deep(.el-tree) {
  background-color: transparent;
}

:deep(.el-tree-node__content) {
  height: 32px;
  border-radius: 4px;
  transition: all 0.3s;
  display: flex;
  align-items: center;
  padding-right: 8px;
  padding-left: 8px;
  background-color: transparent;
  color: var(--text-secondary);
}

:deep(.el-tree-node__content:hover) {
  background-color: var(--gray-3);
  color: var(--primary-color);
}

:deep(.el-tree-node.is-current > .el-tree-node__content) {
  background-color: var(--gray-5);
  color: var(--primary-dark);
}

:deep(.el-tree-node__content:active) {
  background-color: var(--gray-5);
  color: var(--primary-dark);
}

/* 字体大小 */


/* ... 其他样式保持不变 ... */
</style>
