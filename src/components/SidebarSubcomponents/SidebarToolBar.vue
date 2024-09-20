<template>
  <el-menu class="sidebar-toolbar" mode="horizontal">
    <el-menu-item index="1" @click="createNewNote">
      <el-icon><Plus /></el-icon>
      <span>New Note</span>
    </el-menu-item>
    <el-menu-item index="2" @click="syncNotes">
      <el-icon><Refresh /></el-icon>
      <span>Sync</span>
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
  border-bottom: 1px solid #e6e6e6;
}
</style>