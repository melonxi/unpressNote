<template>
  <div class="chat-content">
    <div v-if="currentChat || currentDocChat" class="messages" ref="messagesContainer">
      <div v-for="(message, index) in currentMessages" :key="index" :class="['message', message.role, { 'editing': editingIndex === index }]">
        <div class="message-content">
          <Text v-if="message.role === 'assistant'" :text="message.content" class="assistant-text" />
          <div v-else-if="editingIndex === index">
            <el-input
              v-model="editingContent"
              type="textarea"
              :rows="3"
              @keyup.enter="saveEdit(index)"
            />
            <el-button @click="saveEdit(index)" size="small" type="primary">确认</el-button>
            <el-button @click="cancelEdit" size="small">取消</el-button>
          </div>
          <div v-else>{{ message.content }}</div>
          <el-button
            v-if="message.role === 'user' && editingIndex === null"
            class="edit-button"
            :icon="Edit"
            size="small"
            @click="startEdit(index, message.content)"
          />
        </div>
      </div>
    </div>
    <div v-else class="no-chat-selected">
      <p>Create a new chat or select an existing one to start.</p>
    </div>
    <div class="input-area">
      <div class="input-container">
        <el-input
          v-model="userInput"
          placeholder="输入您的问题"
          @keyup.enter="handleSendOrCreate"
          :disabled="isGenerating"
        />
        <div class="button-group">
          <el-tooltip content="发送消息" placement="top">
            <el-button
              type="primary"
              :icon="ChatLineRound"
              :loading="isLoading"
              :disabled="!userInput.trim() || isGenerating"
              @click="handleSendOrCreate"
              circle
            ></el-button>
          </el-tooltip>
          <el-tooltip v-if="isGenerating" content="停止生成" placement="top">
            <el-button
              type="warning"
              :icon="VideoPlay"
              @click="stopGeneration"
              circle
            ></el-button>
          </el-tooltip>
          <el-tooltip content="新建聊天" placement="top">
            <el-button
              type="success"
              :icon="Plus"
              @click="createNewChat"
              :disabled="isGenerating"
              circle
            ></el-button>
          </el-tooltip>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, inject, nextTick, onMounted, onBeforeUnmount, watch, type Ref } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import { ElMessage, ElInput, ElButton } from 'element-plus'
import { ChatLineRound, VideoPlay, Plus, Edit } from '@element-plus/icons-vue'
import Text from '@/components/Text.vue'

const noteHeaderHeight = inject<Ref<string>>('noteHeaderHeight', ref('50px'))
const noteFooterHeight = inject<Ref<string>>('noteFooterHeight', ref('30px'))
const showAiHistory = inject<Ref<boolean>>('showAiHistory', ref(true))

const aiStore = useAIStore()
const docChatStore = useDocChatStore()
const currentChat = computed(() => aiStore.currentChat)
const currentDocChat = computed(() => docChatStore.currentDocChat)
const userInput = ref('')
const isLoading = ref(false)
const messagesContainer = ref<HTMLElement | null>(null)
const isGenerating = computed(() => aiStore.isGenerating)

const editingIndex = ref<number | null>(null)
const editingContent = ref('')

const startEdit = (index: number, content: string): void => {
  editingIndex.value = index
  editingContent.value = content
}

const saveEdit = async (index: number): Promise<void> => {
  const chat = currentChat.value
  if (!chat) return

  if (editingContent.value.trim() !== '') {
    const contentToSend = editingContent.value.trim()
    cancelEdit()
    try {
      // 使用aiStore中的方法来编辑和重新发送消息
      await aiStore.editAndResendMessage(chat.id, index, contentToSend)
      
      // 强制更新currentChat,确保UI正确刷新
      aiStore.refreshCurrentChat()
      
      ElMessage.success('消息已更新，正在生成新的AI回复')
    } catch (error) {
      console.error('编辑消息时出错:', error)
      ElMessage.error('编辑消息失败')
    }
  } else {
    cancelEdit()
  }
}

// 删除本地的 sendMessageWithContext 函数，直接使用 store 中的方法

const cancelEdit = (): void => {
  editingIndex.value = null
  editingContent.value = ''
}

const currentMessages = computed(() => {
  if (currentDocChat.value) {
    return currentDocChat.value.messages
  } else if (currentChat.value) {
    return currentChat.value.messages
  }
  return []
})

const handleSendOrCreate = async (): Promise<void> => {
  if (!userInput.value.trim() || isGenerating.value) return

  if (currentDocChat.value) {
    await sendDocMessage()
  } else if (currentChat.value) {
    await sendMessage()
  } else {
    await createNewChat()
  }
}

const noteStore = useNoteStore()

const createNewChat = async () => {
  const currentNoteId = noteStore.currentNoteId

  if (currentNoteId) {
    // 如果有打开的文档，创建新的文档聊天
    const newDocChat = await docChatStore.createNewDocChat()
    ElMessage.success('新的文档聊天已创建')
    return newDocChat
  } else {
    // 如果没有打开的文档，创建新的 AI 聊天
    const newChat = await aiStore.createNewChat()
    ElMessage.success('新的 AI 聊天已创建')
    return newChat
  }
}

