<template>
  <div class="section-card related-chats-section" :class="{ 'editing': isEditing }">
    <template v-if="!isEditing">
      <div class="section-header">
        <div class="section-title-wrapper">
          <communication theme="outline" size="18" />
          <h3 class="section-title">相关对话</h3>
        </div>
        <div class="header-actions">
          <el-button
            class="create-chat-btn"
            type="primary"
            size="small"
            @click="createAndLinkNewChat"
            :loading="isCreatingChat"
          >
            <plus theme="outline" size="16" />
            新建关联聊天
          </el-button>
          <el-button
            class="edit-btn"
            @click="$emit('startEditing')"
            size="small"
          >
            <more-one theme="outline" size="18" />
          </el-button>
        </div>
      </div>
      <ul v-if="relatedChats.length > 0" class="related-chats-list">
        <li v-for="chat in relatedChats" :key="chat.id">
          <span 
            @click="showChatInfo(chat)" 
            class="chat-title"
            :class="{ 'active': chat.id === docChatStore.currentDocChatId }"
          >
            {{ chat.title }}
          </span>
        </li>
      </ul>
      <p v-else class="no-chats-message">暂无相关对话</p>
    </template>
    
    <template v-else>
      <div class="editing-container">
        <div class="chats-columns">
          <div class="current-chats column">
            <div class="summary-header">
              <div class="header-left">
                <el-button class="finish-editing-btn" @click="$emit('finishEditing')" size="small">
                  <left theme="outline" size="18" />
                </el-button>
                <h4>当前关联对话</h4>
              </div>
              <div class="summary-actions">
                <!-- 如果需要添加操作按钮，可以放在这里 -->
              </div>
            </div>
            <ul class="related-chats-list">
              <li v-for="chat in relatedChats" :key="chat.id">
                <span 
                  @click="showChatInfo(chat)" 
                  class="chat-title"
                  :class="{ 'active': chat.id === docChatStore.currentDocChatId }"
                >
                  {{ chat.title }}
                </span>
                <div class="chat-actions">
                  <el-button size="small" @click="disassociateChat(chat)" title="Unlink">
                    <unlink theme="outline" size="16" />
                  </el-button>
                </div>
              </li>
            </ul>
          </div>
          
          <div class="found-chats column">
            <div class="summary-header">
              <h4>查找相似对话</h4>
              <div class="summary-actions">
                <el-input-number
                  v-model="chatsToFind"
                  :min="1"
                  :max="10"
                  size="small"
                  style="width: 120px;"
                ></el-input-number>
                <el-button @click="findSimilarChats" :loading="isFindingChats" size="small">
                  {{ isFindingChats ? '查找中...' : '查找' }}
                </el-button>
              </div>
            </div>
            <ul class="found-chats-list">
              <li v-for="chat in foundChats" :key="chat.id">
                <span @click="showChatInfo(chat)" class="chat-title">
                  <template v-if="chat.score !== undefined">
                    ({{ chat.score.toFixed(3) }}) 
                  </template>
                  {{ chat.title }}
                </span>
                <div class="chat-actions">
                  <el-button size="small" @click="linkChat(chat)" v-if="!isLinked(chat)" title="Link Chat">
                    <link-one theme="outline" size="16" />
                  </el-button>
                </div>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch, inject } from 'vue'
import { useDocChatStore, type DocChatMessage, type DocChatRecord } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import { ElMessageBox, ElMessage } from 'element-plus'
import { Communication, Left, LinkOne, Unlink, Plus, MoreOne } from '@icon-park/vue-next'

interface FoundChat {
  id: string
  title: string
  content: string
  score?: number
  timestamp: string
  messages: DocChatMessage[]
  isLinked: boolean
}

interface SemanticChatDocument {
  metadata?: { chatId?: string }
  pageContent?: string
}

type SemanticChatResult = [SemanticChatDocument, number]

function isSemanticChatResult(value: unknown): value is SemanticChatResult {
  return Array.isArray(value)
    && value.length >= 2
    && typeof value[0] === 'object'
    && value[0] !== null
    && typeof value[1] === 'number'
}

defineProps<{
  isEditing: boolean
}>()

defineEmits<{
  startEditing: []
  finishEditing: []
}>()

const docChatStore = useDocChatStore()
const noteStore = useNoteStore()
const noteOverviewStore = useNoteOverviewStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const relatedChats = ref<DocChatRecord[]>([])
const dialogVisible = ref(false)
const selectedChat = ref<DocChatRecord | null>(null)
const settingsDialogVisible = ref(false)

const chatsToFind = ref(5)
const isFindingChats = ref(false)
const foundChats = ref<FoundChat[]>([])

const isCreatingChat = ref(false)

const openPluginBar = inject<() => void>('openPluginBar', () => {})

