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
          <div class="chat-actions">
            <el-button size="small" @click="disassociateChat(chat)" title="Unlink">
              <unlink theme="outline" size="16" />
            </el-button>
          </div>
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
                  <el-button size="small" @click="showSettings(chat)" title="Settings">
                    <i class="el-icon-setting"></i>
                  </el-button>
                  <el-button size="small" @click="disassociateChat(chat)" title="Disassociate">
                    <i class="el-icon-close"></i>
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
                <el-button @click="showLinkChatDialog" size="small">链接新对话</el-button>
              </div>
            </div>
            <ul class="found-chats-list">
              <li v-for="chat in foundChats" :key="chat.id">
                <span @click="showChatInfo(chat)" class="chat-title">
                  {{ chat.title }}
                  <template v-if="chat.score !== undefined">
                    (Score: {{ chat.score.toFixed(3) }})
                  </template>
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

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import { ElDialog, ElButton, ElMessageBox, ElMessage } from 'element-plus'
import { Communication, Left, LinkOne, Unlink, Plus, MoreOne } from '@icon-park/vue-next'

const props = defineProps({
  isEditing: Boolean
})

const docChatStore = useDocChatStore()
const noteStore = useNoteStore()
const noteOverviewStore = useNoteOverviewStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const relatedChats = ref([])
const dialogVisible = ref(false)
const selectedChat = ref(null)
const settingsDialogVisible = ref(false)
const linkChatDialogVisible = ref(false)
const selectedChatToLink = ref(null)

const availableChatsToLink = computed(() => {
  return docChatStore.docChats.filter(chat => 
    !relatedChats.value.some(relatedChat => relatedChat.id === chat.id)
  )
})

const chatsToFind = ref(5)
const isFindingChats = ref(false)
const foundChats = ref([])

const isCreatingChat = ref(false)

const fetchRelatedChats = async () => {
  if (currentNoteId.value) {
    const chats = await docChatStore.getAssociatedChats(currentNoteId.value)
    relatedChats.value = [...chats] // 使用新数组触发响应式更新
  } else {
    relatedChats.value = []
  }
}

const isLinked = (chat) => {
  return relatedChats.value.some(relatedChat => relatedChat.id === chat.id)
}

onMounted(fetchRelatedChats)
watch(currentNoteId, fetchRelatedChats)

const showChatInfo = (chat) => {
  docChatStore.setCurrentDocChat(chat.id) // 设置为当前聊天
}

const findSimilarChats = async () => {
  isFindingChats.value = true
  try {
    if (currentNoteId.value) {
      const summary = await noteOverviewStore.getSummary(currentNoteId.value)
      if (summary) {
        const similarChats = await window.electronAPI.searchSimilarChats(summary, chatsToFind.value)
        
        const processedChats = await Promise.all(similarChats.map(async ([chat, score]) => {
          const isLinked = await docChatStore.isChatLinkedToNote(chat.metadata.chatId, currentNoteId.value)
          return {
            id: chat.metadata.chatId,
            title: chat.pageContent.substring(0, 50) + (chat.pageContent.length > 50 ? '...' : ''),
            content: chat.pageContent,
            score: score !== undefined ? 1 - score : undefined,
            timestamp: new Date().toISOString(),
            messages: [],
            isLinked: isLinked
          }
        }))
        console.log("找到的相似聊天", processedChats)
        foundChats.value = processedChats
      } else {
        console.log('No summary available for this note')
      }
    }
  } catch (error) {
    console.error('Failed to find similar chats:', error)
    ElMessage.error('Failed to find similar chats')
  } finally {
    isFindingChats.value = false
  }
}

const linkChat = async (chat) => {
  try {
    console.log('Linking chat:', chat.id, 'to note:', currentNoteId.value)
    await docChatStore.associateChatWithNote(chat.id, currentNoteId.value)
    await fetchRelatedChats() // 等待这个操作完成
    console.log('Related chats after linking:', relatedChats.value)
    
    // 强制更新 relatedChats
    relatedChats.value = [...relatedChats.value, chat]
    
    foundChats.value = foundChats.value.filter(c => c.id !== chat.id) // Remove the linked chat from foundChats
    ElMessage.success('Chat linked successfully')
  } catch (error) {
    console.error('Failed to link chat:', error)
    ElMessage.error('Failed to link chat')
  }
}

const showSettings = (chat) => {
  selectedChat.value = chat
  settingsDialogVisible.value = true
}

const disassociateChat = async (chat) => {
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
    await docChatStore.disassociateChatFromNote(chat.id, currentNoteId.value)
    await fetchRelatedChats() // Refresh the related chats list
    ElMessage.success('Chat unlinked successfully')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to unlink chat:', error)
      ElMessage.error('Failed to unlink chat')
    }
  }
}

const showLinkChatDialog = () => {
  linkChatDialogVisible.value = true
}

const linkNewChat = async () => {
  if (selectedChatToLink.value) {
    await docChatStore.associateChatWithNote(selectedChatToLink.value, currentNoteId.value)
    await fetchRelatedChats()
    linkChatDialogVisible.value = false
    selectedChatToLink.value = null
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
.section-card {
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
.section-card.editing {
  border: none;
  padding-left: 8px;
  padding-right: 8px;
  padding-top: 16px;
  padding-bottom: 8px;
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

/* 优化按钮间距 */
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
</style>

