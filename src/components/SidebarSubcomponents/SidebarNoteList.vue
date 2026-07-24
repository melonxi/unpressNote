<template>
  <div class="sidebar-note-list">
    <div class="note-list-header">
      <el-input
        v-if="!noteStore.isSelectionMode"
        v-model="filterText"
        placeholder="搜索笔记"
        size="small"
      >
        <template #prepend>
          <div class="square-prepend">
            <el-button 
              class="selection-button" 
              @click="noteStore.toggleSelectionMode"
            >
              <Check theme="outline" />
            </el-button>
          </div>
        </template>
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
        <template #append>
          <div class="square-append">
            <el-button
              size="small"
              @click="createRootNote"
            >
              <FileAddition theme="outline" />
            </el-button>
          </div>
        </template>
      </el-input>

      <el-input
        v-else
        :model-value="noteStore.selectedNotes.length + ' selected'"
        size="small"
        readonly
      >
        <template #prepend>
          <div class="square-prepend">
            <el-checkbox 
              :model-value="isAllSelected"
              @change="toggleSelectAll"
              class="selection-checkbox"
            />
          </div>
        </template>
        <template #append>
          <div class="square-append">
            <el-button
              :type="noteStore.selectedNotes.length > 0 ? 'danger' : 'default'"
              size="small"
              @click="noteStore.selectedNotes.length > 0 ? batchMoveToTrash() : noteStore.toggleSelectionMode()"
            >
              <component 
                :is="noteStore.selectedNotes.length > 0 ? DeleteFive : Close" 
                theme="outline" 
              />
            </el-button>
          </div>
        </template>
      </el-input>
    </div>
    <div class="tree-container">
      <el-tree
        v-if="noteStore.treeData.length > 0"
        ref="treeRef"
        class=".note-tree"
        node-key="id"
        :data="noteStore.treeData"
        :props="defaultProps"
        :filter-node-method="filterNode"
        :expand-on-click-node="false"
        :current-node-key="noteStore.currentNoteId"
        :draggable="!noteStore.isSelectionMode"
        @node-click="handleNodeClick"
        @node-drag-end="handleDragEnd"
        @current-change="handleCurrentChange"
        :show-checkbox="noteStore.isSelectionMode"
        :check-strictly="true"
        @check="handleCheck"
        :default-checked-keys="noteStore.selectedNotes"
        @node-expand="handleNodeExpand"
        @node-collapse="handleNodeCollapse"
      >
        <template #default="{ node, data }">
          <span class="custom-tree-node">
            <span class="node-content">
              <el-icon @click.stop="toggleNode(node, data)">
                <component :is="getNodeIcon(node, data)" theme="outline" />
              </el-icon>
              <el-tooltip :content="node.label" placement="right" :hide-after="0" :show-after="100" :show-arrow="false">
                <span class="node-label">{{ node.label }}</span>
              </el-tooltip>
              <el-icon v-if="data.is_favorite" class="favorite-icon"><StarFilled /></el-icon>
              <el-icon v-if="noteStore.processingNotes.has(data.id)" class="knowledge-base-icon">
                <Loading theme="outline" class="loading-icon" />
              </el-icon>
              <el-icon v-else-if="getLatestKnowledgeBaseStatus(data.id)" class="knowledge-base-icon">
                <CircleCheckFilled />
              </el-icon>
            </span>
            <span class="node-actions">
              <el-icon class="action-icon" @click.stop="(event: MouseEvent) => handleAddChildNote(data, event)">
                <add-one theme="outline" />
              </el-icon>
              <el-dropdown @command="(command: string) => handleCommand(command, data)" trigger="click">
                <el-icon class="action-icon" @click.stop>
                  <more-two theme="outline" />
                </el-icon>
                <template #dropdown>
                  <el-dropdown-menu>
                    <!-- 笔记基本操作组 -->
                    <el-dropdown-item command="renameNote">
                      <el-icon><FileEditingOne theme="outline" /></el-icon>重命名笔记
                    </el-dropdown-item>
                    <el-dropdown-item command="copyNote">
                      <el-icon><CopyOne theme="outline" /></el-icon>复制笔记
                    </el-dropdown-item>
                    <el-dropdown-item command="moveNote">
                      <el-icon><MoveInOne theme="outline" /></el-icon>移动笔记
                    </el-dropdown-item>
                    
                    <!-- 笔记标记组 -->
                    <el-dropdown-item :command="data.is_favorite ? 'unfavorite' : 'favorite'">
                      <el-icon :class="{ 'is-favorite': data.is_favorite }">
                        <component 
                          :is="data.is_favorite ? StarOne : CollectionFiles" 
                          theme="outline"
                        />
                      </el-icon>
                      {{ data.is_favorite ? '取消收藏' : '添加收藏' }}
                    </el-dropdown-item>
                    <template v-if="getLatestKnowledgeBaseStatus(data.id)">
                      <el-dropdown-item command="updateKnowledgeBase">
                        <el-icon>
                          <DatabaseSync />
                        </el-icon>
                        更新知识库
                      </el-dropdown-item>
                      <el-dropdown-item command="removeFromKnowledgeBase">
                        <el-icon>
                          <DatabaseSuccess />
                        </el-icon>
                        从知识库移除
                      </el-dropdown-item>
                    </template>
                    <template v-else>
                      <el-dropdown-item command="addToKnowledgeBase">
                        <el-icon>
                          <Data />
                        </el-icon>
                        加入知识库
                      </el-dropdown-item>
                    </template>
                    
                    <!-- 工具操作组 -->
                    <el-dropdown-item command="copyNoteId">
                      <el-icon><CopyLink theme="outline" /></el-icon>复制笔记ID
                    </el-dropdown-item>
                    
                    <!-- 危险操作组 -->
                    <el-dropdown-item command="moveToTrash" divided>
                      <el-icon><delete-themes theme="outline" /></el-icon>移动到垃圾箱
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </span>
          </span>
        </template>
      </el-tree>
      <div v-else class="empty-state">
        <el-icon><DocumentAdd theme="outline" /></el-icon>
        <span>没有笔记</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, onMounted, nextTick, computed, onUnmounted } from 'vue'
