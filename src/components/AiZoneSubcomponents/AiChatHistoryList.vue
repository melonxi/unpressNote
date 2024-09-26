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
      <el-menu
        :default-active="aiStore.currentChatId?.toString()"
        @select="handleSelect"
        class="chat-history-menu"
      >
        <el-menu-item
          v-for="chat in filteredChats"
          :key="chat.id"
          :index="chat.id.toString()"
        >
          <div class="custom-menu-item">
            <el-icon><ChatLineSquare /></el-icon>
            <el-tooltip :content="chat.title" placement="right" :show-after="500">
              <span class="chat-title">{{ truncateTitle(chat.title) }}</span>
            </el-tooltip>
            <span class="chat-actions">
              <el-dropdown trigger="hover">
                <span class="more-button">
                  <el-icon><MoreFilled /></el-icon>
                </span>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item @click.stop="handleDeleteChat(chat.id)">
                      <el-icon><Delete /></el-icon>
                      删除聊天
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </span>
          </div>
        </el-menu-item>
      </el-menu>
    </el-scrollbar>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import { ChatLineSquare, Delete, MoreFilled, Search } from '@element-plus/icons-vue'
import { ElMessageBox, ElMessage } from 'element-plus'

const aiStore = useAIStore()
const filterText = ref('')

const filteredChats = computed(() => {
  if (!filterText.value) {
    return aiStore.chats
  }
  return aiStore.chats.filter(chat => 
    chat.title.toLowerCase().includes(filterText.value.toLowerCase())
  )
})

const handleSelect = (id) => {
  aiStore.setCurrentChat(parseInt(id))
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

.chat-history-menu {
  border-right: none;
  background-color: transparent;
  flex-grow: 1;
}

.custom-menu-item {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-right: 8px;
}

.chat-title {
  flex-grow: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-right: 8px;
  font-size: var(--font-size-xsmall);
}

.chat-actions {
  display: flex;
  align-items: center;
  opacity: 0;
  transition: opacity 0.3s ease;
}

.custom-menu-item:hover .chat-actions {
  opacity: 1;
}

.more-button {
  cursor: pointer;
  padding: 2px;
}

:deep(.el-menu-item) {
  height: 40px;
  line-height: 40px;
  padding: 0 20px;
  margin-bottom: 4px;
  border-radius: 4px;
  font-size: var(--font-size-xsmall);
}

:deep(.el-menu-item:hover) {
  background-color: var(--background-color-light);
}

:deep(.el-menu-item.is-active),
:deep(.el-menu-item:focus) {
  background-color: var(--primary-light);
  color: var(--primary-color);
  font-weight: bold;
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
</style>
