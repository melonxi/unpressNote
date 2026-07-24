<template>
  <div class="ai-history-toolbar">
    <div class="button-group">
      <el-tooltip 
        :content="docChatStore.isSelectionMode ? '退出选择模式' : '进入选择模式'" 
        placement="bottom"
        :hide-after="0"
        :show-after="100"
        :show-arrow="false"
      >
        <el-button 
          @click="docChatStore.toggleSelectionMode" 
          @contextmenu.prevent="selectAllDocChats"
          circle
        >
          <component :is="docChatStore.isSelectionMode ? Close : Check" theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip 
        :content="docChatStore.isSelectionMode ? '全选聊天记录' : '新建文档聊天'" 
        placement="bottom"
        :hide-after="0"
        :show-after="100"
        :show-arrow="false"
      >
        <el-button 
          @click="docChatStore.isSelectionMode ? handleSelectAll() : createNewDocChat()" 
          circle
        >
          <component :is="docChatStore.isSelectionMode ? FullSelection : Newlybuild" theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip 
        content="批量删除" 
        placement="bottom"
        :hide-after="0"
        :show-after="100"
        :show-arrow="false"
      >
        <el-button 
          @click="batchDeleteDocChats" 
          circle 
          :disabled="!hasSelectedDocChats"
        >
          <DeleteFour theme="outline" />
        </el-button>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import { Check, Newlybuild, DeleteFour, Close, FullSelection } from '@icon-park/vue-next'
import { ElMessageBox, ElMessage } from 'element-plus'

const docChatStore = useDocChatStore()
const noteStore = useNoteStore()

const hasSelectedDocChats = computed(() => docChatStore.selectedDocChats.length > 0)

const createNewDocChat = async () => {
  try {
    const newDocChat = await docChatStore.createNewDocChat()
    // 如果当前有选中的笔记，可以选择性地关联
    const currentNoteId = noteStore.currentNoteId
    if (currentNoteId) {
      await docChatStore.associateChatWithNote(newDocChat.id, currentNoteId)
    }
  } catch (error) {
    console.error('创建新聊天时出错:', error)
    ElMessage.error('创建新聊天失败')
  }
}

const batchDeleteDocChats = async () => {
  try {
    await ElMessageBox.confirm(
      `确定要删除选中的 ${docChatStore.selectedDocChats.length} 个文档聊天记录吗？`,
      '警告',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
      }
    )
    await docChatStore.batchDeleteDocChats(docChatStore.selectedDocChats)
    ElMessage({
      message: '选中的文档聊天记录已删除',
      type: 'success',
      duration: 1500
    })
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to delete doc chats:', error)
      ElMessage.error('删除文档聊天记录失败')
    }
  }
}

const selectAllDocChats = () => {
  if (!docChatStore.isSelectionMode) {
    docChatStore.toggleSelectionMode()
  }
  const allDocChatIds = docChatStore.docChats.map(chat => chat.id)
  docChatStore.setSelectedDocChats(allDocChatIds)
}

const handleSelectAll = () => {
  const allChatIds = docChatStore.docChats.map(chat => chat.id)
  if (docChatStore.selectedDocChats.length === allChatIds.length) {
    docChatStore.setSelectedDocChats([])
  } else {
    docChatStore.setSelectedDocChats(allChatIds)
  }
}
</script>

<style scoped>
.ai-history-toolbar {
  padding: 0 16px;
  width: 100%;
  height: 100%;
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

.button-group :deep(.el-button.is-active) {
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
}
</style>
