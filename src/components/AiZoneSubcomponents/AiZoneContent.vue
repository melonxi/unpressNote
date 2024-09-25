<template>
  <div class="chat-content">
    <div class="messages" ref="messagesContainer">
      <div v-for="(message, index) in messages" :key="index" :class="['message', message.role]">
        <div class="message-content">{{ message.content }}</div>
      </div>
    </div>
    <div class="input-area">
      <el-input
        v-model="userInput"
        placeholder="输入您的问题"
        @keyup.enter="sendMessage"
      ></el-input>
      <el-button type="primary" @click="sendMessage" :loading="isLoading">发送</el-button>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, nextTick, inject, watch } from 'vue'
import { useSettingsStore } from '@/store'
import axios from 'axios'

const noteHeaderHeight = inject('noteHeaderHeight')
const noteFooterHeight = inject('noteFooterHeight')

const settingsStore = useSettingsStore()

const messages = ref([{ role: 'assistant', content: '您好！我是您的AI助手。有什么我可以帮您的吗？' }])
const userInput = ref('')
const isLoading = ref(false)
const messagesContainer = ref(null)

const useAISettings = () => {
  const { aiApiKey, aiBaseURL } = settingsStore.settings
  return { apiKey: aiApiKey, baseURL: aiBaseURL }
}

const sendMessage = async () => {
  if (!userInput.value.trim() || isLoading.value) return

  const { apiKey, baseURL } = useAISettings()

  if (!apiKey) {
    messages.value.push({ role: 'assistant', content: '请先在设置中配置 API 密钥。' })
    return
  }

  const userMessage = userInput.value
  messages.value.push({ role: 'user', content: userMessage })
  userInput.value = ''
  isLoading.value = true

  try {
    const response = await axios.post(`${baseURL}/v1/chat/completions`, {
      messages: messages.value.map(m => ({ role: m.role, content: m.content })),
      model: 'deepseek-chat',
      stream: false
    }, {
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      }
    })

    const assistantMessage = response.data.choices[0].message.content
    messages.value.push({ role: 'assistant', content: assistantMessage })
  } catch (error) {
    console.error('Error calling DeepSeek API:', error)
    messages.value.push({ role: 'assistant', content: '抱歉，发生了一个错误。请检查您的 AI 设置并稍后再试。' })
  } finally {
    isLoading.value = false
    await nextTick()
    scrollToBottom()
  }
}

const scrollToBottom = () => {
  if (messagesContainer.value) {
    messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight
  }
}

const updateChatContentHeight = () => {
  const chatContent = document.querySelector('.chat-content')
  if (chatContent) {
    const headerHeight = noteHeaderHeight.value || 0
    const footerHeight = noteFooterHeight.value || 0
    chatContent.style.height = `calc(100vh - ${headerHeight}px - ${footerHeight}px)`
  }
}

watch([noteHeaderHeight, noteFooterHeight], updateChatContentHeight)

onMounted(() => {
  settingsStore.fetchSettings()
  updateChatContentHeight()
})
</script>

<style scoped>
.chat-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background-color: #ffffff;
  border-radius: 0; /* Changed from 8px to 0 */
  box-shadow: 0 2px 8px rgba(73, 28, 28, 0.1);
  padding: 1rem;
  height: calc(100vh - var(--note-header-height) - var(--note-footer-height));
}

.messages {
  flex: 1;
  overflow-y: auto;
  padding: 1rem;
  background-color: #ffffff;
  border-radius: 0; /* Changed from 8px to 0 */
}

.message {
  margin-bottom: 1rem;
  display: flex;
}

.message.user {
  justify-content: flex-end;
}

.message.assistant {
  justify-content: flex-start;
}

.message.user .message-content {
  background-color: #d1e7dd;
  align-self: flex-end;
  /* border-radius: 15px 15px 0 15px; */
  border-radius: 0; /* Set to square corners */
}

.message.assistant .message-content {
  background-color: #f8d7da;
  align-self: flex-start;
  /* border-radius: 15px 15px 15px 0; */
  border-radius: 0; /* Set to square corners */
}

.message-content {
  padding: 0.5rem 1rem;
  max-width: 70%;
  word-wrap: break-word;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
}

.input-area {
  display: flex;
  align-items: center;
  padding: 1rem 0;
}

.el-input {
  flex: 1;
  margin-right: 1rem;
}
</style>