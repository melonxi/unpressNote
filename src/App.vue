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
  --primary-color: rgb(102, 103, 171); /* 主色：Very Peri */
  --primary-light: rgb(144, 145, 206); /* 浅主色 */
  --primary-dark: rgb(68, 68, 114); /* 深主色 */
  
  --secondary-color: rgb(155, 196, 226); /* 辅助色：浅蓝色 */
  --secondary-light: rgb(202, 222, 240); /* 浅辅助色 */
  --secondary-dark: rgb(100, 154, 196); /* 深辅助色 */

  --background-color: rgb(240, 242, 255); /* 背景色：Very Peri 的极浅版本 */
  --background-color-light: rgb(202, 205, 255); /* 浅背景色 */
  --background-color-middle: rgb(220, 220, 220); /* 中性背景色 */
  --background-color-dark: rgb(50, 50, 60); /* 深背景色 */
  --background-color-page: rgb(240, 242, 255); /* 页面背景色 */
  --background-color-page-dark: rgb(45, 45, 55); /* 深色页面背景 */
  --background-color-page-light: rgb(255, 255, 255); /* 浅色页面背景 */

  --surface-color: rgb(255, 255, 255); /* 表面色（卡片、面板） */
  --surface-light: rgb(245, 247, 255); /* 浅表面色 */
  --surface-dark: rgb(225, 227, 240); /* 深表面色 */

  --text-primary: rgb(50, 50, 60); /* 主文本颜色 */
  --text-secondary: rgb(120, 120, 130); /* 次文本颜色 */
  --text-inverted: rgb(255, 255, 255); /* 反色文本（暗背景上的文字） */

  --border-color: rgb(200, 200, 220); /* 边框颜色 */
  --border-color-dark: rgb(120, 120, 130); /* 深色边框 */

  --hover-primary: rgb(123, 124, 190); /* 主色悬停 */
  --hover-secondary: rgb(168, 205, 236); /* 辅助色悬停 */
  --hover-background: rgb(240, 240, 255); /* 背景色悬停 */

  --error-color: rgb(232, 17, 35); /* 错误色 */
  --error-light: rgb(255, 128, 128); /* 错误色浅 */
  --error-dark: rgb(191, 0, 0); /* 错误色深 */

  --success-color: rgb(76, 175, 80); /* 成功色 */
  --success-light: rgb(129, 199, 132); /* 成功色浅 */
  --success-dark: rgb(56, 142, 60); /* 成功色深 */

  --warning-color: rgb(255, 183, 77); /* 警告色 */
  --warning-light: rgb(255, 243, 176); /* 警告色浅 */
  --warning-dark: rgb(255, 142, 78); /* 警告色深 */

  --info-color: rgb(0, 188, 212); /* 信息色：蓝色 */
  --info-light: rgb(128, 222, 234); /* 信息色浅 */
  --info-dark: rgb(0, 151, 167); /* 信息色深 */

  --button-primary-bg: rgb(102, 103, 171); /* 主按钮背景色 */
  --button-primary-text: rgb(255, 255, 255); /* 主按钮文本色 */
  --button-secondary-bg: rgb(155, 196, 226); /* 次按钮背景色 */
  --button-secondary-text: rgb(255, 255, 255); /* 次按钮文本色 */

  --shadow-color: rgba(0, 0, 0, 0.1); /* 阴影颜色 */
  --shadow-dark: rgba(0, 0, 0, 0.2); /* 深阴影 */
  --shadow-light: rgba(0, 0, 0, 0.05); /* 浅阴影 */


  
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
  display: flex;
  justify-content: center;
  align-items: center;
  transition: all 0.3s;
}

.el-button.is-circle {
  width: 32px;
  height: 32px;
  padding: 8px;
  font-size: 16px;
}

.el-button:hover {
  background-color: var(--hover-secondary);
  color: var(--text-primary);
  transform: translateY(-2px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
}

.el-button:active {
  background-color: var(--primary-color);
  color: var(--text-inverted);
  transform: translateY(0);
  box-shadow: none;
}

/* 按钮组样式 */
.button-group {
  display: flex;
  gap: 8px;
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