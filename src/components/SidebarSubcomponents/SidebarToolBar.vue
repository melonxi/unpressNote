<template>
  <div class="toolbar sidebar-toolbar button-group">
    <el-tooltip content="新建笔记" placement="bottom">
      <el-button @click="createNewNote" type="primary" :icon="Plus" circle></el-button>
    </el-tooltip>
    <el-tooltip content="同步笔记" placement="bottom">
      <el-button @click="syncNotes" :icon="Refresh" circle></el-button>
    </el-tooltip>
    <el-tooltip content="清空所有笔记" placement="bottom">
      <el-button @click="showClearConfirmation" type="danger" :icon="Delete" circle></el-button>
    </el-tooltip>
    <el-tooltip content="设置" placement="bottom">
      <el-button @click="goToSettings" :icon="Setting" circle></el-button>
    </el-tooltip>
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
.sidebar-toolbar {
  padding: 8px;
}

/* 移除其他按钮相关的样式，使用全局样式 */
</style>
