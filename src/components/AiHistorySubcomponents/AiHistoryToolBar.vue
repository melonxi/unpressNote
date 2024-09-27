<template>
  <div class="ai-history-toolbar">
    <div class="right-group">
      <el-tooltip :content="aiStore.isSelectionMode ? '退出选择模式' : '进入选择模式'" placement="bottom">
        <el-button @click="aiStore.toggleSelectionMode" :icon="aiStore.isSelectionMode ? Close : Select" circle></el-button>
      </el-tooltip>
      <el-tooltip content="新建聊天" placement="bottom">
        <el-button @click="createNewChat" :icon="Plus" circle></el-button>
      </el-tooltip>
      <el-tooltip content="批量删除" placement="bottom">
        <el-button 
          @click="batchDelete" 
          :icon="Delete" 
          circle 
          :disabled="!hasSelectedChats"
        ></el-button>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import { Plus, Delete, Select, Close } from '@element-plus/icons-vue'
import { ElMessageBox, ElMessage } from 'element-plus'

const aiStore = useAIStore()

const hasSelectedChats = computed(() => aiStore.selectedChats.length > 0)

const createNewChat = () => {
  aiStore.createNewChat()
}

const batchDelete = async () => {
  try {
    await ElMessageBox.confirm(
      `确定要删除选中的 ${aiStore.selectedChats.length} 个聊天记录吗？`,
      '警告',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
      }
    )
    await aiStore.batchDeleteChats(aiStore.selectedChats)
    ElMessage.success('选中的聊天记录已删除')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to delete chats:', error)
      ElMessage.error('删除聊天记录失败')
    }
  }
}
</script>

<style scoped>
.ai-history-toolbar {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  width: 100%;
  height: 100%;
  padding: 0 10px;
}

.right-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ai-history-title {
  margin: 0;
  font-size: var(--font-size-small);
  font-weight: 500;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 150px; 
}

.el-button {
  background-color: var(--background-color);
  border: 1px solid var(--border-color);
  color: var(--text-secondary);
  transition: all 0.3s;
}

.el-button:hover {
  background-color: var(--hover-color);
  border-color: var(--primary-color);
  color: var(--primary-color);
}

.el-button:active,
.el-button.is-active {
  background-color: var(--primary-color);
  border-color: var(--primary-color);
  color: var(--text-inverted);
}

.el-button.is-disabled {
  background-color: var(--background-color);
  border-color: var(--border-color);
  color: var(--text-disabled);
  opacity: 0.7;
}
</style>
