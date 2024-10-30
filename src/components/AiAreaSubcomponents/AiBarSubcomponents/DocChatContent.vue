<template>
  <div class="chat-content">
    <!-- 修改总结框样式 -->
    <div class="summary-card">
      <h4>对话总结</h4>
      <p>{{ currentDocChat?.summary || '暂无总结' }}</p>
    </div>

    <div class="messages" ref="messagesContainer">
      <template v-if="currentMessages.length">
        <div v-for="(message, index) in currentMessages" :key="index" :class="['message', message.role]">
          <div class="message-content">
            <div class="message-header">
              <span class="message-role">{{ message.role === 'user' ? '用户' : 'AI' }}</span>
              <div class="message-actions">
                <template v-if="message.role === 'assistant'">
                  <el-tag v-if="message.isRag" size="small" type="success">RAG</el-tag>
                  <el-button
                    size="small"
                    @click="copyMessageContent(message.content)"
                    :icon="CopyDocument"
                    circle
                  />
                </template>
                <template v-if="message.role === 'user'">
                  <el-button
                    size="small"
                    @click="startEditing(index, message)"
                    :icon="Edit"
                    circle
                  />
                </template>
              </div>
            </div>
            <template v-if="editingIndex === index">
              <div class="edit-message-container">
                <el-input
                  v-model="editingContent"
                  type="textarea"
                  :rows="3"
                  @keyup.enter="handleEditEnter"
                  ref="editInput"
                />
                <div class="edit-actions">
                  <el-button size="small" @click="cancelEditing">取消</el-button>
                  <el-button 
                    size="small" 
                    type="primary" 
                    @click="saveEdit(index)"
                    :loading="isSaving"
                  >保存并发送</el-button>
                </div>
              </div>
            </template>
            <template v-else>
              <Text v-if="message.role === 'assistant'" :text="message.content" />
              <div v-else>{{ message.content }}</div>
            </template>
            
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
        <template v-if="currentDocChat">
          <div class="empty-chat-prompt">
            <h3>{{ currentDocChat.title }}</h3>
            <p>在输入框输入内容开始聊天</p>
          </div>
        </template>
        <template v-else>
          <p>在输入框输入内容回车开始一个新聊天</p>
        </template>
      </div>
    </div>

    <!-- 修改：优化关联笔记和相似笔记区域 -->
    <div class="notes-area">
      <el-button 
        class="toggle-notes-button"
        @click="toggleNotesArea" 
        size="small" 
        :icon="showNotesArea ? ArrowUp : ArrowDown"
      />
      <div v-show="showNotesArea" class="notes-content">
        <div class="notes-section">
          <h5>关联笔记</h5>
          <div class="tags-container">
            <el-tag
              v-for="note in associatedNotes"
              :key="note.id"
              @click="openAssociatedNote(note.id)"
              class="note-tag associated-note-tag"
            >
              {{ note.title }}
              <el-button
                class="link-button"
                @click.stop="disassociateNote(note.id)"
                :icon="Unlink"
                size="small"
              />
            </el-tag>
          </div>
        </div>

        <div class="notes-section">
          <div class="section-header">
            <h5>相似笔记</h5>
            <el-button 
              v-if="similarNotes.length > initialDisplayCount"
              @click="toggleShowAllSimilarNotes" 
              size="small"
              text
            >
              {{ showAllSimilarNotes ? '收起' : '展开全部' }}
            </el-button>
          </div>
          <div class="tags-container">
            <el-tag
              v-for="note in displayedSimilarNotes"
              :key="note.id"
              @click="openAssociatedNote(note.id)"
              class="note-tag similar-note-tag"
            >
              {{ note.title }} ({{ note.score.toFixed(3) }})
              <el-button
                v-if="!isNoteAssociated(note.id)"
                class="link-button"
                @click.stop="associateNote(note.id)"
                :icon="LinkOne"
                size="small"
              />
            </el-tag>
          </div>
        </div>
      </div>
    </div>

    <div class="input-area">
      <div class="input-container">
        <el-input
          v-model="userInput"
          type="textarea"
          :rows="3"
          placeholder="输入您的问题"
          @keyup.enter="handleEnterPress"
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
          <!-- 新增：查找相似笔记按钮 -->
          <el-tooltip content="查找相似笔记" placement="top">
            <el-button
              class="action-button"
              @click="findSimilarNotes"
              :disabled="!currentDocChat || isGenerating"
              circle
            >
              <icon-doc-search theme="outline" />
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
import { useGlobalStore } from '@/store/globalStore'
import { ElMessage, ElInput, ElButton, ElTag, ElTooltip } from 'element-plus'
import { VideoPlay, ArrowDown, ArrowUp, CopyDocument, Edit } from '@element-plus/icons-vue'
import { Send as IconSend, Add as IconAdd, Compression as IconCompression, DocSearch as IconDocSearch, LinkOne, Unlink } from '@icon-park/vue-next'
import Text from '@/components/Text.vue'
import emitter from '@/utils/eventBus'

const noteHeaderHeight = inject('noteHeaderHeight', ref('50px'))
const noteFooterHeight = inject('noteFooterHeight', ref('30px'))
const showAiHistory = inject('showAiHistory', ref(true))

