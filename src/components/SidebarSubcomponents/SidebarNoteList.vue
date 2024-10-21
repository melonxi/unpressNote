<template>
  <div class="sidebar-note-list">
    <div class="search-container">
      <el-input
        v-model="filterText"
        placeholder="搜索笔记"
      >
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>
    </div>
    <div class="tree-container">
      <el-tree
        :key="noteStore.treeKey"
        ref="treeRef"
        class="note-tree"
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
        @check="handleCheck"
        :default-checked-keys="noteStore.selectedNotes"
        @node-expand="handleNodeExpand"
        @node-collapse="handleNodeCollapse"
      >
        <template #default="{ node, data }">
          <span class="custom-tree-node" v-memo="[data.id, data.title, data.is_favorite, node.expanded]">
            <span class="node-content">
              <el-icon @click.stop="toggleNode(node, data)">
                <component :is="getNodeIcon(node, data)" />
              </el-icon>
              <span @click="handleNodeClick(data, node)">{{ node.label }}</span>
              <el-icon v-if="data.is_favorite" class="favorite-icon"><StarFilled /></el-icon>
            </span>
            <span class="node-actions">
              <el-icon class="action-icon" @click.stop="(event) => handleAddChildNote(data, event)"><Plus /></el-icon>
              <el-dropdown @command="(command) => handleCommand(command, data)">
                <el-icon class="action-icon"><MoreFilled /></el-icon>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item :command="data.is_favorite ? 'unfavorite' : 'favorite'">
                      <el-icon :class="{ 'is-favorite': data.is_favorite }">
                        <component :is="data.is_favorite ? 'StarFilled' : 'Star'" />
                      </el-icon>
                      {{ data.is_favorite ? '取消收藏' : '添加收藏' }}
                    </el-dropdown-item>
                    <el-dropdown-item command="copyNoteId">
                      <el-icon><DocumentCopy /></el-icon>复制笔记ID
                    </el-dropdown-item>
                    <el-dropdown-item command="moveToTrash">
                      <el-icon><Delete /></el-icon>移动到垃圾箱
                    </el-dropdown-item>
                    <el-dropdown-item command="moveToTrashWithChildren">
                      <el-icon><Delete /></el-icon>移动到垃圾箱（包括子笔记）
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </span>
          </span>
        </template>
        <template #empty>
          <div class="empty-tree">
            <el-icon><DocumentAdd /></el-icon>
            <span>没有笔记,点击添加按钮创建新笔记</span>
          </div>
        </template>
      </el-tree>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, onMounted, nextTick } from 'vue'
import { useNoteStore } from '@/store'
import { Plus, Delete, Search, MoreFilled, Document, Folder, FolderOpened, DocumentAdd, Star, StarFilled, DocumentCopy } from '@element-plus/icons-vue'
import { useRouter } from 'vue-router'
import { ElMessageBox, ElMessage } from 'element-plus'

const noteStore = useNoteStore()
const router = useRouter()
const treeRef = ref(null)
const filterText = ref('')

const defaultProps = {
  children: 'children',
  label: 'title',
  id: 'id'
}

watch(filterText, (val) => {
  treeRef.value?.filter(val)
})

const filterNode = (value, data) => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

const handleNodeClick = (data, node) => {
  if (noteStore.isSelectionMode) {
    treeRef.value.setChecked(data.id, !treeRef.value.getCheckedKeys().includes(data.id))
  } else {
    noteStore.openNoteById(data.id)
    router.push(`/note/${data.id}`)
  }
}

const handleCurrentChange = (data) => {
  if (data) {
    noteStore.setCurrentNote(data.id)
  }
}

const handleAddChildNote = async (parentNote, event) => {
  // 阻止事件冒泡，防止触发 handleNodeClick
  //event.stopPropagation();
  
  //console.log("开始创建子笔记,父笔记Id:", parentNote.id);
  try {
    const createdNote = await noteStore.createNote(parentNote.id, '_New Note')
    ElMessage.success(`成功创建子笔记: ${createdNote.title}`)
    noteStore.openNote(createdNote)
    router.push(`/note/${createdNote.id}`)
  } catch (error) {
    console.error('Failed to add child note:', error)
    ElMessage.error('添加子笔记失败')
  }
}

const handleCommand = async (command, data) => {
  switch (command) {
    case 'favorite':
    case 'unfavorite':
      await noteStore.toggleFavorite(data.id)
      expandSavedNodes()
      break
    case 'moveToTrash':
      await handleMoveToTrash(data)
      break
    case 'moveToTrashWithChildren':
      await handleMoveToTrashWithChildren(data)
      break
    case 'copyNoteId':
      await copyNoteId(data.id)
      break
  }
}

const handleMoveToTrash = async (note) => {
  try {
    await noteStore.moveNoteToTrash(note.id)
    ElMessage.success(`笔记已移动到垃圾箱: ${note.title}`)
  } catch (error) {
    console.error('Failed to move note to trash:', error)
    ElMessage.error('移动笔记到垃圾箱失败')
  }
}

const handleMoveToTrashWithChildren = async (note) => {
  try {
    await noteStore.moveNoteToTrashAndChildren(note.id)
    ElMessage.success(`笔记及其子笔记已移动到垃圾箱: ${note.title}`)
  } catch (error) {
    console.error('Failed to move note and children to trash:', error)
    ElMessage.error('移动笔记及其子笔记到垃圾箱失败')
  }
}