import { useNoteStore, useRagStore, useGlobalStore } from '@/store'
import type { TreeNote } from '@/store/noteStore'
import { Search, DocumentAdd, Star, StarFilled, CircleCheckFilled } from '@element-plus/icons-vue'
import { StarOne, DatabaseSuccess, DatabaseSync, RecycleBin, MoveInOne, FileEditingOne, CopyOne, CopyLink, Data, Loading } from '@icon-park/vue-next'
import { useRouter } from 'vue-router'
import { ElMessageBox, ElMessage } from 'element-plus'
import { AddOne, MoreTwo, Notes, FolderClose, FolderOpen } from '@icon-park/vue-next'
import { FullSelection, DeleteFive, Close, Check } from '@icon-park/vue-next'
import { FileAddition } from '@icon-park/vue-next'
import { DeleteThemes } from '@icon-park/vue-next'
import { CollectionFiles } from '@icon-park/vue-next'

const noteStore = useNoteStore()
const router = useRouter()
type TreeKey = string | number
type DropType = 'before' | 'after' | 'inner' | 'none'

interface NoteTreeNode {
  data: TreeNote
  expanded: boolean
}

interface NoteTreeInstance {
  filter(value: string): void
  getCheckedKeys(): TreeKey[]
  setChecked(data: TreeKey, checked: boolean): void
  setCheckedKeys(keys: TreeKey[]): void
  setCurrentKey(key: TreeKey | null): void
  store: {
    nodesMap: Record<string, NoteTreeNode | undefined>
  }
}

interface TreeCheckInfo {
  checkedKeys: TreeKey[]
}

const treeRef = ref<NoteTreeInstance | null>(null)
const filterText = ref('')
const ragStore = useRagStore()
const globalStore = useGlobalStore()

const getLatestKnowledgeBaseStatus = computed(() => (noteId: string) => {
  return noteStore.noteTreeMap[noteId]?.is_in_knowledge_base || false;
});

const iconComponents = {
  StarOne,
  Star,
  Data,
  DatabaseSuccess,
  DatabaseSync,
  RecycleBin,
  MoveInOne,
  FileEditingOne,
  CopyOne,
  CopyLink,
  AddOne,
  MoreTwo,
  Notes,
  FolderClose,
  FolderOpen,
  CollectionFiles,
}

const defaultProps = {
  children: 'children',
  label: 'title',
  id: 'id'
}

watch(filterText, (val) => {
  treeRef.value?.filter(val)
})

const filterNode = (value: string, data: TreeNote) => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

