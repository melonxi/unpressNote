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
  /* 基础颜色 */
  --black: #000000;
  --white: #FFFFFF;
  --gray-1: #F8F9FA;
  --gray-2: #E9ECEF;
  --gray-3: #DEE2E6;
  --gray-4: #CED4DA;
  --gray-5: #ADB5BD;
  --gray-6: #6C757D;
  --gray-7: #495057;
  --gray-8: #343A40;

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
  --background-color-page: #F0F2FF;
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

/* 全局按钮样式 */
.el-button {
  background-color: transparent;
  border: none;
  color: var(--text-secondary);
  transition: all 0.3s;
  padding: 8px 12px;
  border-radius: 4px; /* 默认圆角 */
}

.el-button:hover {
  background-color: var(--gray-3);
  color: var(--primary-color);
}

.el-button:active,
.el-button.is-active {
  background-color: var(--gray-5);
  color: var(--primary-dark);
}

.el-button.is-disabled {
  background-color: transparent;
  color: var(--text-disabled);
  opacity: 0.5;
}

/* 圆角方形按钮样式 */
.el-button.is-circle {
  border-radius: 4px; /* 与普通按钮保持一致的圆角 */
  padding: 8px;
  min-width: 32px; /* 确保按钮为正方形 */
  min-height: 32px;
}

/* 工具栏按钮组样式 */
.toolbar-buttons.button-group {
  display: flex;
  gap: 8px;
}

/* 特定类型按钮样式 */
.el-button--primary {
  color: var(--primary-color);
  border-color: var(--primary-color);
}

.el-button--success {
  color: var(--success-color);
  border-color: var(--success-color);
}

.el-button--warning {
  color: var(--warning-color);
  border-color: var(--warning-color);
}

.el-button--info {
  color: var(--info-color);
  border-color: var(--info-color);
}

/* 按钮悬停和激活状态 */
.el-button--primary:hover,
.el-button--primary:active,
.el-button--success:hover,
.el-button--success:active,
.el-button--warning:hover,
.el-button--warning:active,
.el-button--info:hover,
.el-button--info:active {
  background-color: var(--hover-background);
}

/* ... 其他样式 ... */

/* Add this new style for status bars */
.status-bar {
  height: var(--note-footer-height);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 0 var(--padding);
  width: 100%;
}

.status-item {
  color: var(--text-secondary);
  font-size: var(--font-size-xxsmall);
  margin-left: 20px; /* Consistent spacing between items */
}

/* Ensure the first item doesn't have a left margin */
.status-bar > :first-child {
  margin-left: auto;
}

/* ... rest of the existing styles ... */
</style>