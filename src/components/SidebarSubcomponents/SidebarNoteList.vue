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
                    <el-dropdown-item @click="handleAction(addChildNote, data)">
                      <el-icon><Plus /></el-icon>
                      添加子笔记
                    </el-dropdown-item>
                    <el-dropdown-item @click="handleAction(deleteCurrentNote, data)">
                      <el-icon><Delete /></el-icon>
                      删除笔记
                    </el-dropdown-item>
                    <el-dropdown-item @click="handleAction(deleteCurrentNoteAndChildren, data)">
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
  ElMessage
} from 'element-plus'
import {
  Plus,
  Delete,
  DeleteFilled,
  Search,
  MoreFilled
} from '@element-plus/icons-vue'

const noteStore = useNoteStore()
const treeRef = ref(null)
const filterText = ref('')
const selectedNode = ref(null)
const selectedData = ref(null)
const scrollbarRef = ref(null)

const defaultProps = {
  children: 'children',
  label: 'title',
}

const treeData = computed(() => {
  return Object.values(noteStore.noteTreeMap).filter(note => note.parent_id === 0)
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
  selectedNode.value = node
  selectedData.value = data
}

const handleAction = async (action, data) => {
  try {
    await action(data)
    ElMessage.success('操作成功')
  } catch (error) {
    console.error(`Failed to ${action.name}:`, error)
    ElMessage.error('操作失败')
  }
}

const addChildNote = async (data) => {
  await noteStore.addNote({ title: 'New Note', content: '' }, data.id)
}

const deleteCurrentNote = async (data) => {
  await noteStore.deleteNote(data.id, false)
}

const deleteCurrentNoteAndChildren = async (data) => {
  await noteStore.deleteNote(data.id, true)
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
  height: calc(100vh - v-bind(noteHeaderHeight) - v-bind(noteFooterHeight));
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
  font-size: var(--font-size-medium);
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

:deep(.custom-message-box) {
  width: 400px;
}

:deep(.custom-message-box .el-message-box__header) {
  padding-bottom: 10px;
}

:deep(.custom-message-box .el-message-box__content) {
  padding: 20px;
}

:deep(.custom-message-box .el-message-box__btns) {
  padding-top: 10px;
}

:deep(.custom-message-box.danger .el-message-box__status) {
  color: var(--el-color-danger);
}

:deep(.custom-message-box.danger .el-button--primary) {
  background-color: var(--el-color-danger);
  border-color: var(--el-color-danger);
}

:deep(.custom-message-box.danger .el-button--primary:hover) {
  background-color: var(--el-color-danger-light-3);
  border-color: var(--el-color-danger-light-3);
}
</style>
