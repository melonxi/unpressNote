<template>
  <div class="sidebar-trash">
    <div class="search-container">
      <el-input
        v-model="filterText"
        placeholder="搜索垃圾箱"
      >
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>
      <el-button @click="emptyTrash" :disabled="trashNotes.length === 0" type="danger" size="small">
        清空
      </el-button>
    </div>
    <div class="tree-container">
      <el-tree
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
              <el-icon class="custom-tree-icon">
                <Document />
              </el-icon>
              <el-tooltip :content="data.title" placement="right" :show-after="500">
                <span class="note-title">{{ data.title }}</span>
              </el-tooltip>
            </span>
            <span class="node-actions">
              <el-tooltip content="恢复笔记" placement="top">
                <el-icon class="action-icon" @click.stop="restoreNote(data.id)"><RefreshRight /></el-icon>
              </el-tooltip>
              <el-tooltip content="永久删除" placement="top">
                <el-icon class="action-icon" @click.stop="deleteNote(data.id)"><Delete /></el-icon>
              </el-tooltip>
            </span>
          </span>
        </template>
        <template #empty>
          <div class="empty-tree">
            <el-icon><Delete /></el-icon>
            <span>垃圾箱是空的</span>
          </div>
        </template>
      </el-tree>
    </div>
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
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
}

.search-container {
  padding: var(--padding);
  padding-left: 16px;
  padding-right: 16px;
  flex-shrink: 0;
  display: flex; /* 新增：使用 flex 布局 */
  align-items: center; /* 新增：垂直居中对齐 */
  gap: 8px; /* 新增：添加间距 */
}

.tree-container {
  flex: 1;
  overflow-y: auto;
  
}

.trash-tree {
  background-color: transparent;
  padding: 16px;
}

:deep(.el-tree-node__expand-icon) {
  display: none;
}

.note-title {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--font-size-xsmall);
  text-align: center; /* 新增：文本居中 */
  display: flex; /* 新增：使用 flex 布局 */
  align-items: center; /* 新增：垂直居中 */
}

:deep(.el-tree) {
  background-color: transparent;
}

:deep(.el-tree-node__content) {
  height: 32px;
  border-radius: 4px;
  transition: all 0.3s;
  display: flex;
  align-items: center;
  padding-right: 8px;
  padding-left: 8px;
  background-color: transparent;
  color: var(--gray-5);
}

:deep(.el-tree-node__content:hover) {
  background-color: var(--gray-3);
  color: var(--gray-5);
}



.custom-tree-icon {
  margin-right: 8px;
  font-size: 16px;
  color: var(--gray-5);
}

.custom-tree-node {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--font-size-xsmall);
  padding-right: 8px;
}

.node-content {
  display: flex;
  align-items: center;
  cursor: pointer;
  flex: 1;
}

.node-actions {
  display: flex;
  align-items: center;
  visibility: hidden;
}

.action-icon {
  font-size: 16px;
  color: var(--gray-5);
  cursor: pointer;
  margin-left: 8px;
}

.action-icon:hover {
  color: var(--primary-color);
}

:deep(.el-tree-node__content:hover) .node-actions {
  visibility: visible;
}

.empty-tree {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: var(--gray-5);
}

.empty-tree .el-icon {
  font-size: 48px;
  margin-bottom: 16px;
}
</style>