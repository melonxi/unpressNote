<template>
  <div class="chat-content">
    <!-- 修改：添加总结显示区域 -->
    <div class="associated-notes-container">
      <div class="associated-notes-and-summary">
        <div class="associated-notes-list" v-show="showAssociatedNotes">
          <el-tag
            v-for="note in associatedNotes"
            :key="note.id"
            @click="openAssociatedNote(note.id)"
            class="associated-note-tag"
            closable
            @close="disassociateNote(note.id)"
          >
            {{ note.title }}
          </el-tag>
        </div>
        <div class="chat-summary" v-if="currentDocChat">
          <h4>对话总结：</h4>
          <p>{{ currentDocChat.summary || '暂无总结' }}</p>
        </div>
      </div>
      <el-button 
        @click="toggleAssociatedNotes" 
        size="small" 
        class="toggle-associated-notes-btn"
        :icon="showAssociatedNotes ? ArrowUp : ArrowDown"
      />
    </div>

    <div class="messages" ref="messagesContainer">
      <template v-if="currentMessages.length">
        <div v-for="(message, index) in currentMessages" :key="index" :class="['message', message.role]">
          <div class="message-content">
            <div class="message-header">
              <span class="message-role">{{ message.role === 'user' ? '用户' : 'AI' }}</span>
              <!-- 只在 AI 消息上显示 RAG 标签 -->
              <el-tag v-if="message.role === 'assistant' && message.isRag" size="small" type="success">RAG</el-tag>
            </div>
            <Text v-if="message.role === 'assistant'" :text="message.content" />
            <div v-else>{{ message.content }}</div>
            
            <!-- 直接显示 RAG 信息 -->
            <div v-if="message.role === 'assistant' && message.ragInfo" class="rag-info">
              <div v-for="(groupedInfo, noteId) in groupRagInfoByNoteId(message.ragInfo)" :key="noteId" class="rag-group">
                <div class="rag-group-header">
                  <h4 class="rag-note-title">{{ groupedInfo[0].noteTitle }}</h4>
                  <el-button
                    size="small"
                    @click="associateNote(noteId)"
                    :disabled="isNoteAssociated(noteId)"
                  >
                    {{ isNoteAssociated(noteId) ? '已关联' : '关联' }}
                  </el-button>
                </div>
                <div class="rag-items">
                  <div v-for="(info, infoIndex) in groupedInfo" :key="infoIndex" class="rag-item">
                    <el-tooltip :content="info.preview" placement="top">
                      <span class="rag-score" @click="showRagDetails(info)">
                        Score: {{ info.score.toFixed(3) }}
                      </span>
                    </el-tooltip>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>
      <div v-else class="no-chat-selected">
        <p>选择一个文档聊天记录或者新建一个文档聊天，或切换到RAG模式.</p>
      </div>
    </div>

    <!-- 新位置：相似笔记功能区域 -->
    <div class="similar-notes-area">
      <el-button @click="findSimilarNotes" size="small">查找相似笔记</el-button>
      <div v-if="similarNotes.length" class="similar-notes-list">
        <el-tag
          v-for="note in similarNotes"
          :key="note.id"
          @click="openAssociatedNote(note.id)"
          class="similar-note-tag"
        >
          {{ note.title }} ({{ note.score.toFixed(3) }})
        </el-tag>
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
    
    <!-- 新增：RAG 详情对话框 -->
    <el-dialog
      v-model="ragDetailsVisible"
      title="RAG 详细信息"
      width="50%"
      :before-close="handleCloseRagDetails"
    >
      <div v-if="selectedRagInfo">
        <p><strong>笔记标题：</strong>{{ selectedRagInfo.noteTitle }}</p>
        <p><strong>分数：</strong>{{ selectedRagInfo.score.toFixed(3) }}</p>
        <p><strong>完整内容：</strong>{{ selectedRagInfo.content }}</p>
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, ref, inject, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import { useGlobalStore } from '@/store/globalStore' // 新增这行
import { ElMessage, ElInput, ElButton, ElTag, ElTooltip } from 'element-plus'
import { VideoPlay, ArrowDown, ArrowUp } from '@element-plus/icons-vue'
import { Send as IconSend, Add as IconAdd, Compression as IconCompression } from '@icon-park/vue-next'
import Text from '@/components/Text.vue'

