<template>
  <div class="ai-history-toolbar">
    <div class="left-group">
      <h2 class="ai-history-title">聊天历史</h2>
    </div>
    <div class="right-group">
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
import { Plus, Delete } from '@element-plus/icons-vue'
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
  justify-content: space-between;
  align-items: center;
  width: 100%;
  height: 100%;
  padding: 0 var(--padding);
}

.left-group, .right-group {
  display: flex;
  align-items: center;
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

.right-group {
  gap: 8px;
}

.el-button {
  background-color: transparent;
  border: none;
  color: var(--text-secondary);
}

.el-button:hover {
  background-color: var(--hover-background);
  color: var(--primary-color);
}

.el-button:active {
  background-color: var(--primary-light);
  color: var(--primary-color);
}

.el-button.is-disabled {
  background-color: transparent;
  color: var(--text-secondary);
  opacity: 0.5;
}
</style>
