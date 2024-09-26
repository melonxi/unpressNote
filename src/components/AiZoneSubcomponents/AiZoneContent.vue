<template>
  <div class="chat-content">
    <div v-if="currentChat" class="messages" ref="messagesContainer">
      <div v-for="message in currentChat.messages" :key="message.id" :class="['message', message.role]">
        <div class="message-content">{{ message.content }}</div>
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
        <div class="button-column">
          <el-button 
            v-if="!isGenerating" 
            type="primary" 
            @click="handleSendOrCreate" 
            :loading="isLoading"
          >
            {{ currentChat ? '发送' : '新建并发送' }}
          </el-button>
          <el-button 
            v-else 
            type="danger" 
            @click="stopGeneration"
          >
            停止生成
          </el-button>
          <div class="button-row">
            <el-button type="success" @click="createNewChat" :disabled="isGenerating">新建</el-button>
            <el-button 
              type="info" 
              @click="summarizeChat" 
              :loading="isSummarizing" 
              :disabled="!currentChat || currentChat.messages.length === 0 || isGenerating"
            >
              总结
            </el-button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, inject, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import { useSettingsStore } from '@/store/settingsStore'
import { ElMessage } from 'element-plus'

const noteHeaderHeight = inject('noteHeaderHeight')
const noteFooterHeight = inject('noteFooterHeight')
const chatHistoryVisible = inject('chatHistoryVisible')

const aiStore = useAIStore()
const settingsStore = useSettingsStore()

const currentChat = computed(() => aiStore.currentChat)
const userInput = ref('')
const isLoading = ref(false)
const messagesContainer = ref(null)
const isSummarizing = ref(false)
const isGenerating = computed(() => aiStore.isGenerating)

const SUMMARY_THRESHOLD = 10 // 设置自动总结的消息阈值

const handleSendOrCreate = async () => {
  if (!userInput.value.trim() || isGenerating.value) return

  console.log('处理发送或创建')
  if (!currentChat.value) {
    console.log('创建新聊天')
    await createNewChat()
  }
  
  console.log('发送消息')
  await sendMessage()
}

const createNewChat = async () => {
  if (currentChat.value && currentChat.value.messages.length > 0) {
    await summarizeChat()
  }
  await aiStore.createNewChat()
  ElMessage.success('新的聊天已创建')
}

const sendMessage = async () => {
  if (!userInput.value.trim() || isLoading.value) return

  console.log('开始发送消息')
  isLoading.value = true
  try {
    await aiStore.sendMessage(userInput.value)
    userInput.value = ''
    console.log('消息发送成功')
  } catch (error) {
    console.error('发送消息时出错:', error)
    // ... existing error handling ...
  } finally {
    isLoading.value = false
    await nextTick()
    scrollToBottom()
    console.log('消息发送流程结束')
  }
}

const stopGeneration = () => {
  console.log('用户点击停止生成按钮')
  aiStore.stopGeneration()
  ElMessage.info('生成已停止')
}

// 监听消息数量变化
watch(() => currentChat.value?.messages.length, (newLength, oldLength) => {
  if (newLength && newLength % SUMMARY_THRESHOLD === 0 && newLength > oldLength) {
    summarizeChat()
  }
})

// 在组件卸载前总结所有未总结的聊天
onBeforeUnmount(() => {
  aiStore.summarizeAllChats()
})

const summarizeChat = async () => {
  if (!currentChat.value || currentChat.value.messages.length === 0) return

  // 检查是否有新消息需要总结
  if (currentChat.value.messages.length <= currentChat.value.lastSummarizedMessageCount) {
    ElMessage.info('没有新消息需要总结')
    return
  }

  isSummarizing.value = true
  try {
    await aiStore.summarizeAndUpdateChat(currentChat.value.id)
    ElMessage.success('聊天已总结并更新标题')
  } catch (error) {
    console.error('总结聊天失败:', error)
    ElMessage.error('总结聊天失败')
  } finally {
    isSummarizing.value = false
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
    // 移除这里的宽度设置
    // chatContent.style.width = chatHistoryVisible.value ? '66.67%' : '100%'
  }
}

watch([noteHeaderHeight, noteFooterHeight, chatHistoryVisible], updateChatContentHeight)

onMounted(() => {
  updateChatContentHeight()
  aiStore.initializeChats()
})
</script>

<style scoped>
.chat-content {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%; /* 设置宽度为100% */
}

.messages {
  flex-grow: 1;
  overflow-y: auto;
  padding: 20px;
  display: flex;
  flex-direction: column;
}

.message {
  max-width: 80%;
  margin-bottom: 15px;
  padding: 10px;
  border-radius: 8px;
}

.message.user {
  align-self: flex-end;
  background-color: var(--el-color-primary-light-9);
}

.message.assistant {
  align-self: flex-start;
  background-color: var(--el-color-info-light-9);
}

.message-content {
  word-wrap: break-word;
}

.input-area {
  padding: 20px;
  background-color: var(--el-bg-color);
  border-top: 1px solid var(--el-border-color-light);
}

.input-container {
  display: flex;
  gap: 10px;
}

.el-input {
  flex-grow: 1;
}

.button-column {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 210px; /* 设置按钮列的固定宽度 */
}

.button-column .el-button {
  width: 100%; /* 发送按钮占满整个宽度 */
}

.button-row {
  display: flex;
  gap: 5px; /* Reduce the gap between buttons */
}

.button-row .el-button {
  flex: 1; /* 使新建和总结按钮平均分配空间 */
  min-width: 0; /* 允许按钮宽度小于内容宽度 */
  padding: 8px 5px; /* 调整内边距以适应更窄的按钮 */
}

/* 可能需要调整图标和文字的样式以适应更窄的按钮 */
.button-row .el-button .el-icon {
  margin-right: 2px;
}

.button-row .el-button span {
  font-size: 0.9em; /* 稍微缩小文字大小 */
}

.no-chat-selected {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  color: var(--el-text-color-secondary);
}

:deep(.el-button--success) {
  margin-left: -1px;  /* 移除按钮之间的间隙 */
}

.input-row .el-button {
  width: 100px; /* 设置固定宽度以确保按钮大小一致 */
}
</style>