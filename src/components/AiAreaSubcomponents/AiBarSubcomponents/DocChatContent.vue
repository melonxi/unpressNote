<template>
  <div class="chat-content">
    <div class="messages" ref="messagesContainer">
      <template v-if="currentMessages.length">
        <div v-for="(message, index) in currentMessages" :key="index" :class="['message', message.role]">
          <div class="message-content">
            <div class="message-header">
              <span class="message-role">{{ message.role === 'user' ? '用户' : 'AI' }}</span>
              <el-tag v-if="message.isRag" size="small" type="success">RAG</el-tag>
            </div>
            <!-- 新增：RAG 信息显示 -->
            <div v-if="message.role === 'assistant' && message.ragInfo" class="rag-info">
              <div v-for="(info, infoIndex) in message.ragInfo" :key="infoIndex" class="rag-item">
                <span class="rag-score">Score: {{ info.score.toFixed(4) }}</span>
                <span class="rag-preview">Preview: {{ info.preview }}</span>
                <span class="rag-note">From: {{ info.noteTitle }}</span>
              </div>
            </div>
            <Text v-if="message.role === 'assistant'" :text="message.content" />
            <div v-else>{{ message.content }}</div>
          </div>
        </div>
      </template>
      <div v-else class="no-chat-selected">
        <p>选择一个文档聊天记录或者新建一个文档聊天，或切换到RAG模式.</p>
      </div>
    </div>
    <div class="input-area">
      <div class="input-container">
        <el-input
          v-model="userInput"
          type="textarea"
          :rows="3"
          placeholder="输入您的问题"
          @keyup.enter.ctrl="handleSend"
          :disabled="isGenerating"
        >
        </el-input>
        <div class="action-buttons">
          <el-tooltip content="使用RAG" placement="top">
            <el-switch v-model="useRag" active-text="RAG" inactive-text="" class="rag-switch" />
          </el-tooltip>
          <el-tooltip content="发送消息" placement="top">
            <el-button
              class="action-button"
              :disabled="!userInput.trim() || isGenerating"
              @click="handleSend"
              circle
            >
              <icon-send theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip v-if="isGenerating" content="停止生成" placement="top">
            <el-button
              class="action-button"
              :icon="VideoPlay"
              @click="stopGeneration"
              circle
            ></el-button>
          </el-tooltip>
          <el-tooltip content="新建文档聊天" placement="top">
            <el-button
              class="action-button"
              @click="createNewDocChat"
              :disabled="isGenerating"
              circle
            >
              <icon-add theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="总结聊天" placement="top">
            <el-button
              class="action-button"
              @click="summarizeDocChat"
              :disabled="!currentDocChat || isGenerating"
              circle
            >
              <icon-compression theme="outline" />
            </el-button>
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
import { VideoPlay } from '@element-plus/icons-vue'
import { Send as IconSend, Add as IconAdd, Compression as IconCompression } from '@icon-park/vue-next'
import Text from '@/components/Text.vue'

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

const useRag = ref(false)

const handleSend = async () => {
  if (!userInput.value.trim() || isGenerating.value) return

  try {
    if (!currentDocChat.value) {
      // 如果没有当前文档聊天，创建一个新的
      await createNewDocChat()
    }
    // 无论是新创建的还是已存在的文档聊天，都发送消息
    await sendMessage()
  } catch (error) {
    console.error('创建文档聊天或发送消息时出错:', error)
    ElMessage.error('操作失败')
  }
}

const createNewDocChat = async () => {
  try {
    const newDocChat = await docChatStore.createNewDocChat()
    ElMessage.success('新的聊天已创建')
    return newDocChat
  } catch (error) {
    console.error('创建新聊天时出错:', error)
    ElMessage.error('创建新聊天失败')
    throw error
  }
}

const sendMessage = async () => {
  if (!currentDocChat.value) {
    throw new Error('没有选中的文档聊天')
  }

  isLoading.value = true
  try {
    await docChatStore.sendMessage(userInput.value, useRag.value)
    userInput.value = ''
  } catch (error) {
    console.error('发送消息时出错:', error)
    throw error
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

const summarizeDocChat = async () => {
  if (!currentDocChat.value || isGenerating.value) return

  try {
    ElMessage.info('正在总结文档聊天...')
    await docChatStore.summarizeAndUpdateDocChat(currentDocChat.value.id)
    ElMessage.success('文档聊天已总结并更新标题')
  } catch (error) {
    console.error('总结文档聊天时出错:', error)
    ElMessage.error('总结文档聊天失败')
  }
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
  flex-direction: column;
  gap: 12px;
}

.el-input {
  width: 100%;
}

.el-textarea__inner {
  background-color: var(--background-light);
  border-color: var(--border-color);
  color: var(--text-primary);
}

.el-textarea__inner:focus {
  border-color: var(--primary-color);
}

.action-buttons {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.rag-switch {
  --el-switch-on-color: var(--primary-color);
  --el-switch-off-color: var(--border-color);
}

.el-button {
  flex-shrink: 0;
}

@media (max-width: 768px) {
  .input-container {
    flex-wrap: wrap;
    justify-content: space-between;
  }

  .el-input {
    flex-basis: 100%;
    margin-bottom: 12px;
  }

  .el-button {
    flex-grow: 1;
  }

  .action-buttons {
    flex-wrap: wrap;
    gap: 8px;
  }

  .action-button {
    flex-grow: 1;
  }
}

/* Add styles for the new buttons if needed */


.message-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 5px;
}

.message-role {
  font-weight: bold;
}

.el-tag {
  margin-left: 5px;
}

/* 新增 RAG 信息样式 */
.rag-info {
  background-color: var(--background-light);
  border-radius: 8px;
  padding: 10px;
  margin-bottom: 10px;
  font-size: 0.9em;
}

.rag-item {
  margin-bottom: 5px;
  padding: 5px;
  border-bottom: 1px solid var(--border-color);
}

.rag-item:last-child {
  border-bottom: none;
}

.rag-score, .rag-preview, .rag-note {
  display: block;
  margin-bottom: 3px;
}

.rag-score {
  font-weight: bold;
  color: var(--primary-color);
}

.rag-preview {
  font-style: italic;
}

.rag-note {
  color: var(--text-secondary);
}

.action-button {
  --el-button-hover-bg-color: var(--primary-color);
  --el-button-hover-text-color: var(--text-inverted);
  --el-button-hover-border-color: var(--primary-color);
}
</style>
