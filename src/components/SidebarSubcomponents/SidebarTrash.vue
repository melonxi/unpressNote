<template>
  <div class="sidebar-trash">
    <el-input
      v-model="filterText"
      placeholder="搜索垃圾箱"
      size="small"
    >
      <template #prefix>
        <el-icon><Search /></el-icon>
      </template>
    </el-input>
    <div class="tree-container">
      <el-tree
        v-if="trashNotes.length > 0"
        ref="treeRef"
        class="trash-tree"
        node-key="id"
        :data="trashNotes"
        :props="defaultProps"
        :filter-node-method="filterNode"
        :expand-on-click-node="false"
        :indent="0"
      >
        <template #default="{ node, data }">
          <span class="custom-tree-node">
            <span class="node-content">
              <el-icon class="custom-tree-icon"><Document /></el-icon>
              <el-tooltip :content="data.title" placement="right" :show-after="500">
                <span class="note-title">{{ data.title }}</span>
              </el-tooltip>
            </span>
            <span class="node-actions">
              <el-icon class="action-icon" @click.stop="restoreNote(data.id)"><RefreshRight /></el-icon>
              <el-icon class="action-icon" @click.stop="deleteNote(data.id)"><Delete /></el-icon>
            </span>
          </span>
        </template>
      </el-tree>
      <div v-else class="empty-state">No Trash</div>
    </div>
    <el-button @click="emptyTrash" :disabled="trashNotes.length === 0" type="danger" size="small">
      清空垃圾箱
    </el-button>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useNoteStore } from '@/store'
import { ElMessageBox, ElMessage } from 'element-plus'
import { Search, Document, RefreshRight, Delete } from '@element-plus/icons-vue'

const noteStore = useNoteStore()
const treeRef = ref(null)
const filterText = ref('')

const trashNotes = computed(() => noteStore.trashNotes)

const defaultProps = {
  children: 'children',
  label: 'title',
}

watch(filterText, (val) => {
  treeRef.value?.filter(val)
})

const filterNode = (value, data) => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

const restoreNote = async (noteId) => {
  try {
    await ElMessageBox.confirm('确定要恢复这个笔记吗？', '确认', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'info',
    })
    await noteStore.restoreNoteFromTrash(noteId)
    ElMessage.success('笔记已恢复')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to restore note:', error)
      ElMessage.error('恢复笔记失败')
    }
  }
}

const deleteNote = async (noteId) => {
  try {
    await ElMessageBox.confirm('确定要永久删除这个笔记吗？此操作不可逆。', '警告', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
    })
    await noteStore.deleteNote(noteId)
    ElMessage.success('笔记已永久删除')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to delete note:', error)
      ElMessage.error('删除笔记失败')
    }
  }
}

const emptyTrash = async () => {
  try {
    await ElMessageBox.confirm('确定要清空垃圾箱吗？此操作不可逆。', '警告', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
    })
    await noteStore.emptyTrash()
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to empty trash:', error)
      ElMessage.error('清空垃圾箱失败')
    }
  }
}
</script>

<style scoped>
.sidebar-trash {
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
}

.tree-container {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

.trash-tree {
  background-color: transparent;
}

:deep(.el-tree-node__content) {
  height: 32px;
  border-radius: 4px;
  padding: 0 8px;
}

.custom-tree-node {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--font-size-xsmall);
}

.node-content {
  display: flex;
  align-items: center;
  flex: 1;
}

.note-title {
  margin-left: 8px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.node-actions {
  display: flex;
  align-items: center;
  visibility: hidden;
}

.action-icon {
  font-size: 16px;
  cursor: pointer;
  margin-left: 8px;
}

:deep(.el-tree-node__content:hover) .node-actions {
  visibility: visible;
}

.empty-state {
  display: flex;
  justify-content: center;
  align-items: center;
  flex: 1;
  color: var(--el-text-color-secondary);
  font-size: 14px;
}
</style>