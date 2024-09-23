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
    <el-button @click="showClearConfirmation" type="danger">
      <el-icon><Delete /></el-icon>
      Clear All
    </el-button>
  </div>
</template>

<script setup>
import { Plus, Refresh, Delete } from '@element-plus/icons-vue'
import { useNoteStore } from '../../store'
import { inject } from 'vue'
import { ElMessageBox } from 'element-plus'

const noteHeaderHeight = inject('noteHeaderHeight')
const noteStore = useNoteStore()

const createNewNote = async () => {
  const newNote = {
    title: 'New Note',
    content: '',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    parent_id: 0, // 明确设置 parent_id 为 0
  }
  await noteStore.addNote(newNote)
}

const syncNotes = async () => {
  await noteStore.syncWithBackend()
}

const showClearConfirmation = () => {
  ElMessageBox.confirm(
    '此操作将永久删除所有笔记数据，是否继续？',
    '警告',
    {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
      customClass: 'custom-message-box danger',
    }
  ).then(() => {
    clearAllNotes()
  }).catch(() => {
    // 用户取消操作，不执行任何动作
  })
}

const clearAllNotes = async () => {
  try {
    await noteStore.clearAllNotes()
    ElMessageBox.alert('所有笔记数据已清空', '操作成功', {
      confirmButtonText: '确定',
      type: 'success',
    })
  } catch (error) {
    ElMessageBox.alert('清空笔记数据失败', '操作失败', {
      confirmButtonText: '确定',
      type: 'error',
    })
  }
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

:deep(.custom-message-box.danger .el-message-box__status) {
  color: var(--el-color-danger);
}

:deep(.custom-message-box.danger .el-button--primary) {
  background-color: var(--el-color-danger);
  border-color: var(--el-color-danger);
}

:deep(.custom-message-box.danger .el-button--primary:hover) {
  background-color: var(--el-color-danger-light-3);
  border-color: var(--el-color-danger-light-3);
}
</style>
