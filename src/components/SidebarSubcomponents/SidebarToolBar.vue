<template>
  <div class="toolbar sidebar-toolbar">
    <el-button @click="createNewNote" type="primary" :icon="Plus" circle></el-button>
    <el-button @click="syncNotes" :icon="Refresh" circle></el-button>
    <el-button @click="showClearConfirmation" type="danger" :icon="Delete" circle></el-button>
    <el-button @click="goToSettings" :icon="Setting" circle></el-button>
  </div>
</template>

<script setup>
import { Plus, Refresh, Delete, Setting } from '@element-plus/icons-vue'
import { useNoteStore, useSyncStore } from '@/store'
import { inject } from 'vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { useRouter } from 'vue-router'

const noteStore = useNoteStore()
const syncStore = useSyncStore()
const router = useRouter()

const createNewNote = async () => {
  try {
    const newNote = {
      title: 'New Note',
      content: '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      parent_id: 0,
    }
    const createdNote = await noteStore.addNote(newNote)
    ElMessage.success('新笔记创建成功')
    noteStore.openNote(createdNote)
  } catch (error) {
    console.error('Failed to create new note:', error)
    ElMessage.error('创建新笔记失败')
  }
}

const syncNotes = async () => {
  try {
    await syncStore.syncWithBackend()
    ElMessage.success('笔记同步成功')
  } catch (error) {
    console.error('Failed to sync notes:', error)
    ElMessage.error('笔记同步失败')
  }
}

const showClearConfirmation = () => {
  ElMessageBox.confirm(
    '确定要清空所有笔记吗？此操作不可逆。',
    '警告',
    {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
    }
  )
    .then(() => {
      noteStore.clearAllNotes()
    })
    .catch(() => {
      ElMessage.info('已取消清空操作')
    })
}

const goToSettings = () => {
  router.push('/settings')
}
</script>

<style scoped>
.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px;
  background-color: var(--el-bg-color-overlay);
}

.sidebar-toolbar {
  flex-wrap: wrap;
}

.el-button {
  margin: 2px;
  background: transparent;
  border: none;
  padding: 4px;
  color: var(--el-text-color-regular);
  font-size: 14px;
  line-height: 1;
  height: 24px;
  width: 24px;
}

.el-button:hover {
  color: var(--el-color-primary);
}

.el-button[type="primary"] {
  color: var(--el-color-primary);
}

.el-button[type="danger"] {
  color: var(--el-color-danger);
}

.el-button[type="primary"]:hover,
.el-button[type="danger"]:hover {
  opacity: 0.8;
}

:deep(.el-button .el-icon) {
  font-size: 16px;
}
</style>
