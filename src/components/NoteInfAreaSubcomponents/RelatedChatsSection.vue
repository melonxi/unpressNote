<template>
  <div class="section-card related-chats-section" :class="{ 'editing': isEditing }">
    <template v-if="!isEditing">
      <ul v-if="relatedChats.length > 0" class="related-chats-list">
        <li v-for="chat in relatedChats" :key="chat.id">
          <span @click="showChatInfo(chat)" class="chat-title">
            {{ chat.title }}
          </span>
        </li>
      </ul>
      <p v-else class="no-chats-message">No related chats</p>
      <div class="section-actions">
        <el-button @click="$emit('startEditing')" size="small">编辑相关对话</el-button>
      </div>
    </template>
    
    <template v-else>
      <div class="editing-container">
        <div class="current-chats">
          <h4>当前相关对话</h4>
          <ul class="related-chats-list">
            <li v-for="chat in relatedChats" :key="chat.id">
              <span @click="showChatInfo(chat)" class="chat-title">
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
        
        <div class="found-chats">
          <h4>查找相似对话</h4>
          <div class="section-actions">
            <el-input-number
              v-model="chatsToFind"
              :min="1"
              :max="10"
              size="small"
              style="width: 120px; margin-right: 10px;"
            ></el-input-number>
            <el-button @click="findSimilarChats" :loading="isFindingChats" size="small">
              {{ isFindingChats ? '查找中...' : '查找相似对话' }}
            </el-button>
          </div>
          <ul v-if="foundChats.length > 0" class="found-chats-list">
            <li v-for="chat in foundChats" :key="chat.id">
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
              </div>
            </li>
          </ul>
        </div>
      </div>
      <div class="editing-actions">
        <el-button @click="showLinkChatDialog" size="small">链接新对话</el-button>
        <el-button @click="$emit('finishEditing')" size="small" type="primary">完成编辑</el-button>
      </div>
    </template>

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

const props = defineProps({
  isEditing: Boolean
})

const emit = defineEmits(['startEditing', 'finishEditing'])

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
    await docChatStore.associateChatWithNote(chat.id, currentNoteId.value)
    chat.isLinked = true
    await fetchRelatedChats()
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

const retryFindSimilarChats = () => {
  findSimilarChats()
}

const discardFoundChats = () => {
  foundChats.value = []
}
</script>

<style scoped>
.section-card {
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  padding: 16px;
  margin-bottom: 16px;
  background-color: transparent;
  box-shadow: none;
  font-size: 12px;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.related-chats-list {
  flex-grow: 1;
  overflow-y: auto;
}

.editing-container {
  display: flex;
  height: 100%;
}

.current-chats, .found-chats {
  flex: 1;
  padding: 10px;
}

.editing-actions {
  margin-top: 10px;
  text-align: right;
}

/* ... 其他样式保持不变 ... */
</style>
