<template>
  <div class="sidebar-note-list">
    <div class="search-container">
      <el-input
        v-model="searchQuery"
        placeholder="搜索笔记"
      >
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>
    </div>
    <el-scrollbar class="tree-container" ref="scrollbarRef">
      <el-tree
        :data="treeData"
        :props="defaultProps"
        @node-click="handleNodeClick"
        :filter-node-method="filterNode"
        ref="tree"
        :node-key="'id'"
        :highlight-current="true"
      >
        <template #default="{ node, data }">
          <div class="custom-tree-node">
            <span class="node-label">{{ node.label }}</span>
            <span class="node-actions">
              <el-button
                link
                size="small"
                @click.stop="() => addChildNote(data)"
              >
                <el-icon><Plus /></el-icon>
              </el-button>
              <el-button
                link
                size="small"
                @click.stop="() => showDeleteOptions(data)"
              >
                <el-icon><Delete /></el-icon>
              </el-button>
            </span>
          </div>
        </template>
      </el-tree>
    </el-scrollbar>
  </div>
</template>

<script setup>
import { ref, computed, watch, inject, onMounted, nextTick } from 'vue'
import { useNoteStore } from '../../store'
import { useRouter } from 'vue-router'
import { Search, Plus, Delete } from '@element-plus/icons-vue'
import { ElMessageBox } from 'element-plus'

const noteStore = useNoteStore()
const router = useRouter()
const searchQuery = ref('')
const tree = ref(null)
const treeData = ref([])
const scrollbarRef = ref(null)

const noteHeaderHeight = inject('noteHeaderHeight')
const noteFooterHeight = inject('noteFooterHeight')

const filteredNotes = computed(() => {
  return treeData.value
})

const defaultProps = {
  children: 'children',
  label: 'title',
  id: 'id'
}

const maxTitleLength = 20

const handleNodeClick = (data) => {
  noteStore.openNote(data)
  noteStore.setActiveTab(data.id.toString())
  router.push(`/note/${data.id}`)
}

const removeNote = (note) => {
  ElMessageBox.confirm(
    '确定要删除当前笔记吗？',
    '删除笔记',
    {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning',
    }
  ).then(() => {
    noteStore.deleteNote(note.id, false)
  }).catch(() => {
    // 用户取消操作，不执行任何动作
  })
}

const removeNoteWithChildren = (note) => {
  ElMessageBox.confirm(
    '此操作将删除当前笔记及其所有子笔记，是否继续？',
    '警告',
    {
      confirmButtonText: '确定删除',
      cancelButtonText: '取消',
      type: 'warning',
      customClass: 'custom-message-box danger',
    }
  ).then(() => {
    noteStore.deleteNote(note.id, true)
  }).catch(() => {
    // 用户取消操作，不执行任何动作
  })
}

const showDeleteOptions = (note) => {
  ElMessageBox.confirm(
    '请选择删除操作',
    '删除笔记',
    {
      confirmButtonText: '仅删除当前笔记',
      cancelButtonText: '删除当前及所有子笔记',
      distinguishCancelAndClose: true,
      closeOnClickModal: false,
      showClose: true,
      type: 'warning',
      showCancelButton: true,
      customClass: 'custom-message-box',
      customStyle: {
        width: '400px'
      }
    }
  ).then(() => {
    removeNote(note)
  }).catch((action) => {
    if (action === 'cancel') {
      removeNoteWithChildren(note)
    }
  })
}

const addChildNote = async (parentNote) => {
  const newNote = {
    title: 'New Child Note',
    content: '',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    parent_id: parentNote.id
  }
  await noteStore.addNote(newNote, parentNote.id)
  
  await nextTick()
  if (tree.value && tree.value.store.nodesMap[parentNote.id]) {
    tree.value.store.nodesMap[parentNote.id].expanded = true
  }
}

const filterNode = (value, data) => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

const scrollToNode = (nodeId) => {
  nextTick(() => {
    const node = tree.value.getNode(nodeId)
    if (node && scrollbarRef.value) {
      const el = document.querySelector(`.el-tree-node[data-key="${nodeId}"]`)
      if (el) {
        scrollbarRef.value.scrollTo({ top: el.offsetTop - 100, behavior: 'smooth' })
      }
    }
  })
}

watch(searchQuery, (val) => {
  tree.value.filter(val)
})

watch(() => noteStore.notes, () => {
  nextTick(() => {
    treeData.value = noteStore.buildNoteTree(noteStore.notes)
  })
}, { deep: true })

watch(() => noteStore.activeTab, (newActiveTab) => {
  if (newActiveTab && tree.value) {
    const activeId = parseInt(newActiveTab)
    tree.value.setCurrentKey(activeId)
    scrollToNode(activeId)
  }
})

onMounted(async () => {
  await noteStore.fetchNotes()
  treeData.value = noteStore.buildNoteTree(noteStore.notes)
  console.log('笔记数据已加载:', noteStore.notes)
  if (noteStore.activeTab) {
    const activeId = parseInt(noteStore.activeTab)
    nextTick(() => {
      tree.value.setCurrentKey(activeId)
      scrollToNode(activeId)
    })
  }
})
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