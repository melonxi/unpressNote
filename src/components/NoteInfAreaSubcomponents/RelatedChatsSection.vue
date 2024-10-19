<template>
  <div class="card related-chats-section">
    <h3>Related Chats</h3>
    <ul v-if="relatedChats.length > 0" class="related-chats-list">
      <li v-for="chat in relatedChats" :key="chat.id" @click="showChatInfo(chat)">
        {{ chat.title }}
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
        <p><strong>Messages:</strong> {{ selectedChat.messages.length }}</p>
        <h4>Last Message:</h4>
        <p>{{ getLastMessage(selectedChat) }}</p>
      </div>
      <template #footer>
        <span class="dialog-footer">
          <el-button @click="dialogVisible = false">Close</el-button>
        </span>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import { ElDialog, ElButton } from 'element-plus'

const docChatStore = useDocChatStore()
const noteStore = useNoteStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const relatedChats = ref([])
const dialogVisible = ref(false)
const selectedChat = ref(null)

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
  if (chat.messages && chat.messages.length > 0) {
    const lastMessage = chat.messages[chat.messages.length - 1]
    return `${lastMessage.role}: ${lastMessage.content.substring(0, 100)}...`
  }
  return 'No messages'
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
  padding: 8px 0;
  border-bottom: 1px solid var(--border-color);
  cursor: pointer;
  transition: background-color 0.3s ease;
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
</style>
