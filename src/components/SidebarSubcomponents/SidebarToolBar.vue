<template>
  <div class="toolbar sidebar-toolbar">
    <el-button @click="createNewNote" type="primary">
      <el-icon><Plus /></el-icon>
      New Note
    </el-button>
    <el-button @click="syncNotes">
      <el-icon><Refresh /></el-icon>
      Sync
    </el-button>
  </div>
</template>

<script setup>
import { Plus, Refresh } from '@element-plus/icons-vue'
import { useNoteStore } from '../../store'
import { inject } from 'vue'

const noteHeaderHeight = inject('noteHeaderHeight')
const noteStore = useNoteStore()

const createNewNote = async () => {
  const newNote = {
    title: 'New Note',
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
.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: v-bind(noteHeaderHeight);
}

.el-button {
  margin: 0 4px;
}

.el-button:first-child {
  margin-left: 0;
}

.el-button:last-child {
  margin-right: 0;
}
</style>
