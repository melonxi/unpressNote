<template>
  <div class="sidebar-toolbar">
    <div class="button-group">
      <el-tooltip :content="noteStore.isSelectionMode ? '退出选择模式' : '进入选择模式'" placement="bottom">
        <el-button @click="noteStore.toggleSelectionMode" :icon="noteStore.isSelectionMode ? Close : Select" circle></el-button>
      </el-tooltip>
      <el-tooltip content="新建笔记" placement="bottom">
        <el-button @click="createNewNote" :icon="Plus" circle></el-button>
      </el-tooltip>
      <el-tooltip content="同步笔记" placement="bottom">
        <el-button @click="syncNotes" :icon="Refresh" circle></el-button>
      </el-tooltip>
      <el-tooltip content="管理" placement="bottom">
        <el-button @click="toggleManagement" :icon="Management" circle></el-button>
      </el-tooltip>
      <el-tooltip content="设置" placement="bottom">
        <el-button @click="goToSettings" :icon="Setting" circle></el-button>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup>
import { Plus, Refresh, Setting, Select, Close, Management } from '@element-plus/icons-vue'
import { useNoteStore, useSyncStore } from '@/store'
import { computed } from 'vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { useRouter } from 'vue-router'

const noteStore = useNoteStore()
const syncStore = useSyncStore()
const router = useRouter()

const emit = defineEmits(['toggle-management'])

const hasSelectedNotes = computed(() => noteStore.selectedNotes.length > 0)

const createNewNote = async () => {
  try {
    const createdNote = await noteStore.createNote('0', 'New Note') // 使用字符串 '0' 作为父ID
    ElMessage.success('新笔记创建成功')
    router.push(`/note/${createdNote.id}`)
  } catch (error) {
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

const toggleManagement = () => {
  emit('toggle-management')
}
</script>

<style scoped>
.sidebar-toolbar {
  padding: 0 16px;
  height: 100%;
  width: 100%;
  display: flex;
  align-items: center;
}

.button-group {
  display: flex;
  justify-content: space-between;
  width: 100%;
}

.button-group :deep(.el-button:first-child) {
  margin-left: 0;
}

.button-group :deep(.el-button:last-child) {
  margin-right: 0;
}
</style>