const fetchRelatedChats = async () => {
  if (currentNoteId.value) {
    const chats = await docChatStore.getAssociatedChats(currentNoteId.value)
    relatedChats.value = [...chats] // 使用新数组触发响应式更新
  } else {
    relatedChats.value = []
  }
}

const isLinked = (chat: Pick<DocChatRecord | FoundChat, 'id'>) => {
  return relatedChats.value.some(relatedChat => relatedChat.id === chat.id)
}

onMounted(fetchRelatedChats)
watch(currentNoteId, fetchRelatedChats)

const showChatInfo = (chat: Pick<DocChatRecord | FoundChat, 'id'>) => {
  docChatStore.setCurrentDocChat(chat.id)
  openPluginBar()
}

const findSimilarChats = async () => {
  isFindingChats.value = true
  try {
    const noteId = currentNoteId.value
    if (noteId) {
      const summary = await noteOverviewStore.getSummary(noteId)
      if (summary) {
        const response = await window.electronAPI.searchSimilarChats(summary, chatsToFind.value)
        const similarChats = Array.isArray(response) ? response.filter(isSemanticChatResult) : []
        
        const processedChats: FoundChat[] = []
        for (const [chat, score] of similarChats) {
          const chatId = chat.metadata?.chatId
          if (!chatId) continue
          const isLinked = await docChatStore.isChatLinkedToNote(chatId, noteId)
          const realChat = docChatStore.docChats.find(c => c.id === chatId)
          processedChats.push({
            id: chatId,
            title: realChat ? realChat.title : (chat.pageContent || '').slice(0, 50) + ((chat.pageContent || '').length > 50 ? '...' : ''),
            content: chat.pageContent || '',
            score: score !== undefined ? 1 - score : undefined,
            timestamp: new Date().toISOString(),
            messages: [],
            isLinked: isLinked
          })
        }
        console.log("找到的相似聊天", processedChats)
        foundChats.value = processedChats
      } else {
        console.log('No summary available for this note')
      }
    }
  } catch (error) {
    console.error('Failed to find similar chats:', error)
    ElMessage.error('查找相似聊天失败')
  } finally {
    isFindingChats.value = false
  }
}

const linkChat = async (chat: FoundChat) => {
  const noteId = currentNoteId.value
  if (!noteId) return

  try {
    console.log('Linking chat:', chat.id, 'to note:', currentNoteId.value)
    await docChatStore.associateChatWithNote(chat.id, noteId)
    await fetchRelatedChats() // 这会获取最新的关联对话列表
    
    foundChats.value = foundChats.value.filter(c => c.id !== chat.id)
    ElMessage.success('Chat linked successfully')
  } catch (error) {
    console.error('Failed to link chat:', error)
    ElMessage.error('Failed to link chat')
  }
}

const showSettings = (chat: DocChatRecord) => {
  selectedChat.value = chat
  settingsDialogVisible.value = true
}

const disassociateChat = async (chat: DocChatRecord) => {
  const noteId = currentNoteId.value
  if (!noteId) return

  try {
    await ElMessageBox.confirm(
      'Are you sure you want to unlink this chat?',
      'Warning',
      {
        confirmButtonText: 'OK',
        cancelButtonText: 'Cancel',
        type: 'warning',
      }
    )
    await docChatStore.disassociateChatFromNote(chat.id, noteId)
    await fetchRelatedChats() // Refresh the related chats list
    ElMessage.success('Chat unlinked successfully')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to unlink chat:', error)
      ElMessage.error('Failed to unlink chat')
    }
  }
}

const retryFindSimilarChats = () => {
  findSimilarChats()
}

const discardFoundChats = () => {
  foundChats.value = []
}

const createAndLinkNewChat = async () => {
  if (!currentNoteId.value) {
    ElMessage.warning('请先选择一个笔记')
    return
  }

  try {
    isCreatingChat.value = true
    
    // 1. 创建新聊天
    const newChat = await docChatStore.createNewDocChat()
    
    // 2. 关联到当前笔记
    await docChatStore.associateChatWithNote(newChat.id, currentNoteId.value)
    
    // 3. 刷新关联聊天列表
    await fetchRelatedChats()
    
    // 4. 设置为当前聊天（替代路由导航）
    docChatStore.setCurrentDocChat(newChat.id)
    
    // 5. 自动打开聊天面板
    openPluginBar()
    
    ElMessage.success('新聊天已创建并关联')
  } catch (error) {
    console.error('Failed to create and link new chat:', error)
    ElMessage.error('创建聊天失败')
  } finally {
    isCreatingChat.value = false
  }
}
</script>

<style scoped>
.section-card, .section-card.editing {
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  padding: 16px;
  
  background-color: var(--el-bg-color);
  box-shadow: var(--el-box-shadow-light);
  font-size: var(--font-size-xxsmall);
  height: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
  min-height: 0;
  overflow: hidden;
}


.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 5px;
}