const handleNodeClick = (data: TreeNote, _node: NoteTreeNode) => {
  const tree = treeRef.value
  if (noteStore.isSelectionMode) {
    tree?.setChecked(data.id, !tree.getCheckedKeys().includes(data.id))
  } else {
    noteStore.openNoteById(data.id)
    //router.push(`/note/${data.id}`)
  }
}

const handleCurrentChange = (data: TreeNote | null) => {
  if (data) {
    noteStore.setCurrentNote(data.id)
  }
}

const handleAddChildNote = async (parentNote: TreeNote, _event: MouseEvent) => {
  try {
    const createdNoteId = await noteStore.createNote(parentNote.id,"子笔记")
    ElMessage.success(`成功创子笔记`)
    noteStore.openNoteById(createdNoteId)
    //router.push(`/note/${createdNoteId}`)
  } catch (error) {
    console.error('Failed to add child note:', error)
    ElMessage.error('创建子笔记失败')
  }
}

const handleCommand = async (command: string, data: TreeNote) => {
  switch (command) {
    case 'favorite':
    case 'unfavorite':
      await noteStore.toggleFavorite(data.id)
      expandSavedNodes()
      break
    case 'moveToTrash':
      await handleMoveToTrash(data)
      break
    case 'copyNoteId':
      await copyNoteId(data.id)
      break
    case 'addToKnowledgeBase':
    case 'removeFromKnowledgeBase':
      await noteStore.toggleKnowledgeBaseStatus(data.id)
      expandSavedNodes()
      break
    case 'updateKnowledgeBase':
      try {
        await ragStore.updateDocumentInVectorStore(data.id)
        ElMessage.success('知识库更新成功')
      } catch (error) {
        console.error('Failed to update knowledge base:', error)
        ElMessage.error('知识库更新失败')
      }
      break
    case 'copyNote':
      await copyNote(data)
      break
    case 'renameNote':
      renameNote(data)
      break
    case 'moveNote':
      moveNote(data)
      break
  }
}

const handleMoveToTrash = async (note: TreeNote) => {
  try {
    await noteStore.moveNoteToTrashWithoutChildren(note.id)
    ElMessage.success(`笔记已移动到垃圾箱: ${note.title}`)
  } catch (error) {
    console.error('Failed to move note to trash:', error)
    ElMessage.error('移动笔记到垃圾箱失败')
  }
}

const handleDragEnd = async (
  draggingNode: NoteTreeNode,
  dropNode: NoteTreeNode | null,
  dropType: DropType,
) => {
  try {
    if (!dropNode || dropType === 'none') return

    const draggedNote = draggingNode.data
    const newParentId = dropType === 'inner' ? dropNode.data.id : dropNode.data.parent_id
    await noteStore.moveNote(draggedNote.id, String(newParentId))
    ElMessage.success('笔记已移动')
  } catch (error) {
    console.error('Failed to move note:', error)
  }
}

const handleCheck = (_data: TreeNote, checked: TreeCheckInfo) => {
  noteStore.setSelectedNotes(checked.checkedKeys.filter((key): key is string => typeof key === 'string'))
}

const getNodeIcon = (node: NoteTreeNode, data: TreeNote) => {
  if (!data.children || data.children.length === 0) {
    return Notes
  }
  return node.expanded ? FolderOpen : FolderClose
}

const toggleNode = (node: NoteTreeNode, data: TreeNote) => {
  const tree = treeRef.value
  if (tree) {
    const treeNode = tree.store.nodesMap[data.id];
    if (treeNode) {
      if (data.children && data.children.length > 0) {
        treeNode.expanded = !treeNode.expanded;
        if (treeNode.expanded) {
          handleNodeExpand(data, node);
        } else {
          handleNodeCollapse(data, node);
        }
      } else {
        handleNodeClick(data, node);
      }
    }
  }
};

const handleNodeExpand = (data: TreeNote, _node: NoteTreeNode) => {
  noteStore.setExpandedNode(data.id, true)
  noteStore.saveExpandedState()
}

const handleNodeCollapse = (data: TreeNote, _node: NoteTreeNode) => {
  noteStore.setExpandedNode(data.id, false)
  noteStore.saveExpandedState()
}

const expandSavedNodes = () => {
  const tree = treeRef.value
  if (!tree) return;

  const expandedNodesState = noteStore.expandedNodes;
  
  for (const nodeId in expandedNodesState) {
    const treeNode = tree.store.nodesMap[nodeId]
    if (expandedNodesState[nodeId] && treeNode) {
      treeNode.expanded = true;
    }
  }

  nextTick(() => {
    if (noteStore.currentNoteId) {
      tree.setCurrentKey(noteStore.currentNoteId);
    }
  });
}