const sendMessage = async (content = userInput.value): Promise<void> => {
  if (!content.trim() || isLoading.value) return

  isLoading.value = true
  try {
    await aiStore.multiTurnConversation(content)
    userInput.value = ''
  } catch (error) {
    console.error('发送消息时出错:', error)
    ElMessage.error('发送消息失败')
  } finally {
    isLoading.value = false
    await nextTick()
    scrollToBottom()
  }
}

const sendDocMessage = async (): Promise<void> => {
  if (!userInput.value.trim() || isLoading.value) return

  isLoading.value = true
  try {
    await docChatStore.sendMessage(userInput.value)
    userInput.value = ''
  } catch (error) {
    console.error('发送文档消息时出错:', error)
    ElMessage.error('发送文档消息失败')
  } finally {
    isLoading.value = false
    await nextTick()
    scrollToBottom()
  }
}

const stopGeneration = (): void => {
  aiStore.stopGeneration()
  ElMessage.info('生成已停止')
}

const scrollToBottom = (): void => {
  if (messagesContainer.value) {
    messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight
  }
}

const updateChatContentHeight = (): void => {
  const chatContent = document.querySelector<HTMLElement>('.chat-content')
  if (chatContent) {
    const headerHeight = noteHeaderHeight.value || '50px'
    const footerHeight = noteFooterHeight.value || '30px'
    chatContent.style.height = `calc(100vh - ${headerHeight} - ${footerHeight})`
  }
}

watch([noteHeaderHeight, noteFooterHeight, showAiHistory], updateChatContentHeight)

onMounted(() => {
  updateChatContentHeight()
  aiStore.initializeChats()
  window.addEventListener('resize', updateChatContentHeight)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateChatContentHeight)
})

// Add this watch effect to scroll to bottom when messages change
watch([currentChat, currentDocChat], () => {
  nextTick(() => {
    scrollToBottom()
  })
})
</script>

<style scoped>
.chat-content {
  display: flex;
  height: 100%;
  width: 100%;
  flex-direction: column;
}

.messages {
  flex-grow: 1;
  overflow-y: auto;
  padding: 20px;
  display: flex;
  flex-direction: column;
}

.message {
  max-width: 100%; /* 将最大宽度改为100% */
  margin-bottom: 15px;
  padding: 10px 15px;
  border-radius: 18px;
  word-wrap: break-word;
}

.message.user {
  align-self: stretch; /* 改为stretch以占据整个宽度 */
  background-color: var(--secondary-color);
  color: var(--text-inverted);
  border-bottom-right-radius: 4px;
}

.message.assistant {
  align-self: stretch;
  background-color: var(--secondary-dark);
  color: var(--text-primary);
  border-bottom-left-radius: 4px;
  box-shadow: 0 1px 2px var(--shadow-light);
  padding: 15px; /* 增加内边距 */
}

.no-chat-selected {
  flex-grow: 1;
  display: flex;
  justify-content: center;
  align-items: center;
  color: var(--text-secondary);
}

.input-area {
  padding: 16px;
  box-shadow: 0 -5px 5px -5px var(--shadow-color);
}

.input-container {
  display: flex;
  gap: 10px;
  align-items: center;

}

.el-input {
  flex-grow: 1;
}

.button-group {
  display: flex;
  gap: 8px;
}

/* 确保按钮在小屏幕上也能正确显示 */
@media (max-width: 768px) {
  .input-container {
    flex-direction: column;
  }

  .button-group {
    width: 100%;
    justify-content: space-between;
  }

  .message {
    max-width: 85%;
  }
}

/* 移除了按钮相关的样式 */

.edit-button {
  position: absolute;
  top: 50%;
  right: -30px;
  transform: translateY(-50%);
  opacity: 0.7;
  background: transparent;
  border: none;
  color: var(--el-text-color-regular);
}

.edit-button:hover {
  opacity: 1;
  background: var(--el-fill-color-light);
}

.message-content {
  position: relative;
}

.message.editing {
  background-color: var(--el-color-primary-light-9);
}

.assistant-text {
  /* 为Text组件添加样式 */
  background-color: var(--secondary-dark);
  border-radius: 8px;
  padding: 10px;
  margin-bottom: 10px;
}

.assistant-text :deep(.rag-item) {
  /* 为RAG条目添加样式 */
  background-color: var(--el-color-primary-light-9);
  border-radius: 6px;
  padding: 8px;
  margin-bottom: 8px;
  border-left: 3px solid var(--el-color-primary);
}

.assistant-text :deep(.rag-item-title) {
  /* 为RAG条目标题添加样式 */
  font-weight: bold;
  margin-bottom: 4px;
  color: var(--el-color-primary);
}

.assistant-text :deep(.rag-item-content) {
  /* 为RAG条目内容添加样式 */
  font-size: 0.95em;
  color: var(--text-secondary);
}
</style>
