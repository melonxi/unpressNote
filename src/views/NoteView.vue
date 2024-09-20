<template>
  <el-container class="note-view">
    <el-aside width="250px" class="sidebar">
      <el-container class="sidebar-container">
        <el-header class="sidebar-header" height="30px">
          <SidebarToolBar />
        </el-header>
        <el-main class="sidebar-main">
          <SidebarNoteList />
        </el-main>
        <el-footer class="sidebar-footer" height="20px">
          <SidebarStatus />
        </el-footer>
      </el-container>
    </el-aside>
    <el-container class="main-area">
      <el-header class="main-header" height="30px">
        <MainAreaTabBar />
      </el-header>
      <el-main class="main-content">
        <MainAreaNoteEditor />
      </el-main>
      <el-footer class="main-footer" height="20px">
        <MainAreaStatusBar />
      </el-footer>
    </el-container>
  </el-container>
</template>

<script setup>
import SidebarToolBar from '../components/SidebarSubcomponents/SidebarToolBar.vue'
import SidebarNoteList from '../components/SidebarSubcomponents/SidebarNoteList.vue'
import SidebarStatus from '../components/SidebarSubcomponents/SidebarStatusBar.vue'
import MainAreaTabBar from '../components/MainAreaSubcomponents/MainAreaTabBar.vue'
import MainAreaNoteEditor from '../components/MainAreaSubcomponents/MainAreaNoteEditor.vue'
import MainAreaStatusBar from '../components/MainAreaSubcomponents/MainAreaStatusBar.vue'
</script>

<style>
:root {
  --primary-color: #409EFF;
  --background-color: #f5f7fa;
  --border-color: #dcdfe6;
  --text-color: #303133;
  --secondary-text-color: #606266;
  --padding: 15px;
  --border-radius: 4px;
  --header-height: 50px;
  --footer-height: 40px;
  --font-size-small: 12px;
  --font-size-medium: 14px;
  --font-size-large: 16px;
  --font-family: 'Helvetica Neue', Helvetica, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', '微软雅黑', Arial, sans-serif;
}

.note-view {
  height: 100vh;
  display: flex;
  font-family: var(--font-family);
  color: var(--text-color);
  background-color: var(--background-color);
}

.sidebar, .main-area {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.sidebar-header, .main-header {
  height: var(--header-height);
  line-height: var(--header-height);
  padding: 0 var(--padding);
  background-color: white;
  font-size: var(--font-size-large);
}

.sidebar-main, .main-content {
  flex-grow: 1;
  padding: var(--padding);
}

.sidebar-footer, .main-footer {
  height: var(--footer-height);
  line-height: var(--footer-height);
  padding: 0 var(--padding);
  background-color: var(--background-color);
  color: var(--secondary-text-color);
  font-size: var(--font-size-small);
}

.el-button {
  --el-button-font-weight: 400;
  font-size: var(--font-size-medium);
  color: var(--text-color);
  background-color: var(--background-color);
  border: 1px solid var(--border-color);
  border-radius: var(--border-radius);
  padding: 8px 16px;
  cursor: pointer;
  transition: background-color 0.3s, color 0.3s;
}

.el-button:hover {
  background-color: var(--primary-color);
  color: white;
}

.el-button:active {
  background-color: var(--primary-color);
  color: white;
  opacity: 0.8;
}

.el-icon {
  margin-right: 5px;
  vertical-align: middle;
}

.el-aside, .el-header, .el-footer {
  border: none;
}

.el-main {
  border-left: 1px solid var(--border-color);
}

.sidebar-footer, .main-footer {
  border-top: 1px solid var(--border-color);
}
</style>