watch(() => noteStore.selectedNotes, (newSelectedNotes) => {
  if (treeRef.value) {
    treeRef.value.setCheckedKeys(newSelectedNotes);
  }
}, { deep: true });

onMounted(() => {
  if (noteStore.currentNoteId) {
    treeRef.value?.setCurrentKey(noteStore.currentNoteId)
  }
  noteStore.loadExpandedState()
  nextTick(() => {
    expandSavedNodes()
  })
  window.electronAPI.onVectorProcessingStatus((_event, status) => {
    if (status.type === 'success') {
      noteStore.processingNotes.delete(status.noteId);
      noteStore.updateNoteInEditor(status.noteId, 'is_in_knowledge_base', true);
      ElMessage.success('已添加到知识库');
    } else if (status.type === 'error') {
      noteStore.processingNotes.delete(status.noteId);
      ElMessage.error('添加到知识库失败');
    }
  });
})

onUnmounted(() => {
  window.electronAPI.onVectorProcessingStatus(null);
})

watch(() => noteStore.treeData, () => {
  nextTick(() => {
    expandSavedNodes()
  })
}, { deep: true })

const copyNoteId = async (noteId: string) => {
  try {
    await navigator.clipboard.writeText(noteId)
    ElMessage.success('笔 ID 已复制到剪贴板')
  } catch (err) {
    console.error('Failed to copy note ID:', err)
    ElMessage.error('复制笔记 ID 失败')
  }
}

const copyNote = async (note: TreeNote) => {
  try {
    await noteStore.copyNote(note.id)
  } catch (error) {
    console.error('Failed to copy note:', error)
    ElMessage.error('复制笔记失败')
  }
}

const renameNote = (note: TreeNote) => {
  ElMessageBox.prompt('请输入新的笔记名称', '重命名笔记', {
    confirmButtonText: '确定',
    cancelButtonText: '取消',
    inputValue: note.title,
    inputValidator: (value: string) => {
      return value.trim().length > 0 || '笔记名称不能为空'
    },
  }).then(async ({ value }) => {
    await noteStore.updateNoteInEditor(note.id, 'title', value.trim())
    ElMessage.success(`笔记已重命名为: ${value.trim()}`)
  }).catch(() => {
    // 用户取消操作，不需要做任何事
  })
}

const moveNote = (note: TreeNote) => {
  ElMessageBox.prompt('请输入目标笔记的ID', '移动笔记', {
    confirmButtonText: '确定',
    cancelButtonText: '取消',
    inputPattern: /^[a-zA-Z0-9-]+$/,
    inputErrorMessage: '笔记ID格式不正确'
  }).then(({ value }) => {
    noteStore.moveNote(note.id, value)
      .then(() => {
        ElMessage.success(`笔记已移动`)
      })
      .catch((error) => {
        ElMessage.error(error.message)
      })
  }).catch(() => {
    // 用户取消操作，不需要做任何事
  })
}

const isAllSelected = computed(() => {
  const allNoteIds = getAllNoteIds(noteStore.treeData);
  const selectedNotes = new Set(noteStore.selectedNotes);
  return allNoteIds.length > 0 && allNoteIds.every(id => selectedNotes.has(id));
});

const getAllNoteIds = (notes: TreeNote[]): string[] => {
  let ids: string[] = [];
  notes.forEach(note => {
    ids.push(note.id);
    if (note.children && note.children.length > 0) {
      ids = ids.concat(getAllNoteIds(note.children));
    }
  });
  return ids;
};

const toggleSelectAll = () => {
  if (isAllSelected.value) {
    noteStore.setSelectedNotes([]);
    ElMessage.success('已取消全选');
  } else {
    const allNoteIds = getAllNoteIds(noteStore.treeData);
    noteStore.setSelectedNotes(allNoteIds);
    ElMessage.success('已全选所有笔记');
  }
};

const batchMoveToTrash = async () => {
  try {
    await ElMessageBox.confirm(
      `确定要将选中的 ${noteStore.selectedNotes.length} 个笔记移动到垃圾箱吗？`,
      '警告',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
      }
    )
    await noteStore.batchMoveToTrash(noteStore.selectedNotes)
    noteStore.setSelectedNotes([])
    noteStore.toggleSelectionMode()
    ElMessage.success('选中的笔记已移动到垃圾箱')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to move notes to trash:', error)
      ElMessage.error('移动笔记到垃圾箱失败')
    }
  }
}

