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
    <el-scrollbar class="tree-container" ref="scrollbarRef">
      <el-tree
        ref="treeRef"
        node-key="id"
        :draggable="true"
        :highlight-current="true"
        :data="treeData"
        :props="defaultProps"
        :filter-node-method="filterNode"
        :expand-on-click-node="false"
        :current-node-key="noteStore.currentNoteId"
        @node-click="handleNodeClick"
        @node-drag-start="handleDragStart"
        @node-drag-end="handleDragEnd"
        @node-drop="handleDrop"
      >
        <template #default="{ node, data }">
          <div class="custom-tree-node">
            <span class="node-label">{{ node.label }}</span>
            <span class="node-actions">
              <el-dropdown trigger="hover">
                <span class="more-button">
                  <el-icon><MoreFilled /></el-icon>
                </span>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item @click="handleAddChildNote(data)">
                      <el-icon><Plus /></el-icon>
                      添加子笔记
                    </el-dropdown-item>
                    <el-dropdown-item @click="handleDeleteNote(data)">
                      <el-icon><Delete /></el-icon>
                      删除笔记
                    </el-dropdown-item>
                    <el-dropdown-item @click="handleDeleteNoteAndChildren(data)">
                      <el-icon><DeleteFilled /></el-icon>
                      删除笔记及子笔记
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </span>
          </div>
        </template>
      </el-tree>
    </el-scrollbar>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useNoteStore } from '@/store'
import {
  ElTree,
  ElInput,
  ElDropdown,
  ElDropdownMenu,
  ElDropdownItem,
  ElMessage,
  ElMessageBox
} from 'element-plus'
import {
  Plus,
  Delete,
  DeleteFilled,
  Search,
  MoreFilled
} from '@element-plus/icons-vue'
import { useRouter } from 'vue-router'

const noteStore = useNoteStore()
const treeRef = ref(null)
const filterText = ref('')
const scrollbarRef = ref(null)
const router = useRouter()

const defaultProps = {
  children: 'children',
  label: 'title',
}

const treeData = computed(() => {
  const allNotes = Object.values(noteStore.noteTreeMap);
  const rootNotes = allNotes.filter(note => note.parent_id === 0);

  function addChildrenRecursively(note) {
    const children = allNotes.filter(n => n.parent_id === note.id);
    if (children.length > 0) {
      note.children = children.map(addChildrenRecursively);
    }
    return note;
  }

  return rootNotes.map(addChildrenRecursively);
})

watch(filterText, (val) => {
  treeRef.value?.filter(val)
})

const filterNode = (value, data) => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

const handleNodeClick = (data, node) => {
  noteStore.openNote(data)
  noteStore.setCurrentNote(data.id)
  router.push(`/note/${data.id}`)
}

const addChildNote = async (parentNote) => {
  try {
    const newNote = {
      title: 'New Child Note',
      content: '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    const createdNote = await noteStore.addNote(newNote, parentNote.id)
    ElMessage.success(`成功创建子笔记: ${createdNote.title}`)
    noteStore.openNote(createdNote)
    return createdNote
  } catch (error) {
    console.error('Failed to add child note:', error)
    ElMessage.error('添加子笔记失败')
  }
}

const handleAddChildNote = async (parentNote) => {
  await addChildNote(parentNote)
}

const deleteNote = async (note) => {
  try {
    await noteStore.deleteNote(note.id, false) // 修改这里，添加 false 参数
    ElMessage.success(`笔记已删除: ${note.title}`)
  } catch (error) {
    console.error('Failed to delete note:', error)
    ElMessage.error('删除笔记失败')
  }
}

const deleteNoteAndChildren = async (note) => {
  try {
    await noteStore.deleteNote(note.id, true) // 这里保持不变，传递 true 参数
    ElMessage.success(`笔记及其子笔记已删除: ${note.title}`)
  } catch (error) {
    console.error('Failed to delete note and children:', error)
    ElMessage.error('删除笔记及子笔记失败')
  }
}

const handleAction = async (action, note) => {
  try {
    await action(note)
  } catch (error) {
    console.error('Action failed:', error)
    ElMessage.error('操作失败')
  }
}

const handleDeleteNote = async (note) => {
  ElMessageBox.confirm(
    '确定要删除这个笔记吗？',
    '警告',
    {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
    }
  ).then(async () => {
    await handleAction(deleteNote, note)
  }).catch(() => {
    ElMessage.info('已取消删除操作')
  })
}

const handleDeleteNoteAndChildren = async (note) => {
  ElMessageBox.confirm(
    '确定要删除这个笔记及其所有子笔记吗？此操作不可逆。',
    '警告',
    {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
    }
  ).then(async () => {
    await handleAction(deleteNoteAndChildren, note)
  }).catch(() => {
    ElMessage.info('已取消删除操作')
  })
}

const handleDragStart = (node, ev) => {
  console.log('drag start', node)
}

const handleDragEnd = (draggingNode, dropNode, dropType, ev) => {
  console.log('tree drag end:', dropNode && dropNode.label, dropType)
}

const handleDrop = async (draggingNode, dropNode, dropType, ev) => {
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
</script>

<style scoped>
.sidebar-note-list {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.search-container {
  padding: var(--padding);
  flex-shrink: 0;
}

.tree-container {
  flex: 1;
  overflow: hidden;
}

:deep(.el-scrollbar__wrap) {
  overflow-x: hidden;
}

:deep(.el-scrollbar__view) {
  height: 100%;
  padding: var(--padding);
}

:deep(.el-tree) {
  background-color: transparent;
  height: 100%;
}

.custom-tree-node {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-right: 8px;
}

.node-label {
  font-size: var(--font-size-xsmall);
  flex-grow: 1;
  margin-right: 8px;
}

.node-actions {
  display: flex;
  align-items: center;
  opacity: 0;
  transition: opacity 0.3s ease;
}

.custom-tree-node:hover .node-actions {
  opacity: 1;
}

:deep(.el-tree-node__content) {
  height: 40px;
}

:deep(.el-tree-node__content:hover) {
  background-color: var(--background-color-light);
}

:deep(.el-tree-node.is-current > .el-tree-node__content) {
  background-color: var(--primary-light);
  color: var(--primary-color);
  font-weight: bold;
}

:deep(.el-button--text) {
  padding: 2px;
  color: var(--text-secondary);
  background-color: var(--surface-color);
  border: 1px solid transparent;
}

:deep(.el-button--text:hover) {
  color: var(--primary-color);
  border-color: var(--primary-color);
}

:deep(.el-input__wrapper) {
  background-color: var(--background-color-light);
  font-size: var(--font-size-xsmall);
}

:deep(.el-input__inner) {
  color: var(--text-primary);
}

:deep(.el-dropdown-menu__item) {
  color: var(--text-primary);
  font-size: var(--font-size-xsmall);
}

:deep(.el-dropdown-menu__item:hover) {
  background-color: var(--background-color-light);
  color: var(--primary-color);
}

:deep(.el-icon) {
  margin-right: 8px;
}
</style>
