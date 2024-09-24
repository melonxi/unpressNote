<template>
  <div style="height: 100%; display: flex; flex-direction: column; padding: 16px; background-color: #f5f7fa; border-radius: 8px; box-shadow: 0 2px 12px rgba(0, 0, 0, 0.1);">
    <div style="padding: 0 16px; background-color: #ffffff; border-bottom: 1px solid #ebeef5;">
      <el-input
        v-model="filterText"
        placeholder="搜索笔记..."
        :prefix-icon="Search"
        clearable
        style="margin-bottom: 12px; border-radius: 8px; box-shadow: 0 1px 6px rgba(0, 0, 0, 0.1);"
      />
    </div>
    <div style="flex: 1; overflow-y: auto; background-color: white; padding: 8px; border-radius: 8px; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);">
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
        class="modern-tree"
      >
        <template #default="{ node, data }">
          <div class="custom-tree-node">
            <span class="node-label">{{ node.label }}</span>
            <el-dropdown class="node-actions" trigger="hover">
              <template #default>
                <span class="more-button">
                  <more-filled class="icon" />
                </span>
              </template>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item @click="handleAction(addChildNote, data)">
                    <plus class="icon" />
                    添加子笔记
                  </el-dropdown-item>
                  <el-dropdown-item @click="handleAction(deleteCurrentNote, data)">
                    <delete class="icon" />
                    删除笔记
                  </el-dropdown-item>
                  <el-dropdown-item @click="handleAction(deleteCurrentNoteAndChildren, data)">
                    <delete-filled class="icon" />
                    删除笔记及子笔记
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </template>
      </el-tree>
    </div>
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
.custom-tree-node {
  display: flex;
  align-items: center;
  font-size: 14px;
  padding: 12px 16px;
  border-radius: 4px;
  transition: background-color 0.3s, box-shadow 0.3s;
}

.node-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
  padding-right: 8px;
  flex-grow: 1;
}

.node-actions {
  display: flex;
  align-items: center;
  margin-left: auto;
}

.more-button {
  cursor: pointer;
  text-decoration: none;
  font-size: 14px;
  transition: all 0.3s ease;
  display: flex;
  align-items: center;
}

.icon {
  font-size: 16px;
  width: 16px;
  height: 16px;
  line-height: 1;
  color: var(--primary-color);
}
</style>
