<template>
  <div class="chat-content">
    <div v-if="currentChat" class="messages" ref="messagesContainer">
      <div v-for="message in currentChat.messages" :key="message.id" :class="['message', message.role]">
        <div class="message-content">
          <Text v-if="message.role === 'assistant'" :text="message.content" />
          <div v-else>{{ message.content }}</div>
        </div>
      </div>
    </div>
    <div v-else class="no-chat-selected">
      <p>No chat selected or create a new one.</p>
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

<script setup>
import { ref, computed, inject, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import { ElMessage } from 'element-plus'
import { ChatLineRound, VideoPlay, Plus } from '@element-plus/icons-vue'
import Text from './Text.vue'

const noteHeaderHeight = inject('noteHeaderHeight', ref('50px'))
const noteFooterHeight = inject('noteFooterHeight', ref('30px'))
const showAiHistory = inject('showAiHistory', ref(true))

const aiStore = useAIStore()
const currentChat = computed(() => aiStore.currentChat)
const userInput = ref('')
const isLoading = ref(false)
const messagesContainer = ref(null)
const isGenerating = computed(() => aiStore.isGenerating)

const handleSendOrCreate = async () => {
  if (!userInput.value.trim() || isGenerating.value) return

  if (!currentChat.value) {
    await createNewChat()
  }
  
  await sendMessage()
}

const createNewChat = async () => {
  await aiStore.createNewChat()
  ElMessage.success('新的聊天已创建')
}

const sendMessage = async () => {
  if (!userInput.value.trim() || isLoading.value) return

  isLoading.value = true
  try {
    await aiStore.sendMessage(userInput.value)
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

const stopGeneration = () => {
  aiStore.stopGeneration()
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
  aiStore.initializeChats()
  window.addEventListener('resize', updateChatContentHeight)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateChatContentHeight)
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
  max-width: 70%;
  margin-bottom: 15px;
  padding: 10px 15px;
  border-radius: 18px;
  word-wrap: break-word;
}

.message.user {
  align-self: flex-end;
  background-color: var(--secondary-color);
  color: var(--text-inverted);
  border-bottom-right-radius: 4px;
}

.message.assistant {
  align-self: flex-start;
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
</style>