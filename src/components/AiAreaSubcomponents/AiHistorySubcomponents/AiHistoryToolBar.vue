<template>
  <div class="ai-history-toolbar">
    <div class="toolbar-heading">
      <span class="toolbar-kicker">WORKSPACE</span>
      <strong>会话</strong>
    </div>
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
          <component :is="docChatStore.isSelectionMode ? X : Check" />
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
          <component :is="docChatStore.isSelectionMode ? SquareCheckBig : SquarePen" />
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
          <Trash2 />
        </el-button>
      </el-tooltip>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Check, SquareCheckBig, SquarePen, X } from 'lucide-vue-next'
import { computed } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { confirm, toast } from '@/services/feedback'
const docChatStore = useDocChatStore()

const hasSelectedDocChats = computed(() => docChatStore.selectedDocChats.length > 0)

const createNewDocChat = async () => {
  try {
    await docChatStore.createNewDocChat()
  } catch (error) {
    console.error('创建新聊天时出错:', error)
    toast.error('创建新聊天失败')
  }
}

const batchDeleteDocChats = async () => {
  const accepted = await confirm({
    title: '删除文档聊天记录',
    message: `确定要删除选中的 ${docChatStore.selectedDocChats.length} 个文档聊天记录吗？`,
    confirmText: '删除',
    tone: 'danger',
  })
  if (!accepted) return

  try {
    await docChatStore.batchDeleteDocChats(docChatStore.selectedDocChats)
    toast.success('选中的文档聊天记录已删除')
  } catch (error) {
    console.error('Failed to delete doc chats:', error)
    toast.error('删除文档聊天记录失败')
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
  padding: 0 0.75rem;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.toolbar-heading {
  display: flex;
  min-width: 0;
  flex-direction: column;
  line-height: 1.05;
}

.toolbar-heading strong {
  color: var(--foreground);
  font-size: var(--app-text-sm);
  font-weight: 680;
}

.toolbar-kicker {
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-weight: 700;
  letter-spacing: 0.1em;
}

.button-group {
  display: flex;
  justify-content: flex-end;
  gap: 0.15rem;
}

.button-group :deep(.el-button) {
  width: var(--component-height-sm);
  height: var(--component-height-sm);
  margin: 0;
  border-color: transparent;
  background: transparent;
}

.button-group :deep(.el-button:hover) {
  background: var(--foreground-5);
  color: var(--foreground);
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
