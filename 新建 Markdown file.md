<template>
  <div class="note-list">
    <el-input
      v-model="filterText"
      placeholder="搜索笔记..."
      :prefix-icon="Search"
      clearable
    />
    <el-tree
      ref="treeRef"
      node-key="id"
      :draggable="true"
      :highlight-current="true"
      :data="treeData"
      :props="defaultProps"
      :filter-node-method="filterNode"
      :expand-on-click-node="false"
      :render-content="renderContent"
      @node-click="handleNodeClick"
      @node-drag-start="handleDragStart"
      @node-drag-end="handleDragEnd"
      @node-drop="handleDrop"
    />
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useNoteStore } from '@/store'
import {
  ElTree,
  ElInput,
  ElMessageBox,
  ElMessage
} from 'element-plus'
import {
  Plus,
  Delete,
  DeleteFilled,
  Search
} from '@element-plus/icons-vue'

const noteStore = useNoteStore()
const treeRef = ref(null)
const filterText = ref('')
const selectedNode = ref(null)
const selectedData = ref(null)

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

  try {
    const newNote = await noteStore.addNote({ title: 'New Note', content: '' }, data.id)
    ElMessage.success('笔记已添加')
  } catch (error) {
    console.error('Failed to add note:', error)
    ElMessage.error('添加笔记失败')
  }
}

const deleteCurrentNote = async (data) => {
  try {
    await noteStore.deleteNote(data.id, false)
    ElMessage.success('笔记已删除，子笔记已保留')
  } catch (error) {
    console.error('Failed to delete note:', error)
    ElMessage.error('删除笔记失败')
  }
}

const deleteCurrentNoteAndChildren = async (data) => {
  try {
    await noteStore.deleteNote(data.id, true)
    ElMessage.success('笔记已删除，子笔记也删除')
  } catch (error) {
    console.error('Failed to delete note:', error)
    ElMessage.error('删除笔记失败')
  }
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
    let newParentId

​    if (dropType === 'inner') {
​      newParentId = dropNode.data.id
​    } else {
​      newParentId = dropNode.data.parent_id
​    }

​    await noteStore.updateNote({ ...draggedNote, parent_id: newParentId })
​    ElMessageBox.alert('笔记已移动', '成功', { type: 'success' })
  } catch (error) {
​    console.error('Failed to move note:', error)
​    ElMessageBox.alert('移动笔记失败', '错误', { type: 'error' })
  }
}

const renderContent = (h, { node, data }) => {
  return h(
    'span',
    { class: 'custom-tree-node' },
    h('span', { class: 'node-label' }, node.label),
    h(
      'span',
      { class: 'node-actions' },
      h(
        'a',
        { class: 'action-button', onClick: () => addChildNote(node, data) },
        h(Plus, { class: 'icon' })
      ),
      h(
        'a',
        { class: 'action-button', onClick: () => deleteCurrentNote(data) },
        h(Delete, { class: 'icon' })
      ),
      h(
        'a',
        { class: 'action-button', onClick: () => deleteCurrentNoteAndChildren(data) },
        h(DeleteFilled, { class: 'icon' })
      )
    )
  )
}
</script>

<style scoped>
.note-list {
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 16px; /* 增加整体布局的内边距 */
  background-color: #f5f7fa; /* 背景色调整，使之更柔和 */
  border-radius: 8px; /* 增加整体圆角 */
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.1); /* 轻微阴影效果 */
}

.el-input {
  margin-bottom: 12px;
  border-radius: 8px;
  box-shadow: 0 1px 6px rgba(0, 0, 0, 0.1); /* 输入框增加阴影 */
}

.el-tree {
  flex: 1;
  overflow-y: auto;
  background-color: white; /* 使树形结构与背景区分 */
  padding: 8px;
  border-radius: 8px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.custom-tree-node {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 14px;
  padding: 8px 12px; /* 增加内边距 */
  border-radius: 4px; /* 圆角 */
  transition: background-color 0.3s; /* 背景颜色渐变效果 */
}

.custom-tree-node:hover {
  background-color: #f0f9ff; /* 节点 hover 背景色 */
}

.el-tree-node__content.is-current {
  background-color: #e6f7ff; /* 当前选中节点高亮背景色 */
  border-left: 4px solid #409eff; /* 增加选中标记 */
}

.node-label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.node-actions {
  display: flex;
  align-items: center;
  gap: 8px; /* 调整按钮之间的间距 */
}

.action-button {
  padding: 6px 10px;
  background-color: #409EFF;
  color: white;
  border-radius: 4px;
  cursor: pointer;
  text-decoration: none;
  font-size: 14px;
  transition: all 0.3s ease; /* 过渡效果 */
}

.action-button:hover {
  background-color: #66b1ff;
  transform: scale(1.05); /* 鼠标悬停时放大效果 */
}

.icon {
  font-size: 16px;
  width: 16px;  /* 确保定义宽度 */
  height: 16px; /* 确保定义高度 */
  line-height: 1; /* 避免继承父元素的行高影响图标大小 */
  color: var(--primary-color); /* 统一图标颜色 */
}

@media (max-width: 768px) {
  .note-list {
    padding: 8px; /* 移动端减少内边距 */
  }

  .action-button {
    font-size: 12px; /* 缩小按钮字体 */
    padding: 4px 8px;
  }

  .custom-tree-node {
    padding: 6px 8px; /* 移动端减少节点内边距 */
  }
}
</style>