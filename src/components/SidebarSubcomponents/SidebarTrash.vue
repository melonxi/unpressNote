<template>
  <div class="sidebar-trash">
    <div class="trash-header">
      <el-input
        v-if="!hasSelection"
        v-model="filterText"
        placeholder="搜索垃圾箱"
        size="small"
      >
        <template #prepend>
          <div class="square-prepend">
            <el-checkbox
              v-model="selectAll"
              @change="handleSelectAllChange"
              :indeterminate="isIndeterminate"
            />
          </div>
        </template>
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>

      <el-input
        v-else
        :model-value="selectedKeys.length + ' selected'"
        size="small"
        readonly
      >
        <template #prepend>
          <div class="square-prepend">
            <el-checkbox
              v-model="selectAll"
              @change="handleSelectAllChange"
              :indeterminate="isIndeterminate"
            />
          </div>
        </template>
        <template #append>
          <div class="square-append">
            <el-button 
              type="danger"
              size="small"
              @click="confirmBatchDelete"
            >
              <el-icon><Delete /></el-icon>
            </el-button>
          </div>
        </template>
      </el-input>
    </div>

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
        show-checkbox
        @check="handleCheck"
        @check-change="handleCheckChange"
      >
        <template #default="{ node, data }">
          <span class="custom-tree-node">
            <span class="node-content">
              <el-icon class="custom-tree-icon"><Document /></el-icon>
              <el-tooltip :content="node.label" placement="right" :hide-after="0" :show-after="100" :show-arrow="false">
                <span class="node-label">{{ node.label }}</span>
              </el-tooltip>
            </span>
            <span class="node-actions">
              <el-icon class="action-icon" @click.stop="restoreNote(data.id)"><RefreshRight /></el-icon>
              <el-icon class="action-icon" @click.stop="deleteNote(data.id)"><Delete /></el-icon>
            </span>
          </span>
        </template>
      </el-tree>
      <div v-else class="empty-state">
        <el-icon><Delete theme="outline" /></el-icon>
        <span>垃圾箱为空</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useNoteStore } from '@/store'
import { ElMessageBox, ElMessage } from 'element-plus'
import { Search, Document, RefreshRight, Delete } from '@element-plus/icons-vue'

interface SidebarTreeInstance {
  filter(value: string): void
  setCheckedKeys(keys: string[]): void
  getCheckedKeys(): string[]
}

const noteStore = useNoteStore()
const treeRef = ref<SidebarTreeInstance | null>(null)
const filterText = ref('')

const trashNotes = computed(() => noteStore.trashNotes)

const defaultProps = {
  children: 'children',
  label: 'title',
} as const

watch(filterText, (val) => {
  treeRef.value?.filter(val)
})

const filterNode = (value: string, data: { title: string }): boolean => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

const restoreNote = async (noteId: string): Promise<void> => {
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

const deleteNote = async (noteId: string): Promise<void> => {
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

const emptyTrash = async (): Promise<void> => {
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

const selectedKeys = ref<string[]>([])
const selectAll = ref(false)

const hasSelection = computed(() => selectedKeys.value.length > 0)

const isIndeterminate = computed(() => {
  return selectedKeys.value.length > 0 && 
         selectedKeys.value.length < trashNotes.value.length
})

const handleSelectAllChange = (value: boolean): void => {
  if (treeRef.value) {
    if (value) {
      treeRef.value.setCheckedKeys(trashNotes.value.map(note => note.id))
    } else {
      treeRef.value.setCheckedKeys([])
    }
  }
}

const handleCheck = (_data: unknown, { checkedKeys }: { checkedKeys: string[] }): void => {
  selectedKeys.value = checkedKeys
  selectAll.value = checkedKeys.length === trashNotes.value.length
}

const handleCheckChange = (): void => {
  if (treeRef.value) {
    selectedKeys.value = treeRef.value.getCheckedKeys()
    selectAll.value = selectedKeys.value.length === trashNotes.value.length
  }
}

const confirmBatchDelete = async () => {
  try {
    await ElMessageBox.confirm(
      `确定要永久删除这 ${selectedKeys.value.length} 个笔记吗？此操作不可逆。`,
      '警告',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
      }
    )
    
    for (const noteId of selectedKeys.value) {
      await noteStore.deleteNote(noteId)
    }
    selectedKeys.value = []
    selectAll.value = false
    ElMessage.success('笔记已永久删除')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('批量删除笔记失败:', error)
      ElMessage.error('删除笔记失败')
    }
  }
}
</script>

<style scoped>
.sidebar-trash {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.trash-header {
  padding-left: 16px;
  padding-right: 16px;
}

.tree-container {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  padding-top: 8px;
  padding-bottom: 8px;
  padding-left: 16px;
  padding-right: 16px;
}

.trash-tree {
  background-color: transparent;
}

:deep(.el-tree-node__content) {
  height: 32px;
}

:deep(.el-tree-node__content:hover) {
  background-color: var(--el-fill-color-light);
}

:deep(.el-tree-node__content .el-checkbox) {
  margin-left: 8px;
  margin-right: 10px;
}

:deep(.el-tree-node__expand-icon) {
  display: none;
}

:deep(.el-tree-node.is-checked > .el-tree-node__content) {
  background-color: var(--el-color-primary-light-9);
}

.custom-tree-node {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--font-size-xsmall);
  min-width: 0;
}

.node-content {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
}

.node-label {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-right: 8px;
  min-width: 0;
}

.node-actions {
  display: flex;
  align-items: center;
  visibility: hidden;
  flex-shrink: 0;
}

.action-icon {
  font-size: 16px;
  cursor: pointer;
  margin-left: 8px;
  flex-shrink: 0;
}

:deep(.el-tree-node__content:hover) .node-actions {
  visibility: visible;
}

.empty-state {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  flex: 1;
  color: var(--el-text-color-secondary);
  font-size: 14px;
  height: 100%;
}

.empty-state .el-icon {
  font-size: 32px;
  margin-bottom: 8px;
}

.square-prepend,
.square-append {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.trash-header :deep(.el-input-group__prepend),
.trash-header :deep(.el-input-group__append) {
  padding: 0;
  background-color: var(--el-fill-color-blank);
}

.trash-header :deep(.el-input__wrapper) {
  padding: 0 11px;
}

</style>
