<template>
  <div class="toolbar sidebar-toolbar button-group">
    <el-tooltip :content="noteStore.isSelectionMode ? '退出选择模式' : '进入选择模式'" placement="bottom">
      <el-button @click="noteStore.toggleSelectionMode" :icon="noteStore.isSelectionMode ? Close : Select" circle></el-button>
    </el-tooltip>
    <el-tooltip content="新建笔记" placement="bottom">
      <el-button @click="createNewNote" :icon="Plus" circle></el-button>
    </el-tooltip>
    <el-tooltip content="同步笔记" placement="bottom">
      <el-button @click="syncNotes" :icon="Refresh" circle></el-button>
    </el-tooltip>
    <el-tooltip content="批量删除" placement="bottom">
      <el-button 
        @click="batchDelete" 
        :icon="Delete" 
        circle 
        :disabled="!hasSelectedNotes"
      ></el-button>
    </el-tooltip>
    <el-tooltip content="设置" placement="bottom">
      <el-button @click="goToSettings" :icon="Setting" circle></el-button>
    </el-tooltip>
  </div>
</template>

<script setup>
import { Plus, Refresh, Delete, Setting, Select, Close } from '@element-plus/icons-vue'
import { useNoteStore, useSyncStore } from '@/store'
import { computed } from 'vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { useRouter } from 'vue-router'

const noteStore = useNoteStore()
const syncStore = useSyncStore()
const router = useRouter()

const hasSelectedNotes = computed(() => noteStore.selectedNotes.length > 0)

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

const batchDelete = async () => {
  try {
    await ElMessageBox.confirm(
      `确定要删除选中的 ${noteStore.selectedNotes.length} 个笔记吗？`,
      '警告',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
      }
    )
    await noteStore.batchDeleteNotes(noteStore.selectedNotes)
    ElMessage.success('选中的笔记已删除')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to delete notes:', error)
      ElMessage.error('删除笔记失败')
    }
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
  padding: 0 10px;
  height: 100%;
  display: flex;
  align-items: center;
}

.el-button {
  background-color: var(--background-color);
  border: 1px solid var(--border-color);
  color: var(--text-secondary);
  transition: all 0.3s;
}

.el-button:hover {
  background-color: var(--hover-color);
  border-color: var(--primary-color);
  color: var(--primary-color);
}

.el-button:active,
.el-button.is-active {
  background-color: var(--primary-color);
  border-color: var(--primary-color);
  color: var(--text-inverted);
}
</style>
