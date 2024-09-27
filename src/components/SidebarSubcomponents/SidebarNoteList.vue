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
    <el-tree
      ref="treeRef"
      class="note-tree"
      node-key="id"
      :data="treeData"
      :props="defaultProps"
      :filter-node-method="filterNode"
      :expand-on-click-node="false"
      :current-node-key="noteStore.currentNoteId?.toString()"
      :draggable="!noteStore.isSelectionMode"
      @node-click="handleNodeClick"
      @node-drag-end="handleDragEnd"
      @current-change="handleCurrentChange"
      :show-checkbox="noteStore.isSelectionMode"
      @check="handleCheck"
    >
      <template #default="{ node, data }">
        <el-tooltip :content="data.title" placement="right" :show-after="500">
          <span class="note-title">{{ data.title }}</span>
        </el-tooltip>
        <el-dropdown @command="(command) => handleCommand(command, data)">
          <span class="more-button">
            <el-icon><MoreFilled /></el-icon>
          </span>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="addChild">
                <el-icon><Plus /></el-icon>添加子笔记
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
      </template>
    </el-tree>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useNoteStore } from '@/store'
import { ElMessageBox, ElMessage } from 'element-plus'
import { Plus, Delete, DeleteFilled, Search, MoreFilled } from '@element-plus/icons-vue'
import { useRouter } from 'vue-router'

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
  const rootNotes = allNotes.filter(note => note.parent_id === 0)

  function addChildrenRecursively(note) {
    const children = allNotes.filter(n => n.parent_id === note.id)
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

const handleCommand = async (command, data) => {
  switch (command) {
    case 'addChild':
      await handleAddChildNote(data)
      break
    case 'delete':
      await handleDeleteNote(data)
      break
    case 'deleteWithChildren':
      await handleDeleteNoteAndChildren(data)
      break
  }
}

const handleAddChildNote = async (parentNote) => {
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
  } catch (error) {
    console.error('Failed to add child note:', error)
    ElMessage.error('添加子笔记失败')
  }
}

const handleDeleteNote = async (note) => {
  try {
    await ElMessageBox.confirm('确定要删除这个笔记吗？', '警告', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
    })
    await noteStore.deleteNote(note.id, false)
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

onMounted(() => {
  if (noteStore.currentNoteId) {
    treeRef.value?.setCurrentKey(noteStore.currentNoteId.toString())
  }
})
</script>

<style scoped>
.sidebar-note-list {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.search-container {
  padding: var(--padding);
  flex-shrink: 0;
}


:deep(.el-tree) {
  background-color: transparent;
}

:deep(.el-tree-node__content) {
  height: 40px;
  padding-right: 8px;
}

.note-title {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--font-size-xsmall);
}

.more-button {
  opacity: 0;
  transition: opacity 0.3s ease;
  cursor: pointer;
  padding: 2px;
}

:deep(.el-tree-node__content:hover) .more-button {
  opacity: 1;
}

:deep(.el-tree-node__content:hover) {
  background-color: var(--primary-light);
}

:deep(.el-tree-node.is-current > .el-tree-node__content) {
  background-color: var(--primary-color);
  color: #fff;
}

:deep(.el-dropdown-menu__item) {
  color: var(--text-primary);
  font-size: var(--font-size-xsmall);
  display: flex;
  align-items: center;
}

:deep(.el-dropdown-menu__item:hover) {
  background-color: var(--primary-light);
  color: var(--primary-color);
}

:deep(.el-dropdown-menu__item .el-icon) {
  margin-right: 8px;
}
</style>
