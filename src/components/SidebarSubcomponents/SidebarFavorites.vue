<template>
  <div class="sidebar-favorites">
    <div class="favorites-header">
      <el-input
        v-if="!hasSelection"
        v-model="filterText"
        placeholder="搜索收藏"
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
              type="warning"
              size="small"
              @click="confirmBatchUnfavorite"
            >
              <el-icon><Star /></el-icon>
            </el-button>
          </div>
        </template>
      </el-input>
    </div>

    <div class="tree-container">
      <el-tree
        v-if="favoriteNotes.length > 0"
        ref="treeRef"
        :data="favoriteNotes"
        :props="defaultProps"
        :filter-node-method="filterNode"
        node-key="id"
        :expand-on-click-node="false"
        :indent="0"
        show-checkbox
        @check="handleCheck"
        @check-change="handleCheckChange"
        @node-click="handleNodeClick"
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
              <el-icon class="action-icon" @click.stop="unfavoriteNote(data.id)"><StarFilled /></el-icon>
            </span>
          </span>
        </template>
      </el-tree>
      <div v-else class="empty-state">
        <el-icon><Star theme="outline" /></el-icon>
        <span>没有收藏</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useNoteStore } from '@/store'
import type { NoteTreeItem } from '@/store/noteStore'
import { useRouter } from 'vue-router'
import { StarFilled, Document, Search, Star } from '@element-plus/icons-vue'
import { ElMessageBox, ElMessage } from 'element-plus'

interface SidebarTreeInstance {
  filter(value: string): void
  setCheckedKeys(keys: string[]): void
  getCheckedKeys(): string[]
}

const noteStore = useNoteStore()
const router = useRouter()
const treeRef = ref<SidebarTreeInstance | null>(null)
const filterText = ref('')

const favoriteNotes = computed(() => noteStore.favoriteNotes)

const defaultProps = {
  children: 'children',
  label: 'title',
} as const

watch(filterText, (val) => {
  treeRef.value?.filter(val)
})

const filterNode = (value: string, data: NoteTreeItem): boolean => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

const handleNodeClick = (data: NoteTreeItem): void => {
  void noteStore.openNote(data)
  noteStore.setCurrentNote(data.id)
  void router.push(`/note/${data.id}`)
}

const unfavoriteNote = (noteId: string): void => {
  void noteStore.toggleFavorite(noteId)
}

const selectedKeys = ref<string[]>([])
const selectAll = ref(false)

const hasSelection = computed(() => selectedKeys.value.length > 0)
const isIndeterminate = computed(() => {
  return selectedKeys.value.length > 0 && 
         selectedKeys.value.length < favoriteNotes.value.length
})

const handleSelectAllChange = (value: boolean): void => {
  if (treeRef.value) {
    if (value) {
      treeRef.value.setCheckedKeys(favoriteNotes.value.map(note => note.id))
    } else {
      treeRef.value.setCheckedKeys([])
    }
  }
}

const handleCheck = (_data: NoteTreeItem, { checkedKeys }: { checkedKeys: string[] }): void => {
  selectedKeys.value = checkedKeys
  selectAll.value = checkedKeys.length === favoriteNotes.value.length
}

const handleCheckChange = (): void => {
  if (treeRef.value) {
    selectedKeys.value = treeRef.value.getCheckedKeys()
    selectAll.value = selectedKeys.value.length === favoriteNotes.value.length
  }
}

const confirmBatchUnfavorite = async () => {
  try {
    await ElMessageBox.confirm(
      `确定要取消收藏这 ${selectedKeys.value.length} 个笔记吗？`,
      '确认',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
      }
    )
    
    for (const noteId of selectedKeys.value) {
      await noteStore.toggleFavorite(noteId)
    }
    selectedKeys.value = []
    selectAll.value = false
    ElMessage.success('已取消收藏')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('批量取消收藏失败:', error)
      ElMessage.error('取消收藏失败')
    }
  }
}
</script>

<style scoped>
.sidebar-favorites {
  display: flex;
  flex-direction: column;
  height: 100%;
  
}

.favorites-header {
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

:deep(.el-tree) {
  background-color: transparent;
}

:deep(.el-tree-node__content) {
  height: 32px;
  border-radius: 4px;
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
  font-size: 18px;
  cursor: pointer;
  margin-left: 8px;
  color: #ffd700; /* 金色 */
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

.favorites-header :deep(.el-input-group__prepend) {
  padding: 0;
  background-color: var(--el-fill-color-blank);
}

.favorites-header :deep(.el-input__wrapper) {
  padding: 0 11px;
}

.square-prepend {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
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

.favorites-header :deep(.el-input-group__prepend),
.favorites-header :deep(.el-input-group__append) {
  padding: 0;
  background-color: var(--el-fill-color-blank);
}

.node-label {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-right: 8px;
  min-width: 0;
}
</style>