const createRootNote = async () => {
  try {
    const newNoteId = await noteStore.createNote('0',"根笔记") 
    noteStore.openNoteById(newNoteId)
    //router.push(`/note/${newNoteId}`)
  } catch (error) {
    console.error('Failed to create new note:', error)
  }
}

</script>

<style scoped>
.sidebar-note-list {
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
}

.note-list-header {
  padding-top: 8px;
  padding-left: 16px;
  padding-right: 16px;
}

.square-prepend,
.square-append {
  display: flex;
  align-items: center;
  justify-content: center;
}

.square-prepend {
  width: 32px;
  height: 32px;
}

.square-append {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.note-list-header :deep(.el-input-group__prepend),
.note-list-header :deep(.el-input-group__append) {
  padding: 0;
  background-color: var(--el-fill-color-blank);
}

.note-list-header :deep(.el-input__wrapper) {
  padding: 0 11px;
}

.selection-button {
  border: none;
  padding: 8px;
  height: 32px;
  width: 32px;
}

.selection-button.is-active {
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
}

.tree-container {
  flex: 1;
  overflow-y: auto;
  padding-top: 8px;
  padding-bottom: 8px;
  padding-left: 16px;
  padding-right: 16px;
  background-color: transparent;
  display: flex;
  flex-direction: column;
}

.note-title {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--font-size-xsmall);
  text-align: center; 
  display: flex; 
  align-items: center; 
}

.more-button {
  visibility: hidden;
  padding-right: 4px;
}

:deep(.el-tree-node__content:hover) .more-button {
  visibility: visible;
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
  padding-right: 0px !important;
  background-color: transparent;
  color: var(--gray-5);
}

:deep(.el-tree-node__content:hover) {
  background-color: var(--gray-3);
  color: var(gray-5);
}

:deep(.el-tree-node.is-current > .el-tree-node__content) {
  background-color: var(--gray-3);
  color: var(gray-5);
}

:deep(.el-tree-node__content:active) {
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
  min-width: 0;
  padding-left: 8px;
  padding-right: 8px;
}

.node-content {
  display: flex;
  align-items: center;
  cursor: pointer;
  flex: 1;
  min-width: 0;
}

.node-content > .el-icon {
  margin-right: 8px;
}

.node-actions {
  display: flex;
  align-items: center;
  visibility: hidden; /* Hide by default */
  flex-shrink: 0;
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
  visibility: visible; /* Show on hover */
}

:deep(.el-tree-node__expand-icon) {
  display: none;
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

.node-content {
  display: flex;
  align-items: center;
}

.favorite-icon {
  margin-left: 5px;
  color: #ffd700; /* 金色 */
  font-size: 18px;
}

.el-dropdown-item .el-icon {
  margin-right: 5px;
  font-size: 16px;
  vertical-align: middle;
}

.el-dropdown-item .el-icon.is-favorite {
  color: #ffd700; /* 金色 */
}

:deep(.el-tree-node__content:hover) .favorite-icon {
  visibility: visible;
}

.node-content .favorite-icon {
  visibility: visible;
}

.knowledge-base-icon {
  margin-left: 5px;
  color: #4CAF50; /* 绿色 */
  font-size: 14px;
}

/* Ensure favorite and knowledge base icons are always visible */
.node-content .favorite-icon,
.node-content .knowledge-base-icon {
  visibility: visible;
}

/* 可能需要调整图标的样式 */
.el-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.custom-tree-node .el-icon {
  font-size: 16px; /* 调整大小以匹配其他图标 */
}

.node-label {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-right: 8px;
  min-width: 0;
}

/* 确保图标不会被压缩 */
.favorite-icon,
.knowledge-base-icon,
.action-icon {
  flex-shrink: 0;
}

/* 确保按钮样式一致 */
.note-list-header :deep(.el-button) {
  border: none;
  padding: 8px;
  height: 32px;
  width: 32px;
}

/* 添加新的样式 */
.selection-checkbox {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
}
:deep(.el-tree-node__content .el-checkbox) {
  margin-left: 8px;
  margin-right: 10px;
}

/* 移除不再需要的样式 */
.selection-button.is-active {
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
}

.loading-icon {
  animation: rotate 1s linear infinite;
}

@keyframes rotate {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
</style>