const noteHeaderHeight = inject('noteHeaderHeight', ref('50px'))
const noteFooterHeight = inject('noteFooterHeight', ref('30px'))
const showAiHistory = inject('showAiHistory', ref(true))

const docChatStore = useDocChatStore()
const noteStore = useNoteStore()
const globalStore = useGlobalStore() // 新增这行
const currentDocChat = computed(() => docChatStore.currentDocChat)
const userInput = ref('')
const isLoading = ref(false)
const messagesContainer = ref(null)
const isGenerating = computed(() => docChatStore.isGenerating)

const currentMessages = computed(() => {
  return currentDocChat.value ? currentDocChat.value.messages : []
})

const useRag = ref(false)

// 新增：关联笔记相关的状态和方法
const showAssociatedNotes = ref(true)
const associatedNotes = ref([])

const toggleAssociatedNotes = () => {
  showAssociatedNotes.value = !showAssociatedNotes.value
}

const loadAssociatedNotes = async () => {
  if (currentDocChat.value) {
    associatedNotes.value = await docChatStore.getAssociatedNotes(currentDocChat.value.id)
  }
}

const openAssociatedNote = (noteId) => {
  noteStore.openNoteById(noteId)
}

const associateNote = async (noteId) => {
  if (currentDocChat.value) {
    await docChatStore.associateChatWithNote(currentDocChat.value.id, noteId)
    await loadAssociatedNotes()
    ElMessage.success('笔记已关联')
  }
}

const disassociateNote = async (noteId) => {
  if (currentDocChat.value) {
    await docChatStore.disassociateChatFromNote(currentDocChat.value.id, noteId)
    await loadAssociatedNotes()
    ElMessage.success('笔记关联已解除')
  }
}

const isNoteAssociated = (noteId) => {
  return associatedNotes.value.some(note => note.id === noteId)
}

// 监听当前聊天的变化，更新关联笔记
watch(currentDocChat, async () => {
  await loadAssociatedNotes()
})