const docChatStore = useDocChatStore()
const noteStore = useNoteStore()
const globalStore = useGlobalStore()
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
const associatedNotes = ref([])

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
    await loadAllNotes()
    ElMessage.success('笔记已关联')
  }
}

const disassociateNote = async (noteId) => {
  if (currentDocChat.value) {
    await docChatStore.disassociateChatFromNote(currentDocChat.value.id, noteId)
    await loadAllNotes()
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
    ElMessage.error('建新聊天失败')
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
  
  // Add event listener
  emitter.on('copy-to-doc-chat', (text) => {
    userInput.value = text
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateChatContentHeight)
  // Remove event listener
  emitter.off('copy-to-doc-chat')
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
    // 先展开笔记区域
    showNotesArea.value = true
    
    // 等待过渡动画完成（300ms）后再开始搜索
    await new Promise(resolve => setTimeout(resolve, 300))
    
    ElMessage.info('正在查找相似笔记...')
    similarNotes.value = await docChatStore.searchSimilarNotes(currentDocChat.value.id)
    
    if (similarNotes.value.length === 0) {
      ElMessage.info('未找到相似笔记')
    }
  }
}

// 修改：合并显示状态
const showNotesArea = ref(false)

const toggleNotesArea = () => {
  showNotesArea.value = !showNotesArea.value
}

// 修改：将 loadAssociatedNotes 和 findSimilarNotes 合并
const loadAllNotes = async () => {
  if (currentDocChat.value) {
    associatedNotes.value = await docChatStore.getAssociatedNotes(currentDocChat.value.id)
    // 移除: similarNotes.value = await docChatStore.searchSimilarNotes(currentDocChat.value.id)
  }
}

// 监听当前聊天的变化，只更新关联笔记
watch(currentDocChat, async () => {
  await loadAssociatedNotes()
  // 不再调用 loadAllNotes
})

const initialDisplayCount = 3 // 或者您想要的初始显示数量
const showAllSimilarNotes = ref(false)

const displayedSimilarNotes = computed(() => {
  if (showAllSimilarNotes.value) {
    return similarNotes.value
  } else {
    return similarNotes.value.slice(0, initialDisplayCount)
  }
})

const toggleShowAllSimilarNotes = () => {
  showAllSimilarNotes.value = !showAllSimilarNotes.value
}

// 在 script setup 中添加新的方法
const handleEnterPress = (e) => {
  // 如果按下 shift + enter，插入换行
  if (e.shiftKey) {
    return
  }
  // 阻止默认的换行行为
  e.preventDefault()
  handleSend()
}

const copyMessageContent = async (content) => {
  try {
    await navigator.clipboard.writeText(content)
    ElMessage.success('内容已复制')
  } catch (error) {
    console.error('复制失败:', error)
    ElMessage.error('复制失败')
  }
}

// 添加编辑相关的状态
const editingIndex = ref(-1)
const editingContent = ref('')

// 添加保存状态
const isSaving = ref(false)
const editInput = ref(null)

// 修改开始编辑方法，添加自动聚焦
const startEditing = (index, message) => {
  editingIndex.value = index
  editingContent.value = message.content
  // 使用 nextTick 确输入框已渲染
  nextTick(() => {
    editInput.value?.input?.focus()
  })
}

// 修改保存编辑方法
const saveEdit = async (index) => {
  if (!editingContent.value.trim()) {
    ElMessage.warning('消息内容不能为空')
    return
  }

  try {
    isSaving.value = true
    // 立即重置编辑状态，提供更好的用户体验
    editingIndex.value = -1
    
    // 获取当前聊天的所有消息
    const messages = [...currentMessages.value]
    const editedMessage = messages[index]
    
    // 更新编辑的消息内容
    editedMessage.content = editingContent.value.trim()
    
    // 删除该消息之后的所有消息
    messages.splice(index + 1)
    
    // 先更新聊天记录
    await docChatStore.updateChatMessages(currentDocChat.value.id, messages)
    
    // 发送消息获取新的回复
    await docChatStore.sendMessage(editingContent.value, editedMessage.isRag, true)
    
    ElMessage.success('消息已更新')
  } catch (error) {
    console.error('更新消息失败:', error)
    ElMessage.error('更新消息失败')
  } finally {
    isSaving.value = false
    editingContent.value = ''
  }
}

// 修改取消编辑方法
const cancelEditing = () => {
  editingIndex.value = -1
  editingContent.value = ''
  isSaving.value = false
}

// 修改回车处理方法
const handleEditEnter = (e) => {
  if (e.shiftKey) return
  e.preventDefault()
  if (!isSaving.value) {
    saveEdit(editingIndex.value)
  }
}
</script>

<style scoped>
.no-chat-selected {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  color: var(--text-secondary);
  text-align: center;
}

.empty-chat-prompt {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.empty-chat-prompt h3 {
  color: var(--text-primary);
  margin: 0;
  font-size: 18px;
}

.empty-chat-prompt p {
  margin: 0;
  color: var(--text-secondary);
}

.chat-content {
  display: flex;
  height: 100%;
  width: 100%;
  flex-direction: column;
  background-color: var(--background-light);
}

.summary-card {
  background-color: var(--background-color);
  border-radius: 8px; /* 与其他卡片保持一致的圆角 */
  padding: 16px;
  margin-left: 16px;
  margin-right: 16px;
  margin-top: 16px;
  margin-bottom: 16px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1); /* 添加轻微阴影以增强卡片效果 */
}

.summary-card h4 {
  margin-top: 0;
  margin-bottom: 8px;
  color: var(--text-primary);
}

.summary-card p {
  margin: 0;
  color: var(--text-secondary);
}

.messages {
  flex-grow: 1;
  overflow-y: auto;
  padding-left: 16px;
  padding-right: 10px;
  display: flex;
  flex-direction: column;
}

.message {
  max-width: 100%;
  margin-bottom: 15px;
  padding: 12px 16px;
  border-radius: 8px; 
  word-wrap: break-word;
  box-shadow: 0 1px 3px var(--shadow-light);
}

.message.user {
  align-self: flex-end;
  background-color: var(--surface-dark);
  color: var(--text-primary);
}

.message.assistant {
  align-self: flex-start;
  background-color: var(--surface-dark);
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
  background-color: var(--background-light); 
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

:deep(.el-textarea__inner) {
  background-color: var(--background-color);
  border-color: var(--border-color);
  color: var(--text-primary);
  border-radius: 8px;
}

:deep(.el-textarea__inner:focus) {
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
  border-radius: 8px; /* 设置按钮圆角，与卡片和输入框保持一致 */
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
  border-radius: 8px; 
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
  border-radius: 8px 8px 0 0; 
  border: none;
  padding: 8px 16px;
}

:deep(.el-collapse-item__wrap) {
  border: none;
}

:deep(.el-collapse-item__content) {
  padding: 16px;
  background-color: var(--background-light);
  border-radius: 0 0 8px 8px; 
}

/* 新增：处理展开状态下的圆角 */
/* :deep(.el-collapse-item.is-active .el-collapse-item__header) {
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
}

:deep(.el-collapse-item.is-active .el-collapse-item__content) {
  border-top-left-radius: 0;
  border-top-right-radius: 0;
} */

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
  max-height: 200px; /* 将最大高度从 100px 增加到 200px */
  
}

.similar-notes-list {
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

/* 修改：合并笔记区域样式 */
.notes-area {
  position: relative;
  padding-left: 16px;
  padding-right: 16px;
  background-color: var(--background-light);
  width: 100%;
  transition: all 0.3s ease;  
}
.toggle-notes-button {

  position: absolute;
  right: 16px;
  z-index: 1;
}

.notes-content {
  display: flex;
  gap: 16px;
  margin-top: 24px;
  transition: all 0.3s ease;  
  overflow: hidden;
}

.notes-section {
  flex: 1;
  background-color: var(--background-color);
  border-radius: 8px; /* 设置卡片圆角 */
  padding-left: 16px;
  padding-right: 16px;
  padding-top: 10px;
  padding-bottom: 10px;
  min-width: 0;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1); /* 为保持一致，也可以给笔记区域添加阴影 */
}
.notes-section h5 {
  margin-top: 0; /* 移除上边距 */
  margin-bottom: 8px;
}
.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.tags-container {
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto; /* 添加垂直滚动条 */
  max-height: 200px; /* 设置最大高度，超出时显示滚动条 */
}

.note-tag {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  overflow: hidden;
}

.note-tag :deep(.el-tag__content) {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.link-button {
  flex-shrink: 0;
  margin-left: 4px;
  padding: 2px;
  border: none;
  background: none;
  cursor: pointer;
}

.link-button:hover {
  color: var(--primary-color);
}

/* 响应式布局 */
@media (max-width: 768px) {
  .notes-content {
    flex-direction: column;
  }
}

/* 新增：统一消息内容的字体大小 */
.message-content {
  font-size: 14px; /* 与 Text 组件中的 .markdown-body 字体大小一致 */
}

/* 覆盖 Text 组件的样式 */
.message.assistant :deep(.markdown-body) {
  font-size: 14px; /* 确保与其他文本一致 */
}

/* 可选：调整用户消息的字体大小，如果需要的话 */
.message.user {
  font-size: 14px;
}

/* 可选：调整其他文本元素的字体大小 */
.message-role,
.rag-info,
.summary-card p {
  font-size: 14px;
}

/* 可选：如果需要整标题大小 */
.summary-card h4,
.rag-note-title {
  font-size: 16px; /* 或其他适当的大小 */
}

/* 保持输入区域的字体大小一致 */
:deep(.el-textarea__inner) {
  font-size: 14px;
}

/* 调整按钮和标签的字体大小 */
.el-button,
.el-tag {
  font-size: 14px;
}

.message-actions {
  display: flex;
  gap: 8px;
  align-items: center;
}

.edit-message-container {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 8px;
}

.edit-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

/* 添加加载状态的样式 */
.el-button.is-loading {
  pointer-events: none;
}
</style>




