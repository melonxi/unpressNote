<template>
  <div class="ai-chat-history-list">
    <div class="search-container">
      <el-input
        v-model="filterText"
        placeholder="搜索聊天记录"
      >
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>
    </div>
    <el-scrollbar>
      <el-tree
        ref="treeRef"
        :data="treeData"
        :props="defaultProps"
        :filter-node-method="filterNode"
        :expand-on-click-node="false"
        :current-node-key="aiStore.currentChatId?.toString()"
        @node-click="handleNodeClick"
      >
        <template #default="{ node, data }">
          <div class="custom-tree-node">
            <span class="node-dot"></span>
            <el-tooltip :content="data.title" placement="right" :show-after="500">
              <span class="chat-title" :style="{ maxWidth: titleMaxWidth + 'px' }">{{ data.title }}</span>
            </el-tooltip>
            <span class="chat-actions">
              <el-dropdown trigger="hover">
                <span class="more-button">
                  <el-icon><MoreFilled /></el-icon>
                </span>
                <!-- ... dropdown menu 内容保持不变 ... -->
              </el-dropdown>
            </span>
          </div>
        </template>
      </el-tree>
    </el-scrollbar>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import { ChatLineSquare, Delete, MoreFilled, Search } from '@element-plus/icons-vue'
import { ElMessageBox, ElMessage } from 'element-plus'

const aiStore = useAIStore()
const filterText = ref('')
const treeRef = ref(null)
const titleMaxWidth = ref(0)

const defaultProps = {
  children: 'children',
  label: 'title',
}

const treeData = computed(() => {
  return aiStore.chats.map(chat => ({
    id: chat.id,
    title: chat.title,
  }))
})

watch(filterText, (val) => {
  treeRef.value?.filter(val)
})

const filterNode = (value, data) => {
  if (!value) return true
  return data.title.toLowerCase().includes(value.toLowerCase())
}

const handleNodeClick = (data) => {
  aiStore.setCurrentChat(data.id)
}

const handleDeleteChat = async (chatId) => {
  try {
    await ElMessageBox.confirm(
      '确定要删除这个聊天记录吗？',
      '警告',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
      }
    )
    await aiStore.deleteChat(chatId)
    ElMessage.success('聊天记录已删除')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to delete chat:', error)
      ElMessage.error('删除聊天记录失败')
    }
  }
}

const truncateTitle = (title) => {
  return title.length > 20 ? title.slice(0, 20) + '...' : title
}

const updateTitleMaxWidth = () => {
  nextTick(() => {
    if (treeRef.value) {
      const treeEl = treeRef.value.$el
      const nodeWidth = treeEl.offsetWidth
      // console.log('Tree width:', nodeWidth)
      // 预留空间给 dot (6px + 8px margin) 和 more 按钮 (约 30px)
      titleMaxWidth.value = nodeWidth - 44
      // console.log('Calculated titleMaxWidth:', titleMaxWidth.value)
    } else {
      console.log('Tree ref not found')
    }
  })
}

onMounted(() => {
  setTimeout(() => {
    updateTitleMaxWidth()
  }, 100)
  window.addEventListener('resize', updateTitleMaxWidth)
})

onUnmounted(() => {
  window.removeEventListener('resize', updateTitleMaxWidth)
})
</script>

<style scoped>
.ai-chat-history-list {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.search-container {
  padding: var(--padding);
  flex-shrink: 0;
}

:deep(.el-input__wrapper) {
  background-color: var(--background-color-light);
}

:deep(.el-input__inner) {
  color: var(--text-primary);
  font-size: var(--font-size-xsmall);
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
  width: 100%; /* 确保节点占满整个宽度 */
}

.node-dot {
  width: 6px;
  height: 6px;
  background-color: var(--text-secondary);
  border-radius: 50%;
  margin-right: 8px;
}

.chat-title {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-right: 8px;
  font-size: var(--font-size-xsmall);
}

.chat-actions {
  flex-shrink: 0; /* 防止 more 按钮被压缩 */
  display: flex;
  align-items: center;
  opacity: 0;
  transition: opacity 0.3s ease;
}

.custom-tree-node:hover .chat-actions {
  opacity: 1;
}

.more-button {
  cursor: pointer;
  padding: 2px;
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

:deep(.el-tree-node.is-current > .el-tree-node__content .node-dot) {
  background-color: var(--primary-color);
}

:deep(.el-dropdown-menu__item) {
  color: var(--text-primary);
  font-size: var(--font-size-xsmall);
  display: flex;
  align-items: center;
}

:deep(.el-dropdown-menu__item:hover) {
  background-color: var(--background-color-light);
  color: var(--primary-color);
}

:deep(.el-dropdown-menu__item .el-icon) {
  margin-right: 8px;
}

:deep(.el-scrollbar__wrap) {
  overflow-x: hidden;
}

:deep(.el-scrollbar__view) {
  height: 100%;
}

:deep(.el-tree-node__content) {
  padding-left: 8px;
}

:deep(.el-tree-node__expand-icon) {
  display: none;
}
</style>
