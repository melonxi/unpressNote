<template>
  <div class="ai-history-toolbar">
    <div class="button-group" v-if="modelValue === 'aiChat'">
      <!-- AI Chat buttons -->
      <el-tooltip :content="aiStore.isSelectionMode ? '退出选择模式' : '进入选择模式'" placement="bottom">
        <el-button 
          @click="aiStore.toggleSelectionMode" 
          @contextmenu.prevent="selectAllAiChats"
          circle
        >
          <component :is="aiStore.isSelectionMode ? Close : Check" theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="新建聊天" placement="bottom">
        <el-button @click="createNewChat" circle>
          <Newlybuild theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="批量删除" placement="bottom">
        <el-button 
          @click="batchDelete" 
          circle 
          :disabled="!hasSelectedChats"
        >
          <DeleteFour theme="outline" />
        </el-button>
      </el-tooltip>
    </div>
    <div class="button-group" v-else-if="modelValue === 'docChat'">
      <!-- Doc Chat buttons -->
      <el-tooltip :content="docChatStore.isSelectionMode ? '退出选择模式' : '进入选择模式'" placement="bottom">
        <el-button 
          @click="docChatStore.toggleSelectionMode" 
          @contextmenu.prevent="selectAllDocChats"
          circle
        >
          <component :is="docChatStore.isSelectionMode ? Close : Check" theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="新建文档聊天" placement="bottom">
        <el-button @click="createNewDocChat" circle>
          <Newlybuild theme="outline" />
        </el-button>
      </el-tooltip>
      <el-tooltip content="批量删除" placement="bottom">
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

<script setup>
import { computed } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import { Check, Newlybuild, DeleteFour, Close } from '@icon-park/vue-next'
import { ElMessageBox, ElMessage } from 'element-plus'

const props = defineProps({
  modelValue: {
    type: String,
    required: true
  }
})

const emit = defineEmits(['update:modelValue'])

const aiStore = useAIStore()
const docChatStore = useDocChatStore()
const noteStore = useNoteStore()

const hasSelectedChats = computed(() => aiStore.selectedChats.length > 0)
const hasSelectedDocChats = computed(() => docChatStore.selectedDocChats.length > 0)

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
    ElMessage({
      message: '选中的聊天记录已删除',
      type: 'success',
      duration: 1500
    })
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to delete chats:', error)
      ElMessage.error('删除聊天记录失败')
    }
  }
}

const createNewDocChat = async () => {
  const currentNoteId = noteStore.currentNoteId
  if (currentNoteId) {
    await docChatStore.createNewDocChat(currentNoteId)
  } else {
    ElMessage.warning('请先选择一个笔记')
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

const selectAllAiChats = () => {
  if (!aiStore.isSelectionMode) {
    aiStore.toggleSelectionMode()
  }
  const allChatIds = aiStore.chats.map(chat => chat.id)
  aiStore.setSelectedChats(allChatIds)
}

const selectAllDocChats = () => {
  if (!docChatStore.isSelectionMode) {
    docChatStore.toggleSelectionMode()
  }
  const currentNoteId = noteStore.currentNoteId
  const allDocChatIds = docChatStore.docChats
    .filter(chat => chat.noteId === currentNoteId)
    .map(chat => chat.id)
  docChatStore.setSelectedDocChats(allDocChatIds)
}
</script>

<style scoped>
.ai-history-toolbar {
  padding: 0 16px;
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