const handleSend = async () => {
  if (!userInput.value.trim() || isGenerating.value) return

  try {
    // 确保向量存储已初始化
    if (!globalStore.isVectorStoreInitialized) {
      await globalStore.initializeVectorStores()
    }

    if (!currentDocChat.value) {
      // 如果没有当前文档聊天，创建一个新的
      await createNewDocChat()
    }
    // 无论是新创建的还是已存在的文档聊天，都发送消息
    await sendMessage()
  } catch (error) {
    console.error('创建文档聊天或发送消息时出:', error)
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
  // 可以考虑在这里初始化向量存储，如果需要的话
  // globalStore.initializeVectorStores()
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

// 新增：将 RAG 信息按 noteId 分组
const groupRagInfoByNoteId = (ragInfo) => {
  return ragInfo.reduce((acc, info) => {
    if (!acc[info.noteId]) {
      acc[info.noteId] = [];
    }
    acc[info.noteId].push(info);
    return acc;
  }, {});
};

// 新增：RAG 详情相关的状态和方法
const ragDetailsVisible = ref(false)
const selectedRagInfo = ref(null)

const showRagDetails = (info) => {
  selectedRagInfo.value = info
  ragDetailsVisible.value = true
}

const handleCloseRagDetails = () => {
  ragDetailsVisible.value = false
  selectedRagInfo.value = null
}

// 新增：相似笔记相关的状态和方法
const similarNotes = ref([])

const findSimilarNotes = async () => {
  if (currentDocChat.value) {
    similarNotes.value = await docChatStore.searchSimilarNotes(currentDocChat.value.id)
  }
}
</script>

<style scoped>
.chat-content {
  display: flex;
  height: 100%;
  width: 100%;
  flex-direction: column;
  background-color: var(--background-light);
}

.associated-notes-container {
  padding: 16px;
  border-bottom: 1px solid var(--border-color);
  position: relative; /* 添加这行以确保切换按钮定位正确 */
}

.associated-notes-and-summary {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
}

.associated-notes-list {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.chat-summary {
  flex: 1;
  max-width: 50%;
  padding-left: 16px;
  border-left: 1px solid var(--border-color);
}

.chat-summary h4 {
  margin-top: 0;
  margin-bottom: 8px;
  color: var(--text-primary);
}

.chat-summary p {
  margin: 0;
  font-size: 0.9em;
  color: var(--text-secondary);
}

.associated-note-tag {
  cursor: pointer;
  transition: all 0.3s ease;
}

.associated-note-tag:hover {
  background-color: var(--primary-color);
  color: var(--text-inverted);
}

.toggle-associated-notes-btn {
  position: absolute;
  right: 16px;
  bottom: -12px; /* 调整按钮位置 */
  transform: translateY(50%);
  z-index: 1;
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
  padding: 12px 16px;
  border-radius: 12px;
  word-wrap: break-word;
  box-shadow: 0 1px 3px var(--shadow-light);
}

.message.user {
  align-self: flex-end;
  background-color: var(--primary-color);
  color: var(--text-inverted);
}

.message.assistant {
  align-self: flex-start;
  background-color: var(--secondary-dark);
  color: var(--text-primary);
}

.message-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.message-role {
  font-weight: bold;
  font-size: 14px;
}

.message-content {
  display: flex;
  flex-direction: column;
}

.rag-info {
  margin-top: 10px;
  font-size: 0.9em;
  background-color: var(--background-light);
  border-radius: 8px;
  padding: 12px;
}

.rag-info h4 {
  margin-top: 0;
  margin-bottom: 8px;
  color: var(--text-primary);
}

.rag-group {
  margin-bottom: 12px;
  padding: 8px;
  background-color: var(--background-color);
  border-radius: 8px;
}

.rag-group-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.rag-note-title {
  font-weight: bold;
  color: var(--text-primary);
  margin: 0;
}

.rag-items {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.rag-item {
  display: inline-block;
}

.rag-score {
  background-color: var(--primary-color);
  color: var(--text-inverted);
  padding: 2px 6px;
  border-radius: 4px;
  cursor: pointer;
  transition: background-color 0.3s;
}

.rag-score:hover {
  background-color: var(--primary-color-dark);
}

.input-area {
  padding: 16px;
  background-color: var(--background-color);
  /* 移除了 border-top */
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
  border-radius: 8px;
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

.action-button {
  --el-button-hover-bg-color: var(--primary-color);
  --el-button-hover-text-color: var(--text-inverted);
  --el-button-hover-border-color: var(--primary-color);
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

  .action-buttons {
    flex-wrap: wrap;
    gap: 8px;
  }

  .action-button {
    flex-grow: 1;
  }
}

/* 新增：RAG 详情对话框样式 */
.el-dialog__body {
  max-height: 60vh;
  overflow-y: auto;
}

pre {
  white-space: pre-wrap;
  word-wrap: break-word;
  background-color: var(--background-light);
  padding: 10px;
  border-radius: 4px;
}

/* 新增：自定义 el-collapse 和 el-collapse-item 的样式 */
:deep(.el-collapse) {
  border: none;
  border-radius: 8px;
  overflow: hidden;
  background-color: var(--background-light);
}

:deep(.el-collapse-item__header) {
  background-color: var(--background-light);
  border-radius: 8px;
  border: none;
  padding: 8px 16px;
}

:deep(.el-collapse-item__wrap) {
  border: none;
}

:deep(.el-collapse-item__content) {
  padding: 16px;
  background-color: var(--background-light);
  border-radius: 8px;
}

/* 新增：处理展开状态下的圆角 */
:deep(.el-collapse-item.is-active .el-collapse-item__header) {
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
}

:deep(.el-collapse-item.is-active .el-collapse-item__content) {
  border-top-left-radius: 0;
  border-top-right-radius: 0;
}

.similar-notes {
  margin-top: 10px;
}

.similar-notes-list {
  margin-top: 5px;
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.similar-note-tag {
  cursor: pointer;
  transition: all 0.3s ease;
}

.similar-note-tag:hover {
  background-color: var(--primary-color);
  color: var(--text-inverted);
}

/* 新增：相似笔记区域样式 */
.similar-notes-area {
  padding: 10px 16px;
  background-color: var(--background-light);
  border-top: 1px solid var(--border-color);
}

.similar-notes-list {
  margin-top: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.similar-note-tag {
  cursor: pointer;
  transition: all 0.3s ease;
}

.similar-note-tag:hover {
  background-color: var(--primary-color);
  color: var(--text-inverted);
}
</style>

