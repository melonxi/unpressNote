<template>
  <el-menu class="sidebar-toolbar" mode="horizontal">
    <el-menu-item index="1" @click="createNewNote">
      <el-icon><Plus /></el-icon>
      <span>新建笔记</span>
    </el-menu-item>
    <el-menu-item index="2" @click="syncNotes">
      <el-icon><Refresh /></el-icon>
      <span>同步</span>
    </el-menu-item>
  </el-menu>
</template>

<script setup>
import { Plus, Refresh } from '@element-plus/icons-vue'
import { useNoteStore } from '../../store'

const noteStore = useNoteStore()

const createNewNote = async () => {
  const newNote = {
    title: '空笔记',
    content: '',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }
  await noteStore.addNote(newNote)
}

const syncNotes = async () => {
  await noteStore.syncWithBackend()
}
</script>

<style scoped>
.sidebar-toolbar {
  border-bottom: none;
  width: 100%;
  font-size: var(--font-size-medium);
  color: var(--text-color);
}

.el-menu-item {
  padding: var(--padding);
  height: var(--header-height);
  line-height: var(--header-height);
}

.el-icon {
  margin-right: 5px;
}
</style>
