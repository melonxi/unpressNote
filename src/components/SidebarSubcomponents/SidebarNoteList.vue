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
        ref="treeRef"
        class="note-tree"
        node-key="id"
        :data="treeData"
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
      >
        <template #default="{ node, data }">
          <span class="custom-tree-node">
            <span class="node-content" @click="toggleExpand(node)">
              <el-icon v-if="!data.children || data.children.length === 0">
                <Document />
              </el-icon>
              <el-icon v-else-if="!node.expanded">
                <Folder />
              </el-icon>
              <el-icon v-else>
                <FolderOpened />
              </el-icon>
              <span>{{ node.label }}</span>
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
                    <el-dropdown-item command="moveToTrash">
                      <el-icon><Delete /></el-icon>移动到垃圾箱
                    </el-dropdown-item>
                    <el-dropdown-item command="delete">
                      <el-icon><Delete /></el-icon>删除笔记
                    </el-dropdown-item>
                    <el-dropdown-item command="deleteWithChildren">
                      <el-icon><DeleteFilled /></el-icon>删除笔记及子笔记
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
            <span>没有笔记，点击添加按钮创建新笔记</span>
          </div>
        </template>
      </el-tree>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useNoteStore } from '@/store'
import { Plus, Delete, DeleteFilled, Search, MoreFilled, Document, Folder, FolderOpened, DocumentAdd, Star, StarFilled } from '@element-plus/icons-vue'
import { useRouter } from 'vue-router'
import { ElMessageBox, ElMessage } from 'element-plus' // Add this line

const noteStore = useNoteStore()
const router = useRouter()
const treeRef = ref(null)
const filterText = ref('')

const defaultProps = {
  children: 'children',
  label: 'title',
}

const treeData = computed(() => {
  const allNotes = Object.values(noteStore.noteTreeMap)
  const rootNotes = allNotes.filter(note => note.parent_id === '0' && !note.is_trash)

  function addChildrenRecursively(note) {
    const children = allNotes.filter(n => n.parent_id === note.id && !n.is_trash)
    if (children.length > 0) {
      note.children = children.map(addChildrenRecursively)
    }
    return note
  }

  return rootNotes.map(addChildrenRecursively)
})

watch(filterText, (val) => {
  treeRef.value?.filter(val)
})

const filterNode = (value, data) => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

const handleNodeClick = (data) => {
  if (noteStore.isSelectionMode) {
    treeRef.value.setChecked(data.id, !treeRef.value.getCheckedKeys().includes(data.id))
  } else {
    noteStore.openNote(data)
    noteStore.setCurrentNote(data.id)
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
  event.stopPropagation();
  
  console.log('Parent Note:', parentNote.id);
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
      break
    case 'moveToTrash':
      await handleMoveToTrash(data)
      break
    case 'delete':
      await handleDeleteNote(data)
      break
    case 'deleteWithChildren':
      await handleDeleteNoteAndChildren(data)
      break
  }
}

const handleMoveToTrash = async (note) => {
  try {
    await ElMessageBox.confirm('确定要将这个笔记移动到垃圾箱吗？', '警告', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
    })
    await noteStore.moveNoteToTrash(note.id)
    ElMessage.success(`笔记已移动到垃圾箱: ${note.title}`)
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to move note to trash:', error)
      ElMessage.error('移动笔记到垃圾箱失败')
    }
  }
}

const handleDeleteNote = async (note) => {
  console.log('Deleting note:', note.id)
  try {
    await ElMessageBox.confirm('确定要删除这个笔记吗？', '警告', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
    })
    console.log('User confirmed deletion')
    await noteStore.deleteNote(note.id, false)
    console.log('Note deleted successfully')
    ElMessage.success(`笔记已删除: ${note.title}`)
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to delete note:', error)
      ElMessage.error('删除笔记失败')
    }
  }
}

const handleDeleteNoteAndChildren = async (note) => {
  try {
    await ElMessageBox.confirm('确定要删除这个笔记及其所有子笔记吗？此操作不可逆。', '警告', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
    })
    await noteStore.deleteNote(note.id, true)
    ElMessage.success(`笔记及其子笔记已删除: ${note.title}`)
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to delete note and children:', error)
      ElMessage.error('删除笔记及子笔记失败')
    }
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

const toggleExpand = (node) => {
  if (!node.isLeaf) {
    node.expanded = !node.expanded
  }
  handleNodeClick(node.data)
}

onMounted(() => {
  if (noteStore.currentNoteId) {
    treeRef.value?.setCurrentKey(noteStore.currentNoteId)
  }
})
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