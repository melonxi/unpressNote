<template>
  <div class="card related-chats-section">
    <h3>Related Chats</h3>
    <div class="button-group">
      <el-button @click="findSimilarChats" size="small">Find Similar Chats</el-button>
      <el-button @click="showLinkChatDialog" size="small">Link New Chat</el-button>
    </div>
    <ul v-if="relatedChats.length > 0" class="related-chats-list">
      <li v-for="chat in relatedChats" :key="chat.id">
        <span @click="showChatInfo(chat)" class="chat-title">
          {{ chat.title }}
          <template v-if="chat.score !== undefined">
            (Score: {{ chat.score.toFixed(3) }})
          </template>
        </span>
        <div class="chat-actions">
          <el-button size="small" @click="linkChat(chat)" v-if="!chat.isLinked" title="Link Chat">
            <i class="el-icon-link"></i>
          </el-button>
          <el-button size="small" @click="showSettings(chat)" v-if="chat.isLinked" title="Settings">
            <i class="el-icon-setting"></i>
          </el-button>
          <el-button size="small" @click="disassociateChat(chat)" v-if="chat.isLinked" title="Disassociate">
            <i class="el-icon-close"></i>
          </el-button>
        </div>
      </li>
    </ul>
    <p v-else class="no-chats-message">No related chats</p>

    <el-dialog
      v-model="dialogVisible"
      :title="selectedChat ? selectedChat.title : 'Chat Info'"
      width="50%"
    >
      <div v-if="selectedChat">
        <p><strong>ID:</strong> {{ selectedChat.id }}</p>
        <p><strong>Created:</strong> {{ new Date(selectedChat.timestamp).toLocaleString() }}</p>
        <h4>Content:</h4>
        <p>{{ selectedChat.content }}</p>
      </div>
      <template #footer>
        <span class="dialog-footer">
          <el-button @click="dialogVisible = false">Close</el-button>
        </span>
      </template>
    </el-dialog>

    <el-dialog
      v-model="settingsDialogVisible"
      title="Chat Settings"
      width="30%"
    >
      <p>Chat ID: {{ selectedChat?.id }}</p>
      <p>Title: {{ selectedChat?.title }}</p>
      <!-- Add more settings options here -->
      <template #footer>
        <span class="dialog-footer">
          <el-button @click="settingsDialogVisible = false">Close</el-button>
        </span>
      </template>
    </el-dialog>

    <el-dialog
      v-model="linkChatDialogVisible"
      title="Link New Chat"
      width="30%"
    >
      <el-select v-model="selectedChatToLink" placeholder="Select a chat to link">
        <el-option
          v-for="chat in availableChatsToLink"
          :key="chat.id"
          :label="chat.title"
          :value="chat.id"
        >
        </el-option>
      </el-select>
      <template #footer>
        <span class="dialog-footer">
          <el-button @click="linkChatDialogVisible = false">Cancel</el-button>
          <el-button type="primary" @click="linkNewChat">Link</el-button>
        </span>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import { ElDialog, ElButton, ElMessageBox, ElMessage } from 'element-plus'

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
  // Filter out already linked chats
  return docChatStore.docChats.filter(chat => 
    !relatedChats.value.some(relatedChat => relatedChat.id === chat.id)
  )
})

const fetchRelatedChats = async () => {
  if (currentNoteId.value) {
    relatedChats.value = await docChatStore.getAssociatedChats(currentNoteId.value)
  } else {
    relatedChats.value = []
  }
}

onMounted(fetchRelatedChats)
watch(currentNoteId, fetchRelatedChats)

const showChatInfo = (chat) => {
  selectedChat.value = chat
  dialogVisible.value = true
}

const getLastMessage = (chat) => {
  // 由于我们现在有 content 字段，我们可以直接使用它
  return chat.content ? chat.content.substring(0, 100) + (chat.content.length > 100 ? '...' : '') : 'No content available'
}

const findSimilarChats = async () => {
  if (currentNoteId.value) {
    const summary = await noteOverviewStore.getSummary(currentNoteId.value)
    if (summary) {
      const similarChats = await window.electronAPI.searchSimilarChats(summary, 5)
      
      // 处理搜索结果
      const processedChats = await Promise.all(similarChats.map(async ([chat, score]) => {
        const isLinked = await docChatStore.isChatLinkedToNote(chat.metadata.chatId, currentNoteId.value)
        return {
          id: chat.metadata.chatId,
          title: chat.pageContent.substring(0, 50) + (chat.pageContent.length > 50 ? '...' : ''),
          content: chat.pageContent,
          score: score !== undefined ? 1 - score : undefined, // 只在 score 存在时计算
          timestamp: new Date().toISOString(),
          messages: [],
          isLinked: isLinked
        }
      }))
      console.log("找到的相似聊天", processedChats)
      relatedChats.value = processedChats
    } else {
      console.log('No summary available for this note')
    }
  }
}

const linkChat = async (chat) => {
  try {
    await docChatStore.associateChatWithNote(chat.id, currentNoteId.value)
    chat.isLinked = true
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
      'Are you sure you want to disassociate this chat?',
      'Warning',
      {
        confirmButtonText: 'OK',
        cancelButtonText: 'Cancel',
        type: 'warning',
      }
    )
    await docChatStore.disassociateChatFromNote(chat.id, currentNoteId.value)
    await fetchRelatedChats()
  } catch (error) {
    console.error('Failed to disassociate chat:', error)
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
</script>

<style scoped>
.card {
  background-color: var(--background-color);
  border-radius: 8px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12), 0 1px 2px rgba(0, 0, 0, 0.24);
  padding: 16px;
  transition: all 0.3s cubic-bezier(.25,.8,.25,1);
}

.card:hover {
  box-shadow: 0 14px 28px rgba(0,0,0,0.25), 0 10px 10px rgba(0,0,0,0.22);
}

.card h3 {
  margin-top: 0;
  margin-bottom: 12px;
  font-size: 1.2em;
  color: var(--text-primary);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.related-chats-list {
  list-style-type: none;
  padding: 0;
  margin: 0;
}

.related-chats-list li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
  border-bottom: 1px solid var(--border-color);
}

.related-chats-list li:last-child {
  border-bottom: none;
}

.related-chats-list li:hover {
  background-color: var(--background-light);
}

.no-chats-message {
  color: var(--text-secondary);
  font-style: italic;
}

.el-button {
  margin-bottom: 10px;
}

.chat-actions {
  display: flex;
  gap: 8px;
}

.el-button.is-circle {
  padding: 6px;
}

.chat-title {
  flex-grow: 1;
  cursor: pointer;
}
</style>
