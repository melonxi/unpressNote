<template>
  <div class="toolbar sidebar-toolbar">
    <el-button @click="createNewNote" type="primary" icon="el-icon-plus">
      New Note
    </el-button>
    <el-button @click="syncNotes" icon="el-icon-refresh">
      Sync
    </el-button>
  </div>
</template>

<script setup>
import { Plus, Refresh } from '@element-plus/icons-vue'
import { useNoteStore } from '../../store'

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
  height: 100%;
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
