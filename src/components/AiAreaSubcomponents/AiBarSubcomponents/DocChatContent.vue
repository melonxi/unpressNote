<template>
  <div class="chat-content">
    <el-switch
      v-model="isRagMode"
      active-text="RAG模式"
      inactive-text="普通模式"
      @change="docChatStore.initializeRagChat"
    />
    <!-- Add new buttons for manual vector generation -->
    <el-button @click="generateVectorForCurrentNote" :disabled="!noteStore.currentNoteId">
      为当前文档生成向量
    </el-button>
    <el-button @click="generateVectorForAllNotes">
      为所有文档生成向量
    </el-button>
    <div v-if="isRagMode" class="messages" ref="messagesContainer">
      <div v-for="(message, index) in ragMessages" :key="index" :class="['message', message.role]">
        <div class="message-content">
          <Text v-if="message.role === 'assistant'" :text="message.content" />
          <div v-else>{{ message.content }}</div>
        </div>
      </div>
    </div>
    <div v-else-if="currentDocChat" class="messages" ref="messagesContainer">
      <div v-for="(message, index) in currentMessages" :key="index" :class="['message', message.role]">
        <div class="message-content">
          <Text v-if="message.role === 'assistant'" :text="message.content" />
          <div v-else>{{ message.content }}</div>
        </div>
      </div>
    </div>
    <div v-else class="no-chat-selected">
      <p>选择一个文档聊天记录或者新建一个文档聊天，或切换到RAG模式.</p>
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
          <el-tooltip content="新建文档聊天" placement="top">
            <el-button
              type="success"
              :icon="Plus"
              @click="createNewDocChat"
              :disabled="isGenerating"
              circle
            ></el-button>
          </el-tooltip>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, inject, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import { ElMessage, ElInput, ElButton } from 'element-plus'
import { ChatLineRound, VideoPlay, Plus } from '@element-plus/icons-vue'
import Text from '@/components/Text.vue'
import { useRagStore } from '@/store/ragStore'

const noteHeaderHeight = inject('noteHeaderHeight', ref('50px'))
const noteFooterHeight = inject('noteFooterHeight', ref('30px'))
const showAiHistory = inject('showAiHistory', ref(true))

const docChatStore = useDocChatStore()
const noteStore = useNoteStore()
const currentDocChat = computed(() => docChatStore.currentDocChat)
const userInput = ref('')
const isLoading = ref(false)
const messagesContainer = ref(null)
const isGenerating = computed(() => docChatStore.isGenerating)

const currentMessages = computed(() => {
  return currentDocChat.value ? currentDocChat.value.messages : []
})

const isRagMode = ref(false)
const ragMessages = computed(() => docChatStore.ragChatMessages)

const ragStore = useRagStore()

const handleSendOrCreate = async () => {
  if (!userInput.value.trim() || isGenerating.value) return

  if (isRagMode.value) {
    await sendRagMessage()
  } else if (currentDocChat.value) {
    await sendDocMessage()
  } else {
    await createNewDocChat()
  }
}

const createNewDocChat = async () => {
  const currentNoteId = noteStore.currentNoteId
  if (currentNoteId) {
    const newDocChat = await docChatStore.createNewDocChat(currentNoteId)
    ElMessage.success('新的文档聊天已创建')
    return newDocChat
  } else {
    ElMessage.warning('请先选择一个文档')
  }
}

const sendDocMessage = async () => {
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

const stopGeneration = () => {
  docChatStore.stopGeneration()
  ElMessage.info('生成已停止')
}

const scrollToBottom = () => {
  if (messagesContainer.value) {
    messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight
  }
}

const updateChatContentHeight = () => {
  const chatContent = document.querySelector('.chat-content')
  if (chatContent) {
    const headerHeight = noteHeaderHeight.value || '50px'
    const footerHeight = noteFooterHeight.value || '30px'
    chatContent.style.height = `calc(100vh - ${headerHeight} - ${footerHeight})`
  }
}

watch([noteHeaderHeight, noteFooterHeight, showAiHistory], updateChatContentHeight)

onMounted(() => {
  updateChatContentHeight()
  docChatStore.initializeDocChats()
  window.addEventListener('resize', updateChatContentHeight)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateChatContentHeight)
})

const sendRagMessage = async () => {
  if (!userInput.value.trim() || isLoading.value) return

  isLoading.value = true
  try {
    await docChatStore.sendRagChatMessage(userInput.value)
    userInput.value = ''
  } catch (error) {
    console.error('发送RAG消息时出错:', error)
    ElMessage.error('发送RAG消息失败')
  } finally {
    isLoading.value = false
    await nextTick()
    scrollToBottom()
  }
}

watch(currentDocChat, () => {
  nextTick(() => {
    scrollToBottom()
  })
})

const generateVectorForCurrentNote = async () => {
  const currentNoteId = noteStore.currentNoteId
  if (currentNoteId) {
    await ragStore.addDocumentToVectorStore(currentNoteId)
    ElMessage.success('当前文档的向量已生成并添加到数据库')
  } else {
    ElMessage.warning('请先选择一个文档')
  }
}

const generateVectorForAllNotes = async () => {
  const noteIds = Object.keys(noteStore.noteTreeMap)
  for (const noteId of noteIds) {
    await ragStore.addDocumentToVectorStore(noteId)
  }
  ElMessage.success('所有文档的向量已生成并添加到数据库')
}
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
  max-width: 100%;
  margin-bottom: 15px;
  padding: 10px 15px;
  border-radius: 18px;
  word-wrap: break-word;
}

.message.user {
  align-self: stretch;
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

/* Add styles for the new buttons if needed */
.el-button {
  margin-right: 10px;
  margin-bottom: 10px;
}
</style>
