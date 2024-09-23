<template>
  <!-- 侧边栏笔记列表组件 -->
  <div class="sidebar-note-list">
    <!-- 搜索框容器 -->
    <div class="search-container">
      <!-- 使用 Element Plus 的输入框组件，绑定搜索查询 -->
      <el-input
        v-model="searchQuery"
        placeholder="搜索笔记"
      >
        <!-- 输入框前缀图标 -->
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>
    </div>
    <!-- 树形结构容器，使用 Element Plus 的滚动条组件 -->
    <el-scrollbar class="tree-container">
      <!-- 使用 Element Plus 的树形组件，绑定过滤后的笔记数据 -->
      <el-tree
        :data="treeData"
        :props="defaultProps"
        @node-click="handleNodeClick"
        :filter-node-method="filterNode"
        ref="tree"
        :node-key="'id'"
      >
        <!-- 自定义树节点模板 -->
        <template #default="{ node, data }">
          <div class="custom-tree-node">
            <!-- 节点标签 -->
            <span class="node-label">{{ node.label }}</span>
            <!-- 节点操作按钮 -->
            <span class="node-actions">
              <!-- 添加子笔记按钮 -->
              <el-button
                link
                size="small"
                @click.stop="() => addChildNote(data)"
              >
                <el-icon><Plus /></el-icon>
              </el-button>
              <!-- 删除笔记按钮 -->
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

// 获取笔记存储库实例
const noteStore = useNoteStore()
// 获取路由实例
const router = useRouter()
// 搜索查询绑定
const searchQuery = ref('')
// 树形组件引用
const tree = ref(null)
// 树形数据
const treeData = ref([])

// 注入笔记头部和底部高度
const noteHeaderHeight = inject('noteHeaderHeight')
const noteFooterHeight = inject('noteFooterHeight')

// 计算属性：过滤后的笔记数据
const filteredNotes = computed(() => {
  return treeData.value
})

// 树形组件的默认属性配置
const defaultProps = {
  children: 'children',
  label: 'title',
  id: 'id'
}

// 笔记标题最大长度
const maxTitleLength = 20

// 处理节点点击事件
const handleNodeClick = (data) => {
  noteStore.openNote(data)
  noteStore.setActiveTab(data.id.toString())
  router.push(`/note/${data.id}`)
}

// 删除笔记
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

// 删除笔记及其子笔记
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

// 显示删除选项弹框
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
    // 用户选择仅删除当前笔记
    removeNote(note)
  }).catch((action) => {
    if (action === 'cancel') {
      // 用户选择删除当前及所有子笔记
      removeNoteWithChildren(note)
    }
  })
}

// 添加子笔记
const addChildNote = async (parentNote) => {
  const newNote = {
    title: 'New Child Note',
    content: '',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    parent_id: parentNote.id
  }
  await noteStore.addNote(newNote, parentNote.id)
  
  // 展开父节点
  await nextTick()
  if (tree.value && tree.value.store.nodesMap[parentNote.id]) {
    tree.value.store.nodesMap[parentNote.id].expanded = true
  }
}

// 过滤节点方法
const filterNode = (value, data) => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

// 定位到活动笔记
const locateActiveNote = () => {
  if (noteStore.activeTab) {
    const activeNoteId = parseInt(noteStore.activeTab)
    const activeNote = noteStore.notes.find(note => note.id === activeNoteId)
    if (activeNote) {
      // 展开所有父节点
      let currentNote = activeNote
      while (currentNote.parent_id !== 0) {
        const parentNode = tree.value.store.nodesMap[currentNote.parent_id]
        if (parentNode) {
          parentNode.expanded = true
        }
        currentNote = noteStore.notes.find(note => note.id === currentNote.parent_id)
      }
      // 滚动到活动笔记
      nextTick(() => {
        const node = tree.value.store.nodesMap[activeNoteId]
        if (node) {
          tree.value.setCurrentKey(activeNoteId)
          const el = document.querySelector(`.el-tree-node[data-key="${activeNoteId}"]`)
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }
        }
      })
    }
  }
}

// 监听搜索查询变化
watch(searchQuery, (val) => {
  tree.value.filter(val)
})

// 监听笔记数据变化
watch(() => noteStore.notes, () => {
  nextTick(() => {
    treeData.value = noteStore.buildNoteTree(noteStore.notes)
  })
}, { deep: true })

// 监听 activeTab 变化
watch(() => noteStore.activeTab, () => {
  locateActiveNote()
})

// 在组件挂载时获取笔记数据并定位活动笔记
onMounted(async () => {
  await noteStore.fetchNotes()
  treeData.value = noteStore.buildNoteTree(noteStore.notes)
  console.log('笔记数据已加载:', noteStore.notes)
  locateActiveNote()
})
</script>

<style scoped>
/* 侧边栏笔记列表样式 */
.sidebar-note-list {
  display: flex;
  flex-direction: column;
  height: calc(100vh - v-bind(noteHeaderHeight) - v-bind(noteFooterHeight));
}

/* 搜索框容器样式 */
.search-container {
  padding: var(--padding);
  flex-shrink: 0;
}

/* 树形结构容器样式 */
.tree-container {
  flex: 1;
  overflow: hidden;
}

/* 滚动条包裹样式 */
:deep(.el-scrollbar__wrap) {
  overflow-x: hidden;
}

/* 滚动条视图样式 */
:deep(.el-scrollbar__view) {
  height: 100%;
}

/* 树形组件样式 */
:deep(.el-tree) {
  background-color: transparent;
  height: 100%;
}

/* 自定义树节点样式 */
.custom-tree-node {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-right: 8px;
}

/* 节点标签样式 */
.node-label {
  font-size: var(--font-size-medium);
  flex-grow: 1;
  margin-right: 8px;
}

/* 节点操作按钮样式 */
.node-actions {
  display: flex;
  align-items: center;
  opacity: 0;
  transition: opacity 0.3s ease;
}

/* 鼠标悬停时显示操作按钮 */
.custom-tree-node:hover .node-actions {
  opacity: 1;
}

/* 树节点内容样式 */
:deep(.el-tree-node__content) {
  height: 40px;
}

/* 树节点内容悬停样式 */
:deep(.el-tree-node__content:hover) {
  background-color: var(--background-color);
}

/* 树节点内容聚焦样式 */
:deep(.el-tree-node:focus > .el-tree-node__content) {
  background-color: var(--primary-light);
  color: var(--surface-color);
}

/* 文本按钮样式 */
:deep(.el-button--text) {
  padding: 2px;
  color: var(--text-secondary);
  background-color: var(--surface-color);
  border: 1px solid transparent;
}

/* 文本按钮悬停样式 */
:deep(.el-button--text:hover) {
  color: var(--primary-color);
  border-color: var(--primary-color);
}

/* 添加自定义样式for message box */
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