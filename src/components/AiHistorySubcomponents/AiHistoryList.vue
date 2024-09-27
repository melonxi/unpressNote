<template>
  <div class="ai-history-list">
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
    <el-tree
      ref="treeRef"
      :data="treeData"
      :props="defaultProps"
      :filter-node-method="filterNode"
      :expand-on-click-node="false"
      node-key="id"
      :current-node-key="aiStore.currentChatId?.toString()"
      @node-click="handleNodeClick"
      @current-change="handleCurrentChange"
      :show-checkbox="aiStore.isSelectionMode"
      @check="handleCheck"
    >
      <template #default="{ node, data }">
        <div class="tree-node-content">
          <el-tooltip :content="data.title" placement="right" :show-after="500">
            <span class="chat-title">{{ data.title }}</span>
          </el-tooltip>
          <el-dropdown @command="(command) => handleCommand(command, data)">
            <span class="more-button">
              <el-icon><MoreFilled /></el-icon>
            </span>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="delete">
                  <el-icon><Delete /></el-icon>删除
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </template>
    </el-tree>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import { Delete, MoreFilled, Search } from '@element-plus/icons-vue'
import { ElMessageBox, ElMessage } from 'element-plus'

const aiStore = useAIStore()
const filterText = ref('')
const treeRef = ref(null)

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
  if (aiStore.isSelectionMode) {
    treeRef.value.setChecked(data.id, !treeRef.value.getCheckedKeys().includes(data.id))
  } else {
    aiStore.setCurrentChat(data.id)
  }
}

const handleCurrentChange = (data) => {
  if (data) {
    aiStore.setCurrentChat(data.id)
  }
}

const handleCommand = async (command, data) => {
  if (command === 'delete') {
    await handleDeleteChat(data.id)
  }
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

const handleCheck = (data, checked) => {
  aiStore.setSelectedChats(checked.checkedKeys)
}

onMounted(() => {
  if (aiStore.currentChatId) {
    treeRef.value?.setCurrentKey(aiStore.currentChatId.toString())
  }
})
</script>

<style scoped>
.ai-history-list {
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
  flex: 1;
  overflow: auto;
}

:deep(.el-tree-node__content) {
  height: 40px;
  padding-right: 8px;
}

.chat-title {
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

.tree-node-content {
  display: flex;
  align-items: center;
  width: 100%;
}

/* 删除 .checkbox-placeholder 相关的样式 */

/* ... 其他样式保持不变 ... */
</style>