const handleDragEnd = async (draggingNode, dropNode, dropType) => {
  try {
    const draggedNote = draggingNode.data
    const newParentId = dropType === 'inner' ? dropNode.data.id : dropNode.data.parent_id
    await noteStore.updateNote({ ...draggedNote, parent_id: newParentId })
    ElMessage.success('笔记已移动')
  } catch (error) {
    console.error('Failed to move note:', error)
    ElMessage.error('移动笔记失败')
  }
}

const handleCheck = (data, checked) => {
  noteStore.setSelectedNotes(checked.checkedKeys)
}

const getNodeIcon = (node, data) => {
  if (!data.children || data.children.length === 0) {
    return Document
  }
  return node.expanded ? FolderOpened : Folder
}

const toggleNode = (node, data) => {
  if (treeRef.value && treeRef.value.store) {
    const treeNode = treeRef.value.store.nodesMap[data.id];
    if (treeNode) {
      // 只有非叶子节点才切换展开状态
      if (data.children && data.children.length > 0) {
        treeNode.expanded = !treeNode.expanded;
        if (treeNode.expanded) {
          //console.log('Expanding node');
          handleNodeExpand(data, node);
        } else {
          //console.log('Collapsing node');
          handleNodeCollapse(data, node);
        }
      } else {
        //console.log('Leaf node clicked, not toggling expand state');
        // 可以在这里添加叶子节点的点击逻辑，比如打开笔记
        handleNodeClick(data, node);
      }
    } else {
      console.error('Node not found in nodesMap');
    }
  } else {
    console.error('treeRef.value or treeRef.value.store is null or undefined');
  }
};

const handleNodeExpand = (data, node) => {
  //console.log('Node expanded:', data.id)
  noteStore.setExpandedNode(data.id, true)
  noteStore.saveExpandedState()
}

const handleNodeCollapse = (data, node) => {
  //console.log('Node collapsed:', data.id)
  noteStore.setExpandedNode(data.id, false)
  noteStore.saveExpandedState()
}

const expandSavedNodes = () => {
  //console.log('Expanding saved nodes')
  if (!treeRef.value) return;

  const expandedNodesState = noteStore.expandedNodes;
  
  for (const nodeId in expandedNodesState) {
    if (expandedNodesState[nodeId] && treeRef.value.store.nodesMap[nodeId]) {
      treeRef.value.store.nodesMap[nodeId].expanded = true;
    }
  }

  // 在展开节点后，重新设置当前选中的节点
  nextTick(() => {
    if (noteStore.currentNoteId) {
      treeRef.value.setCurrentKey(noteStore.currentNoteId);
    }
  });
}

// 监听 selectedNotes 的变化，更新树的选中状态
watch(() => noteStore.selectedNotes, (newSelectedNotes) => {
  if (treeRef.value) {
    treeRef.value.setCheckedKeys(newSelectedNotes);
  }
}, { deep: true });

watch(() => noteStore.treeData, (newTreeData, oldTreeData) => {
  //console.log('treeData changed, el-tree might re-render', new Date().toISOString())
  //console.log('newTreeData:', newTreeData)
  //console.log('oldTreeData:', oldTreeData)
}, { deep: true });

onMounted(() => {
  if (noteStore.currentNoteId) {
    treeRef.value?.setCurrentKey(noteStore.currentNoteId)
  }
  noteStore.loadExpandedState()
  nextTick(() => {
    expandSavedNodes()
  })
})

// 监听 treeData 的变化，在变化后重新应用展开状态
watch(() => noteStore.treeData, () => {
  //console.log('treeData changed')
  nextTick(() => {
    expandSavedNodes()
  })
}, { deep: true })

// 新增复制笔记 ID 的函数
const copyNoteId = async (noteId) => {
  try {
    await navigator.clipboard.writeText(noteId)
    ElMessage.success('笔记 ID 已复制到剪贴板')
  } catch (err) {
    console.error('Failed to copy note ID:', err)
    ElMessage.error('复制笔记 ID 失败')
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

.search-container {
  padding: var(--padding);
  padding-left: 16px;
  padding-right: 16px;
  flex-shrink: 0;
}

.tree-container {
  flex: 1;
  overflow-y: auto; /* 添加这行 */
}

.note-tree {
  background-color: transparent;
  padding: 16px;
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
  padding-right: 8px;
  padding-left: 8px;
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

:deep(.el-tree-node__content) {
  padding-left: 8px;
}

.custom-tree-node {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--font-size-xsmall);
  padding-right: 8px;
  padding-left: 8px;
}

.node-content {
  display: flex;
  align-items: center;
  cursor: pointer;
  flex: 1;
}

.node-content > .el-icon {
  margin-right: 8px;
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

:deep(.el-tree-node__expand-icon) {
  display: none;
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

.node-content {
  display: flex;
  align-items: center;
}

.favorite-icon {
  margin-left: 5px;
  color: #ffd700; /* 金色 */
  font-size: 16px;
}

.el-dropdown-item .el-icon {
  margin-right: 5px;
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
</style>