.section-title-wrapper {
  display: flex;
  align-items: center;
  cursor: pointer;
}

.section-title {
  font-size: 16px;
  font-weight: bold;
  color: var(--el-text-color-primary);
  margin: 0 0 0 8px;
}

.editing-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.chats-columns {
  display: flex;
  gap: 16px;
  height: 100%;
  min-width: 800px;
  overflow-x: auto;
  overflow-y: hidden;
  position: relative;
}

.chats-columns::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translateY(-50%);
  width: 1px;
  height: 160px;
  background-color: var(--gray-3);
  opacity: 0.8;
  border-radius: 4px;
}

.column {
  flex: 1;
  min-width: 250px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.related-chats-list, .found-chats-list {
  height: 180px !important;
  min-height: unset !important;
  max-height: 180px !important;
  overflow-y: auto;
  border-radius: 4px;
  padding-left: 0; /* Add this line to remove left padding */
  list-style: none; /* Add this to remove bullet points */
}

.finish-editing-btn {
  position: static;
  top: auto;
  left: auto;
  z-index: auto;
}

.chat-actions {
  display: flex;
  align-items: center;
}

.chat-actions .el-button {
  padding: 2px;
  margin-left: 5px;
}

.related-chats-list li, .found-chats-list li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}
.related-chats-list li:first-child, .found-chats-list li:first-child {
  margin-top: 0;
}
.related-chats-list li:last-child, .found-chats-list li:last-child {
  margin-bottom: 0;
}


.chat-title {
  flex-grow: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 4px;
  transition: all 0.2s ease;
}

.chat-title:hover {
  background-color: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.chat-title.active {
  background-color: var(--el-color-primary-light-8);
  color: var(--el-color-primary);
  font-weight: 500;
}

.section-actions {
  display: flex;
  align-items: center;
  margin-bottom: 10px;
}

.summary-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.summary-header h4 {
  font-size: 14px;
  color: var(--el-text-color-primary);
  margin: 0;
  line-height: 1.2;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.finish-editing-btn {
  border: none;
  background-color: transparent;
  color: var(--el-color-primary);
}

.finish-editing-btn:hover {
  background-color: var(--el-color-primary-light-9);
}

.summary-actions {
  display: flex;
  gap: 8px;
  margin: 0;
}

.summary-actions .el-button {
  padding: 6px 10px;
  font-size: 12px;
}

/* 滚动条样式 */
.related-chats-list::-webkit-scrollbar,
.found-chats-list::-webkit-scrollbar {
  width: 6px;
}

.related-chats-list::-webkit-scrollbar-thumb,
.found-chats-list::-webkit-scrollbar-thumb {
  background: var(--el-border-color);
  border-radius: 3px;
}

.create-chat-btn {
  display: flex;
  align-items: center;
  gap: 4px;
}

.create-chat-btn :deep(.i-icon) {
  margin-right: 4px;
}

/* 统一的列表样式 */
.related-chats-list li, .found-chats-list li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
  padding: 2px;
  border-radius: 4px;
}

/* 统一的标题样式 */
.chat-title {
  flex-grow: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 4px;
  transition: all 0.2s ease;
}

/* 悬停效果 */
.chat-title:hover {
  background-color: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

/* 激活状态 */
.chat-title.active {
  background-color: var(--el-color-primary-light-8);
  color: var(--el-color-primary);
  font-weight: 500;
}

/* 确保编辑模式下的样式一致 */
.editing-container .chat-title {
  /* 与非编辑状态保持一致的样式 */
  padding: 4px 8px;
  border-radius: 4px;
}

.editing-container .chat-title:hover {
  background-color: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.editing-container .chat-title.active {
  background-color: var(--el-color-primary-light-8);
  color: var(--el-color-primary);
  font-weight: 500;
}

/* 优��按钮间距 */
.chat-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: 8px;
}

/* 优化按钮样式 */
.chat-actions .el-button {
  padding: 4px;
}

/* 列表间距优化 */
.related-chats-list li:first-child {
  margin-top: 0;
}

.related-chats-list li:last-child {
  margin-bottom: 0;
}

.header-actions {
  display: flex;
  gap: 8px;
  align-items: center;
}

.found-chats.column {
  flex: 1;
  min-width: 250px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding-left: 16px;
  
}

/* 可以添加以下样式来美化分数显示 */
.chat-title {
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
  padding: 2px 4px;
}

.chat-title :deep(.score) {
  color: var(--el-text-color-secondary);
  font-size: 0.9em;
  margin-right: 4px;
}

/* 添加以下样式 */
:deep(.el-tooltip__popper) {
  max-width: 300px;
  white-space: pre-wrap;
  word-break: break-word;
}

/* 确保标题容器有足够的空间显示完整内容 */
.chat-title {
  min-width: 0;  /* 允许内容收缩 */
}
</style>

