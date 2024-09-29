<template>
  <div class="ai-history-toolbar">
    <div class="button-group">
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
  padding: 0 16px;
  height: 100%;
  width: 100%;
  display: flex;
  align-items: center;
}

.button-group {
  display: flex;
  justify-content: space-between;
  width: 100%;
}

.button-group :deep(.el-button:first-child) {
  margin-left: 0;
}

.button-group :deep(.el-button:last-child) {
  margin-right: 0;
}
</style>
